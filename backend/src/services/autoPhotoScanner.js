const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../db');
const { getTaskContext } = require('./scanningContext');
const { PHOTO_DIR } = require('./scanPhotoStorage');

const BARCODE_REGEX = /[A-Z0-9]{10,25}/i;

// Docker container mount paths (mapped in docker-compose.yml):
//   D:/ -> /mnt/host-d
// Also include native Windows paths for non-Docker dev environments
const SCAN_ROOT_CANDIDATES = [
  '/mnt/host-d',                        // Docker container mount path
  'D:\\', 'C:\\', 'E:\\',                 // Native Windows dev paths
  process.env.AUTO_PHOTO_BASE_DIR
].filter(Boolean);

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.webp']);

/**
 * 获取某个工序节点可能存放照片的磁盘目录列表
 */
async function getCandidateDirectoriesForNode(nodeName) {
  const dirs = [];
  const seenPaths = new Set();

  for (const rootDir of SCAN_ROOT_CANDIDATES) {
    try {
      // 1. 尝试根目录下的子文件夹（例如 D:\三防后 或 F:\三防后）
      const nodeSubDir = path.join(rootDir, nodeName);
      if (!seenPaths.has(nodeSubDir)) {
        const stat = await fs.stat(nodeSubDir).catch(() => null);
        if (stat && stat.isDirectory()) {
          dirs.push({ dirPath: nodeSubDir, isSpecificSubdir: true });
          seenPaths.add(nodeSubDir);
        }
      }

      // 2. 根目录本身（例如 D:\ 或 F:\）
      if (!seenPaths.has(rootDir)) {
        const rootStat = await fs.stat(rootDir).catch(() => null);
        if (rootStat && rootStat.isDirectory()) {
          dirs.push({ dirPath: rootDir, isSpecificSubdir: false });
          seenPaths.add(rootDir);
        }
      }
    } catch {
      // 忽略不可访问的盘符
    }
  }
  return dirs;
}

/**
 * 针对指定生产批次，扫描磁盘照片并自动完成中间工序记录
 */
