const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { pathToFileURL } = require('url');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { auth, adminOnly } = require('../middleware/auth');

const router = express.Router();
const FILE_EXISTS_ERROR_CODE = 'FILE_EXISTS';
const execFileAsync = promisify(execFile);
const LIBREOFFICE_BIN = process.env.LIBREOFFICE_BIN || 'soffice';
const VISIO_EXTENSIONS = new Set([
  '.vsd', '.vsdx', '.vsdm',
  '.vss', '.vssx', '.vssm',
  '.vst', '.vstx', '.vstm',
  '.vdx', '.vsx', '.vtx'
]);

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const isVisioFile = (filename = '') => VISIO_EXTENSIONS.has(path.extname(filename).toLowerCase());

const getVisioPreviewPath = (file) => (
  path.join(UPLOAD_DIR, `${path.parse(file.stored_name).name}.pdf`)
);

const removeFileIfExists = (filePath) => {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    // 文件清理失败不应回滚已经成功切换的数据库记录。
    console.error(`Failed to remove file: ${filePath}`, err);
  }
};

// Browsers send multipart filenames as UTF-8 bytes, while Multer/Busboy may
// expose those bytes as Latin-1 characters. Decode only that byte-shaped form
// so already-correct Unicode names are left untouched.
const decodeMultipartFilename = (filename = '') => {
  if (!filename || [...filename].some(char => char.codePointAt(0) > 0xff)) return filename;
  const decoded = Buffer.from(filename, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? filename : decoded.normalize('NFC');
};

async function ensureVisioPreview(file) {
  const previewPath = getVisioPreviewPath(file);
  if (fs.existsSync(previewPath)) return previewPath;

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'libreoffice-'));
  try {
    await execFileAsync(
      LIBREOFFICE_BIN,
      [
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        '--headless', '--convert-to', 'pdf', '--outdir', UPLOAD_DIR, file.file_path
      ],
      { timeout: 120000, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }
    );
  } finally {
    fs.rmSync(profileDir, { recursive: true, force: true });
  }

  if (!fs.existsSync(previewPath)) {
    throw new Error('LibreOffice 未生成 PDF 预览文件');
  }
  return previewPath;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB
  fileFilter: async (req, file, cb) => {
    try {
      file.originalname = decodeMultipartFilename(file.originalname);
      const existing = await db.query(
        'SELECT id FROM files WHERE original_name = $1 LIMIT 1',
        [file.originalname]
      );
      if (existing.rows.length > 0) {
        const err = new Error('文件已存在');
        err.code = FILE_EXISTS_ERROR_CODE;
        return cb(err);
      }
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  }
});

// 覆盖文件使用独立上传器：目标文件允许继续使用原文件名，不参与“同名文件”检查。
const replacementUpload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    file.originalname = decodeMultipartFilename(file.originalname);
    cb(null, true);
  }
});

function handleFileUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();

    if (err.code === FILE_EXISTS_ERROR_CODE) {
      return res.status(409).json({ error: '文件已存在' });
    }

    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: '文件大小不能超过500MB' });
    }

    console.error(err);
    return res.status(500).json({ error: '上传失败' });
  });
}

function handleReplacementUpload(req, res, next) {
  replacementUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: '文件大小不能超过500MB' });
    }
    console.error(err);
    return res.status(500).json({ error: '替换文件上传失败' });
  });
}

// POST /api/files/upload
router.post('/upload', auth, handleFileUpload, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择文件' });
  const { product_name, tags } = req.body;

  let previewPath = null;
  if (isVisioFile(req.file.originalname)) {
    try {
      previewPath = await ensureVisioPreview({
        stored_name: req.file.filename,
        file_path: req.file.path
      });
    } catch (err) {
      console.error('Visio preview conversion failed:', err);
      removeFileIfExists(req.file.path);
      removeFileIfExists(getVisioPreviewPath({ stored_name: req.file.filename }));
      return res.status(422).json({ error: 'Visio 文件无法转换为预览，请检查文件是否完整' });
    }
  }

  try {
    const result = await db.query(
      `INSERT INTO files (original_name, stored_name, file_path, file_size, mime_type, product_name, tags, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        req.file.originalname,
        req.file.filename,
        req.file.path,
        req.file.size,
        req.file.mimetype,
        product_name || '',
        tags || '',
        req.user.id
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    removeFileIfExists(req.file.path);
    removeFileIfExists(previewPath);
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/files - list
router.get('/', auth, async (req, res) => {
  const { search, page = 1, pageSize = 20 } = req.query;
  const isAdmin = req.user.role === 'admin';
  try {
    let query = 'SELECT * FROM files WHERE 1=1';
    const params = [];
    if (!isAdmin) {
      query += ' AND is_disabled = false';
    }
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (original_name ILIKE $${params.length} OR product_name ILIKE $${params.length})`;
    }
    const countResult = await db.query(query.replace('SELECT *', 'SELECT COUNT(*)'), params);
    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(pageSize), (parseInt(page) - 1) * parseInt(pageSize));
    const result = await db.query(query, params);
    res.json({ data: result.rows, total: parseInt(countResult.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '服务器错误' });
  }
});

