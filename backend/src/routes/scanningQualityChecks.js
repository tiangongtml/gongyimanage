const express = require('express');
const { validate: isUuid } = require('uuid');
const db = require('../db');
const { saveQualityInspectionWorkbook } = require('../services/qualityInspectionExport');

const router = express.Router();

const VALID_STATUSES = ['uninspected', 'qualified', 'unqualified', 'concession'];

function optionalText(value, maxLength, label) {
  const text = String(value ?? '').trim();
  if (text.length > maxLength) {
    const error = new Error(`${label}不能超过 ${maxLength} 个字符`);
    error.status = 400;
    throw error;
  }
  return text || null;
}

function requiredText(value, maxLength, label) {
  const text = optionalText(value, maxLength, label);
  if (!text) {
    const error = new Error(`请填写${label}`);
    error.status = 400;
    throw error;
  }
  return text;
}

function reportLocator(source) {
  const batchId = String(source.batch_id || '').trim();
  const nodeKey = String(source.node_key || '').trim();
  const barcode = String(source.barcode || '').trim();
  if (!batchId || !nodeKey || !barcode) {
    const error = new Error('缺少质检记录定位信息');
    error.status = 400;
    throw error;
  }
  return { batchId, nodeKey, barcode };
}

async function createAndSaveReport(locator, completionTime) {
  const params = [locator.batchId, locator.nodeKey, locator.barcode];
  const [headerResult, checksResult] = await Promise.all([
    db.query(
      `SELECT record_row.batch_id, record_row.node_key, record_row.node_name,
              record_row.barcode, record_row.product_grade, record_row.manufacturer,
              record_row.is_rework, record_row.scanned_at, record_row.quality_completed_at, record_row.quality_confirmed_at,
              record_row.operator_id, op.name AS operator_name,
              batch_row.batch_no, batch_row.total_quantity,
              COALESCE(product_row.model, batch_row.product_model) AS product_model
         FROM scan_records record_row
         JOIN production_batches batch_row ON batch_row.id=record_row.batch_id
         LEFT JOIN products product_row ON product_row.id=batch_row.product_id
         LEFT JOIN operators op ON op.id=record_row.operator_id
        WHERE record_row.batch_id=$1 AND record_row.node_key=$2
          AND record_row.barcode=$3 AND record_row.inspection_item_key=''
        LIMIT 1`,
      params
    ),
    db.query(
      `SELECT result_row.item_id, result_row.item_name,
              result_row.content_snapshot, result_row.remark, result_row.status, result_row.inspected_at,
              COALESCE(result_row.item_sort_order, item_row.sort_order) AS item_sort_order,
              COALESCE(result_row.content_sort_order, content_row.sort_order) AS content_sort_order
         FROM quality_check_results result_row
         LEFT JOIN quality_inspection_items item_row ON item_row.id=result_row.item_id
         LEFT JOIN quality_inspection_contents content_row ON content_row.id=result_row.content_id
        WHERE result_row.batch_id=$1 AND result_row.node_key=$2 AND result_row.barcode=$3
        ORDER BY COALESCE(result_row.item_sort_order, item_row.sort_order) NULLS LAST,
                 COALESCE(result_row.content_sort_order, content_row.sort_order) NULLS LAST,
                 result_row.created_at, result_row.id`,
      params
    )
  ]);
  if (!headerResult.rows[0] || !checksResult.rows.length) {
    const error = new Error('质检记录不存在');
    error.status = 404;
    throw error;
  }
  const scanTime = headerResult.rows[0].scanned_at
    || completionTime
    || headerResult.rows[0].quality_completed_at;

  return saveQualityInspectionWorkbook(headerResult.rows[0], checksResult.rows, {
    scanTime,
    completionTime: scanTime
  });
}

async function requireConfirmedReport(locator) {
  const result = await db.query(
    `SELECT quality_confirmed_at
       FROM scan_records
      WHERE batch_id=$1 AND node_key=$2 AND barcode=$3 AND inspection_item_key=''
      LIMIT 1`,
    [locator.batchId, locator.nodeKey, locator.barcode]
  );
  if (!result.rows[0]) {
    const error = new Error('质检记录不存在');
    error.status = 404;
    throw error;
  }
  if (!result.rows[0].quality_confirmed_at) {
    const error = new Error('请先确认全部检验结论，再生成报告');
    error.status = 409;
    throw error;
  }
  return result.rows[0];
}

