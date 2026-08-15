const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

// GET /api/equipment
router.get('/', auth, async (req, res) => {
  const { page = 1, pageSize = 20, search } = req.query;
  let query = 'SELECT * FROM equipment WHERE 1=1';
  const params = [];
  if (search) {
    params.push(`%${search}%`);
    query += ` AND (equipment_name ILIKE $${params.length} OR equipment_no ILIKE $${params.length})`;
  }
  const countResult = await db.query(query.replace('SELECT *', 'SELECT COUNT(*)'), params);
  query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize));
  const result = await db.query(query, params);
  res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
});

router.get('/:id', auth, async (req, res) => {
  const result = await db.query('SELECT * FROM equipment WHERE id=$1', [req.params.id]);
  if (!result.rows[0]) return res.status(404).json({ error: '设备不存在' });
  res.json(result.rows[0]);
});

router.post('/', auth, async (req, res) => {
  const { equipment_no, equipment_name, equipment_type, location, status, custom_fields } = req.body;
  const result = await db.query(
    `INSERT INTO equipment (equipment_no, equipment_name, equipment_type, location, status, custom_fields)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [equipment_no, equipment_name, equipment_type, location, status || 'normal', JSON.stringify(custom_fields || [])]
  );
  res.status(201).json(result.rows[0]);
});

router.put('/:id', auth, async (req, res) => {
  const { equipment_no, equipment_name, equipment_type, location, status, custom_fields } = req.body;
  const result = await db.query(
    `UPDATE equipment SET equipment_no=$1, equipment_name=$2, equipment_type=$3, location=$4, status=$5, custom_fields=$6, updated_at=NOW()
     WHERE id=$7 RETURNING *`,
    [equipment_no, equipment_name, equipment_type, location, status, JSON.stringify(custom_fields || []), req.params.id]
  );
  res.json(result.rows[0]);
});

router.delete('/:id', auth, async (req, res) => {
  await db.query('DELETE FROM equipment WHERE id=$1', [req.params.id]);
  res.json({ success: true });
});

// ---- 维修保养记录 ----
router.get('/:id/maintenance', auth, async (req, res) => {
  const result = await db.query(
    'SELECT * FROM equipment_maintenance WHERE equipment_id=$1 ORDER BY created_at DESC',
    [req.params.id]
  );
  res.json(result.rows);
});

router.post('/:id/maintenance', auth, async (req, res) => {
  const { maintenance_type, description, cost, operator, start_time, end_time, next_maintenance_date, remark } = req.body;
  const result = await db.query(
    `INSERT INTO equipment_maintenance (equipment_id, maintenance_type, description, cost, operator, start_time, end_time, next_maintenance_date, remark)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.params.id, maintenance_type || 'maintenance', description, cost, operator, start_time, end_time, next_maintenance_date, remark]
  );
  res.status(201).json(result.rows[0]);
});

router.put('/maintenance/:mid', auth, async (req, res) => {
  const { maintenance_type, description, cost, operator, start_time, end_time, next_maintenance_date, remark } = req.body;
  const result = await db.query(
    `UPDATE equipment_maintenance SET maintenance_type=$1, description=$2, cost=$3, operator=$4,
     start_time=$5, end_time=$6, next_maintenance_date=$7, remark=$8 WHERE id=$9 RETURNING *`,
    [maintenance_type, description, cost, operator, start_time, end_time, next_maintenance_date, remark, req.params.mid]
  );
  res.json(result.rows[0]);
});

router.delete('/maintenance/:mid', auth, async (req, res) => {
  await db.query('DELETE FROM equipment_maintenance WHERE id=$1', [req.params.mid]);
  res.json({ success: true });
});

module.exports = router;
