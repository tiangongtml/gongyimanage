const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const db = require('../src/db');
const originalQuery = db.query;
let capturedQueries;
let handler;
let confirmHandler;
let remarkHandler;
let currentStatus;
let allComplete;
let reportDir;
let originalReportDir;
let originalDisplayRoot;
const OPERATOR_ID = '11111111-1111-4111-8111-111111111111';

before(() => {
  reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-report-test-'));
  originalReportDir = process.env.QUALITY_REPORT_DIR;
  originalDisplayRoot = process.env.QUALITY_REPORT_DISPLAY_ROOT;
  process.env.QUALITY_REPORT_DIR = reportDir;
  process.env.QUALITY_REPORT_DISPLAY_ROOT = 'C:\\质检记录报告';
  db.query = async (sql, params) => {
    capturedQueries.push({ sql, params });
    if (sql.includes('WITH previous AS')) {
      currentStatus = params[0];
      return {
        rows: [{
          id: params[3], status: params[0], batch_id: 'batch-01',
          node_key: 'quality-node', barcode: '12345678901234567'
        }]
      };
    }
    if (sql.includes('COUNT(*)::int AS total_count')) {
      return {
        rows: [{
          total_count: 2,
          uninspected_count: allComplete && currentStatus !== 'uninspected' ? 0 : 1
        }]
      };
    }
    if (sql.includes('SET remark=$1')) {
      return { rows: [{ id: params[1], remark: params[0] }] };
    }
    if (sql.includes('SET quality_completed_at=COALESCE')) {
      return { rows: [{ quality_completed_at: '2026-08-06T05:45:01.000Z' }] };
    }
    if (sql.includes('FROM scan_records record_row')) {
      return {
        rows: [{
          node_name: '回板检验', barcode: '12345678901234567',
          batch_no: 'B-01', product_model: 'P-01', total_quantity: 2
        }]
      };
    }
    if (sql.includes('SELECT result_row.item_id, result_row.item_name')) {
      return {
        rows: [{
          item_id: 'item-1', item_name: '外观', content_snapshot: '表面完好',
          item_sort_order: 0, content_sort_order: 0,
          status: 'qualified', inspected_at: '2026-08-06T05:45:01.000Z'
        }]
      };
    }
    return { rows: [] };
  };
  const router = require('../src/routes/scanningQualityChecks');
  handler = router.stack.find(layer => layer.route?.path === '/:id').route.stack[0].handle;
  confirmHandler = router.stack.find(layer => layer.route?.path === '/confirm').route.stack[0].handle;
  remarkHandler = router.stack.find(layer => layer.route?.path === '/:id/remark').route.stack[0].handle;
});

after(() => {
  db.query = originalQuery;
  fs.rmSync(reportDir, { recursive: true, force: true });
  if (originalReportDir === undefined) delete process.env.QUALITY_REPORT_DIR;
  else process.env.QUALITY_REPORT_DIR = originalReportDir;
  if (originalDisplayRoot === undefined) delete process.env.QUALITY_REPORT_DISPLAY_ROOT;
  else process.env.QUALITY_REPORT_DISPLAY_ROOT = originalDisplayRoot;
});

async function updateStatus(status, completed = false, operatorId = OPERATOR_ID) {
  capturedQueries = [];
  allComplete = completed;
  let responseStatus = 200;
  let payload;
  await handler(
    {
      body: {
        status, operator_id: operatorId,
        product_grade: '军品', manufacturer: '示例制造厂'
      },
      params: { id: 'check-01' }, user: { id: 'user-01' }
    },
    {
      status(code) { responseStatus = code; return this; },
      json(value) { payload = value; return this; }
    }
  );
  return { responseStatus, payload };
}

test('合格状态会记录检验人员和检验时间，但不会自动生成报告', async () => {
  const response = await updateStatus('qualified', true);
  assert.equal(response.responseStatus, 200);
  assert.deepEqual(capturedQueries[0].params.slice(0, 4), ['qualified', true, 'user-01', 'check-01']);
  assert.match(capturedQueries[0].sql, /inspected_by=\$3/);
  assert.match(capturedQueries[0].sql, /inspected_operator_id=\$9/);
  assert.equal(capturedQueries[0].params[8], OPERATOR_ID);
  assert.equal(response.payload.completed, true);
  assert.equal(response.payload.confirmation_cleared, true);
  assert.equal(fs.readdirSync(reportDir).length, 0);
});

test('恢复未检验时清空检验人员和检验时间', async () => {
  const response = await updateStatus('uninspected');
  assert.equal(response.responseStatus, 200);
  assert.deepEqual(capturedQueries[0].params.slice(0, 4), ['uninspected', false, null, 'check-01']);
  assert.equal(response.payload.completed, false);
  assert.equal(response.payload.confirmation_cleared, true);
});

test('旧版已检验状态不再允许写入', async () => {
  const response = await updateStatus('inspected');
  assert.equal(response.responseStatus, 400);
  assert.equal(response.payload.error, '检验状态不正确');
});

test('提交质检结论前必须选择页面顶部的操作人员', async () => {
  const response = await updateStatus('qualified', false, null);
  assert.equal(response.responseStatus, 400);
  assert.equal(response.payload.error, '请先在页面上方选择操作人员');
  assert.equal(capturedQueries.length, 0);
});

test('备注单独保存，不会改变检验结论', async () => {
  capturedQueries = [];
  let responseStatus = 200;
  let payload;
  await remarkHandler(
    { body: { remark: '外观边缘需复检' }, params: { id: 'check-01' } },
    { status(code) { responseStatus = code; return this; }, json(value) { payload = value; return this; } }
  );
  const query = capturedQueries.find(item => item.sql.includes('SET remark=$1'));
  assert.deepEqual(query.params, ['外观边缘需复检', 'check-01']);
  assert.equal(responseStatus, 200);
  assert.equal(payload.remark, '外观边缘需复检');
});

test('确认全部质检结论后才会生成报告', async () => {
  const originalConnect = db.connect;
  const clientCalls = [];
  db.connect = async () => ({
    async query(sql, params = []) {
      clientCalls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
      if (sql.includes('SELECT id') && sql.includes('FROM scan_records')) return { rows: [{ id: 'record-01' }] };
      if (sql.includes('SELECT id, status') && sql.includes('quality_check_results')) {
        return { rows: [{ id: 'check-01', status: 'qualified' }] };
      }
      if (sql.includes('SET operator_id=$4')) {
        return { rows: [{ quality_completed_at: '2026-08-06T05:45:01.000Z' }] };
      }
      return { rows: [] };
    },
    release() {}
  });
  capturedQueries = [];
  let responseStatus = 200;
  let payload;
  try {
    await confirmHandler(
      {
        body: {
          batch_id: 'batch-01', node_key: 'quality-node', barcode: '12345678901234567',
          operator_id: OPERATOR_ID, product_grade: '军品', manufacturer: '示例制造厂'
        },
        user: { id: 'user-01' }
      },
      {
        status(code) { responseStatus = code; return this; },
        json(value) { payload = value; return this; }
      }
    );
  } finally {
    db.connect = originalConnect;
  }
  assert.equal(responseStatus, 200);
  assert.equal(payload.confirmed, true);
  assert.equal(payload.saved, true);
  assert.ok(clientCalls.some(call => call.sql.includes('quality_confirmed_at=NOW()')));
  assert.equal(fs.existsSync(path.join(
    reportDir, '回板检验', '回板检验_20260806-134501_12345678901234567.xls'
  )), true);
});
