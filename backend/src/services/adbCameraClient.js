const CAMERA_BRIDGE_URL = String(process.env.CAMERA_BRIDGE_URL || 'http://host.docker.internal:3010').replace(/\/$/, '');
const CAMERA_BRIDGE_TOKEN = process.env.CAMERA_BRIDGE_TOKEN || 'mes-camera-local-change-me';
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

class CameraClientError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}

async function bridgeRequest(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 45000);
  try {
    const response = await fetch(`${CAMERA_BRIDGE_URL}${path}`, {
      method: options.method || 'GET',
      headers: {
        'X-Camera-Token': CAMERA_BRIDGE_TOKEN,
        ...(options.headers || {})
      },
      body: options.body,
      signal: controller.signal
    });
    if (!response.ok) {
      let message = `手机拍照服务返回错误（${response.status}）`;
      try {
        const payload = await response.json();
        if (payload?.error) message = payload.error;
      } catch {
        // 非 JSON 错误由统一消息处理。
      }
      throw new CameraClientError(message, response.status >= 400 && response.status < 500 ? response.status : 503);
    }
    return response;
  } catch (err) {
    if (err instanceof CameraClientError) throw err;
    if (err.name === 'AbortError') throw new CameraClientError('手机拍照超时，请确认手机已解锁', 504);
    throw new CameraClientError('无法连接 Windows 手机拍照服务，请确认桥接程序已启动', 503);
  } finally {
    clearTimeout(timer);
  }
}

async function getCameraStatus() {
  const response = await bridgeRequest('/status', { timeoutMs: 12000 });
  return response.json();
}

async function captureCameraPhoto() {
  const response = await bridgeRequest('/capture', { method: 'POST', timeoutMs: 50000 });
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_PHOTO_BYTES) throw new CameraClientError('手机照片超过 25MB', 413);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_PHOTO_BYTES) throw new CameraClientError('手机返回的照片文件无效或过大', 502);
  const encodedName = response.headers.get('x-photo-name') || '';
  const encodedSerial = response.headers.get('x-device-serial') || '';
  return {
    buffer,
    mimeType: response.headers.get('content-type') || 'image/jpeg',
    originalName: encodedName ? decodeURIComponent(encodedName) : `adb-camera-${Date.now()}.jpg`,
    deviceSerial: encodedSerial ? decodeURIComponent(encodedSerial) : ''
  };
}

module.exports = { CameraClientError, captureCameraPhoto, getCameraStatus };
