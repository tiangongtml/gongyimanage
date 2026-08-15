const fs = require('node:fs/promises');
const path = require('node:path');

const STATUS_LABELS = {
  uninspected: '未检验',
  qualified: '合格',
  unqualified: '不合格',
  concession: '让步'
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function displayValue(value, fallback = '') {
  const text = String(value ?? '').trim();
  return escapeHtml(text || fallback);
}

function orderedCheckGroups(checks) {
  const orderedChecks = checks
    .map((check, originalIndex) => ({ check, originalIndex }))
    .sort((left, right) => {
      const leftItemOrder = Number.isInteger(left.check.item_sort_order)
        ? left.check.item_sort_order : Number.MAX_SAFE_INTEGER;
      const rightItemOrder = Number.isInteger(right.check.item_sort_order)
        ? right.check.item_sort_order : Number.MAX_SAFE_INTEGER;
      if (leftItemOrder !== rightItemOrder) return leftItemOrder - rightItemOrder;

      const leftContentOrder = Number.isInteger(left.check.content_sort_order)
        ? left.check.content_sort_order : Number.MAX_SAFE_INTEGER;
      const rightContentOrder = Number.isInteger(right.check.content_sort_order)
        ? right.check.content_sort_order : Number.MAX_SAFE_INTEGER;
      if (leftContentOrder !== rightContentOrder) return leftContentOrder - rightContentOrder;
      return left.originalIndex - right.originalIndex;
    });
  const groups = new Map();

  for (const { check } of orderedChecks) {
    const itemKey = check.item_id || `name:${String(check.item_name || '').trim()}`;
    if (!groups.has(itemKey)) {
      groups.set(itemKey, { itemName: check.item_name, checks: [] });
    }
    groups.get(itemKey).checks.push(check);
  }
  return [...groups.values()];
}

function formatDateTimeString(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);

  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('zh-CN', {
      timeZone: process.env.QUALITY_REPORT_TIMEZONE || 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(d).map(part => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function renderQualityInspectionWorkbook(header, checks, options = {}) {
  let globalSeq = 0;
  const rows = orderedCheckGroups(checks).flatMap(group => {
    globalSeq += 1;
    const currentSeq = globalSeq;
    return group.checks.map((check, checkIndex) => `
        <tr>
          ${checkIndex === 0
            ? `<td class="seq" rowspan="${group.checks.length}">${currentSeq}</td>
               <td class="quality-item" rowspan="${group.checks.length}">${displayValue(group.itemName)}</td>`
            : ''}
          <td class="content" colspan="4">${displayValue(check.content_snapshot)}</td>
          <td class="status" colspan="2">${displayValue(STATUS_LABELS[check.status] || check.status)}</td>
          <td class="remark">${displayValue(check.remark, '')}</td>
        </tr>`);
  }).join('');

  const operatorName = header.operator_name || header.operator_id || '';
  const nodeTitle = header.node_name ? `${header.node_name}检验记录表` : '单板检验记录表';
  const scanTimeVal = options.scanTime || options.completionTime || header.scanned_at || header.quality_confirmed_at || header.quality_completed_at;
  const confirmTimeStr = formatDateTimeString(scanTimeVal);

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8">
  <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
  <x:Name>${escapeHtml(header.node_name || '质检记录')}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
  </x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    @media print {
      body { margin: 0; }
      table { page-break-after: auto; }
      tr { page-break-inside: avoid; }
    }
    body { font-family: "SimSun", "Microsoft YaHei", sans-serif; font-size: 12px; color: #000; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    td, th {
      border: 1px solid #000;
      padding: 6px 8px;
      vertical-align: middle;
      text-align: center;
      mso-number-format: "\\@";
      word-wrap: break-word;
    }
    .title {
      font-size: 18px;
      font-weight: bold;
      text-align: center;
      height: 38px;
      line-height: 38px;
    }
    .label {
      font-weight: bold;
      background: #f2f2f2;
      text-align: center;
    }
    .seq {
      text-align: center;
      font-weight: bold;
    }
    .quality-item {
      text-align: center;
      font-weight: bold;
    }
    .content {
      text-align: left;
      white-space: pre-wrap;
    }
    .status {
      text-align: center;
      font-weight: bold;
    }
    .remark {
      text-align: left;
    }
  </style>
</head>
<body>
  <table>
    <colgroup>
      <col style="width: 50px;" />
      <col style="width: 130px;" />
      <col style="width: 90px;" />
      <col style="width: 90px;" />
      <col style="width: 90px;" />
      <col style="width: 90px;" />
      <col style="width: 75px;" />
      <col style="width: 40px;" />
      <col style="width: 120px;" />
    </colgroup>
    <tr>
      <td class="title" colspan="9">${escapeHtml(nodeTitle)}</td>
    </tr>
    <tr>
      <td class="label">检验人员</td>
      <td>${displayValue(operatorName)}</td>
      <td class="label">规格型号</td>
      <td colspan="3">${displayValue(header.product_model)}</td>
      <td class="label">产品等级</td>
      <td colspan="2">${displayValue(header.product_grade)}</td>
    </tr>
    <tr>
      <td class="label">检验日期</td>
      <td>${displayValue(confirmTimeStr)}</td>
      <td class="label">产品编号</td>
      <td colspan="3">${displayValue(header.barcode)}</td>
      <td class="label">生产厂家</td>
      <td colspan="2">${displayValue(header.manufacturer)}</td>
    </tr>
    <tr>
      <th>序号</th>
      <th>检验项目</th>
      <th colspan="4">检验内容</th>
      <th colspan="2">检验结果</th>
      <th>备注</th>
    </tr>
    ${rows}
  </table>
</body>
</html>`;
}

function safePathSegment(value, fallback = '未命名节点') {
  const safe = String(value || fallback)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return safe || fallback;
}

function formatCompletedTime(value, timeZone = process.env.QUALITY_REPORT_TIMEZONE || 'Asia/Shanghai') {
  const date = value ? new Date(value) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(safeDate).map(part => [part.type, part.value])
  );
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

function qualityReportLocation(header, completionTime, options = {}) {
  const nodeFolder = safePathSegment(header.node_name);
  const barcode = safePathSegment(header.barcode, '无条码');
  const time = formatCompletedTime(completionTime || header.quality_completed_at);
  const reworkSuffix = header.is_rework ? '_已返工' : '';
  const filename = `${nodeFolder}_${time}_${barcode}${reworkSuffix}.xls`;
  const rootDir = options.rootDir || process.env.QUALITY_REPORT_DIR || (
    process.platform === 'win32' ? 'C:\\质检记录报告' : path.join(process.cwd(), 'quality-reports')
  );
  const displayRoot = options.displayRoot || process.env.QUALITY_REPORT_DISPLAY_ROOT || 'C:\\质检记录报告';
  return {
    nodeFolder,
    filename,
    directory: path.join(rootDir, nodeFolder),
    absolutePath: path.join(rootDir, nodeFolder, filename),
    displayPath: path.win32.join(displayRoot, nodeFolder, filename)
  };
}

async function saveQualityInspectionWorkbook(header, checks, options = {}) {
  if (!checks.length || checks.some(check => check.status === 'uninspected')) {
    const error = new Error('仍有未检验明细，暂不能生成质检记录');
    error.status = 409;
    throw error;
  }
  const location = qualityReportLocation(header, options.completionTime, options);
  const workbook = renderQualityInspectionWorkbook(header, checks);
  const buffer = Buffer.from(`\uFEFF${workbook}`, 'utf8');
  await fs.mkdir(location.directory, { recursive: true });
  await fs.writeFile(location.absolutePath, buffer);
  return { ...location, buffer };
}

module.exports = {
  STATUS_LABELS,
  formatCompletedTime,
  qualityReportLocation,
  renderQualityInspectionWorkbook,
  safePathSegment,
  saveQualityInspectionWorkbook
};
