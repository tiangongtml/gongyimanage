const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildOverviewScope,
  listAllOverviewRows
} = require('../src/services/qualityOverviewService');
const { renderQualityOverviewWorkbook } = require('../src/services/qualityOverviewExport');

test('质检概览全量查询沿用页面筛选且不包含分页', async () => {
  const scope = buildOverviewScope({
    barcode: 'GY2606',
    operator: '李娜',
    node: '回板检验'
  });
  assert.deepEqual(scope.params, ['%GY2606%', '李娜', '回板检验']);

  let captured;
  const client = {
    async query(sql, params) {
      captured = { sql, params };
      return {
        rows: [{
          barcode: 'GY260637280001V14', operator_names: ['李娜'], full_count: 99
        }]
      };
    }
  };
  const rows = await listAllOverviewRows(client, {
    barcode: 'GY2606', operator: '李娜', node: '回板检验', page: 9, pageSize: 20
  });

  assert.deepEqual(captured.params, ['%GY2606%', '李娜', '回板检验']);
  assert.doesNotMatch(captured.sql, /\bLIMIT\b|\bOFFSET\b/);
  assert.equal(rows[0].barcode, 'GY260637280001V14');
  assert.equal('operator_names' in rows[0], false);
  assert.equal('full_count' in rows[0], false);
});

test('质检概览导出生成可由 Excel 打开的中文完整表单', () => {
  const report = renderQualityOverviewWorkbook([
    {
      barcode: '00123456789012345', product_model: 'P<01>', operator_name: '李娜',
      status: 'unqualified', completed_count: 4, detail_count: 4,
      node_name: '回板检验', updated_at: '2026-08-06T06:07:08.000Z'
    },
    {
      barcode: '11111111111111111', product_model: 'P-02', operator_name: '-',
      status: 'incomplete', completed_count: 1, detail_count: 3,
      node_name: '终检', updated_at: '2026-08-06T06:07:08.000Z'
    }
  ], { operator: '李娜' }, new Date('2026-08-06T08:09:10.000Z'));

  const html = report.buffer.toString('utf8');
  assert.equal(report.filename, '质检概览_20260806-160910.xls');
  assert.ok(html.startsWith('\uFEFF<!DOCTYPE html>'));
  assert.match(html, /记录数量<\/td><td colspan="3">2<\/td>/);
  assert.match(html, /操作人员：李娜/);
  assert.match(html, /00123456789012345/);
  assert.match(html, /P&lt;01&gt;/);
  assert.match(html, /不合格/);
  assert.match(html, /未完成/);
});
