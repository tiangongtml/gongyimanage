import React, { useState, useEffect } from 'react'
import {
  Table, Button, Space, Modal, Form, Input, Select,
  message, Tag, Popconfirm, Typography, DatePicker, InputNumber, Row, Col
} from 'antd'
import { PlusOutlined, AppstoreOutlined, ToolOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

const { Text } = Typography

const statusOptions = [
  { label: '正常', value: 'normal', color: 'success' },
  { label: '维修中', value: 'maintenance', color: 'warning' },
  { label: '已报废', value: 'scrapped', color: 'error' },
]

const maintenanceTypeOptions = [
  { label: '维修', value: 'repair' },
  { label: '保养', value: 'maintenance' },
  { label: '巡检', value: 'inspection' },
]

// Custom fields editor for equipment
function EquipmentCustomFields({ value = [], onChange }) {
  const add = () => onChange([...value, { name: '', value: '' }])
  const update = (i, key, val) => { const c = [...value]; c[i] = { ...c[i], [key]: val }; onChange(c) }
  const remove = (i) => onChange(value.filter((_, idx) => idx !== i))

  return (
    <div>
      {value.map((f, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <Input size="small" placeholder="字段名" value={f.name} onChange={e => update(i, 'name', e.target.value)} style={{ width: 120 }} />
          <Input size="small" placeholder="字段值" value={f.value} onChange={e => update(i, 'value', e.target.value)} style={{ flex: 1 }} />
          <Button danger size="small" onClick={() => remove(i)}>×</Button>
        </div>
      ))}
      <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={add}>添加字段</Button>
    </div>
  )
}

// Maintenance records modal
function MaintenanceModal({ equipmentId, equipmentName, open, onClose }) {
  const [records, setRecords] = useState([])
  const [addModal, setAddModal] = useState(false)
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const load = async () => {
    if (!equipmentId) return
    const res = await api.get(`/equipment/${equipmentId}/maintenance`)
    setRecords(res)
  }

  useEffect(() => { if (open) load() }, [open, equipmentId])

  const handleAdd = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.post(`/equipment/${equipmentId}/maintenance`, {
        ...values,
        start_time: values.start_time?.toISOString(),
        end_time: values.end_time?.toISOString(),
        next_maintenance_date: values.next_maintenance_date?.format('YYYY-MM-DD'),
      })
      message.success('记录已添加')
      setAddModal(false)
      form.resetFields()
      load()
    } catch { message.error('保存失败') }
    finally { setSaving(false) }
  }

  const handleDelete = async (mid) => {
    await api.delete(`/equipment/maintenance/${mid}`)
    message.success('删除成功')
    load()
  }

  const columns = [
    { title: '类型', dataIndex: 'maintenance_type', key: 'maintenance_type', width: 80,
      render: v => { const o = maintenanceTypeOptions.find(t => t.value === v); return o ? <Tag>{o.label}</Tag> : v } },
    { title: '描述', dataIndex: 'description', key: 'description', ellipsis: true },
    { title: '操作人', dataIndex: 'operator', key: 'operator', width: 80 },
    { title: '费用(元)', dataIndex: 'cost', key: 'cost', width: 90 },
    { title: '开始时间', dataIndex: 'start_time', key: 'start_time', width: 130,
      render: v => v ? dayjs(v).format('MM-DD HH:mm') : '-' },
    { title: '结束时间', dataIndex: 'end_time', key: 'end_time', width: 130,
      render: v => v ? dayjs(v).format('MM-DD HH:mm') : '-' },
    { title: '下次保养', dataIndex: 'next_maintenance_date', key: 'next_maintenance_date', width: 110 },
    { title: '备注', dataIndex: 'remark', key: 'remark', ellipsis: true },
    { title: '操作', key: 'actions', width: 70,
      render: (_, r) => (
        <Popconfirm title="确认删除？" onConfirm={() => handleDelete(r.id)}>
          <Button danger size="small">删除</Button>
        </Popconfirm>
      ) }
  ]

  return (
    <Modal
      title={`🔧 维修保养记录 — ${equipmentName}`}
      open={open}
      onCancel={onClose}
      footer={null}
      width="80vw"
    >
      <div style={{ marginBottom: 12, textAlign: 'right' }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setAddModal(true)}>
          添加记录
        </Button>
      </div>
      <Table
        columns={columns}
        dataSource={records}
        rowKey="id"
        size="small"
        pagination={false}
      />

      <Modal
        title="新增维修保养记录"
        open={addModal}
        onOk={handleAdd}
        onCancel={() => setAddModal(false)}
        confirmLoading={saving}
        width={560}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="maintenance_type" label="类型" initialValue="maintenance">
                <Select options={maintenanceTypeOptions} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="operator" label="操作人">
                <Input placeholder="操作人" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="cost" label="费用(元)">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} placeholder="维修/保养描述" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="start_time" label="开始时间">
                <DatePicker showTime style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="end_time" label="结束时间">
                <DatePicker showTime style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="next_maintenance_date" label="下次保养日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </Modal>
  )
}

