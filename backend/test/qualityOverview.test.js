const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

const db = require('../src/db');
const originalQuery = db.query;
let calls;
let handler;

before(() => {
  db.query = async (sql, params = []) => {
    calls.push({ sql, params });
    if (sql.includes('COUNT(*) OVER()')) {
      return {
        rows: [{
          batch_id: 'batch-1', node_key: 'node-1', node_name: '回板检验',
          barcode: 'GY260637280001V14', product_model: 'P-01', operator_name: '张三',
          status: 'unqualified', detail_count: 4, completed_count: 3,
          updated_at: '2026-08-06T06:00:00.000Z', full_count: 2
        }]
      };
    }
    return { rows: [{ nodes: ['回板检验'], operators: ['张三'] }] };
  };
  const router = require('../src/routes/quality');
  const layer = router.stack.find(item => item.route?.path === '/overview');
  handler = layer.route.stack[layer.route.stack.length - 1].handle;
});

after(() => { db.query = originalQuery; });

test('质检概览按条码、操作人员和节点筛选，并优先判定不合格', async () => {
  calls = [];
  let payload;
  await handler(
    {
      query: {
        page: '2', pageSize: '20', barcode: 'GY2606',
        operator: '张三', node: '回板检验'
      }
    },
    { json(value) { payload = value; return this; } },
    error => { throw error; }
  );

  const overviewCall = calls.find(call => call.sql.includes('COUNT(*) OVER()'));
  assert.deepEqual(overviewCall.params, ['%GY2606%', '张三', '回板检验', 20, 20]);
  assert.ok(
    overviewCall.sql.indexOf("status='unqualified'")
      < overviewCall.sql.indexOf("status='uninspected'"),
    '不合格判定应优先于未完成判定'
  );
  assert.match(overviewCall.sql, /inspection_operator_row\.name/);
  assert.doesNotMatch(overviewCall.sql, /scanner_row/);
  assert.equal(payload.total, 2);
  assert.equal(payload.data[0].status, 'unqualified');
  assert.deepEqual(payload.filter_options, { nodes: ['回板检验'], operators: ['张三'] });
});
