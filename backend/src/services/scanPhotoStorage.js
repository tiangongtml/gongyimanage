const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const UPLOAD_ROOT = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
const PHOTO_DIR = path.join(UPLOAD_ROOT, 'scan-photos');

if (!fs.existsSync(PHOTO_DIR)) fs.mkdirSync(PHOTO_DIR, { recursive: true });

function extensionForMimeType(mimeType, originalName = '') {
  const originalExtension = path.extname(originalName || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(originalExtension)) return originalExtension;
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  return '.jpg';
}

async function saveCapturedPhoto(buffer, { mimeType, originalName }) {
  const storedName = `${uuidv4()}${extensionForMimeType(mimeType, originalName)}`;
  const filePath = path.join(PHOTO_DIR, storedName);
  await fs.promises.writeFile(filePath, buffer, { flag: 'wx' });
  return { storedName, filePath };
}

async function removePhotoFile(filePath) {
  if (!filePath) return;
  try { await fs.promises.unlink(filePath); } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

function photoJson(row) {
  return {
    ...row,
    url: `/uploads/scan-photos/${encodeURIComponent(row.stored_name)}`
  };
}

module.exports = { PHOTO_DIR, photoJson, removePhotoFile, saveCapturedPhoto };