async function getAccessibleFile(req, res) {
  const result = await db.query('SELECT * FROM files WHERE id=$1', [req.params.id]);
  const file = result.rows[0];
  if (!file) {
    res.status(404).json({ error: '文件不存在' });
    return null;
  }
  if (file.is_disabled && req.user.role !== 'admin') {
    res.status(403).json({ error: '该文件已停用' });
    return null;
  }
  return file;
}

// GET /api/files/:id/preview
router.get('/:id/preview', auth, async (req, res) => {
  let file = null;
  try {
    file = await getAccessibleFile(req, res);
    if (!file) return;

    if (isVisioFile(file.original_name)) {
      const previewPath = await ensureVisioPreview(file);
      const previewName = `${path.parse(file.original_name).name}.pdf`;
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(previewName)}"`);
      res.setHeader('Content-Type', 'application/pdf');
      return res.sendFile(previewPath);
    }

    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.original_name)}"`);
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.sendFile(file.file_path);
  } catch (err) {
    console.error('File preview failed:', err);
    if (file && isVisioFile(file.original_name)) {
      return res.status(422).json({ error: 'Visio 文件无法生成预览' });
    }
    res.status(500).json({ error: '服务器错误' });
  }
});

// GET /api/files/:id/download - 下载原格式文件到本地软件编辑
router.get('/:id/download', auth, async (req, res) => {
  try {
    const file = await getAccessibleFile(req, res);
    if (!file) return;
    res.setHeader('Cache-Control', 'no-store');
    return res.download(file.file_path, file.original_name, (err) => {
      if (err && !res.headersSent) {
        console.error('File download failed:', err);
        res.status(500).json({ error: '文件下载失败' });
      }
    });
  } catch (err) {
    console.error('File download failed:', err);
    if (!res.headersSent) res.status(500).json({ error: '文件下载失败' });
  }
});

// PUT /api/files/:id/replace - 上传编辑后的文件并覆盖当前逻辑文件
router.put('/:id/replace', auth, handleReplacementUpload, async (req, res) => {
  let newPreviewPath = null;
  try {
    if (!req.file) return res.status(400).json({ error: '请选择修改后的文件' });

    const oldResult = await db.query('SELECT * FROM files WHERE id=$1', [req.params.id]);
    const oldFile = oldResult.rows[0];
    if (!oldFile) {
      removeFileIfExists(req.file.path);
      return res.status(404).json({ error: '文件不存在' });
    }
    if (oldFile.is_disabled && req.user.role !== 'admin') {
      removeFileIfExists(req.file.path);
      return res.status(403).json({ error: '该文件已停用' });
    }

    if (isVisioFile(req.file.originalname)) {
      try {
        newPreviewPath = await ensureVisioPreview({
          stored_name: req.file.filename,
          file_path: req.file.path
        });
      } catch (err) {
        console.error('Replacement Visio preview conversion failed:', err);
        removeFileIfExists(req.file.path);
        removeFileIfExists(getVisioPreviewPath({ stored_name: req.file.filename }));
        return res.status(422).json({ error: '修改后的 Visio 文件无法生成预览，请检查文件是否完整' });
      }
    }

    const result = await db.query(
      `UPDATE files
          SET original_name=$1, stored_name=$2, file_path=$3, file_size=$4,
              mime_type=$5, uploaded_by=$6, updated_at=NOW()
        WHERE id=$7
          AND ($8::timestamptz IS NULL OR updated_at=$8::timestamptz)
        RETURNING *`,
      [
        req.file.originalname,
        req.file.filename,
        req.file.path,
        req.file.size,
        req.file.mimetype,
        req.user.id,
        req.params.id,
        req.body.expected_updated_at || null
      ]
    );

    if (!result.rows[0]) {
      removeFileIfExists(req.file.path);
      removeFileIfExists(newPreviewPath);
      return res.status(409).json({ error: '文件已被其他人更新，请刷新后重新下载编辑' });
    }

    // 数据库已经指向新文件后再清理旧文件；替换失败时原文件始终保留。
    removeFileIfExists(oldFile.file_path);
    if (isVisioFile(oldFile.original_name)) {
      removeFileIfExists(getVisioPreviewPath(oldFile));
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('File replacement failed:', err);
    if (req.file?.path) removeFileIfExists(req.file.path);
    removeFileIfExists(newPreviewPath);
    res.status(500).json({ error: '文件覆盖失败，原文件未修改' });
  }
});

// PATCH /api/files/:id/toggle-disable - 管理员停用/启用
router.patch('/:id/toggle-disable', auth, adminOnly, async (req, res) => {
  try {
    const result = await db.query(
      'UPDATE files SET is_disabled = NOT is_disabled, updated_at=NOW() WHERE id=$1 RETURNING *',
      [req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// DELETE /api/files/:id
router.delete('/:id', auth, adminOnly, async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM files WHERE id=$1', [req.params.id]);
    const file = result.rows[0];
    if (file) {
      removeFileIfExists(file.file_path);
      if (isVisioFile(file.original_name)) {
        removeFileIfExists(getVisioPreviewPath(file));
      }
    }
    await db.query('DELETE FROM files WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

module.exports = router;
