const express = require('express');
const db = require('../db');
const { getTaskContext, validateNode } = require('../services/scanningContext');
const { captureCameraPhoto, getCameraStatus } = require('../services/adbCameraClient');
const { photoJson, removePhotoFile, saveCapturedPhoto } = require('../services/scanPhotoStorage');

const router = express.Router();

router.get('/status', async (req, res) => {
  try {
    res.json(await getCameraStatus());
  } catch (err) {
    res.json({ available: false, device: null, devices: [], error: err.message });
  }
});

router.post('/capture', async (req, res) => {
  let savedFile = null;
  try {
    const context = await getTaskContext(req.body.batch_id);
    if (!context) return res.status(404).json({ error: '生产任务不存在' });
    const { node } = validateNode(context, req.body.node_key);
    if (!node.allows_photo) return res.status(400).json({ error: '首道工序用于绑定产品条码，不需要拍照' });

    const captured = await captureCameraPhoto();
    savedFile = await saveCapturedPhoto(captured.buffer, {
      mimeType: captured.mimeType,
      originalName: captured.originalName
    });
    const result = await db.query(
      `INSERT INTO scan_photos
        (batch_id, node_key, node_name, original_name, stored_name, file_path, mime_type,
         status, captured_by, confirmed_by, confirmed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'confirmed',$8,$8,NOW()) RETURNING *`,
      [
        context.task.id, node.key, node.name, captured.originalName,
        savedFile.storedName, savedFile.filePath, captured.mimeType, req.user.id
      ]
    );
    res.status(201).json({ ...photoJson(result.rows[0]), device_serial: captured.deviceSerial });
  } catch (err) {
    if (savedFile?.filePath) await removePhotoFile(savedFile.filePath).catch(() => {});
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || '手机立即拍照失败' });
  }
});

module.exports = router;
