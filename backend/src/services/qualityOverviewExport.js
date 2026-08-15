const STATUS_LABELS = {
  completed: '已完成',
  unqualified: '不合格',
  incomplete: '未完成'
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function display(value) {
  const text = String(value ?? '').trim();
  return escapeHtml(text || '-');
}

function chinaTime(value = new Date()) {
  const parsedDate = value instanceof Date ? value : new Date(value);
  const date = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(date).map(part => [part.type, part.value])
  );
  return {
    display: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
    compact: `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`
  };
}

function renderQualityOverviewWorkbook(rows, filters = {}, exportedAt = new Date()) {
  const time = chinaTime(exportedAt);
  const filterText = [
    filters.barcode ? `一维码包含：${filters.barcode}` : '',
    filters.operator ? `操作人员：${filters.operator}` : '',
    filters.node ? `质量节点：${filters.node}` : ''
  ].filter(Boolean).join('；') || '全部记录';
  const bodyRows = rows.map((row, index) => `
    <tr>
      <td>${index + 1}</td>
      <td class="text">${display(row.barcode)}</td>
      <td>${display(row.product_model)}</td>
      <td>${display(row.operator_name)}</td>
      <td>${display(STATUS_LABELS[row.status] || row.status)}</td>
      <td>${display(`${row.completed_count}/${row.detail_count}`)}</td>
      <td>${display(row.node_name)}</td>
      <td>${display(chinaTime(row.updated_at).display)}</td>
    </tr>`).join('');

  return {
    filename: `质检概览_${time.compact}.xls`,
    buffer: Buffer.from(`\uFEFF<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8">
  <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
  <x:Name>质检概览</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
  </x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
  <style>
    body { font-family: "Microsoft YaHei", sans-serif; }
    table { border-collapse: collapse; width: 100%; }
    td, th { border: 1px solid #333; padding: 7px; text-align: left; vertical-align: middle; }
    th { background: #d9e7f7; font-weight: bold; }
    .title { font-size: 20px; font-weight: bold; text-align: center; height: 36px; }
    .meta-label { background: #eaf0f7; font-weight: bold; }
    .text { mso-number-format: "\\@"; }
  </style>
</head>
<body>
  <table>
    <tr><td class="title" colspan="8">质量检验概览</td></tr>
    <tr><td class="meta-label">导出时间</td><td colspan="3">${display(time.display)}</td><td class="meta-label">记录数量</td><td colspan="3">${rows.length}</td></tr>
    <tr><td class="meta-label">筛选条件</td><td colspan="7">${display(filterText)}</td></tr>
    <tr><th>序号</th><th>一维码</th><th>产品型号</th><th>操作人员</th><th>进行状态</th><th>检验进度</th><th>质量检验节点</th><th>更新时间</th></tr>
    ${bodyRows || '<tr><td colspan="8">暂无符合条件的质检记录</td></tr>'}
  </table>
</body>
</html>`, 'utf8')
  };
}

module.exports = { STATUS_LABELS, chinaTime, renderQualityOverviewWorkbook };
