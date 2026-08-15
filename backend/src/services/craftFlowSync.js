const { normalizedNodes } = require('./scanningContext');

/**
 * 为指定批次同步/重建生产记录节点明细（适配工序变动或数量调整）
 */
async function syncBatchRecordsWithCraftFlow(client, batchId, craftFlowId, totalQuantity) {
  const cfRes = await client.query('SELECT flow_json FROM craft_flows WHERE id=$1', [craftFlowId]);
  if (!cfRes.rows[0]) return;

  const nodes = normalizedNodes(cfRes.rows[0].flow_json);
  if (!nodes.length) return;

  // 1. 更新现有 node_index 的 node_name
  for (let ni = 0; ni < nodes.length; ni++) {
    await client.query(
      `UPDATE production_records
          SET node_name=$1, updated_at=NOW()
        WHERE batch_id=$2 AND node_index=$3 AND node_name IS DISTINCT FROM $1`,
      [nodes[ni].name, batchId, ni]
    );
  }

  // 2. 清理超出新节点索引范围且未操作的记录
  await client.query(
    `DELETE FROM production_records
      WHERE batch_id=$1 AND node_index >= $2
        AND (barcode IS NULL OR barcode = '')`,
    [batchId, nodes.length]
  );

  // 3. 获取当前批次最大的 seq_no
  const seqRes = await client.query(
    'SELECT COALESCE(MAX(seq_no), 0) AS max_seq FROM production_records WHERE batch_id=$1',
    [batchId]
  );
  const currentMaxSeq = parseInt(seqRes.rows[0].max_seq, 10) || 0;

  // 4. 如果调整后的 totalQuantity 大于当前 max_seq，追加补齐新序号
  const targetQuantity = typeof totalQuantity === 'number' && totalQuantity > 0 ? totalQuantity : currentMaxSeq;
  if (targetQuantity > currentMaxSeq) {
    for (let seq = currentMaxSeq + 1; seq <= targetQuantity; seq++) {
      for (let ni = 0; ni < nodes.length; ni++) {
        await client.query(
          `INSERT INTO production_records (batch_id, seq_no, node_index, node_name, is_locked)
           VALUES ($1, $2, $3, $4, $5)`,
          [batchId, seq, ni, nodes[ni].name, ni > 0]
        );
      }
    }
  } else if (typeof totalQuantity === 'number' && totalQuantity > 0 && targetQuantity < currentMaxSeq) {
    // 如果数量减少，清理大于 targetQuantity 且未扫描一维码的多余序号记录
    await client.query(
      `DELETE FROM production_records
        WHERE batch_id=$1 AND seq_no > $2
          AND (barcode IS NULL OR barcode = '')`,
      [batchId, targetQuantity]
    );
  }

  // 5. 对每个存在的 seq_no，确保所有 0..nodes.length-1 的节点都存在
  const existingSeqsRes = await client.query(
    'SELECT DISTINCT seq_no FROM production_records WHERE batch_id=$1 ORDER BY seq_no',
    [batchId]
  );
  for (const { seq_no } of existingSeqsRes.rows) {
    for (let ni = 0; ni < nodes.length; ni++) {
      const checkRes = await client.query(
        'SELECT id FROM production_records WHERE batch_id=$1 AND seq_no=$2 AND node_index=$3',
        [batchId, seq_no, ni]
      );
      if (!checkRes.rows[0]) {
        await client.query(
          `INSERT INTO production_records (batch_id, seq_no, node_index, node_name, is_locked)
           VALUES ($1, $2, $3, $4, $5)`,
          [batchId, seq_no, ni, nodes[ni].name, ni > 0]
        );
      }
    }
  }
}

/**
 * 工艺流程本身是生产作业节点的唯一来源。流程保存后，刷新关联批次的更新时间，
 * 并同步更新生产模块及扫码作业模块关联记录中的节点名称。
 */
async function syncLinkedCraftFlow(client, flowId, flowJson) {
  const nodes = normalizedNodes(flowJson);
  const batchResult = await client.query(
    `UPDATE production_batches
        SET updated_at=NOW()
      WHERE craft_flow_id=$1
      RETURNING id, total_quantity`,
    [flowId]
  );

  let renamedRows = 0;
  // 更新扫码作业及质检表中的节点名称
  for (const node of nodes) {
    for (const table of ['scan_records', 'scan_photos', 'quality_check_results']) {
      const result = await client.query(
        `UPDATE ${table} target_row
            SET node_name=$1, updated_at=NOW()
          WHERE target_row.node_key=$2
            AND target_row.node_name IS DISTINCT FROM $1
            AND EXISTS (
              SELECT 1
                FROM production_batches batch_row
               WHERE batch_row.id=target_row.batch_id
                 AND batch_row.craft_flow_id=$3
            )`,
        [node.name, node.key, flowId]
      );
      renamedRows += Number(result.rowCount || 0);
    }
  }

  // 同步生产模块 (production_records)
  for (const batch of batchResult.rows) {
    await syncBatchRecordsWithCraftFlow(client, batch.id, flowId, batch.total_quantity);
  }

  return {
    linked_batches: Number(batchResult.rowCount || 0),
    renamed_rows: renamedRows,
    node_count: nodes.length
  };
}

module.exports = { syncLinkedCraftFlow, syncBatchRecordsWithCraftFlow };
