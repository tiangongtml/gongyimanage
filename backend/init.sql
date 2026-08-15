-- =============================================================
-- 制造管理系统数据库初始化脚本
-- =============================================================

-- 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- =============================================================
-- 用户与权限
-- =============================================================
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    display_name VARCHAR(100),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 工艺管理 - 产品信息
-- =============================================================
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_number VARCHAR(100),         -- 项目号
    project_code VARCHAR(100),           -- 项目编号
    model VARCHAR(200),                  -- 规格型号/产品型号
    custom_fields JSONB DEFAULT '[]',    -- 扩展字段 [{name, value, type}]
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 工艺管理 - 业务流程
-- =============================================================
CREATE TABLE IF NOT EXISTS process_flows (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(200) DEFAULT '默认业务流程',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS process_flow_nodes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    flow_id UUID NOT NULL REFERENCES process_flows(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    name VARCHAR(200) NOT NULL,           -- 节点名称
    is_start BOOLEAN DEFAULT false,       -- 是否为第一个节点
    start_date DATE,                      -- 开始日期（仅第一节点）
    quantity INTEGER,                     -- 数量（仅第一节点）
    duration_rule JSONB DEFAULT '{"type":"fixed","days":3}',
    -- duration_rule 结构:
    -- fixed: {"type":"fixed","days":N}
    -- tiered: {"type":"tiered","base_qty":10,"base_days":3,"extra_per_qty":1}
    -- custom: {"type":"custom","formula":"..."}
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 工艺管理 - 工艺流程图
-- =============================================================
CREATE TABLE IF NOT EXISTS craft_flows (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(200) DEFAULT '默认工艺流程',
    flow_json JSONB DEFAULT '{"nodes":[],"edges":[]}',  -- React Flow 完整 JSON
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 文件管理
-- =============================================================
CREATE TABLE IF NOT EXISTS files (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    original_name VARCHAR(500) NOT NULL,
    stored_name VARCHAR(500) NOT NULL,
    file_path VARCHAR(1000) NOT NULL,
    file_size BIGINT,
    mime_type VARCHAR(100),
    product_name VARCHAR(200),           -- 关联产品名称（文本，便于查询）
    tags VARCHAR(500),
    is_disabled BOOLEAN DEFAULT false,   -- 管理员停用标志
    uploaded_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_files_product_name ON files USING gin(to_tsvector('simple', COALESCE(product_name, '')));
CREATE INDEX IF NOT EXISTS idx_files_original_name ON files USING gin(to_tsvector('simple', original_name));

-- =============================================================
-- 操作人管理
-- =============================================================
CREATE TABLE IF NOT EXISTS operators (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    department VARCHAR(100),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 生产计划
-- =============================================================
CREATE TABLE IF NOT EXISTS production_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_name VARCHAR(200) NOT NULL,
    product_id UUID REFERENCES products(id),
    process_flow_id UUID REFERENCES process_flows(id),
    quantity INTEGER NOT NULL,
    start_date DATE NOT NULL,
    estimated_end_date DATE,
    current_node_index INTEGER DEFAULT 0,  -- 当前进行中的节点
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','cancelled')),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_plan_nodes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES production_plans(id) ON DELETE CASCADE,
    node_id UUID REFERENCES process_flow_nodes(id),
    node_name VARCHAR(200) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    planned_start_date DATE,
    planned_end_date DATE,
    actual_start_date DATE,
    actual_end_date DATE,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 生产记录
-- =============================================================
CREATE TABLE IF NOT EXISTS production_batches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    batch_no VARCHAR(100),               -- 批次号
    product_id UUID REFERENCES products(id),
    craft_flow_id UUID REFERENCES craft_flows(id),
    product_model VARCHAR(200),          -- 产品型号（冗余存储便于查询）
    total_quantity INTEGER NOT NULL,
    operator_ids JSONB DEFAULT '[]',
    status VARCHAR(50) DEFAULT 'in_progress',
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 每个批次中每个数量序号对应每个工艺节点的记录行
CREATE TABLE IF NOT EXISTS production_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
    seq_no INTEGER NOT NULL,             -- 数量序号 1..N
    node_index INTEGER NOT NULL,         -- 工艺节点序号
    node_name VARCHAR(200) NOT NULL,
    barcode VARCHAR(500),                -- 一维码
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ,
    operator_id UUID REFERENCES operators(id),
    remark TEXT,
    is_locked BOOLEAN DEFAULT false,     -- 上层节点未填一维码时锁定
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 扫码作业（独立于原生产记录，便于扫码枪和手机照片协同）
-- =============================================================
CREATE TABLE IF NOT EXISTS scan_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
    node_key TEXT NOT NULL,
    node_name VARCHAR(200) NOT NULL,
    inspection_item_key TEXT NOT NULL DEFAULT '',
    inspection_item_name VARCHAR(200),
    barcode VARCHAR(500) NOT NULL,
    product_grade VARCHAR(100),           -- 产品等级（军品、民品或自定义）
    manufacturer VARCHAR(200),            -- 生产厂家
    is_rework BOOLEAN NOT NULL DEFAULT false, -- 是否为返工后的再次检验
    quality_completed_at TIMESTAMPTZ,     -- 本条码完成本质检工序的时间
    quality_confirmed_at TIMESTAMPTZ,     -- 人工确认并生成报告的时间
    operator_id UUID REFERENCES operators(id),
    scanned_by UUID REFERENCES users(id),
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_scan_record_barcode
    ON scan_records(batch_id, node_key, inspection_item_key, barcode);
CREATE INDEX IF NOT EXISTS idx_scan_records_batch_node
    ON scan_records(batch_id, node_key, inspection_item_key, scanned_at DESC);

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

-- 首工序建立全局唯一条码与生产批次、产品、数量序号的绑定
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

-- =============================================================
-- 质量检验
-- =============================================================
CREATE TABLE IF NOT EXISTS quality_inspections (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_process VARCHAR(100) NOT NULL,  -- 检验工序
    product_spec VARCHAR(200),           -- 产品规格
    product_no VARCHAR(200),             -- 产品号
    barcode VARCHAR(500),                -- 一维码
    inspection_items JSONB DEFAULT '[]', -- 旧版兼容字段；项目与内容现存于下方关系表
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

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

-- 每个产品条码在质量工序下逐条记录检验内容状态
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
    remark TEXT,                          -- 本条检验内容的备注
    item_sort_order INTEGER,
    content_sort_order INTEGER,
    status VARCHAR(20) NOT NULL DEFAULT 'uninspected'
        CHECK (status IN ('uninspected','qualified','unqualified','concession')),
    inspected_operator_id UUID REFERENCES operators(id), -- 页面顶部选择的现场操作人员
    inspected_by UUID REFERENCES users(id),
    inspected_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (batch_id, node_key, barcode, content_id)
);

CREATE INDEX IF NOT EXISTS idx_quality_check_results_lookup
    ON quality_check_results(batch_id, node_key, barcode, status);

-- =============================================================
-- 设备管理
-- =============================================================
CREATE TABLE IF NOT EXISTS equipment (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    equipment_no VARCHAR(100),
    equipment_name VARCHAR(200) NOT NULL,
    equipment_type VARCHAR(100),
    location VARCHAR(200),
    status VARCHAR(50) DEFAULT 'normal' CHECK (status IN ('normal','maintenance','scrapped')),
    custom_fields JSONB DEFAULT '[]',    -- 开放字段
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS equipment_maintenance (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    equipment_id UUID NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
    maintenance_type VARCHAR(50) DEFAULT 'repair' CHECK (maintenance_type IN ('repair','maintenance','inspection')),
    description TEXT,
    cost NUMERIC(12,2),
    operator VARCHAR(100),
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ,
    next_maintenance_date DATE,
    remark TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 返修模块
-- =============================================================
CREATE TABLE IF NOT EXISTS repairs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_no VARCHAR(200) NOT NULL,    -- 产品编号
    product_model VARCHAR(200),
    barcode VARCHAR(500),
    repair_reason TEXT,
    repair_content TEXT,
    operator VARCHAR(100),
    repair_date DATE,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed')),
    remark TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 初始数据
-- =============================================================

-- 密码: admin123 (bcrypt hash)
INSERT INTO users (username, password_hash, role, display_name) VALUES
('admin', '$2a$10$pWuova3XOGyd9rSDo8kciOK9PUvn63ZHzfos79j98IxjYPq/rQJWu', 'admin', '系统管理员'),
('user1', '$2a$10$pWuova3XOGyd9rSDo8kciOK9PUvn63ZHzfos79j98IxjYPq/rQJWu', 'user', '普通用户')
ON CONFLICT (username) DO NOTHING;

-- 示例操作人
INSERT INTO operators (name, department) VALUES
('张伟', '生产部'),
('李娜', '质检部'),
('王芳', '装配部'),
('刘洋', '焊接部')
ON CONFLICT DO NOTHING;

-- 示例设备
INSERT INTO equipment (equipment_no, equipment_name, equipment_type, location, status) VALUES
('EQ-001', '自动焊接机 A', '焊接设备', '车间 1 区', 'normal'),
('EQ-002', '点胶机 B', '点胶设备', '车间 2 区', 'normal'),
('EQ-003', '测试仪 C', '测试设备', '质检区', 'maintenance')
ON CONFLICT DO NOTHING;
