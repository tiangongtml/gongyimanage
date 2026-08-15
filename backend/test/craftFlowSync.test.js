const test = require('node:test');
const assert = require('node:assert/strict');
const { syncLinkedCraftFlow } = require('../src/services/craftFlowSync');

test('工艺流程保存后刷新关联批次并按节点 ID 同步历史名称', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('UPDATE production_batches')) return { rows: [{ id: 'batch-1' }], rowCount: 1 };
      return { rows: [], rowCount: sql.includes('scan_records') ? 2 : 1 };
    }
  };
  const result = await syncLinkedCraftFlow(client, 'flow-1', {
    nodes: [
      { id: 'node-a', type: 'rect', data: { label: '材料' } },
      { id: 'node-b', type: 'rect', data: { label: '新版回板检验' } }
    ],
    edges: []
  });

  assert.deepEqual(result, { linked_batches: 1, renamed_rows: 8, node_count: 2 });
  assert.equal(calls.filter(call => call.sql.includes('UPDATE scan_records')).length, 2);
  assert.equal(calls.filter(call => call.sql.includes('UPDATE scan_photos')).length, 2);
  assert.equal(calls.filter(call => call.sql.includes('UPDATE quality_check_results')).length, 2);
  assert.deepEqual(calls.at(-1).params, ['新版回板检验', 'node-b', 'flow-1']);
  assert.ok(calls.every(call => !call.sql.includes('DELETE')));
});

test('空流程也会刷新关联批次，使生产作业立即显示为空节点列表', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };
  const result = await syncLinkedCraftFlow(client, 'flow-2', { nodes: [], edges: [] });
  assert.deepEqual(result, { linked_batches: 0, renamed_rows: 0, node_count: 0 });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /UPDATE production_batches/);
});
