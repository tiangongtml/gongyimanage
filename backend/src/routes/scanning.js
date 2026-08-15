const express = require('express');
const { validate: isUuid } = require('uuid');
const db = require('../db');
const { auth } = require('../middleware/auth');
const { ensureQualitySchema } = require('../services/qualitySchema');
const { ensureScanningSchema } = require('../services/scanningSchema');
const { BARCODE_LENGTH, getTaskContext, validateBarcode, validateNode } = require('../services/scanningContext');
const { requireBindingForNode } = require('../services/barcodeBinding');
const { initializeQualityChecks, listQualityChecks } = require('../services/qualityCheckService');
const { photoJson, removePhotoFile } = require('../services/scanPhotoStorage');
const { syncTaskPhotosFromDisk } = require('../services/autoPhotoScanner');

const router = express.Router();

function requiredQualityText(value, maxLength, label) {
  const text = String(value ?? '').trim();
  if (!text) {
    const error = new Error(`质量检验请先填写${label}`);
    error.status = 400;
    throw error;
  }
  if (text.length > maxLength) {
    const error = new Error(`${label}不能超过 ${maxLength} 个字符`);
    error.status = 400;
    throw error;
  }
  return text;
}
router.use((req, res, next) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0'
  });
  next();
});
router.use(async (req, res, next) => {
  try {
    await ensureQualitySchema();
    await ensureScanningSchema();
    next();
  } catch (err) {
    console.error('生产作业数据表初始化失败:', err);
    res.status(500).json({ error: '生产作业数据表初始化失败' });
  }
});

router.use('/quality-checks', auth, require('./scanningQualityChecks'));
router.use('/camera', auth, require('./scanningCamera'));

// 未选择生产任务时，优先通过全局唯一绑定定位产品/批次，再返回最近作业工序。
router.get('/locate', auth, async (req, res) => {
  try {
    const barcode = String(req.query.barcode || '').trim();
    if (barcode.length !== BARCODE_LENGTH) return res.json({ found: false });
    let result = await db.query(
      `SELECT binding.batch_id, latest.node_key, latest.node_name,
              COALESCE(latest.inspection_item_key, '') AS inspection_item_key,
              latest.scanned_at, pb.batch_no,
              COALESCE(p.model, pb.product_model) AS product_model
         FROM batch_barcodes binding
         JOIN production_batches pb ON pb.id=binding.batch_id
         LEFT JOIN products p ON p.id=pb.product_id
         LEFT JOIN LATERAL (
           SELECT sr.node_key, sr.node_name, sr.inspection_item_key, sr.scanned_at
             FROM scan_records sr
            WHERE sr.batch_id=binding.batch_id AND sr.barcode=binding.barcode
            ORDER BY sr.scanned_at DESC LIMIT 1
         ) latest ON TRUE
        WHERE binding.barcode=$1`,
      [barcode]
    );
    // 兼容尚未迁移到绑定表的旧扫码数据。
    if (!result.rows[0]) {
      result = await db.query(
        `SELECT sr.batch_id, sr.node_key, sr.node_name, sr.inspection_item_key, sr.scanned_at,
                pb.batch_no, COALESCE(p.model, pb.product_model) AS product_model
           FROM scan_records sr
           JOIN production_batches pb ON pb.id=sr.batch_id
           LEFT JOIN products p ON p.id=pb.product_id
          WHERE sr.barcode=$1
          ORDER BY sr.scanned_at DESC LIMIT 1`,
        [barcode]
      );
    }
    if (!result.rows[0]) return res.json({ found: false });
    res.json({ found: true, ...result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '一维码历史位置查询失败' });
  }
});

