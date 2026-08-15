const test = require('node:test');
const assert = require('node:assert/strict');
const {
  qualityReportLocation,
  renderQualityInspectionWorkbook
} = require('../src/services/qualityInspectionExport');

test('质检导出包含表头字段、明细和四状态中文名称', () => {
  const workbook = renderQualityInspectionWorkbook(
    {
      barcode: '12345678901234567',
      batch_no: 'B-2026-08',
      product_model: 'P-01',
      total_quantity: 10,
      product_grade: '军品',
      manufacturer: '示例制造厂',
      node_name: '出厂检验'
    },
    [
      { item_name: '外观', content_snapshot: '表面完好', status: 'qualified', remark: '正常' },
      { item_name: '尺寸', content_snapshot: '按图纸测量', status: 'concession' },
      { item_name: '功能', content_snapshot: '通电测试', status: 'unqualified' }
    ]
  );

  for (const expected of [
    '一维码', '批次', '生产任务', '产品型号', '计划数量', '产品等级', '生产厂家',
    '检验项目', '检验内容', '检验状态', '备注', '正常', '合格', '让步', '不合格'
  ]) {
    assert.match(workbook, new RegExp(expected));
  }
  assert.match(workbook, /text-align: left/);
  assert.match(workbook, /mso-number-format/);
});

test('质检导出会转义用户填写的 HTML 内容', () => {
  const workbook = renderQualityInspectionWorkbook(
    { barcode: '<script>', node_name: '检验', product_model: 'P', total_quantity: 1 },
    [{ item_name: '<b>项目</b>', content_snapshot: 'A&B', status: 'qualified' }]
  );

  assert.doesNotMatch(workbook, /<script>/);
  assert.match(workbook, /&lt;script&gt;/);
  assert.match(workbook, /A&amp;B/);
});

test('质检导出按页面顺序归组，并合并相同检验项目', () => {
  const workbook = renderQualityInspectionWorkbook(
    { barcode: '11111111111111111', node_name: '回板检验', product_model: '1', total_quantity: 3 },
    [
      { item_id: 'item-1', item_name: '检1', item_sort_order: 0, content_sort_order: 1, content_snapshot: '明细2', status: 'qualified' },
      { item_id: 'item-1', item_name: '检1', item_sort_order: 0, content_sort_order: 2, content_snapshot: '明细3', status: 'unqualified' },
      { item_id: 'item-2', item_name: '12', item_sort_order: 1, content_sort_order: 0, content_snapshot: '1223', status: 'qualified' },
      { item_id: 'item-1', item_name: '检1', item_sort_order: 0, content_sort_order: 0, content_snapshot: '明细1', status: 'qualified' }
    ]
  );

  assert.match(workbook, /class="quality-item" colspan="2" rowspan="3">检1<\/td>/);
  assert.equal((workbook.match(/>检1<\/td>/g) || []).length, 1);
  assert.ok(workbook.indexOf('明细1') < workbook.indexOf('明细2'));
  assert.ok(workbook.indexOf('明细2') < workbook.indexOf('明细3'));
  assert.ok(workbook.indexOf('明细3') < workbook.indexOf('1223'));
});

test('归档路径按节点、完成时间和一维码生成，并清理 Windows 非法字符', () => {
  const location = qualityReportLocation(
    { node_name: '回板/检验', barcode: 'GY260637280001V14' },
    '2026-08-06T05:45:01.000Z',
    { rootDir: 'D:\\temp', displayRoot: 'C:\\质检记录报告' }
  );

  assert.equal(location.nodeFolder, '回板_检验');
  assert.equal(location.filename, '回板_检验_20260806-134501_GY260637280001V14.xls');
  assert.equal(location.displayPath, 'C:\\质检记录报告\\回板_检验\\回板_检验_20260806-134501_GY260637280001V14.xls');
});

test('返工质检报告文件名追加已返工，正常报告不追加', () => {
  const rework = qualityReportLocation(
    { node_name: '回板检验', barcode: 'GY260637280001V14', is_rework: true },
    '2026-08-06T05:45:01.000Z',
    { rootDir: 'D:\\temp', displayRoot: 'C:\\质检记录报告' }
  );
  const normal = qualityReportLocation(
    { node_name: '回板检验', barcode: 'GY260637280001V14', is_rework: false },
    '2026-08-06T05:45:01.000Z',
    { rootDir: 'D:\\temp', displayRoot: 'C:\\质检记录报告' }
  );

  assert.equal(rework.filename, '回板检验_20260806-134501_GY260637280001V14_已返工.xls');
  assert.equal(normal.filename, '回板检验_20260806-134501_GY260637280001V14.xls');
});
