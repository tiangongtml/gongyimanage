const test = require('node:test');
const assert = require('node:assert/strict');
const { after, before } = require('node:test');

const db = require('../src/db');
const originalQuery = db.query;
let handler;
let calls;

before(() => {
  db.query = async (sql, params = []) => {
    calls.push({ sql, params });
    return { rows: [{ id: 'task-1', batch_no: 'B-01' }] };
  };
  const router = require('../src/routes/scanning');
  handler = router.stack.find(layer => layer.route?.path === '/tasks').route.stack.at(-1).handle;
});

after(() => { db.query = originalQuery; });

test('任务下拉框只读取尚有未完成节点的生产任务', async () => {
  calls = [];
  let payload;
  await handler({}, { json(value) { payload = value; return this; }, status() { return this; } });
  const query = calls[0].sql;
  assert.match(query, /COUNT\(DISTINCT record_row\.barcode\)/);
  assert.match(query, /quality_confirmed_at IS NOT NULL/);
  assert.match(query, /jsonb_array_elements/);
  assert.deepEqual(payload, [{ id: 'task-1', batch_no: 'B-01' }]);
});
