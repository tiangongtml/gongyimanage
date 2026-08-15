import React, { useState, useEffect } from 'react'
import {
  Table, Button, Space, Input, Modal, Form, Select, DatePicker,
  message, Tag, Popconfirm, Typography, Timeline, Divider
} from 'antd'
import { PlusOutlined, RetweetOutlined, EditOutlined, DeleteOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

const { Text } = Typography

const statusOptions = [
  { label: '待处理', value: 'pending', color: 'default' },
  { label: '处理中', value: 'in_progress', color: 'processing' },
  { label: '已完成', value: 'completed', color: 'success' },
]

export default function RepairPage() {
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [searchNo, setSearchNo] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [historyRecord, setHistoryRecord] = useState(null)
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await api.get('/repairs', { params: { page, pageSize: 10, product_no: searchNo } })
      setData(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchData() }, [page, searchNo])

  const openModal = (record = null) => {
    setEditRecord(record)
    form.setFieldsValue(record
      ? { ...record, repair_date: record.repair_date ? dayjs(record.repair_date) : null }
      : { product_no: '', product_model: '', barcode: '', repair_reason: '', repair_content: '', operator: '', repair_date: dayjs(), status: 'pending', remark: '' }
    )
    setModalOpen(true)
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const payload = { ...values, repair_date: values.repair_date?.format('YYYY-MM-DD') }
      if (editRecord) {
        await api.put(`/repairs/${editRecord.id}`, payload)
        message.success('更新成功')
      } else {
        await api.post('/repairs', payload)
        message.success('新建成功')
      }
      setModalOpen(false)
      fetchData()
    } catch { message.error('保存失败') }
    finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    await api.delete(`/repairs/${id}`)
    message.success('删除成功')
    fetchData()
  }

  // Group by product_no to show history
  const getHistory = (productNo) => {
    return data.filter(r => r.product_no === productNo).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  }

  const columns = [
    { title: '产品编号', dataIndex: 'product_no', key: 'product_no', width: 130,
      render: (v, r) => (
        <a onClick={() => setHistoryRecord(r)} style={{ color: '#5b8dee', fontWeight: 500 }}>{v}</a>
      )
    },
    { title: '产品型号', dataIndex: 'product_model', key: 'product_model', width: 120 },
    { title: '一维码', dataIndex: 'barcode', key: 'barcode', width: 110 },
    { title: '返修原因', dataIndex: 'repair_reason', key: 'repair_reason', ellipsis: true },
    { title: '返修内容', dataIndex: 'repair_content', key: 'repair_content', ellipsis: true },
    { title: '操作人', dataIndex: 'operator', key: 'operator', width: 80 },
    { title: '返修日期', dataIndex: 'repair_date', key: 'repair_date', width: 110 },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: v => {
        const s = statusOptions.find(o => o.value === v)
        return s ? <Tag color={s.color}>{s.label}</Tag> : v
      }
    },
    {
      title: '操作', key: 'actions', width: 140,
      render: (_, r) => (
        <Space>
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
          <div className="icon"><RetweetOutlined /></div>
          返修模块
        </div>
        <Button
          type="primary" icon={<PlusOutlined />}
          onClick={() => openModal()}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
        >
          新建返修记录
        </Button>
      </div>

      <div style={{ marginBottom: 16 }}>
        <Input
          placeholder="按产品编号搜索..."
          prefix={<SearchOutlined style={{ color: '#5b8dee' }} />}
          value={searchNo}
          onChange={e => { setSearchNo(e.target.value); setPage(1) }}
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

      {/* Create / Edit Modal */}
      <Modal
        title={editRecord ? '编辑返修记录' : '新建返修记录'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        confirmLoading={saving}
        width={600}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <div style={{ display: 'flex', gap: 12 }}>
            <Form.Item name="product_no" label="产品编号" style={{ flex: 1 }} rules={[{ required: true }]}>
              <Input placeholder="产品编号" />
            </Form.Item>
            <Form.Item name="product_model" label="产品型号" style={{ flex: 1 }}>
              <Input placeholder="产品型号" />
            </Form.Item>
            <Form.Item name="barcode" label="一维码" style={{ flex: 1 }}>
              <Input placeholder="一维码" />
            </Form.Item>
          </div>
          <Form.Item name="repair_reason" label="返修原因">
            <Input.TextArea rows={2} placeholder="请输入返修原因" />
          </Form.Item>
          <Form.Item name="repair_content" label="返修内容">
            <Input.TextArea rows={3} placeholder="请详细描述返修内容" />
          </Form.Item>
          <div style={{ display: 'flex', gap: 12 }}>
            <Form.Item name="operator" label="操作人" style={{ flex: 1 }}>
              <Input placeholder="操作人" />
            </Form.Item>
            <Form.Item name="repair_date" label="返修日期" style={{ flex: 1 }}>
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="status" label="状态" style={{ flex: 1 }}>
              <Select options={statusOptions} />
            </Form.Item>
          </div>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} placeholder="备注信息" />
          </Form.Item>
        </Form>
      </Modal>

      {/* History Modal */}
      <Modal
        title={`返修历史 — 产品编号: ${historyRecord?.product_no}`}
        open={!!historyRecord}
        onCancel={() => setHistoryRecord(null)}
        footer={null}
        width={560}
      >
        {historyRecord && (
          <Timeline
            items={getHistory(historyRecord.product_no).map(r => ({
              color: r.status === 'completed' ? 'green' : r.status === 'in_progress' ? 'blue' : 'gray',
              children: (
                <div style={{ padding: '8px 12px', background: '#f8fafc', borderRadius: 8, marginBottom: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text strong>{r.repair_date || '-'}</Text>
                    <Tag color={statusOptions.find(s => s.value === r.status)?.color}>{statusOptions.find(s => s.value === r.status)?.label}</Tag>
                  </div>
                  <div style={{ color: '#5b8dee', fontSize: 12 }}>原因：{r.repair_reason || '-'}</div>
                  <div style={{ color: '#1a2332', fontSize: 12 }}>内容：{r.repair_content || '-'}</div>
                  <div style={{ color: '#8b9ab5', fontSize: 11, marginTop: 4 }}>
                    操作人：{r.operator || '-'} · 一维码：{r.barcode || '-'}
                  </div>
                  {r.remark && <div style={{ color: '#8b9ab5', fontSize: 11 }}>备注：{r.remark}</div>}
                </div>
              )
            }))}
          />
        )}
      </Modal>
    </div>
  )
}
