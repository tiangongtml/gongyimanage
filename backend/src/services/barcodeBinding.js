async function nextAvailableSequence(client, batchId, totalQuantity) {
  const result = await client.query(
    `SELECT candidate.seq_no
       FROM generate_series(1, $2::int) AS candidate(seq_no)
       LEFT JOIN batch_barcodes binding
         ON binding.batch_id=$1 AND binding.seq_no=candidate.seq_no
      WHERE binding.id IS NULL
      ORDER BY candidate.seq_no
      LIMIT 1`,
    [batchId, Number(totalQuantity)]
  );
  return result.rows[0]?.seq_no;
}

async function syncProductionRecord(client, { context, node, binding, barcode, operatorId }) {
  await client.query(
    `UPDATE production_records
        SET barcode=$1,
            operator_id=COALESCE($2, operator_id),
            start_time=COALESCE(start_time, NOW()),
            end_time=NOW(),
            updated_at=NOW()
      WHERE batch_id=$3 AND seq_no=$4 AND node_index=$5`,
    [barcode, operatorId || null, context.task.id, binding.seq_no, node.index]
  );
  await client.query(
    `UPDATE production_records SET is_locked=false, updated_at=NOW()
      WHERE batch_id=$1 AND seq_no=$2 AND node_index=$3`,
    [context.task.id, binding.seq_no, node.index + 1]
  );
}

async function bindAtFirstNode(client, { context, barcode, userId }) {
  const existingResult = await client.query(
    `SELECT binding.*, pb.batch_no
       FROM batch_barcodes binding
       JOIN production_batches pb ON pb.id=binding.batch_id
      WHERE binding.barcode=$1
      FOR UPDATE OF binding`,
    [barcode]
  );
  const existing = existingResult.rows[0];
  if (existing) {
    const error = new Error('一维码重复');
    error.status = 409;
    error.code = 'BARCODE_DUPLICATE';
    throw error;
  }

  const seqNo = await nextAvailableSequence(client, context.task.id, context.task.total_quantity);
  if (!seqNo) {
    const error = new Error(`首工序已绑定计划数量 ${context.task.total_quantity} 件产品`);
    error.status = 409;
    throw error;
  }
  const result = await client.query(
    `INSERT INTO batch_barcodes (barcode, batch_id, product_id, seq_no, bound_by)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [barcode, context.task.id, context.task.product_id || null, seqNo, userId]
  );
  return { binding: result.rows[0], isNew: true };
}

async function findOrBackfillBinding(client, { context, barcode, userId }) {
  const result = await client.query(
    `SELECT binding.*, pb.batch_no
       FROM batch_barcodes binding
       JOIN production_batches pb ON pb.id=binding.batch_id
      WHERE binding.barcode=$1`,
    [barcode]
  );
  if (result.rows[0]) return result.rows[0];

  // 兼容升级前已经在首工序扫描过、但还没有写入绑定表的条码。
  const firstNode = context.nodes[0];
  if (firstNode) {
    const legacy = await client.query(
      `SELECT id FROM scan_records
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3
        ORDER BY scanned_at LIMIT 1`,
      [context.task.id, firstNode.key, barcode]
    );
    if (legacy.rows[0]) {
      const { binding } = await bindAtFirstNode(client, { context, barcode, userId });
      return binding;
    }
  }
  return null;
}

async function requireBindingForNode(client, { context, node, barcode, userId, operatorId }) {
  let binding;
  let isNew = false;
  if (node.index === 0) {
    const bound = await bindAtFirstNode(client, { context, barcode, userId });
    binding = bound.binding;
    isNew = bound.isNew;
  } else {
    binding = await findOrBackfillBinding(client, { context, barcode, userId });
    if (!binding) {
      const error = new Error('该一维码尚未绑定产品，请先在首道工序扫描');
      error.status = 409;
      throw error;
    }
    if (binding.batch_id !== context.task.id) {
      const error = new Error(`该一维码属于其他生产批次（${binding.batch_no || binding.batch_id}）`);
      error.status = 409;
      throw error;
    }
  }

  await syncProductionRecord(client, { context, node, binding, barcode, operatorId });
  return { binding, isNew };
}

module.exports = {
  bindAtFirstNode,
  findOrBackfillBinding,
  requireBindingForNode,
  syncProductionRecord
};
