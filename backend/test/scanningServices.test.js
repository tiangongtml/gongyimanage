const test = require('node:test');
const assert = require('node:assert/strict');
const { requireBindingForNode } = require('../src/services/barcodeBinding');
const { initializeQualityChecks, listQualityChecks } = require('../src/services/qualityCheckService');

function context() {
  return {
    task: { id: 'batch-1', product_id: 'product-1', total_quantity: 2 },
    nodes: [
      { key: 'first', name: '首工序', index: 0 },
      { key: 'second', name: '后续工序', index: 1 }
    ]
  };
}

test('首工序为新条码分配数量序号并同步生产记录', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM batch_barcodes binding') && sql.includes('FOR UPDATE')) return { rows: [] };
      if (sql.includes('FROM generate_series')) return { rows: [{ seq_no: 1 }] };
      if (sql.includes('INSERT INTO batch_barcodes')) {
        return { rows: [{ barcode: '12345678901234567', batch_id: 'batch-1', seq_no: 1 }] };
      }
      return { rows: [], rowCount: 1 };
    }
  };

  const result = await requireBindingForNode(client, {
    context: context(),
    node: context().nodes[0],
    barcode: '12345678901234567',
    userId: 'user-1',
    operatorId: 'operator-1'
  });

  assert.equal(result.isNew, true);
  assert.equal(result.binding.seq_no, 1);
  assert.equal(calls.filter(call => call.sql.includes('UPDATE production_records')).length, 2);
});

test('未在首工序绑定的条码不能进入后续工序', async () => {
  const client = {
    async query(sql) {
      if (sql.includes('FROM batch_barcodes binding')) return { rows: [] };
      if (sql.includes('FROM scan_records')) return { rows: [] };
      return { rows: [] };
    }
  };

  await assert.rejects(
    requireBindingForNode(client, {
      context: context(),
      node: context().nodes[1],
      barcode: '12345678901234567',
      userId: 'user-1'
    }),
    error => error.status === 409 && error.message.includes('首道工序')
  );
});

test('首节点扫描已存在的一维码时提示一维码重复', async () => {
  const client = {
    async query(sql) {
      if (sql.includes('FROM batch_barcodes binding') && sql.includes('FOR UPDATE')) {
        return {
          rows: [{
            id: 'binding-1', barcode: '12345678901234567',
            batch_id: 'batch-1', batch_no: 'B-01', seq_no: 1
          }]
        };
      }
      return { rows: [] };
    }
  };

  await assert.rejects(
    requireBindingForNode(client, {
      context: context(),
      node: context().nodes[0],
      barcode: '12345678901234567',
      userId: 'user-1'
    }),
    error => error.status === 409 && error.message === '一维码重复'
  );
});

test('质量模板中的每条检验内容都会生成独立状态记录', async () => {
  const inserts = [];
  const client = {
    async query(sql, params) {
      if (sql.includes('INSERT INTO quality_check_results')) inserts.push({ sql, params });
      return { rows: [] };
    }
  };
  const template = {
    source_id: 'inspection-1',
    items: [
      {
        item_id: 'item-1',
        name: '三防漆检查',
        contents: [
          { content_id: 'content-1', content: '颜色及密度均匀' },
          { content_id: 'content-2', content: '防护器件内部不得有漆' }
        ]
      }
    ]
  };

  await initializeQualityChecks(client, {
    context: context(),
    node: context().nodes[1],
    template,
    barcode: '12345678901234567',
    operatorId: 'operator-1',
    userId: 'user-1'
  });

  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map(item => item.params[6]), ['content-1', 'content-2']);
  assert.deepEqual(inserts.map(item => item.params.slice(9, 11)), [[0, 0], [0, 1]]);
  assert.ok(inserts.every(item => item.params[11] === 'operator-1' && item.params[12] === 'user-1'));
  assert.ok(inserts.every(item => item.params[13] === false));
  assert.match(inserts[0].sql, /VALUES \([^)]*'qualified'/);
  assert.match(inserts[0].sql, /ON CONFLICT .*DO UPDATE/s);
});

test('返工重新扫码时会要求将已有检验明细重置为默认合格', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    }
  };
  await initializeQualityChecks(client, {
    context: context(),
    node: context().nodes[1],
    barcode: '12345678901234567',
    operatorId: 'operator-1',
    userId: 'user-1',
    resetExisting: true,
    template: {
      source_id: 'inspection-1',
      items: [{
        item_id: 'item-1', name: '外观',
        contents: [{ content_id: 'content-1', content: '表面完好' }]
      }]
    }
  });
  assert.equal(calls[0].params[13], true);
  assert.match(calls[0].sql, /remark=CASE WHEN \$14 THEN NULL/);
});

test('扫码质检明细显示现场操作人员，不使用系统登录人员', async () => {
  let capturedSql = '';
  const client = {
    async query(sql) {
      capturedSql = sql;
      return { rows: [] };
    }
  };

  await listQualityChecks(client, 'batch-1');

  assert.match(capturedSql, /inspected_operator_name/);
  assert.match(capturedSql, /LEFT JOIN operators inspection_operator_row/);
  assert.doesNotMatch(capturedSql, /LEFT JOIN users/);
});