// 直接读取生产模块中的未完成批次。质检节点只有在报告确认后才计为完成，
// 这样不会在待确认报告时提前从任务下拉框消失。
router.get('/tasks', auth, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT pb.id, pb.batch_no, pb.product_model, pb.total_quantity, pb.status, pb.created_at,
              p.model AS product_model_name, p.project_number, cf.name AS craft_flow_name
         FROM production_batches pb
         LEFT JOIN products p ON p.id=pb.product_id
         LEFT JOIN craft_flows cf ON cf.id=pb.craft_flow_id
        WHERE (
          NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(COALESCE(cf.flow_json->'nodes', '[]'::jsonb))
                   WITH ORDINALITY AS flow_node(node_json, node_ordinal)
             WHERE TRIM(COALESCE(flow_node.node_json->'data'->>'label', '')) <> ''
          )
          OR EXISTS (
            SELECT 1
              FROM jsonb_array_elements(COALESCE(cf.flow_json->'nodes', '[]'::jsonb))
                   WITH ORDINALITY AS flow_node(node_json, node_ordinal)
             WHERE TRIM(COALESCE(flow_node.node_json->'data'->>'label', '')) <> ''
               AND (
                 SELECT COUNT(DISTINCT record_row.barcode)::int
                   FROM scan_records record_row
                  WHERE record_row.batch_id=pb.id
                    AND record_row.node_key=COALESCE(
                      NULLIF(flow_node.node_json->>'id', ''),
                      'node-' || (flow_node.node_ordinal - 1)::text
                    )
                    AND (
                      NOT EXISTS (
                        SELECT 1
                          FROM quality_check_results check_row
                         WHERE check_row.batch_id=record_row.batch_id
                           AND check_row.node_key=record_row.node_key
                      )
                      OR record_row.quality_confirmed_at IS NOT NULL
                    )
               ) < pb.total_quantity
          )
        )
        ORDER BY pb.created_at DESC
        LIMIT 500`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '生产任务加载失败' });
  }
});

router.get('/tasks/:id', auth, async (req, res) => {
  try {
    await syncTaskPhotosFromDisk(req.params.id);
    const context = await getTaskContext(req.params.id);
    if (!context) return res.status(404).json({ error: '生产任务不存在' });
    const [records, photos, bindings, qualityChecks] = await Promise.all([
      db.query(
        `SELECT sr.*, o.name AS operator_name, u.display_name AS scanner_name
           FROM scan_records sr
           LEFT JOIN operators o ON o.id=sr.operator_id
           LEFT JOIN users u ON u.id=sr.scanned_by
          WHERE sr.batch_id=$1
          ORDER BY sr.scanned_at DESC`,
        [req.params.id]
      ),
      db.query(
        `SELECT sp.*, u.display_name AS captured_by_name, cu.display_name AS confirmed_by_name
           FROM scan_photos sp
           LEFT JOIN users u ON u.id=sp.captured_by
           LEFT JOIN users cu ON cu.id=sp.confirmed_by
          WHERE sp.batch_id=$1
          ORDER BY sp.captured_at DESC`,
        [req.params.id]
      ),
      db.query(
        `SELECT binding.*, user_row.display_name AS bound_by_name
           FROM batch_barcodes binding
           LEFT JOIN users user_row ON user_row.id=binding.bound_by
          WHERE binding.batch_id=$1 ORDER BY binding.seq_no`,
        [req.params.id]
      ),
      listQualityChecks(db, req.params.id)
    ]);
    const { flow_json, ...task } = context.task;
    res.json({
      ...task,
      barcode_length: BARCODE_LENGTH,
      nodes: context.nodes,
      quality_templates: context.quality_templates,
      barcode_bindings: bindings.rows,
      quality_checks: qualityChecks,
      records: records.rows,
      photos: photos.rows.map(photoJson)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '生产作业任务加载失败' });
  }
});

router.post('/records', auth, async (req, res) => {
  const client = await db.connect();
  let isFirstNode = false;
  try {
    await client.query('BEGIN');
    const context = await getTaskContext(req.body.batch_id, client);
    if (!context) {
      const error = new Error('生产任务不存在');
      error.status = 404;
      throw error;
    }
    const barcode = validateBarcode(req.body.barcode);
    const { node, template } = validateNode(context, req.body.node_key);
    isFirstNode = node.index === 0;

    if (!isFirstNode && !template) {
      const error = new Error('该工序为自动读取磁盘照片节点，无需手动扫码');
      error.status = 400;
      throw error;
    }

    if (template && !template.items.some(item => item.contents.length)) {
      const error = new Error('该质检工序还没有检验内容，请先到质量检验页面完善配置');
      error.status = 409;
      throw error;
    }
    const qualityMetadata = template ? {
      productGrade: requiredQualityText(req.body.product_grade, 100, '产品等级'),
      manufacturer: requiredQualityText(req.body.manufacturer, 200, '生产厂家'),
      operatorId: String(req.body.operator_id || '').trim(),
      isRework: req.body.is_rework === true || req.body.is_rework === 'true'
    } : null;
    if (qualityMetadata && !isUuid(qualityMetadata.operatorId)) {
      const error = new Error('质量检验请先选择操作人员');
      error.status = 400;
      throw error;
    }

    await client.query('SELECT id FROM production_batches WHERE id=$1 FOR UPDATE', [context.task.id]);
    const { binding, isNew } = await requireBindingForNode(client, {
      context,
      node,
      barcode,
      userId: req.user.id,
      operatorId: req.body.operator_id
    });
    const existingResult = await client.query(
      `SELECT * FROM scan_records
        WHERE batch_id=$1 AND node_key=$2 AND inspection_item_key='' AND barcode=$3`,
      [context.task.id, node.key, barcode]
    );
    if (existingResult.rows[0]) {
      if (template || (node.index === 0 && !isNew)) {
        await initializeQualityChecks(client, {
          context, node, template, barcode,
          operatorId: qualityMetadata?.operatorId || null,
          userId: req.user.id,
          resetExisting: qualityMetadata?.isRework || false
        });
        const refreshedRecord = template ? await client.query(
          `UPDATE scan_records
              SET operator_id=$1,
                  product_grade=$2,
                  manufacturer=$3,
                  is_rework=$4,
                  quality_completed_at=NULL,
                  quality_confirmed_at=NULL,
                  updated_at=NOW()
            WHERE id=$5 RETURNING *`,
          [
            qualityMetadata.operatorId,
            qualityMetadata.productGrade,
            qualityMetadata.manufacturer,
            qualityMetadata.isRework,
            existingResult.rows[0].id
          ]
        ) : existingResult;
        await client.query('COMMIT');
        return res.json({ ...(refreshedRecord.rows[0] || existingResult.rows[0]), binding, reused: true });
      }
      const error = new Error('该一维码已在当前工序中扫描，不能重复');
      error.status = 409;
      throw error;
    }
    const countResult = await client.query(
      `SELECT COUNT(DISTINCT barcode)::int AS count FROM scan_records
        WHERE batch_id=$1 AND node_key=$2`,
      [context.task.id, node.key]
    );
    if (countResult.rows[0].count >= Number(context.task.total_quantity)) {
      const error = new Error(`本工序已达到生产数量 ${context.task.total_quantity}`);
      error.status = 409;
      throw error;
    }

    const result = await client.query(
      `INSERT INTO scan_records
        (batch_id, node_key, node_name, inspection_item_key, inspection_item_name, barcode,
         operator_id, scanned_by, product_grade, manufacturer, is_rework)
       VALUES ($1,$2,$3,'',NULL,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        context.task.id, node.key, node.name, barcode,
        req.body.operator_id || null, req.user.id,
        qualityMetadata?.productGrade || null,
        qualityMetadata?.manufacturer || null,
        qualityMetadata?.isRework || false
      ]
    );
    await initializeQualityChecks(client, {
      context, node, template, barcode,
      operatorId: qualityMetadata?.operatorId || null,
      userId: req.user.id,
      resetExisting: qualityMetadata?.isRework || false
    });
    await client.query('COMMIT');
    res.status(201).json({ ...result.rows[0], binding });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({
        error: isFirstNode ? '一维码重复' : '该一维码已在当前工序中扫描，不能重复'
      });
    }
    if (err.code === '23503') return res.status(400).json({ error: '操作人或生产任务不存在' });
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '扫码保存失败' });
  } finally {
    client.release();
  }
});

