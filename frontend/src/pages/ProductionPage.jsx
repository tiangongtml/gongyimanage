import React, { useState, useEffect, useRef } from 'react'
import {
  Table, Button, Space, Select, Modal, Form, Input,
  DatePicker, message, Tag, Tooltip, Popconfirm, Typography,
  Tabs, InputNumber, TimePicker, Drawer, Divider, Row, Col, Badge
} from 'antd'
import {
  PlusOutlined, PlayCircleOutlined, UserAddOutlined,
  EditOutlined, DeleteOutlined, LockOutlined, UnlockOutlined
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

const { Text, Title } = Typography

// ---- Operator Manager Modal ----
function OperatorManager({ open, onClose }) {
  const [operators, setOperators] = useState([])
  const [newName, setNewName] = useState('')
  const [newDept, setNewDept] = useState('')

  const load = async () => {
    const res = await api.get('/production/operators')
    setOperators(res)
  }

  useEffect(() => { if (open) load() }, [open])

  const add = async () => {
    if (!newName) return
    await api.post('/production/operators', { name: newName, department: newDept })
    setNewName(''); setNewDept('')
    load()
  }

  const remove = async (id) => {
    await api.delete(`/production/operators/${id}`)
    load()
  }

  return (
    <Modal
      title="操作人管理"
      open={open}
      onCancel={onClose}
      footer={null}
      width={480}
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <Input placeholder="姓名" value={newName} onChange={e => setNewName(e.target.value)} style={{ flex: 1 }} />
        <Input placeholder="部门" value={newDept} onChange={e => setNewDept(e.target.value)} style={{ width: 100 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={add}>添加</Button>
      </div>
      {operators.map(op => (
        <div key={op.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
          <div>
            <Text strong>{op.name}</Text>
            {op.department && <Tag style={{ marginLeft: 8 }}>{op.department}</Tag>}
          </div>
          <Popconfirm title="确认删除？" onConfirm={() => remove(op.id)}>
            <Button danger size="small">删除</Button>
          </Popconfirm>
        </div>
      ))}
    </Modal>
  )
}

// ---- Batch Detail (production record table) ----
function BatchDetailModal({ batchId, open, onClose }) {
  const [batch, setBatch] = useState(null)
  const [operators, setOperators] = useState([])
  const [editingId, setEditingId] = useState(null)
  const [editValues, setEditValues] = useState({})
  const [saving, setSaving] = useState(false)

  const load = async () => {
    if (!batchId) return
    const [b, ops] = await Promise.all([
      api.get(`/production/batches/${batchId}`),
      api.get('/production/operators')
    ])
    setBatch(b)
    setOperators(ops)
  }

  useEffect(() => { if (open) load() }, [open, batchId])

  if (!batch) return null

  const records = batch.records || []
  // Group by seq_no
  const seqGroups = [...new Set(records.map(r => r.seq_no))].sort((a, b) => a - b)
  const nodeNames = [...new Map(records.map(r => [r.node_index, r.node_name])).entries()]
    .sort(([a], [b]) => a - b)
    .map(([, name]) => name)

  const startEdit = (record) => {
    if (record.is_locked) { message.warning('请先填写上一节点的一维码'); return }
    setEditingId(record.id)
    setEditValues({
      barcode: record.barcode || '',
      start_time: record.start_time ? dayjs(record.start_time) : null,
      end_time: record.end_time ? dayjs(record.end_time) : null,
      operator_id: record.operator_id || null,
      remark: record.remark || '',
    })
  }

  const saveEdit = async () => {
    setSaving(true)
    try {
      await api.patch(`/production/records/${editingId}`, {
        ...editValues,
        start_time: editValues.start_time?.toISOString(),
        end_time: editValues.end_time?.toISOString(),
      })
      message.success('保存成功')
      setEditingId(null)
      load()
    } catch (err) { message.error(err?.error || '保存失败') }
    finally { setSaving(false) }
  }

  return (
    <Modal
      title={`生产记录 — ${batch.product_model} (批次: ${batch.batch_no || '-'})`}
      open={open}
      onCancel={() => { setEditingId(null); onClose() }}
      footer={null}
      width="90vw"
      style={{ top: 20 }}
    >
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#f8fafc' }}>
              <th style={{ padding: '8px 12px', border: '1px solid #e8edf5', textAlign: 'left', width: 50 }}>序号</th>
              {nodeNames.map((name, i) => (
                <th key={i} style={{ padding: '8px 12px', border: '1px solid #e8edf5', minWidth: 200 }}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {seqGroups.map(seq => {
              const seqRecords = records.filter(r => r.seq_no === seq).sort((a, b) => a.node_index - b.node_index)
              return (
                <tr key={seq} className={seqRecords[0]?.is_locked ? 'row-locked' : ''}>
                  <td style={{ padding: '8px 12px', border: '1px solid #e8edf5', textAlign: 'center', fontWeight: 600 }}>
                    #{seq}
                  </td>
                  {seqRecords.map(rec => {
                    const isEditing = editingId === rec.id
                    return (
                      <td key={rec.id} style={{ padding: '8px 12px', border: '1px solid #e8edf5', verticalAlign: 'top' }}>
                        {rec.is_locked ? (
                          <div style={{ color: '#ccc', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <LockOutlined /> 待解锁
                          </div>
                        ) : isEditing ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <Input size="small" placeholder="一维码" value={editValues.barcode}
                              onChange={e => setEditValues(v => ({ ...v, barcode: e.target.value }))} />
                            <DatePicker showTime size="small" value={editValues.start_time} placeholder="开始时间"
                              onChange={v => setEditValues(ev => ({ ...ev, start_time: v }))} />
                            <DatePicker showTime size="small" value={editValues.end_time} placeholder="结束时间"
                              onChange={v => setEditValues(ev => ({ ...ev, end_time: v }))} />
                            <Select size="small" placeholder="操作人" value={editValues.operator_id}
                              onChange={v => setEditValues(ev => ({ ...ev, operator_id: v }))}
                              options={operators.map(o => ({ label: o.name, value: o.id }))} />
                            <Input size="small" placeholder="备注" value={editValues.remark}
                              onChange={e => setEditValues(v => ({ ...v, remark: e.target.value }))} />
                            <Space size={4}>
                              <Button size="small" type="primary" loading={saving} onClick={saveEdit}>保存</Button>
                              <Button size="small" onClick={() => setEditingId(null)}>取消</Button>
                            </Space>
                          </div>
                        ) : (
                          <div onClick={() => startEdit(rec)} style={{ cursor: 'pointer', minHeight: 36 }}>
                            {rec.barcode ? (
                              <div>
                                <Tag color="green" style={{ fontSize: 11 }}>{rec.barcode}</Tag>
                                <div style={{ color: '#8b9ab5', fontSize: 11, marginTop: 2 }}>
                                  {rec.operator_name && `👤 ${rec.operator_name}`}
                                  {rec.start_time && ` · ${dayjs(rec.start_time).format('MM-DD HH:mm')}`}
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: '#c0cce0' }}>点击填写...</span>
                            )}
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

// ---- Main Production Page ----
export default function ProductionPage() {
  const [batches, setBatches] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [createModal, setCreateModal] = useState(false)
  const [operatorModal, setOperatorModal] = useState(false)
  const [detailBatchId, setDetailBatchId] = useState(null)
  const [products, setProducts] = useState([])
  const [craftFlows, setCraftFlows] = useState([])
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [batchNoAutoGenerated, setBatchNoAutoGenerated] = useState(true)
  const [editingBatch, setEditingBatch] = useState(null)
  const createModalRequestRef = useRef(0)

  const fetchBatches = async () => {
    setLoading(true)
    try {
      const res = await api.get('/production/batches', { params: { page, pageSize: 10 } })
      setBatches(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchBatches() }, [page])

  const onProductChange = async (productId) => {
    form.setFieldValue('craft_flow_id', undefined)
    const product = (await api.get('/products', { params: { pageSize: 100 } })).data
      .find(p => p.id === productId)
    if (product) form.setFieldValue('product_model', product.model)
    const flows = await api.get(`/products/${productId}/craft-flows`)
    setCraftFlows(flows)
  }

  const handleCreate = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.post('/production/batches', {
        ...values,
        auto_generate_batch_no: batchNoAutoGenerated
      })
      message.success('批次创建成功')
      setCreateModal(false)
      form.resetFields()
      fetchBatches()
    } catch (err) { message.error(err?.error || '创建失败') }
    finally { setSaving(false) }
  }

  const openEditModal = async (batch) => {
    setEditingBatch(batch)
    form.resetFields()
    let loadedProducts = products
    if (loadedProducts.length === 0) {
      const res = await api.get('/products', { params: { pageSize: 100 } })
      loadedProducts = res.data
      setProducts(loadedProducts)
    }
    if (batch.product_id) {
      const flows = await api.get(`/products/${batch.product_id}/craft-flows`)
      setCraftFlows(flows)
    }
    form.setFieldsValue({
      batch_no: batch.batch_no,
      product_id: batch.product_id,
      craft_flow_id: batch.craft_flow_id,
      product_model: batch.product_model,
      total_quantity: batch.total_quantity
    })
  }

  const handleEdit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.put(`/production/batches/${editingBatch.id}`, values)
      message.success('批次修改成功')
      setEditingBatch(null)
      form.resetFields()
      fetchBatches()
    } catch (err) { message.error(err?.error || '修改失败') }
    finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    await api.delete(`/production/batches/${id}`)
    message.success('删除成功')
    fetchBatches()
  }

  const openCreateModal = async () => {
    const requestId = ++createModalRequestRef.current
    form.resetFields()
    setBatchNoAutoGenerated(true)
    setCreateModal(true)
    try {
      const result = await api.get('/production/batches/next-number')
      if (requestId === createModalRequestRef.current) {
        form.setFieldValue('batch_no', result.batch_no)
      }
    } catch {
      message.warning('自动批次号生成失败，请手动填写')
      setBatchNoAutoGenerated(false)
    }
  }

  const columns = [
    { title: '批次号', dataIndex: 'batch_no', key: 'batch_no', width: 120 },
    { title: '产品型号', dataIndex: 'product_model', key: 'product_model', ellipsis: true },
    { title: '总数量', dataIndex: 'total_quantity', key: 'total_quantity', width: 80, render: v => <Tag color="blue">{v}</Tag> },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 100,
      render: v => <Tag color={v === 'completed' ? 'success' : 'processing'}>{v === 'completed' ? '已完成' : '进行中'}</Tag>
    },
    {
      title: '创建时间', dataIndex: 'created_at', key: 'created_at', width: 160,
      render: v => dayjs(v).format('YYYY-MM-DD HH:mm')
    },
    {
      title: '操作', key: 'actions', width: 250,
      render: (_, r) => (
        <Space size={6}>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEditModal(r)}>编辑</Button>
          <Button type="primary" size="small" onClick={() => setDetailBatchId(r.id)}>查看记录</Button>
          <Popconfirm title="确认删除？" onConfirm={() => handleDelete(r.id)}>
            <Button danger size="small">删除</Button>
          </Popconfirm>
        </Space>
      )
    }
  ]

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-title">
          <div className="icon"><PlayCircleOutlined /></div>
          生产模块
        </div>
        <Space>
          <Button icon={<UserAddOutlined />} onClick={() => setOperatorModal(true)}>
            操作人管理
          </Button>
          <Button
            type="primary" icon={<PlusOutlined />}
            onClick={openCreateModal}
            style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
          >
            新建生产批次
          </Button>
        </Space>
      </div>

      <div className="ant-table-wrapper">
        <Table
          columns={columns}
          dataSource={batches}
          rowKey="id"
          loading={loading}
          pagination={{ total, current: page, pageSize: 10, onChange: setPage, showTotal: t => `共 ${t} 条` }}
        />
      </div>

      {/* Create Modal */}
      <Modal
        title="新建生产批次"
        open={createModal}
        onOk={handleCreate}
        onCancel={() => setCreateModal(false)}
        confirmLoading={saving}
        okText="创建"
        cancelText="取消"
        width={520}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="batch_no" label="批次号">
            <Input
              placeholder="正在自动生成批次号"
              onChange={() => setBatchNoAutoGenerated(false)}
            />
          </Form.Item>
          <Form.Item name="product_id" label="选择产品" rules={[{ required: true, message: '请选择产品' }]}>
            <Select
              placeholder="选择产品（点击加载）"
              showSearch
              optionFilterProp="label"
              onChange={onProductChange}
              options={products.map(p => ({ label: `${p.model} (${p.project_number || '-'})`, value: p.id }))}
              onFocus={async () => {
                if (products.length === 0) {
                  const res = await api.get('/products', { params: { pageSize: 100 } })
                  setProducts(res.data)
                }
              }}
            />
          </Form.Item>
          <Form.Item name="craft_flow_id" label="选择工艺流程" rules={[{ required: true, message: '请选择工艺流程' }]}>
            <Select
              placeholder="选择工艺流程"
              options={craftFlows.map(f => ({ label: f.name, value: f.id }))}
              disabled={craftFlows.length === 0}
            />
          </Form.Item>
          <Form.Item name="product_model" label="产品型号">
            <Input placeholder="自动填充产品型号" />
          </Form.Item>
          <Form.Item name="total_quantity" label="生产数量" rules={[{ required: true }]}>
            <InputNumber min={1} style={{ width: '100%' }} placeholder="生产数量" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit Modal */}
      <Modal
        title={`编辑生产批次 — ${editingBatch?.batch_no || ''}`}
        open={!!editingBatch}
        onOk={handleEdit}
        onCancel={() => { setEditingBatch(null); form.resetFields() }}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        width={520}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="batch_no" label="批次号" rules={[{ required: true, message: '请输入批次号' }]}>
            <Input placeholder="请输入批次号" />
          </Form.Item>
          <Form.Item name="product_id" label="选择产品" rules={[{ required: true, message: '请选择产品' }]}>
            <Select
              placeholder="选择产品"
              showSearch
              optionFilterProp="label"
              onChange={onProductChange}
              options={products.map(p => ({ label: `${p.model} (${p.project_number || '-'})`, value: p.id }))}
            />
          </Form.Item>
          <Form.Item name="craft_flow_id" label="选择工艺流程" rules={[{ required: true, message: '请选择工艺流程' }]}>
            <Select
              placeholder="选择工艺流程"
              options={craftFlows.map(f => ({ label: f.name, value: f.id }))}
              disabled={craftFlows.length === 0}
            />
          </Form.Item>
          <Form.Item name="product_model" label="产品型号">
            <Input placeholder="产品型号" />
          </Form.Item>
          <Form.Item name="total_quantity" label="生产数量" rules={[{ required: true, message: '请输入生产数量' }]}>
            <InputNumber min={1} style={{ width: '100%' }} placeholder="生产数量" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Operator Manager */}
      <OperatorManager open={operatorModal} onClose={() => setOperatorModal(false)} />

      {/* Batch Detail */}
      <BatchDetailModal
        batchId={detailBatchId}
        open={!!detailBatchId}
        onClose={() => setDetailBatchId(null)}
      />
    </div>
  )
}