async function syncTaskPhotosFromDisk(batchId, client = db) {
  try {
    const taskContext = await getTaskContext(batchId, client);
    if (!taskContext || !taskContext.nodes || !taskContext.nodes.length) return;

    // 获取该批次中已绑定的所有一维码集合（从 scan_records 与 batch_barcodes 中获取）
    const boundBarcodesRes = await client.query(
      `SELECT DISTINCT UPPER(barcode) AS barcode, operator_id
         FROM (
           SELECT barcode, operator_id FROM scan_records WHERE batch_id = $1 AND barcode != ''
           UNION
           SELECT barcode, NULL AS operator_id FROM batch_barcodes WHERE batch_id = $1 AND barcode != ''
         ) combined`,
      [batchId]
    );

    if (!boundBarcodesRes.rows.length) return;

    const boundBarcodesMap = new Map();
    for (const r of boundBarcodesRes.rows) {
      if (r.barcode) {
        boundBarcodesMap.set(r.barcode, r.operator_id || null);
      }
    }

    // 筛选中间普通工序（非首节点、非质检节点）
    const middleNodes = taskContext.nodes.filter(
      n => !n.is_first && !taskContext.quality_templates?.[n.key]
    );

    if (!middleNodes.length) return;

    for (const node of middleNodes) {
      const dirs = await getCandidateDirectoriesForNode(node.name);
      if (!dirs.length) continue;

      for (const { dirPath, isSpecificSubdir } of dirs) {
        let files = [];
        try {
          files = await fs.readdir(dirPath);
        } catch {
          continue;
        }

        for (const file of files) {
          const ext = path.extname(file).toLowerCase();
          if (!IMAGE_EXTENSIONS.has(ext)) continue;

          // 校验节点匹配：如果是节点专属文件夹，直接匹配；如果在根目录，文件名需包含节点名称
          const fileUpper = file.toUpperCase();
          const nodeNameUpper = node.name.toUpperCase();

          const isNodeMatch = isSpecificSubdir || fileUpper.includes(nodeNameUpper);
          if (!isNodeMatch) continue;

          // 查找文件名中是否包含已绑定的某个一维码
          let matchedBarcode = null;
          for (const boundBarcode of boundBarcodesMap.keys()) {
            if (fileUpper.includes(boundBarcode)) {
              matchedBarcode = boundBarcode;
              break;
            }
          }

          if (!matchedBarcode) continue;

          const operatorId = boundBarcodesMap.get(matchedBarcode) || null;
          const fullPath = path.join(dirPath, file);

          // 检查该一维码在当前节点是否已有扫码记录
          const existingRecordRes = await client.query(
            `SELECT id FROM scan_records
              WHERE batch_id = $1 AND node_key = $2 AND barcode = $3 AND inspection_item_key = ''`,
            [batchId, node.key, matchedBarcode]
          );

          let recordId = existingRecordRes.rows[0]?.id;

          // 若记录尚不存在，自动插入工序完成记录
          if (!recordId) {
            console.log(`📸 [自动照片匹配成功] 批次:${batchId} 节点:${node.name} 条码:${matchedBarcode} 文件:${file}`);

            const insRecRes = await client.query(
              `INSERT INTO scan_records
                (batch_id, node_key, node_name, barcode, operator_id, scanned_by, scanned_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, NULL, NOW(), NOW())
               ON CONFLICT (batch_id, node_key, barcode, inspection_item_key) DO UPDATE SET updated_at = NOW()
               RETURNING id`,
              [batchId, node.key, node.name, matchedBarcode, operatorId]
            );
            recordId = insRecRes.rows[0]?.id;

            // 解锁该序号下的下一个工序
            const currentSeqRes = await client.query(
              `SELECT seq_no FROM production_records
                WHERE batch_id = $1 AND barcode = $2 LIMIT 1`,
              [batchId, matchedBarcode]
            );
            const seqNo = currentSeqRes.rows[0]?.seq_no;
            if (seqNo) {
              await client.query(
                `UPDATE production_records SET is_locked = false
                  WHERE batch_id = $1 AND seq_no = $2 AND node_index = $3`,
                [batchId, seqNo, node.index + 1]
              );
            }
          }

          // 检查照片是否已挂载到 scan_photos
          const existingPhotoRes = await client.query(
            `SELECT id FROM scan_photos
              WHERE batch_id = $1 AND node_key = $2 AND original_name = $3`,
            [batchId, node.key, file]
          );

          if (!existingPhotoRes.rows[0]) {
            await fs.mkdir(PHOTO_DIR, { recursive: true });
            const storedName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
            const destPath = path.join(PHOTO_DIR, storedName);

            await fs.copyFile(fullPath, destPath).catch(err => {
              console.error('复制磁盘照片失败:', err);
            });

            await client.query(
              `INSERT INTO scan_photos
                (batch_id, node_key, node_name, file_path, stored_name, original_name, status, captured_by, captured_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', NULL, NOW())`,
              [batchId, node.key, node.name, destPath, storedName, file]
            );
          }
        }
      }
    }
  } catch (err) {
    console.error('自动读取磁盘照片处理失败:', err);
  }
}

/**
 * 启动后台轮询任务（默认 30 秒轮询一次）
 */
let timerHandle = null;

function startAutoPhotoScanner(intervalMs = 30000) {
  if (timerHandle) return;
  timerHandle = setInterval(async () => {
    try {
      const activeBatches = await db.query(
        "SELECT id FROM production_batches WHERE status != 'completed' ORDER BY created_at DESC LIMIT 50"
      );
      for (const row of activeBatches.rows) {
        await syncTaskPhotosFromDisk(row.id);
      }
    } catch (err) {
      console.error('后台磁盘照片轮询出错:', err);
    }
  }, intervalMs);
}

module.exports = {
  syncTaskPhotosFromDisk,
  startAutoPhotoScanner
};
