import React, { useState, useEffect } from 'react'
import { Routes, Route, useNavigate } from 'react-router-dom'
import {
  Table, Button, Space, Input, Modal, Form, message,
  Popconfirm, Tooltip, Typography
} from 'antd'
import {
  PlusOutlined, SearchOutlined, EditOutlined, DeleteOutlined,
  ArrowRightOutlined, ToolOutlined
} from '@ant-design/icons'
import api from '../utils/api'
import ProductFlowPage from './ProductFlowPage'

const { Text } = Typography

const getCustomFields = (fields) => Array.isArray(fields) ? fields : []
const getCustomFieldName = (field) => String(field?.name ?? '').trim()
const getCustomFieldValue = (record, fieldName) => {
  const values = getCustomFields(record.custom_fields)
    .filter(field => getCustomFieldName(field) === fieldName)
    .map(field => field?.value)
    .filter(value => value !== undefined && value !== null && String(value).trim() !== '')

  return values.length > 0 ? values.join(' / ') : null
}

// Custom field editor inside product form
function CustomFieldsEditor({ value = [], onChange }) {
  const addField = () => onChange([...value, { name: '', value: '', type: 'text' }])
  const updateField = (i, key, val) => {
    const copy = [...value]
    copy[i] = { ...copy[i], [key]: val }
    onChange(copy)
  }
  const removeField = (i) => onChange(value.filter((_, idx) => idx !== i))

  return (
    <div>
      {value.map((field, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
          <Input
            placeholder="字段名称"
            value={field.name}
            onChange={e => updateField(i, 'name', e.target.value)}
            style={{ width: 120 }}
          />
          <Input
            placeholder="字段值"
            value={field.value}
            onChange={e => updateField(i, 'value', e.target.value)}
            style={{ flex: 1 }}
          />
          <Button danger size="small" onClick={() => removeField(i)}>删除</Button>
        </div>
      ))}
      <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={addField}>
        添加自定义字段
      </Button>
    </div>
  )
}

// Product list page
function ProductListPage() {
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [form] = Form.useForm()
  const navigate = useNavigate()

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await api.get('/products', { params: { search, page, pageSize: 10 } })
      setData(res.data)
      setTotal(res.total)
    } catch {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [search, page])

  const openModal = (record = null) => {
    setEditRecord(record)
    form.setFieldsValue(record
      ? { ...record, custom_fields: record.custom_fields || [] }
      : { project_number: '', project_code: '', model: '', custom_fields: [] }
    )
    setModalOpen(true)
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    try {
      if (editRecord) {
        await api.put(`/products/${editRecord.id}`, values)
        message.success('更新成功')
      } else {
        await api.post('/products', values)
        message.success('新建成功')
      }
      setModalOpen(false)
      fetchData()
    } catch {
      message.error('保存失败')
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/products/${id}`)
      message.success('删除成功')
      fetchData()
    } catch {
      message.error('删除失败')
    }
  }

  const customFieldNames = Array.from(new Set(
    data.flatMap(record => getCustomFields(record.custom_fields)
      .map(getCustomFieldName)
      .filter(Boolean))
  ))

  const customFieldColumns = customFieldNames.map(fieldName => ({
    title: fieldName,
    key: `custom_field_${fieldName}`,
    width: 140,
    ellipsis: true,
    render: (_, record) => {
      const value = getCustomFieldValue(record, fieldName)
      return value || <Text type="secondary">-</Text>
    }
  }))

  const columns = [
    { title: '项目号', dataIndex: 'project_number', key: 'project_number', width: 140 },
    { title: '项目编号', dataIndex: 'project_code', key: 'project_code', width: 140 },
    { title: '规格型号', dataIndex: 'model', key: 'model', ellipsis: true },
    ...customFieldColumns,
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      render: v => new Date(v).toLocaleString('zh-CN')
    },
    {
      title: '操作',
      key: 'actions',
      width: 200,
      render: (_, r) => (
        <Space size="small">
          <Button
            type="primary" size="small" icon={<ArrowRightOutlined />}
            onClick={() => navigate(`/craft/flow/${r.id}`)}
          >
            查看流程
          </Button>
          <Tooltip title="编辑">
            <Button size="small" icon={<EditOutlined />} onClick={() => openModal(r)} />
          </Tooltip>
          <Popconfirm title="确认删除？" onConfirm={() => handleDelete(r.id)}>
            <Button danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ]

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-title">
          <div className="icon"><ToolOutlined /></div>
          工艺管理 — 产品信息
        </div>
        <Button
          type="primary" icon={<PlusOutlined />}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
          onClick={() => openModal()}
        >
          新建产品
        </Button>
      </div>

      <div style={{ marginBottom: 16 }}>
        <Input
          placeholder="搜索项目号、项目编号、规格型号..."
          prefix={<SearchOutlined />}
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          style={{ width: 320, borderRadius: 8 }}
          allowClear
        />
      </div>

      <div className="ant-table-wrapper">
        <Table
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          scroll={{ x: 'max-content' }}
          pagination={{ total, current: page, pageSize: 10, onChange: setPage, showTotal: t => `共 ${t} 条` }}
        />
      </div>

      <Modal
        title={editRecord ? '编辑产品' : '新建产品'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        width={640}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <Form.Item name="project_number" label="项目号">
            <Input placeholder="请输入项目号" />
          </Form.Item>
          <Form.Item name="project_code" label="项目编号">
            <Input placeholder="请输入项目编号" />
          </Form.Item>
          <Form.Item name="model" label="规格型号（产品型号）" rules={[{ required: true, message: '请输入规格型号' }]}>
            <Input placeholder="请输入规格型号" />
          </Form.Item>
          <Form.Item name="custom_fields" label="扩展字段（可自由新增）">
            <CustomFieldsEditor />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default function CraftPage() {
  return (
    <Routes>
      <Route index element={<ProductListPage />} />
      <Route path="flow/:productId" element={<ProductFlowPage />} />
    </Routes>
  )
}
