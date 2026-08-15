const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { getNextBatchNo, getNextLockedBatchNo } = require('../services/batchNumber');

const router = express.Router();

// ---- 操作人管理 ----
router.get('/operators', auth, async (req, res) => {
  const result = await db.query('SELECT * FROM operators WHERE is_active=true ORDER BY name');
  res.json(result.rows);
});

router.post('/operators', auth, async (req, res) => {
  const { name, department } = req.body;
  const result = await db.query(
    'INSERT INTO operators (name, department) VALUES ($1,$2) RETURNING *',
    [name, department]
  );
  res.status(201).json(result.rows[0]);
});

router.put('/operators/:id', auth, async (req, res) => {
  const { name, department, is_active } = req.body;
  const result = await db.query(
    'UPDATE operators SET name=$1, department=$2, is_active=$3 WHERE id=$4 RETURNING *',
    [name, department, is_active !== false, req.params.id]
  );
  res.json(result.rows[0]);
});

router.delete('/operators/:id', auth, async (req, res) => {
  await db.query('UPDATE operators SET is_active=false WHERE id=$1', [req.params.id]);
  res.json({ success: true });
});

// ---- 生产批次 ----

// GET /api/production/batches/next-number - 预览当天的下一个自动批次号
router.get('/batches/next-number', auth, async (req, res) => {
  try {
    res.json({ batch_no: await getNextBatchNo(db) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '无法生成批次号' });
  }
});

// GET /api/production/batches
router.get('/batches', auth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, search } = req.query;
    let query = `SELECT pb.*, p.model as product_model_name FROM production_batches pb
                 LEFT JOIN products p ON pb.product_id = p.id WHERE 1=1`;
    const params = [];
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (pb.batch_no ILIKE $${params.length} OR pb.product_model ILIKE $${params.length})`;
    }
    const countResult = await db.query(query.replace(/SELECT.*FROM/, 'SELECT COUNT(*) FROM'), params);
    query += ` ORDER BY pb.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize));
    const result = await db.query(query, params);
    res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/production/batches/:id
