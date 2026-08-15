import React, { useState, useEffect } from 'react'
import {
  Table, Button, Space, Select, Modal, Form, Input,
  DatePicker, InputNumber, message, Tag, Tooltip,
  Popconfirm, Progress, Typography, Timeline, Row, Col
} from 'antd'
import {
  PlusOutlined, CalendarOutlined, DeleteOutlined,
  CheckCircleOutlined, ClockCircleOutlined, ArrowRightOutlined
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

const { Text } = Typography

const formatDate = (value) => value ? dayjs(value).format('YYYY-MM-DD') : '-'

const statusMap = {
  pending: { label: '待开始', color: 'default' },
  in_progress: { label: '进行中', color: 'processing' },
  completed: { label: '已完成', color: 'success' },
  cancelled: { label: '已取消', color: 'error' },
}

function PlanDetailDrawer({ plan, onClose, onRefresh }) {
  if (!plan) return null
  const nodes = plan.plan_nodes || []
  const current = plan.current_node_index || 0
  const completedCount = plan.status === 'completed'
    ? nodes.length
    : nodes.filter(node => node.status === 'completed').length
  const progress = nodes.length > 0 ? Math.round((completedCount / nodes.length) * 100) : 0

  const advanceNode = async () => {
    try {
      await api.patch(`/plans/${plan.id}/advance-node`)
      message.success('节点已推进')
      onRefresh()
    } catch { message.error('操作失败') }
  }

  return (
    <Modal
      title={`📋 ${plan.plan_name} — 进度详情`}
      open={!!plan}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>关闭</Button>,
        plan.status === 'in_progress' && (
          <Button key="advance" type="primary" icon={<ArrowRightOutlined />} onClick={advanceNode}>
            推进到下一步
          </Button>
        )
      ].filter(Boolean)}
      width={640}
    >
      <div style={{ marginBottom: 16 }}>
        <Progress
          percent={progress}
          status={plan.status === 'completed' ? 'success' : 'active'}
          strokeColor={{ from: '#5b8dee', to: '#7c5bf0' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, color: '#8b9ab5', fontSize: 12 }}>
          <span>开始：{formatDate(plan.start_date)}</span>
          <span>已完成：{completedCount}/{nodes.length}</span>
          <span>预计完成：{formatDate(plan.estimated_end_date)}</span>
        </div>
        <Text type="secondary" style={{ fontSize: 12 }}>
          当前排程按自然日计算，周六日会计入周期。
        </Text>
      </div>

      <Timeline
        items={nodes.map((node, i) => ({
          color: plan.status === 'completed' || i < current ? 'green' : i === current ? 'blue' : 'gray',
          dot: plan.status === 'completed' || i < current
            ? <CheckCircleOutlined style={{ color: '#52c41a' }} />
            : i === current
            ? <ClockCircleOutlined style={{ color: '#5b8dee' }} />
            : undefined,
          children: (
            <div style={{
              padding: '8px 12px',
              background: i === current ? '#f0f5ff' : 'transparent',
              borderRadius: 8,
              border: i === current ? '1px solid #c8d8f8' : 'none',
            }}>
              <div style={{ fontWeight: i === current ? 600 : 400, color: '#1a2332', display: 'flex', justifyContent: 'space-between' }}>
                <span>{node.node_name}</span>
                <Tag color={plan.status === 'completed' || i < current ? 'success' : i === current ? 'processing' : 'default'} style={{ fontSize: 11 }}>
                  {plan.status === 'completed' || i < current ? '已完成' : i === current ? '当前进行' : '待开始'}
                </Tag>
              </div>
              <div style={{ color: '#8b9ab5', fontSize: 12, marginTop: 4 }}>
                计划：{formatDate(node.planned_start_date)} → {formatDate(node.planned_end_date)}
              </div>
            </div>
          )
        }))}
      />
    </Modal>
  )
}

