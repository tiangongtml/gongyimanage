const db = require('../db');

let schemaPromise;

function ensureQualitySchema() {
  if (!schemaPromise) {
    schemaPromise = db.query(`
      CREATE TABLE IF NOT EXISTS quality_inspection_items (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        inspection_id UUID NOT NULL REFERENCES quality_inspections(id) ON DELETE CASCADE,
        item_name VARCHAR(200) NOT NULL,
        scan_key TEXT NOT NULL DEFAULT uuid_generate_v4()::text,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (inspection_id, scan_key)
      );

      CREATE INDEX IF NOT EXISTS idx_quality_inspection_items_inspection
        ON quality_inspection_items(inspection_id, sort_order);

      CREATE TABLE IF NOT EXISTS quality_inspection_contents (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        item_id UUID NOT NULL REFERENCES quality_inspection_items(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_quality_inspection_contents_item
        ON quality_inspection_contents(item_id, sort_order);

      -- 将旧版 JSON 中的检验项目迁移到关系表。scan_key 沿用旧版“序号:名称”格式，
      -- 这样已经产生的扫码记录仍然可以正确匹配。
      INSERT INTO quality_inspection_items (inspection_id, item_name, scan_key, sort_order)
      SELECT qi.id,
             BTRIM(source.item->>'item_name'),
             (source.ordinality - 1)::text || ':' || BTRIM(source.item->>'item_name'),
             source.ordinality - 1
        FROM quality_inspections qi
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(qi.inspection_items) = 'array'
               THEN qi.inspection_items ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS source(item, ordinality)
       WHERE BTRIM(COALESCE(source.item->>'item_name', '')) <> ''
         AND NOT EXISTS (
           SELECT 1 FROM quality_inspection_items existing
            WHERE existing.inspection_id = qi.id
         );

      -- 旧版的“检验结果”原样保留为该项目的第一条“检验内容”。
      INSERT INTO quality_inspection_contents (item_id, content, sort_order)
      SELECT item_row.id, BTRIM(source.item->>'result'), 0
        FROM quality_inspections qi
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(qi.inspection_items) = 'array'
               THEN qi.inspection_items ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS source(item, ordinality)
        JOIN quality_inspection_items item_row
          ON item_row.inspection_id = qi.id
         AND item_row.sort_order = source.ordinality - 1
       WHERE BTRIM(COALESCE(source.item->>'result', '')) <> ''
         AND NOT EXISTS (
           SELECT 1 FROM quality_inspection_contents existing
            WHERE existing.item_id = item_row.id
         );
    `).catch(err => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

module.exports = { ensureQualitySchema };
