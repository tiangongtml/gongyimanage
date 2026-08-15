const express = require('express');
const { v4: uuidv4, validate: isUuid } = require('uuid');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { ensureQualitySchema } = require('../services/qualitySchema');
const { ensureScanningSchema } = require('../services/scanningSchema');
const {
  listAllOverviewRows,
  listOverviewFilterOptions,
  listOverviewPage
} = require('../services/qualityOverviewService');
const { renderQualityOverviewWorkbook } = require('../services/qualityOverviewExport');

const router = express.Router();

router.use(async (req, res, next) => {
  try {
    await Promise.all([ensureQualitySchema(), ensureScanningSchema()]);
    next();
  } catch (err) {
    console.error('质量检验数据表初始化失败:', err);
    res.status(500).json({ error: '质量检验数据表初始化失败' });
  }
});

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  throw error;
}

function normalizeInspectionItems(items) {
  if (!Array.isArray(items) || items.length === 0) badRequest('请至少添加一个检验项目');

  return items.map((item, itemIndex) => {
    const itemName = typeof item?.item_name === 'string' ? item.item_name.trim() : '';
    if (!itemName) badRequest(`请填写第 ${itemIndex + 1} 个检验项目`);
    if (itemName.length > 200) badRequest(`第 ${itemIndex + 1} 个检验项目不能超过 200 个字符`);

    // result 仅用于兼容旧版客户端；新版统一使用 contents 数组。
    const rawContents = Array.isArray(item?.contents)
      ? item.contents
      : (typeof item?.result === 'string' && item.result.trim()
          ? [{ content: item.result }]
          : []);
    if (rawContents.length === 0) badRequest(`请为“${itemName}”至少添加一条检验内容`);

    const contents = rawContents.map((contentRow, contentIndex) => {
      const content = typeof contentRow?.content === 'string' ? contentRow.content.trim() : '';
      if (!content) badRequest(`请填写“${itemName}”的第 ${contentIndex + 1} 条检验内容`);
      if (content.length > 5000) badRequest(`“${itemName}”的单条检验内容不能超过 5000 个字符`);
      return {
        content_id: isUuid(contentRow?.content_id || '') ? contentRow.content_id : null,
        content
      };
    });

    return {
      item_id: isUuid(item?.item_id || '') ? item.item_id : null,
      item_name: itemName,
      contents
    };
  });
}

async function attachInspectionItems(rows, client = db) {
  if (!rows.length) return rows;
  const ids = rows.map(row => row.id);
  const result = await client.query(
    `SELECT item_row.inspection_id,
            item_row.id AS item_id,
            item_row.item_name,
            item_row.scan_key,
            item_row.sort_order,
            COALESCE(
              jsonb_agg(
                jsonb_build_object(
                  'content_id', content_row.id,
                  'content', content_row.content
                ) ORDER BY content_row.sort_order, content_row.created_at
              ) FILTER (WHERE content_row.id IS NOT NULL),
              '[]'::jsonb
            ) AS contents
       FROM quality_inspection_items item_row
       LEFT JOIN quality_inspection_contents content_row ON content_row.item_id = item_row.id
      WHERE item_row.inspection_id = ANY($1::uuid[])
      GROUP BY item_row.id
      ORDER BY item_row.inspection_id, item_row.sort_order, item_row.created_at`,
    [ids]
  );
  const grouped = new Map();
  for (const item of result.rows) {
    if (!grouped.has(item.inspection_id)) grouped.set(item.inspection_id, []);
    grouped.get(item.inspection_id).push({
      item_id: item.item_id,
      item_name: item.item_name,
      scan_key: item.scan_key,
      contents: item.contents
    });
  }
  return rows.map(row => ({ ...row, inspection_items: grouped.get(row.id) || [] }));
}

async function replaceInspectionItems(client, inspectionId, items) {
  const existingResult = await client.query(
    `SELECT item_row.id AS item_id, item_row.scan_key, content_row.id AS content_id
       FROM quality_inspection_items item_row
       LEFT JOIN quality_inspection_contents content_row ON content_row.item_id = item_row.id
      WHERE item_row.inspection_id=$1`,
    [inspectionId]
  );
  const existingItems = new Map();
  const existingContentIds = new Set();
  for (const row of existingResult.rows) {
    existingItems.set(row.item_id, row.scan_key);
    if (row.content_id) existingContentIds.add(row.content_id);
  }

  await client.query('DELETE FROM quality_inspection_items WHERE inspection_id=$1', [inspectionId]);

  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex];
    const itemId = item.item_id && existingItems.has(item.item_id) ? item.item_id : uuidv4();
    const scanKey = existingItems.get(itemId) || itemId;
    await client.query(
      `INSERT INTO quality_inspection_items (id, inspection_id, item_name, scan_key, sort_order)
       VALUES ($1,$2,$3,$4,$5)`,
      [itemId, inspectionId, item.item_name, scanKey, itemIndex]
    );

    for (let contentIndex = 0; contentIndex < item.contents.length; contentIndex += 1) {
      const contentRow = item.contents[contentIndex];
      const contentId = contentRow.content_id && existingContentIds.has(contentRow.content_id)
        ? contentRow.content_id
        : uuidv4();
      await client.query(
        `INSERT INTO quality_inspection_contents (id, item_id, content, sort_order)
         VALUES ($1,$2,$3,$4)`,
        [contentId, itemId, contentRow.content, contentIndex]
      );
    }
  }
}