export default function PlansPage() {
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [detailPlan, setDetailPlan] = useState(null)
  const [products, setProducts] = useState([])
  const [processFlows, setProcessFlows] = useState([])
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await api.get('/plans', { params: { page, pageSize: 10 } })
      setData(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  const fetchProducts = async () => {
    const res = await api.get('/products', { params: { pageSize: 100 } })
    setProducts(res.data)
  }

  useEffect(() => { fetchData(); fetchProducts() }, [page])

  const onProductChange = async (productId) => {
    form.setFieldValue('process_flow_id', undefined)
    try {
      const flows = await api.get(`/products/${productId}/process-flows`)
      setProcessFlows(flows)
    } catch { setProcessFlows([]) }
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.post('/plans', {
        ...values,
        start_date: values.start_date?.format('YYYY-MM-DD')
      })
      message.success('生产计划已创建')
      setModalOpen(false)
      form.resetFields()
      fetchData()
    } catch (err) {
      message.error(err?.error || '创建失败')
    } finally {
      setSaving(false)
    }
  }

  const openDetail = async (plan) => {
    try {
      const full = await api.get(`/plans/${plan.id}`)
      setDetailPlan(full)
    } catch { message.error('加载详情失败') }
  }

  const handleDelete = async (id) => {
    await api.delete(`/plans/${id}`)
    message.success('删除成功')
    fetchData()
  }

  const columns = [
    { title: '计划名称', dataIndex: 'plan_name', key: 'plan_name', ellipsis: true },
    { title: '产品型号', dataIndex: 'product_model', key: 'product_model', width: 160 },
    {
      title: '数量', dataIndex: 'quantity', key: 'quantity', width: 70,
      render: v => <Tag color="blue">{v}</Tag>
    },
    { title: '开始日期', dataIndex: 'start_date', key: 'start_date', width: 130, render: formatDate },
    { title: '预计完成', dataIndex: 'estimated_end_date', key: 'estimated_end_date', width: 130, render: formatDate },
    {
      title: '当前进度',
      key: 'progress',
      width: 180,
      render: (_, r) => {
        const nodeCount = Number(r.node_count) || 0
        const currentStep = nodeCount > 0 ? Math.min((r.current_node_index || 0) + 1, nodeCount) : 0
        const currentName = r.current_node_name || '当前工序'
        return (
          <div style={{ fontSize: 12, color: '#5b8dee', fontWeight: 600 }}>
            {nodeCount > 0 ? `${currentName}（第 ${currentStep}/${nodeCount} 步）` : '暂无节点'}
          </div>
        )
      }
    },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 100,
      render: v => {
        const s = statusMap[v] || statusMap.pending
        return <Tag color={s.color}>{s.label}</Tag>
      }
    },
    {
      title: '操作', key: 'actions', width: 160,
      render: (_, r) => (
        <Space>
          <Button type="link" size="small" onClick={() => openDetail(r)}>查看进度</Button>
          <Popconfirm title="确认删除？" onConfirm={() => handleDelete(r.id)}>
            <Button danger type="link" size="small">删除</Button>
          </Popconfirm>
        </Space>
      )
    }
  ]

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-title">
          <div className="icon"><CalendarOutlined /></div>
          生产计划
        </div>
        <Button
          type="primary" icon={<PlusOutlined />}
          onClick={() => { form.resetFields(); setModalOpen(true) }}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
        >
          新建计划
        </Button>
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

      {/* Create Plan Modal */}
      <Modal
        title="新建生产计划"
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        okText="创建"
        cancelText="取消"
        confirmLoading={saving}
        width={560}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="plan_name" label="计划名称" rules={[{ required: true }]}>
            <Input placeholder="请输入计划名称" />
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
          <Form.Item name="process_flow_id" label="选择业务流程" rules={[{ required: true, message: '请选择业务流程' }]}>
            <Select
              placeholder="选择业务流程"
              options={processFlows.map(f => ({ label: f.name, value: f.id }))}
              disabled={processFlows.length === 0}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="quantity" label="计划总数量（件）" rules={[{ required: true }]}>
                <InputNumber min={1} style={{ width: '100%' }} placeholder="请输入本计划一共生产多少件" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="start_date" label="开始日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <div style={{ background: '#f0f5ff', padding: 12, borderRadius: 8, color: '#5b8dee', fontSize: 12 }}>
          💡 系统将根据计划总数量、节点计算数量设置和周期规则自动推算各节点的预计完成时间；当前按自然日计算，周六日会计入周期。
        </div>
      </Modal>

      {/* Detail Modal */}
      <PlanDetailDrawer
        plan={detailPlan}
        onClose={() => setDetailPlan(null)}
        onRefresh={async () => {
          if (detailPlan) {
            const full = await api.get(`/plans/${detailPlan.id}`)
            setDetailPlan(full)
          }
          fetchData()
        }}
      />
    </div>
  )
}
