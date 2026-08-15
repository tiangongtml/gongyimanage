const OVERVIEW_CTE = `WITH overview AS (
  SELECT check_row.batch_id,
         check_row.node_key,
         check_row.node_name,
         check_row.barcode,
         COALESCE(product_row.model, batch_row.product_model, '-') AS product_model,
         CASE
           WHEN BOOL_OR(check_row.inspected_operator_id IS NOT NULL) THEN
             COALESCE(
               STRING_AGG(DISTINCT inspection_operator_row.name, '、')
                 FILTER (WHERE inspection_operator_row.name IS NOT NULL),
               '-'
             )
           ELSE COALESCE(MAX(scan_operator_row.name), '-')
         END AS operator_name,
         CASE
           WHEN BOOL_OR(check_row.inspected_operator_id IS NOT NULL) THEN
             COALESCE(
               ARRAY_AGG(DISTINCT inspection_operator_row.name::text)
                 FILTER (WHERE inspection_operator_row.name IS NOT NULL),
               ARRAY[]::text[]
             )
           ELSE
             COALESCE(
               ARRAY_AGG(DISTINCT scan_operator_row.name::text)
                 FILTER (WHERE scan_operator_row.name IS NOT NULL),
               ARRAY[]::text[]
             )
         END AS operator_names,
         CASE
           WHEN BOOL_OR(check_row.status='unqualified') THEN 'unqualified'
           WHEN BOOL_OR(check_row.status='uninspected') THEN 'incomplete'
           ELSE 'completed'
         END AS status,
         COUNT(*)::int AS detail_count,
         COUNT(*) FILTER (WHERE check_row.status<>'uninspected')::int AS completed_count,
         MAX(check_row.updated_at) AS updated_at
    FROM quality_check_results check_row
    JOIN production_batches batch_row ON batch_row.id=check_row.batch_id
    LEFT JOIN products product_row ON product_row.id=batch_row.product_id
    LEFT JOIN scan_records record_row
      ON record_row.batch_id=check_row.batch_id
     AND record_row.node_key=check_row.node_key
     AND record_row.barcode=check_row.barcode
     AND record_row.inspection_item_key=''
    LEFT JOIN operators scan_operator_row ON scan_operator_row.id=record_row.operator_id
    LEFT JOIN operators inspection_operator_row ON inspection_operator_row.id=check_row.inspected_operator_id
   GROUP BY check_row.batch_id, check_row.node_key, check_row.node_name, check_row.barcode,
            product_row.model, batch_row.product_model
)`;

function buildOverviewScope(source = {}) {
  const filters = [];
  const params = [];
  const addFilter = (sql, value, fuzzy = false) => {
    const normalized = String(value || '').trim();
    if (!normalized) return;
    params.push(fuzzy ? `%${normalized}%` : normalized);
    filters.push(sql.replace('?', `$${params.length}`));
  };
  addFilter('overview.barcode ILIKE ?', source.barcode, true);
  addFilter('? = ANY(overview.operator_names)', source.operator);
  addFilter('overview.node_name = ?', source.node);
  return {
    params,
    whereClause: filters.length ? `WHERE ${filters.join(' AND ')}` : ''
  };
}

function publicRows(rows) {
  return rows.map(({ full_count, operator_names, ...row }) => row);
}

async function listOverviewPage(client, source = {}) {
  const safePage = Math.max(1, parseInt(source.page, 10) || 1);
  const safePageSize = Math.min(100, Math.max(1, parseInt(source.pageSize, 10) || 20));
  const scope = buildOverviewScope(source);
  const result = await client.query(
    `${OVERVIEW_CTE}
     SELECT overview.*, COUNT(*) OVER()::int AS full_count
       FROM overview
       ${scope.whereClause}
      ORDER BY overview.updated_at DESC, overview.barcode
      LIMIT $${scope.params.length + 1} OFFSET $${scope.params.length + 2}`,
    [...scope.params, safePageSize, (safePage - 1) * safePageSize]
  );
  return {
    rows: publicRows(result.rows),
    total: Number(result.rows[0]?.full_count || 0)
  };
}

async function listAllOverviewRows(client, source = {}) {
  const scope = buildOverviewScope(source);
  const result = await client.query(
    `${OVERVIEW_CTE}
     SELECT overview.*
       FROM overview
       ${scope.whereClause}
      ORDER BY overview.updated_at DESC, overview.barcode`,
    scope.params
  );
  return publicRows(result.rows);
}

async function listOverviewFilterOptions(client) {
  const result = await client.query(
    `${OVERVIEW_CTE}
     SELECT
       COALESCE((
         SELECT jsonb_agg(node_name ORDER BY node_name)
           FROM (SELECT DISTINCT node_name FROM overview WHERE TRIM(node_name)<>'') nodes
       ), '[]'::jsonb) AS nodes,
       COALESCE((
         SELECT jsonb_agg(operator_name ORDER BY operator_name)
           FROM (
             SELECT DISTINCT operator_value.operator_name
               FROM overview
               CROSS JOIN LATERAL UNNEST(overview.operator_names) AS operator_value(operator_name)
           ) operators
          WHERE operator_name IS NOT NULL AND TRIM(operator_name)<>''
       ), '[]'::jsonb) AS operators`
  );
  return result.rows[0] || { nodes: [], operators: [] };
}

module.exports = {
  OVERVIEW_CTE,
  buildOverviewScope,
  listAllOverviewRows,
  listOverviewFilterOptions,
  listOverviewPage
};