function cleanOptionalText(value) {
  return typeof value === 'string' ? value.trim() || null : null;
}

// GET /api/quality
router.get('/', auth, async (req, res, next) => {
  try {
    const { page = 1, pageSize = 20, search = '', process = '' } = req.query;
    const keyword = String(search || process).trim();
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safePageSize = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20));
    let query = 'SELECT * FROM quality_inspections WHERE 1=1';
    const params = [];
    if (keyword) {
      params.push(`%${keyword}%`);
      query += ` AND inspection_process ILIKE $${params.length}`;
    }
    const countResult = await db.query(query.replace('SELECT *', 'SELECT COUNT(*)'), params);
    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(safePageSize, (safePage - 1) * safePageSize);
    const result = await db.query(query, params);
    const rows = await attachInspectionItems(result.rows);
    res.json({ data: rows, total: parseInt(countResult.rows[0].count, 10) });
  } catch (err) {
    next(err);
  }
});

// GET /api/quality/overview - 按“一维码 × 质量检验节点”汇总扫码质检进度
router.get('/overview', auth, async (req, res, next) => {
  try {
    const [overview, filterOptions] = await Promise.all([
      listOverviewPage(db, req.query),
      listOverviewFilterOptions(db)
    ]);
    res.json({
      data: overview.rows,
      total: overview.total,
      filter_options: filterOptions
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/quality/overview/export - 按当前筛选条件导出全部质检概览记录
router.get('/overview/export', auth, async (req, res, next) => {
  try {
    const rows = await listAllOverviewRows(db, req.query);
    const report = renderQualityOverviewWorkbook(rows, req.query);
    res.set({
      'Cache-Control': 'no-store',
      'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(report.filename)}`
    });
    res.send(report.buffer);
  } catch (err) {
    next(err);
  }
});

// GET /api/quality/:id
router.get('/:id', auth, async (req, res, next) => {
  try {
    const result = await db.query('SELECT * FROM quality_inspections WHERE id=$1', [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: '记录不存在' });
    const [row] = await attachInspectionItems(result.rows);
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/quality
router.post('/', auth, async (req, res, next) => {
  const client = await db.connect();
  try {
    const { inspection_process, product_spec, product_no, barcode, inspection_items } = req.body;
    const normalizedProcess = typeof inspection_process === 'string' ? inspection_process.trim() : '';
    if (!normalizedProcess) badRequest('请填写检验工序');
    if (normalizedProcess.length > 100) badRequest('检验工序不能超过 100 个字符');
    const normalizedItems = normalizeInspectionItems(inspection_items);

    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO quality_inspections (inspection_process, product_spec, product_no, barcode, inspection_items, created_by)
       VALUES ($1,$2,$3,$4,'[]'::jsonb,$5) RETURNING *`,
      [
        normalizedProcess,
        cleanOptionalText(product_spec),
        cleanOptionalText(product_no),
        cleanOptionalText(barcode),
        req.user.id
      ]
    );
    await replaceInspectionItems(client, result.rows[0].id, normalizedItems);
    const [row] = await attachInspectionItems(result.rows, client);
    await client.query('COMMIT');
    res.status(201).json(row);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    client.release();
  }
});

// PUT /api/quality/:id
router.put('/:id', auth, async (req, res, next) => {
  const client = await db.connect();
  try {
    const { inspection_process, product_spec, product_no, barcode, inspection_items } = req.body;
    const normalizedProcess = typeof inspection_process === 'string' ? inspection_process.trim() : '';
    if (!normalizedProcess) badRequest('请填写检验工序');
    if (normalizedProcess.length > 100) badRequest('检验工序不能超过 100 个字符');
    const normalizedItems = normalizeInspectionItems(inspection_items);

    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE quality_inspections
          SET inspection_process=$1, product_spec=$2, product_no=$3, barcode=$4,
              inspection_items='[]'::jsonb, updated_at=NOW()
        WHERE id=$5 RETURNING *`,
      [
        normalizedProcess,
        cleanOptionalText(product_spec),
        cleanOptionalText(product_no),
        cleanOptionalText(barcode),
        req.params.id
      ]
    );
    if (!result.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: '记录不存在' });
    }
    await replaceInspectionItems(client, req.params.id, normalizedItems);
    const [row] = await attachInspectionItems(result.rows, client);
    await client.query('COMMIT');
    res.json(row);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/quality/:id
router.delete('/:id', auth, async (req, res, next) => {
  try {
    await db.query('DELETE FROM quality_inspections WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