router.get('/batches/:id', auth, async (req, res) => {
  try {
    const batchRes = await db.query('SELECT * FROM production_batches WHERE id=$1', [req.params.id]);
    if (!batchRes.rows[0]) return res.status(404).json({ error: '批次不存在' });
    const recordsRes = await db.query(
      'SELECT pr.*, o.name as operator_name FROM production_records pr LEFT JOIN operators o ON pr.operator_id=o.id WHERE pr.batch_id=$1 ORDER BY pr.seq_no, pr.node_index',
      [req.params.id]
    );
    res.json({ ...batchRes.rows[0], records: recordsRes.rows });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/production/batches - 新建批次
router.post('/batches', auth, async (req, res) => {
  const { batch_no, auto_generate_batch_no, product_id, craft_flow_id, product_model, total_quantity } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // 自动编号在事务中串行计算，避免两位用户同一时间新建时产生相同批次号。
    const shouldGenerateBatchNo = auto_generate_batch_no === true || !String(batch_no || '').trim();
    const finalBatchNo = shouldGenerateBatchNo
      ? await getNextLockedBatchNo(client)
      : String(batch_no).trim();

    // 获取工艺流程节点
    const cfRes = await client.query('SELECT flow_json FROM craft_flows WHERE id=$1', [craft_flow_id]);
    if (!cfRes.rows[0]) throw new Error('工艺流程不存在');
    const flowJson = cfRes.rows[0].flow_json;
    const nodes = (flowJson.nodes || []).filter(n => n.data && n.data.label);

    const batchRes = await client.query(
      `INSERT INTO production_batches (batch_no, product_id, craft_flow_id, product_model, total_quantity, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [finalBatchNo, product_id, craft_flow_id, product_model, total_quantity, req.user.id]
    );
    const batch = batchRes.rows[0];

    // 为每个数量×每个节点创建记录行
    for (let seq = 1; seq <= total_quantity; seq++) {
      for (let ni = 0; ni < nodes.length; ni++) {
        const node = nodes[ni];
        await client.query(
          `INSERT INTO production_records (batch_id, seq_no, node_index, node_name, is_locked)
           VALUES ($1,$2,$3,$4,$5)`,
          [batch.id, seq, ni, node.data.label, ni > 0]
        );
      }
    }

    await client.query('COMMIT');
    res.status(201).json(batch);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: err.message || '服务器错误' });
  } finally {
    client.release();
  }
});

// PATCH /api/production/records/:id - 更新某行记录
router.patch('/records/:id', auth, async (req, res) => {
  const { barcode, start_time, end_time, operator_id, remark } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const recRes = await client.query('SELECT * FROM production_records WHERE id=$1', [req.params.id]);
    const record = recRes.rows[0];
    if (!record) return res.status(404).json({ error: '记录不存在' });
    if (record.is_locked) return res.status(403).json({ error: '上一节点未填写一维码，无法编辑' });

    const updated = await client.query(
      `UPDATE production_records SET barcode=$1, start_time=$2, end_time=$3, operator_id=$4, remark=$5, updated_at=NOW()
       WHERE id=$6 RETURNING *`,
      [barcode, start_time, end_time, operator_id, remark, req.params.id]
    );

    // 如果本行填写了一维码，解锁同一 seq_no 的下一节点
    if (barcode) {
      await client.query(
        `UPDATE production_records SET is_locked=false
         WHERE batch_id=$1 AND seq_no=$2 AND node_index=$3`,
        [record.batch_id, record.seq_no, record.node_index + 1]
      );
    }

    await client.query('COMMIT');
    res.json(updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  } finally {
    client.release();
  }
});

// PUT /api/production/batches/:id - 编辑批次
router.put('/batches/:id', auth, async (req, res) => {
  const { batch_no, product_id, craft_flow_id, product_model, total_quantity } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query('SELECT * FROM production_batches WHERE id=$1', [req.params.id]);
    if (!existingRes.rows[0]) {
      return res.status(404).json({ error: '生产批次不存在' });
    }

    const updatedBatchRes = await client.query(
      `UPDATE production_batches
          SET batch_no=COALESCE($1, batch_no),
              product_id=COALESCE($2, product_id),
              craft_flow_id=COALESCE($3, craft_flow_id),
              product_model=COALESCE($4, product_model),
              total_quantity=COALESCE($5, total_quantity),
              updated_at=NOW()
        WHERE id=$6
        RETURNING *`,
      [
        batch_no ? String(batch_no).trim() : null,
        product_id || null,
        craft_flow_id || null,
        product_model ? String(product_model).trim() : null,
        total_quantity ? parseInt(total_quantity, 10) : null,
        req.params.id
      ]
    );

    const updatedBatch = updatedBatchRes.rows[0];

    const { syncBatchRecordsWithCraftFlow } = require('../services/craftFlowSync');
    await syncBatchRecordsWithCraftFlow(client, updatedBatch.id, updatedBatch.craft_flow_id, updatedBatch.total_quantity);

    await client.query('COMMIT');
    res.json(updatedBatch);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: err.message || '服务器错误' });
  } finally {
    client.release();
  }
});

// GET /api/production/kanban - 看板数据汇总接口
router.get('/kanban', auth, async (req, res) => {
  try {
    const batchesRes = await db.query(
      `SELECT pb.id, pb.batch_no, pb.product_model, pb.total_quantity, pb.status, pb.created_at,
              p.model AS product_model_name, p.project_number,
              cf.name AS craft_flow_name, cf.flow_json
         FROM production_batches pb
         LEFT JOIN products p ON p.id = pb.product_id
         LEFT JOIN craft_flows cf ON cf.id = pb.craft_flow_id
        ORDER BY pb.created_at DESC
        LIMIT 200`
    );

    const taskDetailsTable = [];
    const progressTrackingTable = [];

    for (let i = 0; i < batchesRes.rows.length; i++) {
      const batch = batchesRes.rows[i];
      const flowJson = batch.flow_json || {};
      const rawNodes = Array.isArray(flowJson.nodes) ? flowJson.nodes : [];

      const nodes = rawNodes
        .map((n, idx) => ({
          key: n.id || `node-${idx}`,
          name: n.data?.label || `工序${idx + 1}`,
          index: idx
        }))
        .filter(n => n.name.trim());

      if (!nodes.length) continue;

      const firstNodeKey = nodes[0].key;
      const totalQuantity = parseInt(batch.total_quantity || 0, 10);

      const recordsRes = await db.query(
        `SELECT node_key, barcode, scanned_at
           FROM scan_records
          WHERE batch_id = $1 AND inspection_item_key = '' AND barcode != ''`,
        [batch.id]
      );

      const defectRes = await db.query(
        `SELECT DISTINCT barcode
           FROM quality_check_results
          WHERE batch_id = $1 AND status = 'unqualified'`,
        [batch.id]
      );

      const defectiveBarcodesSet = new Set(defectRes.rows.map(r => r.barcode.toUpperCase()));

      const boundBarcodesMap = new Map();
      for (const r of recordsRes.rows) {
        const bc = r.barcode.toUpperCase();
        if (r.node_key === firstNodeKey) {
          if (!boundBarcodesMap.has(bc)) {
            boundBarcodesMap.set(bc, new Set());
          }
        }
      }

      for (const r of recordsRes.rows) {
        const bc = r.barcode.toUpperCase();
        if (boundBarcodesMap.has(bc)) {
          boundBarcodesMap.get(bc).add(r.node_key);
        }
      }

      const boundCount = boundBarcodesMap.size;
      let completedCount = 0;
      let defectiveCount = 0;

      for (const [bc, completedKeys] of boundBarcodesMap.entries()) {
        const isDefective = defectiveBarcodesSet.has(bc);
        if (isDefective) defectiveCount++;

        const isCompleted = nodes.every(n => completedKeys.has(n.key));
        if (isCompleted) completedCount++;

        let maxCompletedIndex = -1;
        for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
          if (completedKeys.has(nodes[nIdx].key)) {
            maxCompletedIndex = nIdx;
          }
        }

        const currentNode = maxCompletedIndex >= 0 ? nodes[maxCompletedIndex].name : '未投产';
        const nextNode = maxCompletedIndex + 1 < nodes.length ? nodes[maxCompletedIndex + 1].name : '已完工';
        const progressPercent = Math.round((completedKeys.size / nodes.length) * 1000) / 10;

        let statusText = '未开始';
        if (isDefective) statusText = '不合格';
        else if (isCompleted) statusText = '已完工';
        else if (boundCount > 0) statusText = '生产中';

        progressTrackingTable.push({
          id: `${batch.id}_${bc}`,
          seq: String(progressTrackingTable.length + 1).padStart(2, '0'),
          barcode: bc,
          product_model: batch.product_model_name || batch.product_model || '-',
          project_number: batch.project_number || batch.batch_no || '-',
          current_node: currentNode,
          next_node: nextNode,
          progress_percent: progressPercent,
          task_type: '单板任务',
          product_status: statusText
        });
      }

      const unstarted = Math.max(0, totalQuantity - boundCount);
      const inProgress = Math.max(0, boundCount - completedCount);

      taskDetailsTable.push({
        id: batch.id,
        seq: String(taskDetailsTable.length + 1).padStart(2, '0'),
        project_name: batch.project_number || batch.batch_no || '-',
        product_model: batch.product_model_name || batch.product_model || '-',
        total_quantity: totalQuantity,
        unstarted,
        in_progress: inProgress,
        completed: completedCount,
        defective: defectiveCount,
        task_type: '单板任务'
      });
    }

    res.json({
      taskDetailsTable,
      progressTrackingTable
    });
  } catch (err) {
    console.error('看板数据加载失败:', err);
    res.status(500).json({ error: '看板数据加载失败' });
  }
});

module.exports = router;