export default function EquipmentPage() {
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [maintenanceEquip, setMaintenanceEquip] = useState(null)
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await api.get('/equipment', { params: { page, pageSize: 10, search } })
      setData(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchData() }, [page, search])

  const openModal = (record = null) => {
    setEditRecord(record)
    form.setFieldsValue(record
      ? { ...record, custom_fields: record.custom_fields || [] }
      : { equipment_no: '', equipment_name: '', equipment_type: '', location: '', status: 'normal', custom_fields: [] }
    )
    setModalOpen(true)
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      if (editRecord) {
        await api.put(`/equipment/${editRecord.id}`, values)
        message.success('更新成功')
      } else {
        await api.post('/equipment', values)
        message.success('新建成功')
      }
      setModalOpen(false)
      fetchData()
    } catch { message.error('保存失败') }
    finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    await api.delete(`/equipment/${id}`)
    message.success('删除成功')
    fetchData()
  }

  const columns = [
    { title: '设备编号', dataIndex: 'equipment_no', key: 'equipment_no', width: 110 },
    { title: '设备名称', dataIndex: 'equipment_name', key: 'equipment_name', ellipsis: true },
    { title: '设备类型', dataIndex: 'equipment_type', key: 'equipment_type', width: 120 },
    { title: '位置', dataIndex: 'location', key: 'location', width: 120 },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: v => {
        const s = statusOptions.find(o => o.value === v)
        return s ? <Tag color={s.color}>{s.label}</Tag> : v
      }
    },
    {
      title: '扩展信息', key: 'custom_fields',
      render: (_, r) => (r.custom_fields || []).slice(0, 2).map((f, i) => (
        <Tag key={i} color="cyan" style={{ fontSize: 11 }}>{f.name}: {f.value}</Tag>
      ))
    },
    {
      title: '操作', key: 'actions', width: 200,
      render: (_, r) => (
        <Space>
          <Button size="small" type="primary" onClick={() => setMaintenanceEquip(r)}>
            保养记录
          </Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => openModal(r)} />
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
          <div className="icon"><AppstoreOutlined /></div>
          设备管理
        </div>
        <Button
          type="primary" icon={<PlusOutlined />}
          onClick={() => openModal()}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
        >
          新建设备
        </Button>
      </div>

      <div style={{ marginBottom: 16 }}>
        <Input
          placeholder="搜索设备名称、编号..."
          prefix={<AppstoreOutlined />}
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          allowClear
          style={{ width: 300, borderRadius: 8 }}
        />
      </div>

      <div className="ant-table-wrapper">
        <Table
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          pagination={{ total, current: page, pageSize: 10, onChange: setPage, showTotal: t => `共 ${t} 条` }}
        />
      </div>

      {/* Equipment CRUD Modal */}
      <Modal
        title={editRecord ? '编辑设备' : '新建设备'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        confirmLoading={saving}
        width={600}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="equipment_no" label="设备编号">
                <Input placeholder="设备编号" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="equipment_name" label="设备名称" rules={[{ required: true }]}>
                <Input placeholder="设备名称" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="equipment_type" label="设备类型">
                <Input placeholder="如：焊接设备" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="location" label="位置">
                <Input placeholder="如：车间1区" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="status" label="状态" initialValue="normal">
                <Select options={statusOptions} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="custom_fields" label="扩展字段（可自由配置）">
            <EquipmentCustomFields />
          </Form.Item>
        </Form>
      </Modal>

      {/* Maintenance Modal */}
      <MaintenanceModal
        equipmentId={maintenanceEquip?.id}
        equipmentName={maintenanceEquip?.equipment_name}
        open={!!maintenanceEquip}
        onClose={() => setMaintenanceEquip(null)}
      />
    </div>
  )
}
