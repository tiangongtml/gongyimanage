const express = require('express');
const db = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

// GET /api/repairs
router.get('/', auth, async (req, res) => {
  const { page = 1, pageSize = 20, product_no } = req.query;
  let query = 'SELECT * FROM repairs WHERE 1=1';
  const params = [];
  if (product_no) {
    params.push(`%${product_no}%`);
    query += ` AND (product_no ILIKE $${params.length} OR product_model ILIKE $${params.length})`;
  }
  const countResult = await db.query(query.replace('SELECT *', 'SELECT COUNT(*)'), params);
  query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize));
  const result = await db.query(query, params);
  res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
});

router.get('/:id', auth, async (req, res) => {
  const result = await db.query('SELECT * FROM repairs WHERE id=$1', [req.params.id]);
  if (!result.rows[0]) return res.status(404).json({ error: '返修记录不存在' });
  res.json(result.rows[0]);
});

router.post('/', auth, async (req, res) => {
  const { product_no, product_model, barcode, repair_reason, repair_content, operator, repair_date, status, remark } = req.body;
  const result = await db.query(
    `INSERT INTO repairs (product_no, product_model, barcode, repair_reason, repair_content, operator, repair_date, status, remark, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [product_no, product_model, barcode, repair_reason, repair_content, operator, repair_date, status || 'pending', remark, req.user.id]
  );
  res.status(201).json(result.rows[0]);
});

router.put('/:id', auth, async (req, res) => {
  const { product_no, product_model, barcode, repair_reason, repair_content, operator, repair_date, status, remark } = req.body;
  const result = await db.query(
    `UPDATE repairs SET product_no=$1, product_model=$2, barcode=$3, repair_reason=$4, repair_content=$5,
     operator=$6, repair_date=$7, status=$8, remark=$9, updated_at=NOW() WHERE id=$10 RETURNING *`,
    [product_no, product_model, barcode, repair_reason, repair_content, operator, repair_date, status, remark, req.params.id]
  );
  res.json(result.rows[0]);
});

router.delete('/:id', auth, async (req, res) => {
  await db.query('DELETE FROM repairs WHERE id=$1', [req.params.id]);
  res.json({ success: true });
});

module.exports = router;
