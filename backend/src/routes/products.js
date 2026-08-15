const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { syncLinkedCraftFlow } = require('../services/craftFlowSync');

const router = express.Router();

function numberOrDefault(value, defaultValue) {
  const num = Number(value);
  return Number.isFinite(num) ? num : defaultValue;
}

function normalizeQuantity(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function normalizeDurationRule(rule) {
  const source = rule && typeof rule === 'object' && !Array.isArray(rule) ? rule : {};
  const type = ['fixed', 'tiered', 'custom'].includes(source.type) ? source.type : 'fixed';

  if (type === 'tiered') {
    const quantityMode = ['plan', 'custom', 'multiplier'].includes(source.quantity_mode)
      ? source.quantity_mode
      : 'plan';
    const normalized = {
      ...source,
      type,
      base_qty: numberOrDefault(source.base_qty, 10),
      base_days: numberOrDefault(source.base_days, 3),
      extra_per_qty: numberOrDefault(source.extra_per_qty, 1),
      quantity_mode: quantityMode,
    };
    if (quantityMode === 'multiplier') {
      normalized.quantity_multiplier = numberOrDefault(source.quantity_multiplier, 1);
    }
    return normalized;
  }

  if (type === 'custom') {
    return { ...source, type };
  }

  return {
    ...source,
    type: 'fixed',
    days: numberOrDefault(source.days, 3),
  };
}

function normalizeProcessNode(node, index) {
  const durationRule = normalizeDurationRule(node?.duration_rule);
  const name = String(node?.name || '').trim();
  if (!name) {
    const err = new Error(`第 ${index + 1} 个节点名称不能为空`);
    err.statusCode = 400;
    throw err;
  }

  return {
    name,
    start_date: node?.start_date || null,
    quantity: durationRule.type === 'tiered' && durationRule.quantity_mode === 'custom'
      ? (normalizeQuantity(node?.quantity) || 1)
      : null,
    duration_rule: durationRule,
  };
}

async function insertProcessNode(client, flowId, node, index) {
  const normalized = normalizeProcessNode(node, index);
  const result = await client.query(
    `INSERT INTO process_flow_nodes (flow_id, sort_order, name, is_start, start_date, quantity, duration_rule)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [
      flowId,
      index,
      normalized.name,
      index === 0,
      normalized.start_date,
      normalized.quantity,
      JSON.stringify(normalized.duration_rule),
    ]
  );
  return result.rows[0];
}

async function updateProcessNode(client, flowId, node, index) {
  const normalized = normalizeProcessNode(node, index);
  const result = await client.query(
    `UPDATE process_flow_nodes
     SET sort_order=$1, name=$2, is_start=$3, start_date=$4, quantity=$5, duration_rule=$6, updated_at=NOW()
     WHERE id=$7 AND flow_id=$8
     RETURNING *`,
    [
      index,
      normalized.name,
      index === 0,
      normalized.start_date,
      normalized.quantity,
      JSON.stringify(normalized.duration_rule),
      node.id,
      flowId,
    ]
  );
  return result.rows[0];
}

// GET /api/products - 列表
router.get('/', auth, async (req, res) => {
  try {
    const { search, page = 1, pageSize = 20 } = req.query;
    let query = 'SELECT * FROM products';
    const params = [];
    if (search) {
      query += ` WHERE project_number ILIKE $1 OR project_code ILIKE $1 OR model ILIKE $1`;
      params.push(`%${search}%`);
    }
    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize));

    const result = await db.query(query, params);

    let countQuery = 'SELECT COUNT(*) FROM products';
    const countParams = [];
    if (search) {
      countQuery += ` WHERE project_number ILIKE $1 OR project_code ILIKE $1 OR model ILIKE $1`;
      countParams.push(`%${search}%`);
    }
    const countResult = await db.query(countQuery, countParams);

    res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/products/craft-flow-library - 所有产品已保存的工艺流程，供复制使用
// 必须放在 /:id 之前，避免被动态产品路由匹配。
router.get('/craft-flow-library', auth, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT cf.id, cf.product_id, cf.name, cf.flow_json, cf.updated_at,
              p.model AS product_model, p.project_number, p.project_code
         FROM craft_flows cf
         LEFT JOIN products p ON p.id=cf.product_id
        WHERE jsonb_array_length(COALESCE(cf.flow_json->'nodes', '[]'::jsonb)) > 0
        ORDER BY cf.updated_at DESC, cf.created_at DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '工艺流程库加载失败' });
  }
});

// GET /api/products/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: '产品不存在' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/products - 新建
router.post('/', auth, async (req, res) => {
  const { project_number, project_code, model, custom_fields } = req.body;
  try {
    const result = await db.query(
      `INSERT INTO products (project_number, project_code, model, custom_fields, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [project_number, project_code, model, JSON.stringify(custom_fields || []), req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// PUT /api/products/:id - 更新
router.put('/:id', auth, async (req, res) => {
  const { project_number, project_code, model, custom_fields } = req.body;
  try {
    const result = await db.query(
      `UPDATE products SET project_number=$1, project_code=$2, model=$3, custom_fields=$4, updated_at=NOW()
       WHERE id=$5 RETURNING *`,
      [project_number, project_code, model, JSON.stringify(custom_fields || []), req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '产品不存在' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// DELETE /api/products/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    await db.query('DELETE FROM products WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ---- 业务流程 ----

// GET /api/products/:id/process-flows
router.get('/:id/process-flows', auth, async (req, res) => {
  try {
    const flows = await db.query(
      'SELECT * FROM process_flows WHERE product_id=$1 ORDER BY created_at ASC',
      [req.params.id]
    );
    const result = [];
    for (const flow of flows.rows) {
      const nodes = await db.query(
        'SELECT * FROM process_flow_nodes WHERE flow_id=$1 ORDER BY sort_order ASC',
        [flow.id]
      );
      result.push({ ...flow, nodes: nodes.rows });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/products/:id/process-flows
router.post('/:id/process-flows', auth, async (req, res) => {
  const { name, nodes } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const flowRes = await client.query(
      'INSERT INTO process_flows (product_id, name) VALUES ($1, $2) RETURNING *',
      [req.params.id, name || '默认业务流程']
    );
    const flow = flowRes.rows[0];
    const savedNodes = [];
    const inputNodes = Array.isArray(nodes) ? nodes : [];
    for (let i = 0; i < inputNodes.length; i++) {
      savedNodes.push(await insertProcessNode(client, flow.id, inputNodes[i], i));
    }
    await client.query('COMMIT');
    res.status(201).json({ ...flow, nodes: savedNodes });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(err.statusCode || 500).json({ error: err.statusCode ? err.message : '服务器错误' });
  } finally {
    client.release();
  }
});

// PUT /api/products/:productId/process-flows/:flowId
router.put('/:productId/process-flows/:flowId', auth, async (req, res) => {
  const { name, nodes } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const flowRes = await client.query(
      'UPDATE process_flows SET name=$1, updated_at=NOW() WHERE id=$2 AND product_id=$3 RETURNING *',
      [name, req.params.flowId, req.params.productId]
    );
    if (!flowRes.rows[0]) {
      const err = new Error('业务流程不存在');
      err.statusCode = 404;
      throw err;
    }

    const existingRes = await client.query(
      'SELECT id FROM process_flow_nodes WHERE flow_id=$1',
      [req.params.flowId]
    );
    const existingIds = new Set(existingRes.rows.map(row => row.id));
    const keptIds = new Set();
    const savedNodes = [];
    const inputNodes = Array.isArray(nodes) ? nodes : [];

    for (let i = 0; i < inputNodes.length; i++) {
      const node = inputNodes[i];
      if (node.id && existingIds.has(node.id)) {
        const updated = await updateProcessNode(client, req.params.flowId, node, i);
        if (updated) {
          keptIds.add(updated.id);
          savedNodes.push(updated);
          continue;
        }
      }
      const inserted = await insertProcessNode(client, req.params.flowId, node, i);
      keptIds.add(inserted.id);
      savedNodes.push(inserted);
    }

    const removedIds = [...existingIds].filter(id => !keptIds.has(id));
    if (removedIds.length > 0) {
      await client.query(
        'UPDATE production_plan_nodes SET node_id=NULL WHERE node_id = ANY($1::uuid[])',
        [removedIds]
      );
      await client.query(
        'DELETE FROM process_flow_nodes WHERE flow_id=$1 AND id = ANY($2::uuid[])',
        [req.params.flowId, removedIds]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, nodes: savedNodes });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(err.statusCode || 500).json({ error: err.statusCode ? err.message : '服务器错误' });
  } finally {
    client.release();
  }
});

// DELETE /api/products/:productId/process-flows/:flowId
router.delete('/:productId/process-flows/:flowId', auth, async (req, res) => {
  try {
    await db.query('DELETE FROM process_flows WHERE id=$1', [req.params.flowId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ---- 工艺流程图 ----

// POST /api/products/:id/craft-flows/copy - 将任意已保存流程复制到当前产品
router.post('/:id/craft-flows/copy', auth, async (req, res) => {
  const sourceFlowId = String(req.body.source_flow_id || '').trim();
  const name = String(req.body.name || '').trim();
  if (!sourceFlowId) return res.status(400).json({ error: '请选择要复制的工艺流程' });
  if (!name) return res.status(400).json({ error: '请填写新流程名称' });

  try {
    const productResult = await db.query('SELECT id FROM products WHERE id=$1', [req.params.id]);
    if (!productResult.rows[0]) return res.status(404).json({ error: '目标产品不存在' });

    const result = await db.query(
      `INSERT INTO craft_flows (product_id, name, flow_json)
       SELECT $1, $2, flow_json FROM craft_flows WHERE id=$3
       RETURNING *`,
      [req.params.id, name, sourceFlowId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '来源工艺流程不存在' });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '复制工艺流程失败' });
  }
});

// GET /api/products/:id/craft-flows
router.get('/:id/craft-flows', auth, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM craft_flows WHERE product_id=$1 ORDER BY created_at ASC',
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/products/:id/craft-flows
router.post('/:id/craft-flows', auth, async (req, res) => {
  const { name, flow_json } = req.body;
  try {
    const result = await db.query(
      'INSERT INTO craft_flows (product_id, name, flow_json) VALUES ($1,$2,$3) RETURNING *',
      [req.params.id, name || '默认工艺流程', JSON.stringify(flow_json || { nodes: [], edges: [] })]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// PUT /api/products/:productId/craft-flows/:flowId
router.put('/:productId/craft-flows/:flowId', auth, async (req, res) => {
  const { name, flow_json } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE craft_flows
          SET name=$1, flow_json=$2, updated_at=NOW()
        WHERE id=$3 AND product_id=$4
        RETURNING *`,
      [name, JSON.stringify(flow_json || { nodes: [], edges: [] }), req.params.flowId, req.params.productId]
    );
    if (!result.rows[0]) {
      const error = new Error('工艺流程不存在');
      error.statusCode = 404;
      throw error;
    }
    const sync = await syncLinkedCraftFlow(
      client,
      req.params.flowId,
      result.rows[0].flow_json
    );
    await client.query('COMMIT');
    res.json({ ...result.rows[0], sync });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : '工艺流程保存失败'
    });
  } finally {
    client.release();
  }
});

// DELETE /api/products/:productId/craft-flows/:flowId
router.delete('/:productId/craft-flows/:flowId', auth, async (req, res) => {
  try {
    await db.query('DELETE FROM craft_flows WHERE id=$1', [req.params.flowId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