router.put('/records/:id', auth, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query('SELECT * FROM scan_records WHERE id=$1 FOR UPDATE', [req.params.id]);
    const current = currentResult.rows[0];
    if (!current) {
      const error = new Error('扫码记录不存在');
      error.status = 404;
      throw error;
    }
    const context = await getTaskContext(current.batch_id, client);
    const barcode = validateBarcode(req.body.barcode);
    const { node } = validateNode(context, current.node_key);
    if (node.index === 0 && barcode !== current.barcode) {
      const error = new Error('首道工序的条码已与产品绑定；如需更换，请先删除错误记录后重新扫描');
      error.status = 409;
      throw error;
    }
    await requireBindingForNode(client, {
      context,
      node,
      barcode,
      userId: req.user.id,
      operatorId: req.body.operator_id
    });
    const result = await client.query(
      `UPDATE scan_records
          SET barcode=$1, operator_id=$2, updated_at=NOW()
        WHERE id=$3 RETURNING *`,
      [barcode, req.body.operator_id || null, req.params.id]
    );
    if (barcode !== current.barcode) {
      await client.query(
        `UPDATE quality_check_results SET barcode=$1, updated_at=NOW()
          WHERE batch_id=$2 AND node_key=$3 AND barcode=$4`,
        [barcode, current.batch_id, current.node_key, current.barcode]
      );
    }
    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: '该一维码已在当前工序中扫描，不能重复' });
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '扫码记录修改失败' });
  } finally {
    client.release();
  }
});

