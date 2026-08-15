import React, { useState, useEffect } from 'react'
import {
  Table, Button, Space, Modal, Form, Input, Card,
  message, Tag, Popconfirm, Typography, Row, Col, Divider, Alert, Tabs
} from 'antd'
import {
  PlusOutlined, SafetyOutlined, DeleteOutlined, EditOutlined, SearchOutlined
} from '@ant-design/icons'
import api from '../utils/api'
import QualityOverview from '../components/Quality/QualityOverview'

const { Text } = Typography

const localKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`
const emptyContent = () => ({ _key: localKey(), content: '' })
const emptyInspectionItem = () => ({ _key: localKey(), item_name: '', contents: [emptyContent()] })

function hydrateInspectionItems(items = []) {
  return items.map(item => {
    const sourceContents = Array.isArray(item.contents) && item.contents.length
      ? item.contents
      : (item.result ? [{ content: item.result }] : [emptyContent()])
    return {
      item_id: item.item_id,
      _key: item.item_id || localKey(),
      item_name: item.item_name || '',
      contents: sourceContents.map(row => ({
        content_id: row.content_id,
        _key: row.content_id || row._key || localKey(),
        content: row.content || ''
      }))
    }
  })
}

// 一个检验项目下可维护一条或多条长文本检验内容。
function InspectionItemsEditor({ value = [], onChange = () => {} }) {
  const addItem = () => onChange([...value, emptyInspectionItem()])
  const updateItemName = (itemIndex, itemName) => {
    const copy = [...value]
    copy[itemIndex] = { ...copy[itemIndex], item_name: itemName }
    onChange(copy)
  }
  const removeItem = (itemIndex) => onChange(value.filter((_, index) => index !== itemIndex))
  const addContent = (itemIndex) => {
    const copy = [...value]
    copy[itemIndex] = {
      ...copy[itemIndex],
      contents: [...(copy[itemIndex].contents || []), emptyContent()]
    }
    onChange(copy)
  }
  const updateContent = (itemIndex, contentIndex, content) => {
    const copy = [...value]
    const contents = [...(copy[itemIndex].contents || [])]
    contents[contentIndex] = { ...contents[contentIndex], content }
    copy[itemIndex] = { ...copy[itemIndex], contents }
    onChange(copy)
  }
  const removeContent = (itemIndex, contentIndex) => {
    const copy = [...value]
    copy[itemIndex] = {
      ...copy[itemIndex],
      contents: copy[itemIndex].contents.filter((_, index) => index !== contentIndex)
    }
    onChange(copy)
  }

  return (
    <div>
      {value.map((item, itemIndex) => (
        <Card
          key={item.item_id || item._key || itemIndex}
          size="small"
          style={{ marginBottom: 12, borderColor: '#dbe5f5' }}
          title={<Text strong>检验项目 {itemIndex + 1}</Text>}
          extra={(
            <Popconfirm title="确认删除这个检验项目及其全部内容？" onConfirm={() => removeItem(itemIndex)}>
              <Button danger type="text" size="small" icon={<DeleteOutlined />}>删除项目</Button>
            </Popconfirm>
          )}
        >
          <div style={{ marginBottom: 14 }}>
            <Text style={{ display: 'block', marginBottom: 6 }}>检验项目</Text>
            <Input
              value={item.item_name}
              maxLength={200}
              showCount
              placeholder="如：外观检查、三防漆检查"
              onChange={event => updateItemName(itemIndex, event.target.value)}
            />
          </div>

          <Text style={{ display: 'block', marginBottom: 6 }}>检验内容</Text>
          {(item.contents || []).map((contentRow, contentIndex) => (
            <div
              key={contentRow.content_id || contentRow._key || contentIndex}
              style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 8 }}
            >
              <Tag color="blue" style={{ marginTop: 5, minWidth: 28, textAlign: 'center' }}>{contentIndex + 1}</Tag>
              <Input.TextArea
                value={contentRow.content}
                autoSize={{ minRows: 2, maxRows: 8 }}
                maxLength={5000}
                showCount
                placeholder="填写具体检验要求，支持较长内容。例如：防护器件内部不得有漆……"
                onChange={event => updateContent(itemIndex, contentIndex, event.target.value)}
              />
              <Button
                danger
                type="text"
                icon={<DeleteOutlined />}
                aria-label={`删除第 ${contentIndex + 1} 条检验内容`}
                onClick={() => removeContent(itemIndex, contentIndex)}
              />
            </div>
          ))}
          <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={() => addContent(itemIndex)}>
            添加检验内容
          </Button>
        </Card>
      ))}
      {!value.length && (
        <div style={{ padding: '20px 12px', textAlign: 'center', color: '#8b9ab5', background: '#fafcff', border: '1px dashed #dbe5f5', borderRadius: 8 }}>
          暂无检验项目，请先添加项目，再填写项目下的检验内容
        </div>
      )}
      <Button type="dashed" icon={<PlusOutlined />} onClick={addItem} style={{ marginTop: 8 }} block>
        添加检验项目
      </Button>
    </div>
  )
}

export default function QualityPage() {
  const [activeTab, setActiveTab] = useState('config')
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await api.get('/quality', { params: { page, pageSize: 10, search } })
      setData(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchData() }, [page, search])

  const openModal = (record = null) => {
    setEditRecord(record)
    form.setFieldsValue(record
      ? {
          ...record,
          inspection_items: hydrateInspectionItems(record.inspection_items || [])
        }
      : { inspection_process: '', product_spec: '', product_no: '', barcode: '', inspection_items: [emptyInspectionItem()] }
    )
    setModalOpen(true)
  }

  const handleSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      if (editRecord) {
        await api.put(`/quality/${editRecord.id}`, values)
        message.success('更新成功')
      } else {
        await api.post('/quality', values)
        message.success('新建成功')
      }
      setModalOpen(false)
      fetchData()
    } catch (err) {
      if (!err?.errorFields) message.error(err?.error || '保存失败')
    }
    finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    await api.delete(`/quality/${id}`)
    message.success('删除成功')
    fetchData()
  }

  const columns = [
    {
      title: '检验工序', dataIndex: 'inspection_process', key: 'inspection_process', width: 140,
      render: v => <Tag color="blue">{v}</Tag>
    },
    { title: '产品号', dataIndex: 'product_no', key: 'product_no', width: 130, render: v => v || '-' },
    { title: '一维码', dataIndex: 'barcode', key: 'barcode', width: 140, render: v => v ? <Text code>{v}</Text> : '-' },
    { title: '产品规格', dataIndex: 'product_spec', key: 'product_spec', width: 160, ellipsis: true, render: v => v || '-' },
    {
      title: '检验明细', key: 'items_count', width: 150,
      render: (_, r) => {
        const items = r.inspection_items || []
        const contentCount = items.reduce((sum, item) => sum + (item.contents || []).length, 0)
        return <Space size={4}><Tag color="blue">{items.length} 项</Tag><Tag color="cyan">{contentCount} 条内容</Tag></Space>
      }
    },
    {
      title: '创建时间', dataIndex: 'created_at', key: 'created_at', width: 160,
      render: v => new Date(v).toLocaleString('zh-CN')
    },
    {
      title: '操作', key: 'actions', width: 140,
      render: (_, r) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openModal(r)}>编辑</Button>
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
          <div className="icon"><SafetyOutlined /></div>
          质量检验
        </div>
        {activeTab === 'config' && (
          <Button
            type="primary" icon={<PlusOutlined />}
            onClick={() => openModal()}
            style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
          >
            增加检验记录
          </Button>
        )}
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        className="quality-page-tabs"
        items={[
          { key: 'config', label: '检验配置' },
          { key: 'overview', label: '质检概览' }
        ]}
      />

      {activeTab === 'config' ? (
        <>
          <div style={{ marginBottom: 16 }}>
            <Input
              placeholder="模糊搜索检验工序..."
              prefix={<SearchOutlined />}
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }}
              allowClear
              style={{ width: 320, borderRadius: 8 }}
            />
          </div>

          <div className="ant-table-wrapper">
            <Table
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          pagination={{ total, current: page, pageSize: 10, onChange: setPage, showTotal: t => `共 ${t} 条` }}
          expandable={{
            expandedRowRender: (record) => {
              const items = record.inspection_items || []
              if (items.length === 0) return <Text style={{ color: '#8b9ab5' }}>暂无检验项目</Text>
              return (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc' }}>
                      {['检验项目', '检验内容'].map(h => (
                        <th key={h} style={{ padding: '6px 12px', border: '1px solid #e8edf5', textAlign: 'left' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, i) => (
                      <tr key={item.item_id || i}>
                        <td style={{ padding: '8px 12px', border: '1px solid #e8edf5', width: '30%', verticalAlign: 'top' }}>
                          <Text strong>{item.item_name || '-'}</Text>
                        </td>
                        <td style={{ padding: '8px 12px', border: '1px solid #e8edf5' }}>
                          {(item.contents || []).length
                            ? (item.contents || []).map((row, contentIndex) => (
                                <div key={row.content_id || contentIndex} style={{ display: 'flex', gap: 8, marginBottom: contentIndex === item.contents.length - 1 ? 0 : 8 }}>
                                  <Text type="secondary">{contentIndex + 1}.</Text>
                                  <Text style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{row.content}</Text>
                                </div>
                              ))
                            : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            }
          }}
            />
          </div>
        </>
      ) : (
        <QualityOverview />
      )}

      <Modal
        title={editRecord ? '编辑检验记录' : '新增检验记录'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        width={900}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        styles={{ body: { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto', paddingRight: 8 } }}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="inspection_process"
            label="检验工序"
            rules={[
              { required: true, whitespace: true, message: '请填写检验工序' },
              { max: 100, message: '检验工序不能超过 100 个字符' }
            ]}
          >
            <Input placeholder="如：回板检、三防回板检" />
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="product_spec" label="产品规格">
                <Input placeholder="产品规格" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="product_no" label="产品号">
                <Input placeholder="产品号" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="barcode" label="一维码">
                <Input placeholder="一维码" />
              </Form.Item>
            </Col>
          </Row>
          <Divider>检验项目与检验内容</Divider>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="一个检验项目可以对应一条或多条检验内容"
            description="请将每项具体检查要求分别填写；长内容会自动换行并扩展输入区域。"
          />
          <Form.Item
            name="inspection_items"
            validateTrigger={[]}
            rules={[{
              validator: (_, items = []) => {
                if (!items.length) return Promise.reject(new Error('请至少添加一个检验项目'))
                const invalidItem = items.find(item => !item.item_name?.trim())
                if (invalidItem) return Promise.reject(new Error('请填写已添加的检验项目'))
                const invalidContentItem = items.find(item => (
                  !item.contents?.length || item.contents.some(row => !row.content?.trim())
                ))
                if (invalidContentItem) {
                  return Promise.reject(new Error(`请完整填写“${invalidContentItem.item_name}”的检验内容`))
                }
                return Promise.resolve()
              }
            }]}
          >
            <InspectionItemsEditor />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
