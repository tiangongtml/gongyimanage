const db = require('../db');

let schemaPromise;

function ensureScanningSchema() {
  if (!schemaPromise) {
    schemaPromise = db.query(`
      CREATE TABLE IF NOT EXISTS scan_records (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
        node_key TEXT NOT NULL,
        node_name VARCHAR(200) NOT NULL,
        inspection_item_key TEXT NOT NULL DEFAULT '',
        inspection_item_name VARCHAR(200),
        barcode VARCHAR(500) NOT NULL,
        product_grade VARCHAR(100),
        manufacturer VARCHAR(200),
        is_rework BOOLEAN NOT NULL DEFAULT false,
        quality_completed_at TIMESTAMPTZ,
        quality_confirmed_at TIMESTAMPTZ,
        operator_id UUID REFERENCES operators(id),
        scanned_by UUID REFERENCES users(id),
        scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_scan_record_barcode
        ON scan_records(batch_id, node_key, inspection_item_key, barcode);
      CREATE INDEX IF NOT EXISTS idx_scan_records_batch_node
        ON scan_records(batch_id, node_key, inspection_item_key, scanned_at DESC);

      ALTER TABLE scan_records
        ADD COLUMN IF NOT EXISTS product_grade VARCHAR(100),
        ADD COLUMN IF NOT EXISTS manufacturer VARCHAR(200),
        ADD COLUMN IF NOT EXISTS is_rework BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS quality_completed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS quality_confirmed_at TIMESTAMPTZ;

      CREATE TABLE IF NOT EXISTS scan_photos (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
        node_key TEXT NOT NULL,
        node_name VARCHAR(200) NOT NULL,
        original_name VARCHAR(500) NOT NULL,
        stored_name VARCHAR(500) NOT NULL,
        file_path VARCHAR(1000) NOT NULL,
        mime_type VARCHAR(100),
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed')),
        captured_by UUID REFERENCES users(id),
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        confirmed_by UUID REFERENCES users(id),
        confirmed_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_scan_photos_batch_node
        ON scan_photos(batch_id, node_key, status, captured_at DESC);

      -- 每个成品条码全局唯一，并在首道工序与具体批次、产品和数量序号绑定。
      CREATE TABLE IF NOT EXISTS batch_barcodes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        barcode VARCHAR(500) NOT NULL UNIQUE,
        batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
        product_id UUID REFERENCES products(id) ON DELETE SET NULL,
        seq_no INTEGER NOT NULL,
        bound_by UUID REFERENCES users(id),
        bound_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (batch_id, seq_no),
        UNIQUE (batch_id, barcode)
      );
      CREATE INDEX IF NOT EXISTS idx_batch_barcodes_batch
        ON batch_barcodes(batch_id, seq_no);

      -- 质量检验按“条码 × 工序 × 检验内容”逐条留痕；名称和内容做快照，
      -- 即使后续修改质检模板，历史记录仍然可读。
      CREATE TABLE IF NOT EXISTS quality_check_results (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
        node_key TEXT NOT NULL,
        node_name VARCHAR(200) NOT NULL,
        barcode VARCHAR(500) NOT NULL,
        inspection_id UUID NOT NULL,
        item_id UUID NOT NULL,
        content_id UUID NOT NULL,
        item_name VARCHAR(200) NOT NULL,
        content_snapshot TEXT NOT NULL,
        remark TEXT,
        item_sort_order INTEGER,
        content_sort_order INTEGER,
        status VARCHAR(20) NOT NULL DEFAULT 'uninspected'
          CHECK (status IN ('uninspected','qualified','unqualified','concession')),
        inspected_operator_id UUID REFERENCES operators(id),
        inspected_by UUID REFERENCES users(id),
        inspected_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (batch_id, node_key, barcode, content_id)
      );
      CREATE INDEX IF NOT EXISTS idx_quality_check_results_lookup
        ON quality_check_results(batch_id, node_key, barcode, status);

      ALTER TABLE quality_check_results
        ADD COLUMN IF NOT EXISTS inspected_operator_id UUID REFERENCES operators(id),
        ADD COLUMN IF NOT EXISTS item_sort_order INTEGER,
        ADD COLUMN IF NOT EXISTS content_sort_order INTEGER,
        ADD COLUMN IF NOT EXISTS remark TEXT;

      -- 旧版只有“已检验”，升级后将历史已检验记录视为“合格”。先移除旧约束再迁移，
      -- 最后重建四状态约束，确保已有部署也能平滑升级。
      ALTER TABLE quality_check_results
        DROP CONSTRAINT IF EXISTS quality_check_results_status_check;
      UPDATE quality_check_results SET status='qualified' WHERE status='inspected';
      ALTER TABLE quality_check_results
        ADD CONSTRAINT quality_check_results_status_check
        CHECK (status IN ('uninspected','qualified','unqualified','concession'));

      ALTER TABLE quality_check_results
        ALTER COLUMN status SET DEFAULT 'qualified';
    `).catch(err => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

module.exports = { ensureScanningSchema };
