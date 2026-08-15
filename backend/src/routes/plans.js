const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

// 计算节点持续天数
function numberOrDefault(value, defaultValue) {
  const num = Number(value);
  return Number.isFinite(num) ? num : defaultValue;
}

function calcDays(rule, quantity) {
  if (!rule) return 3;
  switch (rule.type) {
    case 'fixed':
      return numberOrDefault(rule.days, 3);
    case 'tiered': {
      const baseQty = numberOrDefault(rule.base_qty, 10);
      const baseDays = numberOrDefault(rule.base_days, 3);
      const extraPerQty = numberOrDefault(rule.extra_per_qty, 1);
      const qty = numberOrDefault(quantity, 1);
      if (qty <= baseQty) return baseDays;
      return baseDays + (qty - baseQty) * extraPerQty;
    }
    case 'custom':
      return numberOrDefault(rule.days, 3); // 预留：后续实现公式解析
    default:
      return 3;
  }
}

function getNodeQuantity(node, planQuantity) {
  const rule = node.duration_rule || {};
  const qty = numberOrDefault(planQuantity, 1);

  if (rule.quantity_mode === 'custom') {
    return numberOrDefault(node.quantity, qty);
  }

  if (rule.quantity_mode === 'multiplier') {
    const multiplier = numberOrDefault(rule.quantity_multiplier, 1);
    return qty * multiplier;
  }

  return qty;
}

function addDays(dateStr, days) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

// GET /api/plans
router.get('/', auth, async (req, res) => {
  try {
    const { page = 1, pageSize = 20, status } = req.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) {
      params.push(status);
      where += ` AND pp.status = $${params.length}`;
    }

    const fromClause = `
      FROM production_plans pp
      LEFT JOIN products p ON pp.product_id = p.id
      LEFT JOIN (
        SELECT plan_id, COUNT(*)::int AS node_count
        FROM production_plan_nodes
        GROUP BY plan_id
      ) pns ON pns.plan_id = pp.id
      LEFT JOIN production_plan_nodes current_node
        ON current_node.plan_id = pp.id
       AND current_node.sort_order = pp.current_node_index
      ${where}`;

    const countResult = await db.query(`SELECT COUNT(*) ${fromClause}`, params);
    const result = await db.query(
      `SELECT pp.*, p.model as product_model, p.project_number, p.project_code,
              COALESCE(pns.node_count, 0) AS node_count,
              current_node.node_name AS current_node_name
       ${fromClause}
       ORDER BY pp.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize)]
    );

    res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/plans/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const planRes = await db.query(
      `SELECT pp.*, p.model as product_model, p.project_number, p.project_code
       FROM production_plans pp LEFT JOIN products p ON pp.product_id = p.id WHERE pp.id=$1`,
      [req.params.id]
    );
    if (!planRes.rows[0]) return res.status(404).json({ error: '计划不存在' });
    const nodesRes = await db.query(
      'SELECT * FROM production_plan_nodes WHERE plan_id=$1 ORDER BY sort_order ASC',
      [req.params.id]
    );
    res.json({ ...planRes.rows[0], plan_nodes: nodesRes.rows });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// POST /api/plans - 新建计划
router.post('/', auth, async (req, res) => {
  const { plan_name, product_id, process_flow_id, quantity, start_date } = req.body;
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // 获取流程节点
    const nodesRes = await client.query(
      'SELECT * FROM process_flow_nodes WHERE flow_id=$1 ORDER BY sort_order ASC',
      [process_flow_id]
    );
    const nodes = nodesRes.rows;

    // 推算各节点时间
    let currentDate = start_date;
    let estimatedEnd = start_date;
    const planNodes = [];

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const nodeQuantity = getNodeQuantity(node, quantity);
      const days = calcDays(node.duration_rule, nodeQuantity);
      const nodeStart = currentDate;
      const nodeEnd = addDays(currentDate, days);
      planNodes.push({
        node_id: node.id,
        node_name: node.name,
        sort_order: i,
        planned_start_date: nodeStart,
        planned_end_date: nodeEnd,
        status: i === 0 ? 'in_progress' : 'pending'
      });
      currentDate = nodeEnd;
      estimatedEnd = nodeEnd;
    }

    const planRes = await client.query(
      `INSERT INTO production_plans (plan_name, product_id, process_flow_id, quantity, start_date, estimated_end_date, status, current_node_index, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'in_progress',0,$7) RETURNING *`,
      [plan_name, product_id, process_flow_id, quantity, start_date, estimatedEnd, req.user.id]
    );
    const plan = planRes.rows[0];

    for (const pn of planNodes) {
      await client.query(
        `INSERT INTO production_plan_nodes (plan_id, node_id, node_name, sort_order, planned_start_date, planned_end_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [plan.id, pn.node_id, pn.node_name, pn.sort_order, pn.planned_start_date, pn.planned_end_date, pn.status]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ ...plan, plan_nodes: planNodes });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  } finally {
    client.release();
  }
});

// PATCH /api/plans/:id/advance-node - 推进当前节点
router.patch('/:id/advance-node', auth, async (req, res) => {
  try {
    const planRes = await db.query('SELECT * FROM production_plans WHERE id=$1', [req.params.id]);
    const plan = planRes.rows[0];
    if (!plan) return res.status(404).json({ error: '计划不存在' });

    const newIndex = plan.current_node_index + 1;
    const nodesRes = await db.query('SELECT COUNT(*) FROM production_plan_nodes WHERE plan_id=$1', [req.params.id]);
    const total = parseInt(nodesRes.rows[0].count);

    if (total === 0) {
      return res.status(400).json({ error: '计划没有可推进的节点' });
    }

    if (newIndex >= total) {
      await db.query("UPDATE production_plan_nodes SET status='completed' WHERE plan_id=$1 AND sort_order=$2", [plan.id, plan.current_node_index]);
      await db.query("UPDATE production_plans SET status='completed', current_node_index=$1, updated_at=NOW() WHERE id=$2", [total - 1, plan.id]);
    } else {
      await db.query('UPDATE production_plans SET current_node_index=$1, updated_at=NOW() WHERE id=$2', [newIndex, plan.id]);
      await db.query("UPDATE production_plan_nodes SET status='completed' WHERE plan_id=$1 AND sort_order=$2", [plan.id, plan.current_node_index]);
      await db.query("UPDATE production_plan_nodes SET status='in_progress' WHERE plan_id=$1 AND sort_order=$2", [plan.id, newIndex]);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// DELETE /api/plans/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    await db.query('DELETE FROM production_plans WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
