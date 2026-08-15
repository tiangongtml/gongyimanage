const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, test } = require('node:test');

const TOKEN = 'backend-camera-client-test-token';
const PHOTO = Buffer.alloc(2048, 9);
let server;
let client;

before(async () => {
  server = http.createServer((req, res) => {
    if (req.headers['x-camera-token'] !== TOKEN) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'bad token' }));
    }
    if (req.url === '/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ available: true, device: { serial: 'PHONE01' } }));
    }
    if (req.url === '/capture' && req.method === 'POST') {
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': PHOTO.length,
        'X-Photo-Name': encodeURIComponent('现场照片.jpg'),
        'X-Device-Serial': 'PHONE01'
      });
      return res.end(PHOTO);
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  process.env.CAMERA_BRIDGE_URL = `http://127.0.0.1:${port}`;
  process.env.CAMERA_BRIDGE_TOKEN = TOKEN;
  client = require('../src/services/adbCameraClient');
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
});

test('getCameraStatus forwards the bridge device status', async () => {
  const status = await client.getCameraStatus();
  assert.equal(status.available, true);
  assert.equal(status.device.serial, 'PHONE01');
});

test('captureCameraPhoto returns image bytes and device metadata', async () => {
  const captured = await client.captureCameraPhoto();
  assert.deepEqual(captured.buffer, PHOTO);
  assert.equal(captured.mimeType, 'image/jpeg');
  assert.equal(captured.originalName, '现场照片.jpg');
  assert.equal(captured.deviceSerial, 'PHONE01');
});
