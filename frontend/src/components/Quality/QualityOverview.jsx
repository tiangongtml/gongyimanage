import React, { useEffect, useState } from 'react'
import {
  Button, Card, Empty, Input, Select, Space, Table, Tag, Typography, message
} from 'antd'
import {
  BarcodeOutlined, DownloadOutlined, ReloadOutlined, UserOutlined
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'

const { Text } = Typography

const STATUS_META = {
  completed: { label: '已完成', color: 'success' },
  unqualified: { label: '不合格', color: 'error' },
  incomplete: { label: '未完成', color: 'warning' }
}

export default function QualityOverview() {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [barcode, setBarcode] = useState('')
  const [operator, setOperator] = useState()
  const [node, setNode] = useState()
  const [filterOptions, setFilterOptions] = useState({ nodes: [], operators: [] })

  const fetchOverview = async () => {
    setLoading(true)
    try {
      const result = await api.get('/quality/overview', {
        params: { page, pageSize: 20, barcode, operator, node }
      })
      setRows(result.data || [])
      setTotal(Number(result.total) || 0)
      setFilterOptions(result.filter_options || { nodes: [], operators: [] })
    } catch (err) {
      message.error(err?.error || '质检概览加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchOverview() }, [page, barcode, operator, node])

  const applyBarcode = value => {
    setBarcode(String(value || '').trim())
    setPage(1)
  }

  const exportOverview = async () => {
    setExporting(true)
    try {
      const blob = await api.get('/quality/overview/export', {
        params: { barcode, operator, node },
        responseType: 'blob',
        timeout: 60000
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `质检概览_${dayjs().format('YYYYMMDD-HHmmss')}.xls`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      message.success(`已导出 ${total} 条质检记录`)
    } catch (err) {
      message.error(err?.error || '质检概览导出失败')
    } finally {
      setExporting(false)
    }
  }

  const columns = [
    {
      title: '一维码', dataIndex: 'barcode', key: 'barcode', width: 220,
      render: value => <Text code copyable>{value}</Text>
    },
    {
      title: '产品型号', dataIndex: 'product_model', key: 'product_model',
      render: value => value || '-'
    },
    {
      title: '操作人员', dataIndex: 'operator_name', key: 'operator_name', width: 160,
      render: value => <Space size={6}><UserOutlined /><span>{value || '-'}</span></Space>
    },
    {
      title: '进行状态', dataIndex: 'status', key: 'status', width: 150,
      render: (status, record) => {
        const meta = STATUS_META[status] || STATUS_META.incomplete
        return (
          <Space direction="vertical" size={2}>
            <Tag color={meta.color}>{meta.label}</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {record.completed_count}/{record.detail_count} 条明细
            </Text>
          </Space>
        )
      }
    },
    {
      title: '质量检验节点', dataIndex: 'node_name', key: 'node_name', width: 200,
      render: value => <Tag color="purple">{value}</Tag>
    }
  ]

  return (
    <Card className="quality-overview-card" bordered={false}>
      <div className="quality-overview-filters">
        <Input.Search
          allowClear
          value={barcodeInput}
          prefix={<BarcodeOutlined />}
          placeholder="输入一维码筛选"
          enterButton="查询"
          onChange={event => {
            const value = event.target.value
            setBarcodeInput(value)
            if (!value) applyBarcode('')
          }}
          onSearch={applyBarcode}
          style={{ width: 310 }}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          value={operator}
          placeholder="筛选操作人员"
          options={(filterOptions.operators || []).map(value => ({ label: value, value }))}
          onChange={value => { setOperator(value); setPage(1) }}
          style={{ width: 210 }}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          value={node}
          placeholder="筛选质量检验节点"
          options={(filterOptions.nodes || []).map(value => ({ label: value, value }))}
          onChange={value => { setNode(value); setPage(1) }}
          style={{ width: 240 }}
        />
        <Button icon={<ReloadOutlined />} onClick={fetchOverview}>刷新</Button>
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          loading={exporting}
          disabled={total === 0}
          onClick={exportOverview}
        >
          导出全部
        </Button>
      </div>

      <Table
        rowKey={record => `${record.batch_id}:${record.node_key}:${record.barcode}`}
        columns={columns}
        dataSource={rows}
        loading={loading}
        scroll={{ x: 850 }}
        pagination={{
          current: page,
          pageSize: 20,
          total,
          showSizeChanger: false,
          onChange: setPage,
          showTotal: value => `共 ${value} 条一维码质检记录`
        }}
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无扫码质检记录" />
        }}
      />
    </Card>
  )
}
