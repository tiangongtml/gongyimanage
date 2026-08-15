async function initializeQualityChecks(client, {
  context, node, template, barcode, operatorId = null, userId = null, resetExisting = false
}) {
  if (!template) return [];
  for (let itemIndex = 0; itemIndex < template.items.length; itemIndex += 1) {
    const item = template.items[itemIndex];
    for (let contentIndex = 0; contentIndex < item.contents.length; contentIndex += 1) {
      const content = item.contents[contentIndex];
      await client.query(
        `INSERT INTO quality_check_results
          (batch_id, node_key, node_name, barcode, inspection_id, item_id, content_id,
           item_name, content_snapshot, item_sort_order, content_sort_order,
           status, inspected_operator_id, inspected_by, inspected_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'qualified',$12,$13,NOW())
         ON CONFLICT (batch_id, node_key, barcode, content_id) DO UPDATE
           SET status=CASE WHEN $14 THEN 'qualified' ELSE quality_check_results.status END,
               remark=CASE WHEN $14 THEN NULL ELSE quality_check_results.remark END,
               inspected_operator_id=CASE WHEN $14 THEN EXCLUDED.inspected_operator_id ELSE quality_check_results.inspected_operator_id END,
               inspected_by=CASE WHEN $14 THEN EXCLUDED.inspected_by ELSE quality_check_results.inspected_by END,
               inspected_at=CASE WHEN $14 THEN EXCLUDED.inspected_at ELSE quality_check_results.inspected_at END,
               updated_at=CASE WHEN $14 THEN NOW() ELSE quality_check_results.updated_at END`,
        [
          context.task.id, node.key, node.name, barcode, template.source_id,
          item.item_id, content.content_id, item.name, content.content,
          itemIndex, contentIndex, operatorId, userId, resetExisting
        ]
      );
    }
  }
}

async function listQualityChecks(client, batchId) {
  const result = await client.query(
    `SELECT result_row.*,
            COALESCE(inspection_operator_row.name, scan_operator_row.name) AS inspected_operator_name
       FROM quality_check_results result_row
       LEFT JOIN operators inspection_operator_row ON inspection_operator_row.id=result_row.inspected_operator_id
       LEFT JOIN scan_records record_row
         ON record_row.batch_id=result_row.batch_id
        AND record_row.node_key=result_row.node_key
        AND record_row.barcode=result_row.barcode
        AND record_row.inspection_item_key=''
       LEFT JOIN operators scan_operator_row ON scan_operator_row.id=record_row.operator_id
      WHERE result_row.batch_id=$1
      ORDER BY result_row.node_key, result_row.barcode,
               result_row.item_sort_order NULLS LAST,
               result_row.content_sort_order NULLS LAST,
               result_row.created_at, result_row.id`,
    [batchId]
  );
  return result.rows;
}

module.exports = { initializeQualityChecks, listQualityChecks };