router.delete('/records/:id', auth, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const currentResult = await client.query('SELECT * FROM scan_records WHERE id=$1 FOR UPDATE', [req.params.id]);
    const current = currentResult.rows[0];
    if (!current) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: '扫码记录不存在' });
    }
    const context = await getTaskContext(current.batch_id, client);
    const { node } = validateNode(context, current.node_key);
    if (node.index === 0) {
      const downstream = await client.query(
        `SELECT 1 FROM scan_records
          WHERE batch_id=$1 AND barcode=$2 AND node_key<>$3 LIMIT 1`,
        [current.batch_id, current.barcode, current.node_key]
      );
      if (downstream.rows[0]) {
        const error = new Error('该条码已有后续工序记录，不能解除首工序产品绑定');
        error.status = 409;
        throw error;
      }
      const bindingResult = await client.query(
        'SELECT seq_no FROM batch_barcodes WHERE batch_id=$1 AND barcode=$2',
        [current.batch_id, current.barcode]
      );
      await client.query('DELETE FROM batch_barcodes WHERE batch_id=$1 AND barcode=$2', [current.batch_id, current.barcode]);
      await client.query(
        `UPDATE production_records
            SET barcode=NULL, start_time=NULL, end_time=NULL,
                is_locked=(node_index > 0), updated_at=NOW()
          WHERE batch_id=$1 AND seq_no=$2`,
        [current.batch_id, bindingResult.rows[0]?.seq_no || -1]
      );
    }
    await client.query(
      'DELETE FROM quality_check_results WHERE batch_id=$1 AND node_key=$2 AND barcode=$3',
      [current.batch_id, current.node_key, current.barcode]
    );
    await client.query('DELETE FROM scan_records WHERE id=$1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '扫码记录删除失败' });
  } finally {
    client.release();
  }
});

router.delete('/tasks/:batchId/records', auth, async (req, res) => {
  const client = await db.connect();
  try {
    const { node_key } = req.query;
    if (!node_key) return res.status(400).json({ error: '缺少工艺节点' });
    await client.query('BEGIN');
    const context = await getTaskContext(req.params.batchId, client);
    if (!context) throw Object.assign(new Error('生产任务不存在'), { status: 404 });
    const { node } = validateNode(context, node_key);
    if (node.index === 0) {
      const downstream = await client.query(
        `SELECT 1 FROM scan_records WHERE batch_id=$1 AND node_key<>$2 LIMIT 1`,
        [req.params.batchId, node.key]
      );
      if (downstream.rows[0]) {
        throw Object.assign(new Error('已有后续工序记录，不能清空首工序的产品绑定'), { status: 409 });
      }
      await client.query('DELETE FROM batch_barcodes WHERE batch_id=$1', [req.params.batchId]);
      await client.query(
        `UPDATE production_records
            SET barcode=NULL, start_time=NULL, end_time=NULL,
                is_locked=(node_index > 0), updated_at=NOW()
          WHERE batch_id=$1`,
        [req.params.batchId]
      );
    }
    await client.query(
      'DELETE FROM quality_check_results WHERE batch_id=$1 AND node_key=$2',
      [req.params.batchId, node.key]
    );
    const result = await client.query(
      `DELETE FROM scan_records WHERE batch_id=$1 AND node_key=$2`,
      [req.params.batchId, node.key]
    );
    await client.query('COMMIT');
    res.json({ success: true, deleted: result.rowCount });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '清空扫码记录失败' });
  } finally {
    client.release();
  }
});

router.post('/photos', auth, (req, res) => {
  res.status(410).json({ error: '现场照片不支持文件导入，请使用“立即拍照”' });
});

router.patch('/photos/:id/confirm', auth, async (req, res) => {
  try {
    const result = await db.query(
      `UPDATE scan_photos SET status='confirmed', confirmed_by=$1, confirmed_at=NOW(), updated_at=NOW()
        WHERE id=$2 RETURNING *`,
      [req.user.id, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: '照片不存在' });
    res.json(photoJson(result.rows[0]));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '照片确认失败' });
  }
});

router.put('/photos/:id', auth, (req, res) => {
  res.status(410).json({ error: '现场照片不支持从文件替换，请删除后重新立即拍照' });
});

router.delete('/photos/:id', auth, async (req, res) => {
  try {
    const result = await db.query('DELETE FROM scan_photos WHERE id=$1 RETURNING *', [req.params.id]);
    const photo = result.rows[0];
    if (!photo) return res.status(404).json({ error: '照片不存在' });
    await removePhotoFile(photo.file_path);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '照片删除失败' });
  }
});

module.exports = router;
