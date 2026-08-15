import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, AutoComplete, Button, Card, Empty, Input, Modal, Popconfirm, Progress,
  Select, Space, Spin, Table, Tag, Tooltip, Typography, message
} from 'antd'
import {
  BarcodeOutlined, CheckOutlined, ClockCircleOutlined, DeleteOutlined,
  EditOutlined, ReloadOutlined, RightOutlined, ScanOutlined, SyncOutlined, UserOutlined
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'
import QualityChecklistTable from '../components/Scanning/QualityChecklistTable'
import { getNodeProgress, taskLabel } from '../utils/scanningProgress'

const { Text, Title } = Typography
const DEFAULT_BARCODE_LENGTH = 17

export default function ScanWorkPage() {
  const [tasks, setTasks] = useState([])
  const [taskId, setTaskId] = useState()
  const [task, setTask] = useState(null)
  const [operators, setOperators] = useState([])
  const [operatorId, setOperatorId] = useState()
  const [qualityProductGrade, setQualityProductGrade] = useState('')
  const [qualityManufacturer, setQualityManufacturer] = useState('')
  const [qualityIsRework, setQualityIsRework] = useState(false)
  const [activeNodeKey, setActiveNodeKey] = useState()
  const [activeQualityBarcode, setActiveQualityBarcode] = useState('')
  const [barcode, setBarcode] = useState('')
  const [loading, setLoading] = useState(true)
  const [taskLoading, setTaskLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [editBarcode, setEditBarcode] = useState('')
  const [editOperatorId, setEditOperatorId] = useState()
  const scanInputRef = useRef(null)
  const submittingRef = useRef(false)
  const autoSubmitTimerRef = useRef(null)
  const showingLastBarcodeRef = useRef(false)
  const locateBufferRef = useRef('')
  const locateResetTimerRef = useRef(null)
  const taskRequestRef = useRef(0)
  const pendingQualityBarcodeRef = useRef('')

  const loadTasks = async () => {
    try {
      const [taskRows, operatorRows] = await Promise.all([
        api.get('/scanning/tasks', { params: { _ts: Date.now() } }),
        api.get('/production/operators')
      ])
      setTasks(taskRows)
      setOperators(operatorRows)
    } catch (err) {
      message.error(err?.error || '生产任务加载失败')
    } finally {
      setLoading(false)
    }
  }

  const loadTask = async (id, silent = false) => {
    if (!id) return
    const requestId = ++taskRequestRef.current
    if (!silent) setTaskLoading(true)
    try {
      const data = await api.get(`/scanning/tasks/${id}`, { params: { _ts: Date.now() } })
      if (requestId === taskRequestRef.current) setTask(data)
    } catch (err) {
      if (!silent && requestId === taskRequestRef.current) {
        message.error(err?.error || '生产作业任务加载失败')
      }
    } finally {
      if (!silent) setTaskLoading(false)
    }
  }

  useEffect(() => { loadTasks() }, [])

  useEffect(() => () => {
    window.clearTimeout(autoSubmitTimerRef.current)
    window.clearTimeout(locateResetTimerRef.current)
  }, [])

  useEffect(() => {
    if (!taskId) {
      taskRequestRef.current += 1
      setTask(null)
      return undefined
    }
    loadTask(taskId)
    const timer = window.setInterval(() => loadTask(taskId, true), 4000)
    return () => window.clearInterval(timer)
  }, [taskId])

  useEffect(() => {
    if (!task?.nodes?.length) return
    const node = task.nodes.find(item => item.key === activeNodeKey) || task.nodes[0]
    if (node.key !== activeNodeKey) setActiveNodeKey(node.key)
    const isQuality = !!task.quality_templates?.[node.key]
    if (isQuality) {
      const barcodes = (task.records || [])
        .filter(record => record.node_key === node.key)
        .map(record => record.barcode)
      const pendingBarcode = pendingQualityBarcodeRef.current
      // 扫码成功后，接口刷新返回前旧任务数据里还没有新条码；此时必须保留新扫码结果，
      // 不能被“自动选第一条”的兜底逻辑切回旧条码。
      if (pendingBarcode) {
        if (barcodes.includes(pendingBarcode)) {
          if (activeQualityBarcode !== pendingBarcode) setActiveQualityBarcode(pendingBarcode)
          pendingQualityBarcodeRef.current = ''
        }
        return
      }
      if (!barcodes.includes(activeQualityBarcode)) setActiveQualityBarcode(barcodes[0] || '')
    } else if (activeQualityBarcode) {
      setActiveQualityBarcode('')
    }
  }, [task, activeNodeKey, activeQualityBarcode])

  const locateBarcode = async (value) => {
    const normalized = String(value || '').trim()
    if (normalized.length !== DEFAULT_BARCODE_LENGTH || taskId) return
    try {
      const located = await api.get('/scanning/locate', { params: { barcode: normalized } })
      if (!located.found) return
      const targetTask = await api.get(`/scanning/tasks/${located.batch_id}`, {
        params: { _ts: Date.now() }
      })
      setTaskId(located.batch_id)
      setTask(targetTask)
      setActiveNodeKey(located.node_key)
      setActiveQualityBarcode(normalized)
      message.success(`已回到上次工序：${located.node_name}`)
      window.setTimeout(() => scanInputRef.current?.focus(), 100)
    } catch {
      // 定位失败时保持当前页面不变，扫码人员可直接重新扫描或手动选择任务。
    }
  }

  // 扫码枪可在页面任意非输入区域工作：未选任务时定位历史，已选任务时直接录入。
  useEffect(() => {
    const processGlobalBarcode = (value) => {
      if (!value) return
      if (taskId) {
        showingLastBarcodeRef.current = false
        setBarcode(value)
        submitBarcode(value)
      } else if (value.length === DEFAULT_BARCODE_LENGTH) {
        locateBarcode(value)
      }
    }
    const handleGlobalScanner = (event) => {
      const target = event.target
      const tagName = target?.tagName?.toLowerCase()
      if (tagName === 'input' || tagName === 'textarea' || target?.isContentEditable) return
      if (event.ctrlKey || event.altKey || event.metaKey) return

      if (event.key === 'Enter') {
        const value = locateBufferRef.current
        locateBufferRef.current = ''
        window.clearTimeout(locateResetTimerRef.current)
        processGlobalBarcode(value)
        return
      }
      if (event.key.length !== 1) return
      event.preventDefault()
      locateBufferRef.current += event.key
      window.clearTimeout(locateResetTimerRef.current)
      locateResetTimerRef.current = window.setTimeout(() => {
        const value = locateBufferRef.current
        locateBufferRef.current = ''
        if (value.length >= DEFAULT_BARCODE_LENGTH) processGlobalBarcode(value)
      }, 180)
    }
    document.addEventListener('keydown', handleGlobalScanner)
    return () => document.removeEventListener('keydown', handleGlobalScanner)
  }, [taskId, task, activeNodeKey, operatorId])

  const activeNode = task?.nodes?.find(node => node.key === activeNodeKey)
  const qualityTemplate = activeNode ? task?.quality_templates?.[activeNode.key] : null
  const activeQualityRecord = useMemo(() => (
    qualityTemplate && activeQualityBarcode
      ? (task?.records || []).find(record => (
        record.node_key === activeNode?.key && record.barcode === activeQualityBarcode
      ))
      : null
  ), [task?.records, activeNode?.key, activeQualityBarcode, qualityTemplate])
  const progress = getNodeProgress(task, activeNode)

  // 首次查看已有质检条码时带入该条码已存的数据；之后始终保留当前输入，供连续扫码复用。
  useEffect(() => {
    if (!activeQualityRecord) return
    setQualityProductGrade(current => current || activeQualityRecord.product_grade || '')
    setQualityManufacturer(current => current || activeQualityRecord.manufacturer || '')
    setQualityIsRework(Boolean(activeQualityRecord.is_rework))
  }, [activeQualityRecord?.id])

  const overallProgress = useMemo(() => {
    if (!task?.nodes?.length || !task.total_quantity) return 0
    const completed = task.nodes.reduce((sum, node) => sum + getNodeProgress(task, node).completed, 0)
    return Math.min(100, Math.round(completed / (task.nodes.length * Number(task.total_quantity)) * 100))
  }, [task])

  const visibleRecords = useMemo(() => {
    if (!activeNode) return []
    const seen = new Set()
    return (task?.records || []).filter(record => (
      record.node_key === activeNode.key && !seen.has(record.barcode) && seen.add(record.barcode)
    ))
  }, [task, activeNode])

  const selectNode = (node) => {
    pendingQualityBarcodeRef.current = ''
    setActiveNodeKey(node.key)
    const latestBarcode = (task.records || []).find(record => record.node_key === node.key)?.barcode || ''
    setActiveQualityBarcode(task.quality_templates?.[node.key] ? latestBarcode : '')
    setBarcode('')
    window.setTimeout(() => scanInputRef.current?.focus(), 50)
  }

  const submitBarcode = async (rawValue = barcode) => {
    if (submittingRef.current) return
    window.clearTimeout(autoSubmitTimerRef.current)
    const value = String(rawValue || '').trim()
    if (!activeNode) return
    if (value.length !== (task.barcode_length || DEFAULT_BARCODE_LENGTH)) {
      message.error(`一维码必须为 ${task.barcode_length || DEFAULT_BARCODE_LENGTH} 位`)
      showingLastBarcodeRef.current = false
      setBarcode('')
      scanInputRef.current?.focus()
      return
    }
    if (qualityTemplate) {
      if (!operatorId) {
        message.warning('质量检验请先在页面上方选择操作人员')
        return
      }
      if (!qualityProductGrade.trim() || !qualityManufacturer.trim()) {
        message.warning('质量检验请先填写产品等级和生产厂家')
        return
      }
    }
    submittingRef.current = true
    setSaving(true)
    try {
      await api.post('/scanning/records', {
        batch_id: task.id,
        node_key: activeNode.key,
        barcode: value,
        operator_id: operatorId || null,
        product_grade: qualityTemplate ? qualityProductGrade.trim() : undefined,
        manufacturer: qualityTemplate ? qualityManufacturer.trim() : undefined,
        is_rework: qualityTemplate ? qualityIsRework : undefined
      })
      if (qualityTemplate) {
        pendingQualityBarcodeRef.current = value
        setActiveQualityBarcode(value)
      }
      setBarcode(value)
      showingLastBarcodeRef.current = true
      message.success('扫码已记录')
      await loadTask(task.id, true)
    } catch (err) {
      message.error(err?.error || '扫码保存失败')
      const isDuplicate = String(err?.error || '').includes('重复')
      if (isDuplicate) {
        setBarcode(value)
        showingLastBarcodeRef.current = true
      } else {
        showingLastBarcodeRef.current = false
        setBarcode('')
      }
    } finally {
      submittingRef.current = false
      setSaving(false)
      window.setTimeout(() => {
        scanInputRef.current?.focus()
        scanInputRef.current?.select()
      }, 50)
    }
  }

  const handleBarcodeChange = (event) => {
    let nextValue = event.target.value
    if (showingLastBarcodeRef.current) {
      // 正常情况下输入框内容已被选中，扫码首字符会直接覆盖；若选区丢失则主动剥离旧码。
      if (barcode && nextValue.startsWith(barcode)) nextValue = nextValue.slice(barcode.length)
      showingLastBarcodeRef.current = false
    }
    setBarcode(nextValue)
    window.clearTimeout(autoSubmitTimerRef.current)
    // 扫码枪通常会发送回车；即使未配置回车，连续输入结束后也会自动提交。
    if (nextValue.trim().length >= (task?.barcode_length || DEFAULT_BARCODE_LENGTH)) {
      autoSubmitTimerRef.current = window.setTimeout(() => submitBarcode(nextValue), 120)
    }
  }

  const handleBarcodeEnter = (event) => {
    event.preventDefault()
    window.clearTimeout(autoSubmitTimerRef.current)
    submitBarcode(event.currentTarget.value)
  }

  const deleteRecord = async (id) => {
    try {
      await api.delete(`/scanning/records/${id}`)
      message.success('记录已删除')
      loadTask(task.id, true)
    } catch (err) { message.error(err?.error || '删除失败') }
  }

  const clearRecords = async () => {
    try {
      await api.delete(`/scanning/tasks/${task.id}/records`, {
        params: { node_key: activeNode.key }
      })
      message.success('当前记录已清空')
      loadTask(task.id, true)
    } catch (err) { message.error(err?.error || '清空失败') }
  }

  const openEdit = (record) => {
    setEditRecord(record)
    setEditBarcode(record.barcode)
    setEditOperatorId(record.operator_id || undefined)
  }

  const saveEdit = async () => {
    try {
      await api.put(`/scanning/records/${editRecord.id}`, {
        barcode: editBarcode.trim(),
        operator_id: editOperatorId || null
      })
      message.success('记录已修改')
      setEditRecord(null)
      loadTask(task.id, true)
    } catch (err) { message.error(err?.error || '修改失败') }
  }

  const columns = [
    {
      title: '#', width: 64,
      render: (_, __, index) => visibleRecords.length - index
    },
    { title: <><BarcodeOutlined /> 一维码</>, dataIndex: 'barcode', render: value => <Text code copyable>{value}</Text> },
    {
      title: <><ClockCircleOutlined /> 扫码时间</>, dataIndex: 'scanned_at', width: 190,
      render: value => dayjs(value).format('YYYY-MM-DD HH:mm:ss')
    },
    {
      title: <><UserOutlined /> 操作人员</>, width: 140,
      render: (_, record) => record.operator_name || record.scanner_name || '-'
    },
    { title: '状态', width: 100, render: () => <Tag color="success">有效</Tag> },
    {
      title: '操作', width: 105,
      render: (_, record) => (
        <Space size={4}>
          <Tooltip title={activeNode?.is_first ? '首工序条码已建立产品绑定，不可直接改码' : '编辑'}>
            <Button
              size="small"
              icon={<EditOutlined />}
              disabled={activeNode?.is_first}
              onClick={() => openEdit(record)}
            />
          </Tooltip>
          <Popconfirm title="确认删除这条扫码记录？" onConfirm={() => deleteRecord(record.id)}>
            <Tooltip title="删除"><Button danger size="small" icon={<DeleteOutlined />} /></Tooltip>
          </Popconfirm>
        </Space>
      )
    }
  ]

  if (loading) {
    return <div className="scan-page-loading"><Spin size="large" tip="加载生产作业..." /></div>
  }

  return (
    <div className="page-container fade-in scan-work-page">
      <div className="page-header">
        <div className="page-title">
          <div className="icon"><ScanOutlined /></div>
          生产作业
        </div>
        {task && (
          <Button icon={<ReloadOutlined />} onClick={() => loadTask(task.id)}>刷新数据</Button>
        )}
      </div>

      <Card className="scan-task-card" bordered={false}>
        <div className="scan-task-container">
          {/* 第一行：任务与产品描述 */}
          <div className="scan-task-row scan-task-row-top">
            <div className="scan-field scan-task-select">
              <label>生产任务</label>
              <Select
                showSearch
                allowClear
                value={taskId}
                onChange={setTaskId}
                placeholder="选择生产模块中的一行数据"
                optionFilterProp="label"
                options={tasks.map(row => ({ label: taskLabel(row), value: row.id }))}
                style={{ width: 320 }}
              />
            </div>
            <div className="scan-field scan-model-field">
              <label>产品型号</label>
              <Tooltip title={task?.product_model_name || task?.product_model || '-'}>
                <strong className="scan-model-text">{task?.product_model_name || task?.product_model || '-'}</strong>
              </Tooltip>
              {task?.project_number && <small>项目号：{task.project_number}</small>}
            </div>
            <div className="scan-field scan-qty-field">
              <label>计划数量</label>
              <strong>{task ? `${task.total_quantity} 件` : '-'}</strong>
              {task?.batch_no && <small>批次：{task.batch_no}</small>}
            </div>
            <div className="scan-field scan-overall-progress">
              <label>全部工序进度</label>
              <Progress percent={overallProgress} size="small" />
            </div>
          </div>

          {/* 第二行：人员（常驻）、等级与厂家参数（仅质检节点显示） */}
          <div className="scan-task-row scan-task-row-bottom">
            <div className="scan-field">
              <label>操作人员 <span className="required-mark">*</span></label>
              <Select
                allowClear showSearch optionFilterProp="label"
                value={operatorId} onChange={setOperatorId}
                placeholder="选择操作人员"
                options={operators.map(operator => ({ label: operator.name, value: operator.id }))}
                style={{ width: 160 }}
              />
            </div>
            {qualityTemplate && (
              <>
                <div className="scan-field">
                  <label>产品等级 <span className="required-mark">*</span></label>
                  <AutoComplete
                    allowClear
                    value={qualityProductGrade}
                    options={[{ value: '军品' }, { value: '民品' }]}
                    placeholder="选择军品、民品"
                    onChange={value => setQualityProductGrade(value || '')}
                    style={{ width: 150 }}
                  />
                </div>
                <div className="scan-field scan-manufacturer-field">
                  <label>生产厂家 <span className="required-mark">*</span></label>
                  <Input
                    value={qualityManufacturer}
                    maxLength={200}
                    placeholder="请输入生产厂家"
                    onChange={event => setQualityManufacturer(event.target.value)}
                    style={{ width: 260 }}
                  />
                </div>
                <div className="scan-field scan-rework-field">
                  <label>是否返工</label>
                  <Select
                    value={qualityIsRework}
                    onChange={setQualityIsRework}
                    options={[
                      { label: '未返工', value: false },
                      { label: '已返工', value: true }
                    ]}
                    style={{ width: 130 }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      {taskLoading ? (
        <div className="scan-page-loading"><Spin tip="加载生产任务..." /></div>
      ) : !task ? (
        <Card className="scan-empty-card">
          <Empty description="请选择生产任务；也可以直接扫描做过的一维码，自动回到上次工序" />
        </Card>
      ) : !task.nodes?.length ? (
        <Alert type="warning" showIcon message="这个生产任务绑定的工艺流程没有可用节点" />
      ) : (
        <>
          <Card className="scan-flow-card" bordered={false}>
            <div className="scan-section-heading">
              <div><Title level={5}>完整工艺流程</Title><Text type="secondary">{task.craft_flow_name || '已绑定工艺流程'}</Text></div>
              <Tag color="blue">{task.nodes.length} 道工序</Tag>
            </div>
            <div className="scan-flow-strip">
              {task.nodes.map((node, index) => {
                const nodeProgress = getNodeProgress(task, node)
                const isQuality = !!task.quality_templates?.[node.key]
                return (
                  <React.Fragment key={node.key}>
                    <button
                      type="button"
                      className={`scan-flow-node ${activeNodeKey === node.key ? 'active' : ''} ${nodeProgress.percent === 100 ? 'done' : ''}`}
                      onClick={() => selectNode(node)}
                    >
                      <span className="scan-flow-index">{nodeProgress.percent === 100 ? <CheckOutlined /> : index + 1}</span>
                      <span className="scan-flow-name">{node.name}</span>
                      {isQuality && <Tag color="gold">质检</Tag>}
                      <small>{nodeProgress.completed}/{task.total_quantity}</small>
                    </button>
                    {index < task.nodes.length - 1 && <RightOutlined className="scan-flow-arrow" />}
                  </React.Fragment>
                )
              })}
            </div>
          </Card>

          <Card className="scan-operation-card" bordered={false}>
            <div className="scan-section-heading">
              <div>
                <Title level={4}>{activeNode?.name}</Title>
                <Text type="secondary">第 {activeNode?.index + 1} 道工序</Text>
              </div>
              <div className="scan-node-progress">
                <span>已完成 <b>{progress.completed}</b> / {task.total_quantity}</span>
                <Progress percent={progress.percent} size="small" />
              </div>
            </div>



            {!activeNode?.is_first && !qualityTemplate && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="自动读取磁盘照片工序"
                description={`本工序（${activeNode?.name}）无需手动扫码。系统会自动从服务器磁盘 D:\\${activeNode?.name}\\ 等目录下读取照片文件名（格式如：${activeNode?.name}_规格型号_一维码_序号.jpg），检测到该一维码照片后自动完成记录。`}
              />
            )}

            {(activeNode?.is_first || qualityTemplate) && (
              <div className="scan-input-row">
                <div className="scan-input-icon"><BarcodeOutlined /></div>
                <Input
                  ref={scanInputRef}
                  size="large"
                  autoFocus
                  value={barcode}
                  placeholder={`使用扫码枪扫描一维码（${task.barcode_length || DEFAULT_BARCODE_LENGTH} 位）`}
                  onChange={handleBarcodeChange}
                  onPressEnter={handleBarcodeEnter}
                  status={barcode && barcode.length !== (task.barcode_length || DEFAULT_BARCODE_LENGTH) ? 'error' : ''}
                />
                <span className="scanner-status">
                  {saving ? <><SyncOutlined spin /> 正在保存...</> : <><ScanOutlined /> 扫完自动填入</>}
                </span>
              </div>
            )}

            {qualityTemplate && (
              <QualityChecklistTable
                task={task}
                node={activeNode}
                template={qualityTemplate}
                activeBarcode={activeQualityBarcode}
                operatorId={operatorId}
                productGrade={qualityProductGrade}
                manufacturer={qualityManufacturer}
                isRework={qualityIsRework}
                onBarcodeChange={setActiveQualityBarcode}
                onChanged={() => loadTask(task.id, true)}
              />
            )}
          </Card>

          <Card className="scan-record-card" bordered={false}>
            <div className="scan-section-heading">
              <div>
                <Title level={5}>工序完成记录 <Tag>{visibleRecords.length} 条</Tag></Title>
                {qualityTemplate && (
                  <Text type="secondary">
                    当前查看条码：{activeQualityBarcode || '请先扫描或选择条码'}
                  </Text>
                )}
              </div>
              <Popconfirm title="确认清空当前工序的扫码记录？" onConfirm={clearRecords}>
                <Button danger ghost icon={<DeleteOutlined />} disabled={!visibleRecords.length}>清空当前记录</Button>
              </Popconfirm>
            </div>
            <Table
              rowKey="id" columns={columns} dataSource={visibleRecords}
              scroll={{ x: 760 }}
              pagination={{ pageSize: 8, showSizeChanger: false, showTotal: total => `共 ${total} 条` }}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      !activeNode?.is_first && !qualityTemplate
                        ? `等待系统自动扫描 D:\\${activeNode?.name}\\ 文件夹匹配照片记录...`
                        : "暂无记录，请扫描条码"
                    }
                  />
                )
              }}
            />
          </Card>

        </>
      )}

      <Modal
        title="编辑扫码记录" open={!!editRecord}
        onOk={saveEdit} onCancel={() => setEditRecord(null)}
        okText="保存" cancelText="取消"
      >
        <div className="scan-edit-form">
          <label>一维码（{task?.barcode_length || DEFAULT_BARCODE_LENGTH} 位）</label>
          <Input value={editBarcode} maxLength={task?.barcode_length || DEFAULT_BARCODE_LENGTH} onChange={event => setEditBarcode(event.target.value)} />
          <label>操作人员</label>
          <Select
            allowClear showSearch optionFilterProp="label"
            value={editOperatorId} onChange={setEditOperatorId}
            options={operators.map(operator => ({ label: operator.name, value: operator.id }))}
          />
          {editRecord && <Text type="secondary">原扫码时间：{dayjs(editRecord.scanned_at).format('YYYY-MM-DD HH:mm:ss')}</Text>}
        </div>
      </Modal>
    </div>
  )
}