router.patch('/metadata/:recordId', async (req, res) => {
  try {
    const productGrade = requiredText(req.body.product_grade, 100, '产品等级');
    const manufacturer = requiredText(req.body.manufacturer, 200, '生产厂家');
    const result = await db.query(
      `UPDATE scan_records record_row
          SET product_grade=$1, manufacturer=$2, updated_at=NOW()
        WHERE record_row.id=$3
          AND EXISTS (
            SELECT 1 FROM quality_check_results check_row
             WHERE check_row.batch_id=record_row.batch_id
               AND check_row.node_key=record_row.node_key
               AND check_row.barcode=record_row.barcode
          )
        RETURNING record_row.*`,
      [productGrade, manufacturer, req.params.recordId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '质检扫码记录不存在' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '质检基本信息保存失败' });
  }
});

router.get('/export', async (req, res) => {
  try {
    const locator = reportLocator(req.query);
    const confirmedRecord = await requireConfirmedReport(locator);
    const report = await createAndSaveReport(locator, confirmedRecord.quality_completed_at);
    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(report.filename)}`);
    res.send(report.buffer);
  } catch (err) {
    console.error(err);
    const status = err.code === '22P02' ? 400 : (err.status || 500);
    res.status(status).json({ error: err.message || '质检记录导出失败' });
  }
});

router.post('/export', async (req, res) => {
  try {
    const locator = reportLocator(req.body);
    const confirmedRecord = await requireConfirmedReport(locator);
    const report = await createAndSaveReport(locator, confirmedRecord.quality_completed_at);
    res.json({ saved: true, filename: report.filename, report_path: report.displayPath });
  } catch (err) {
    console.error(err);
    const status = err.code === '22P02' ? 400 : (err.status || 500);
    res.status(status).json({ error: err.message || '质检记录生成失败' });
  }
});

// 用户确认当前一维码所有检验结论后，才生成并归档报告。
router.post('/confirm', async (req, res) => {
  let client;
  let transactionOpen = false;
  try {
    const locator = reportLocator(req.body);
    const operatorId = String(req.body.operator_id || '').trim();
    if (!isUuid(operatorId)) {
      const error = new Error('请先在页面上方选择操作人员');
      error.status = 400;
      throw error;
    }
    const productGrade = requiredText(req.body.product_grade, 100, '产品等级');
    const manufacturer = requiredText(req.body.manufacturer, 200, '生产厂家');
    const isRework = req.body.is_rework === true || req.body.is_rework === 'true';
    client = await db.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    const recordResult = await client.query(
      `SELECT id
         FROM scan_records
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3 AND inspection_item_key=''
        FOR UPDATE`,
      [locator.batchId, locator.nodeKey, locator.barcode]
    );
    if (!recordResult.rows[0]) {
      const error = new Error('质检扫码记录不存在');
      error.status = 404;
      throw error;
    }
    const checksResult = await client.query(
      `SELECT id, status
         FROM quality_check_results
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3
        FOR UPDATE`,
      [locator.batchId, locator.nodeKey, locator.barcode]
    );
    if (!checksResult.rows.length) {
      const error = new Error('该一维码没有可确认的检验明细');
      error.status = 409;
      throw error;
    }
    if (checksResult.rows.some(check => check.status === 'uninspected')) {
      const error = new Error('仍有未检验明细，请全部填写结论后再确认');
      error.status = 409;
      throw error;
    }
    await client.query(
      `UPDATE quality_check_results
          SET inspected_operator_id=COALESCE(inspected_operator_id, $4),
              inspected_by=COALESCE(inspected_by, $5),
              inspected_at=COALESCE(inspected_at, NOW()),
              updated_at=NOW()
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3`,
      [locator.batchId, locator.nodeKey, locator.barcode, operatorId, req.user.id]
    );
    const completedResult = await client.query(
      `UPDATE scan_records
          SET operator_id=$4,
              product_grade=$5,
              manufacturer=$6,
              is_rework=$7,
              quality_completed_at=NOW(),
              quality_confirmed_at=NOW(),
              updated_at=NOW()
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3 AND inspection_item_key=''
        RETURNING quality_completed_at`,
      [locator.batchId, locator.nodeKey, locator.barcode, operatorId, productGrade, manufacturer, isRework]
    );
    await client.query('COMMIT');
    transactionOpen = false;
    const report = await createAndSaveReport(locator, completedResult.rows[0]?.quality_completed_at);
    res.json({
      confirmed: true,
      saved: true,
      filename: report.filename,
      report_path: report.displayPath
    });
  } catch (err) {
    if (client && transactionOpen) await client.query('ROLLBACK');
    console.error(err);
    if (err.code === '23503') return res.status(400).json({ error: '所选操作人员不存在，请刷新后重新选择' });
    res.status(err.status || 500).json({ error: err.message || '质检确认并生成报告失败' });
  } finally {
    client?.release();
  }
});

router.patch('/:id/remark', async (req, res) => {
  try {
    const remark = optionalText(req.body.remark, 2000, '备注');
    const result = await db.query(
      `UPDATE quality_check_results
          SET remark=$1, updated_at=NOW()
        WHERE id=$2 RETURNING *`,
      [remark, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '检验明细记录不存在' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '备注保存失败' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const status = String(req.body.status || '');
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: '检验状态不正确' });
    }
    const isCompleted = status !== 'uninspected';
    const hasProductGrade = Object.prototype.hasOwnProperty.call(req.body, 'product_grade');
    const hasManufacturer = Object.prototype.hasOwnProperty.call(req.body, 'manufacturer');
    const productGrade = isCompleted
      ? requiredText(req.body.product_grade, 100, '产品等级')
      : (hasProductGrade ? optionalText(req.body.product_grade, 100, '产品等级') : null);
    const manufacturer = isCompleted
      ? requiredText(req.body.manufacturer, 200, '生产厂家')
      : (hasManufacturer ? optionalText(req.body.manufacturer, 200, '生产厂家') : null);
    const rawOperatorId = String(req.body.operator_id || '').trim();
    if (isCompleted && !isUuid(rawOperatorId)) {
      return res.status(400).json({ error: '请先在页面上方选择操作人员' });
    }
    const operatorId = isCompleted ? rawOperatorId : null;
    const result = await db.query(
      `WITH previous AS (
         SELECT status FROM quality_check_results WHERE id=$4
       ), updated_check AS (
         UPDATE quality_check_results
            SET status=$1,
                inspected_by=$3,
                inspected_operator_id=$9,
                inspected_at=CASE WHEN $2 THEN NOW() ELSE NULL END,
                updated_at=NOW()
          WHERE id=$4 RETURNING *
       ), updated_record AS (
         UPDATE scan_records record_row
            SET product_grade=CASE WHEN $5 THEN $6 ELSE record_row.product_grade END,
                manufacturer=CASE WHEN $7 THEN $8 ELSE record_row.manufacturer END,
                quality_completed_at=NULL,
                quality_confirmed_at=NULL,
                updated_at=NOW()
           FROM updated_check check_row
          WHERE record_row.batch_id=check_row.batch_id
            AND record_row.node_key=check_row.node_key
            AND record_row.barcode=check_row.barcode
            AND record_row.inspection_item_key=''
         RETURNING record_row.id
       )
       SELECT updated_check.*, previous.status AS previous_status,
              (SELECT COUNT(*)::int FROM updated_record) AS metadata_updates
         FROM updated_check LEFT JOIN previous ON TRUE`,
      [
        status, isCompleted, isCompleted ? req.user.id : null, req.params.id,
        hasProductGrade, productGrade, hasManufacturer, manufacturer, operatorId
      ]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '检验明细记录不存在' });
    const updated = result.rows[0];
    const progressResult = await db.query(
      `SELECT COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status='uninspected')::int AS uninspected_count
         FROM quality_check_results
        WHERE batch_id=$1 AND node_key=$2 AND barcode=$3`,
      [updated.batch_id, updated.node_key, updated.barcode]
    );
    const progress = progressResult.rows[0] || {};
    const completed = Number(progress.total_count) > 0 && Number(progress.uninspected_count) === 0;
    res.json({
      ...updated,
      completed,
      confirmation_cleared: true
    });
  } catch (err) {
    console.error(err);
    if (err.code === '23503') return res.status(400).json({ error: '所选操作人员不存在，请刷新后重新选择' });
    res.status(err.status || 500).json({ error: err.message || '检验状态保存失败' });
  }
});

module.exports = router;
