import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Tabs, Button, Space, Input, InputNumber, Select,
  message, Spin, Typography, Modal, Form, Tag, Tooltip,
  Popconfirm, Divider, Card
} from 'antd'
import {
  ApartmentOutlined, ArrowLeftOutlined, SaveOutlined, PlusOutlined, DeleteOutlined,
  DownloadOutlined, CopyOutlined
} from '@ant-design/icons'
import ReactFlow, {
  addEdge, Background, Controls, MiniMap, useNodesState, useEdgesState,
  MarkerType, Panel, Handle, Position, ConnectionMode
} from 'reactflow'
import 'reactflow/dist/style.css'
import api from '../utils/api'

const { Text } = Typography

const craftEdgeOptions = {
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed, color: '#5b8dee' },
  style: { stroke: '#5b8dee', strokeWidth: 2.4 },
  animated: true,
}

const emptyFlow = () => ({ nodes: [], edges: [] })

const serializeFlow = (flow, options = {}) => {
  const { includeSubFlows = true } = options
  return {
    nodes: (flow?.nodes || []).map(node => ({
      ...node,
      data: {
        label: node.data?.label || '',
        duration: node.data?.duration ?? 1,
        customFields: node.data?.customFields || [],
        subFlow: includeSubFlows ? serializeFlow(node.data?.subFlow) : emptyFlow(),
      },
    })),
    edges: flow?.edges || [],
  }
}

const escapeXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')

const safeFilenamePart = (value) => String(value || '未命名')
  .replace(/[\\/:*?"<>|]/g, '-')
  .replace(/\s+/g, '')
  .slice(0, 40)

const getLabelWidth = (label) => Array.from(String(label || '')).reduce((sum, char) => {
  return sum + (char.charCodeAt(0) > 255 ? 14 : 8)
}, 0)

const getSvgNodeSize = (node) => {
  const label = node.data?.label || ''
  if (node.type === 'diamond') return { width: 104, height: 104 }
  if (node.type === 'triangle') return { width: 110, height: 96 }
  return { width: Math.max(120, Math.min(260, getLabelWidth(label) + 48)), height: 58 }
}

const getNodeCenter = (node, offsetX, offsetY) => {
  const size = getSvgNodeSize(node)
  return {
    x: node.position.x + offsetX + size.width / 2,
    y: node.position.y + offsetY + size.height / 2,
  }
}

const renderSvgNode = (node, offsetX, offsetY) => {
  const { width, height } = getSvgNodeSize(node)
  const x = node.position.x + offsetX
  const y = node.position.y + offsetY
  const label = escapeXml(node.data?.label || '未命名')
  const textY = y + height / 2 + 5

  if (node.type === 'diamond') {
    const cx = x + width / 2
    const cy = y + height / 2
    return `
      <polygon points="${cx},${y + 2} ${x + width - 2},${cy} ${cx},${y + height - 2} ${x + 2},${cy}" fill="#fff7d6" stroke="#f59e0b" stroke-width="2"/>
      <text x="${cx}" y="${cy + 5}" text-anchor="middle" class="node-text">${label}</text>`
  }

  if (node.type === 'triangle') {
    return `
      <polygon points="${x + width / 2},${y + 4} ${x + width - 6},${y + height - 6} ${x + 6},${y + height - 6}" fill="#dcfce7" stroke="#22c55e" stroke-width="2"/>
      <text x="${x + width / 2}" y="${y + height * 0.65}" text-anchor="middle" class="node-text">${label}</text>`
  }

  return `
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="#5b8dee" stroke-width="2"/>
    <text x="${x + width / 2}" y="${textY}" text-anchor="middle" class="node-text">${label}</text>`
}

const downloadFlowSvg = (flow, { title, product }) => {
  const nodes = flow?.nodes || []
  const edges = flow?.edges || []
  if (nodes.length === 0) {
    message.warning('当前流程还没有节点，无法下载')
    return
  }

  const nodeBounds = nodes.map(node => {
    const size = getSvgNodeSize(node)
    return {
      minX: node.position.x,
      minY: node.position.y,
      maxX: node.position.x + size.width,
      maxY: node.position.y + size.height,
    }
  })
  const minX = Math.min(...nodeBounds.map(bound => bound.minX))
  const minY = Math.min(...nodeBounds.map(bound => bound.minY))
  const maxX = Math.max(...nodeBounds.map(bound => bound.maxX))
  const maxY = Math.max(...nodeBounds.map(bound => bound.maxY))
  const padding = 64
  const footerHeight = 108
  const width = Math.max(900, maxX - minX + padding * 2)
  const height = Math.max(540, maxY - minY + padding * 2 + footerHeight)
  const offsetX = padding - minX
  const offsetY = padding - minY
  const nodeMap = new Map(nodes.map(node => [node.id, node]))

  const edgeMarkup = edges.map(edge => {
    const source = nodeMap.get(edge.source)
    const target = nodeMap.get(edge.target)
    if (!source || !target) return ''
    const start = getNodeCenter(source, offsetX, offsetY)
    const end = getNodeCenter(target, offsetX, offsetY)
    const midX = (start.x + end.x) / 2
    return `<path d="M ${start.x} ${start.y} C ${midX} ${start.y}, ${midX} ${end.y}, ${end.x} ${end.y}" fill="none" stroke="#5b8dee" stroke-width="2.4" marker-end="url(#arrow)"/>`
  }).join('\n')

  const footerLines = [
    `项目号：${product?.project_number || '-'}`,
    `项目编号：${product?.project_code || '-'}`,
    `规格型号：${product?.model || '-'}`,
    `流程：${title || '工艺流程'}`,
  ]
  const footerWidth = 360
  const footerX = width - footerWidth - padding
  const footerY = height - footerHeight

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <marker id="arrow" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto" markerUnits="strokeWidth">
      <path d="M2,2 L10,6 L2,10 Z" fill="#5b8dee"/>
    </marker>
    <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#d8e4fb" stroke-width="1"/>
    </pattern>
    <style>
      .title { font: 700 22px "Microsoft YaHei", "PingFang SC", Arial, sans-serif; fill: #1a2332; }
      .node-text { font: 600 14px "Microsoft YaHei", "PingFang SC", Arial, sans-serif; fill: #1a2332; dominant-baseline: middle; }
      .info { font: 500 13px "Microsoft YaHei", "PingFang SC", Arial, sans-serif; fill: #475569; }
    </style>
  </defs>
  <rect width="100%" height="100%" fill="#f8faff"/>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#grid)" opacity="0.65"/>
  <text x="${padding}" y="38" class="title">${escapeXml(title || '工艺流程')}</text>
  <g>${edgeMarkup}</g>
  <g>${nodes.map(node => renderSvgNode(node, offsetX, offsetY)).join('\n')}</g>
  <g>
    <rect x="${footerX - 16}" y="${footerY - 18}" width="${footerWidth + 16}" height="${Math.min(footerHeight - 12, 26 + footerLines.length * 20)}" rx="8" fill="#ffffff" stroke="#d8e4fb"/>
    ${footerLines.map((line, index) => (
      `<text x="${footerX}" y="${footerY + index * 20}" class="info">${escapeXml(line)}</text>`
    )).join('\n')}
  </g>
</svg>`

  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const productName = product?.project_number || product?.project_code || product?.model || '产品'
  link.href = url
  link.download = `${safeFilenamePart(productName)}-${safeFilenamePart(title || '工艺流程')}.svg`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

const sourceHandlePoints = [
  { id: 'source-top', position: Position.Top, style: { left: '38%', top: -7 } },
  { id: 'source-right', position: Position.Right, style: { right: -7, top: '38%' } },
  { id: 'source-bottom', position: Position.Bottom, style: { left: '62%', bottom: -7 } },
  { id: 'source-left', position: Position.Left, style: { left: -7, top: '62%' } },
]

const targetHandlePoints = [
  { id: 'target-top', position: Position.Top, style: { left: '62%', top: -7 } },
  { id: 'target-right', position: Position.Right, style: { right: -7, top: '62%' } },
  { id: 'target-bottom', position: Position.Bottom, style: { left: '38%', bottom: -7 } },
  { id: 'target-left', position: Position.Left, style: { left: -7, top: '38%' } },
]

function FlowHandles() {
  return (
    <>
      {sourceHandlePoints.map(handle => (
        <Handle
          key={handle.id}
          id={handle.id}
          type="source"
          position={handle.position}
          className="craft-flow-handle"
          style={handle.style}
        />
      ))}
      {targetHandlePoints.map(handle => (
        <Handle
          key={handle.id}
          id={handle.id}
          type="target"
          position={handle.position}
          className="craft-flow-handle craft-flow-handle-target"
          style={handle.style}
        />
      ))}
    </>
  )
}

// ============================================================
// Custom React Flow Nodes
// ============================================================

function RectNode({ data, selected }) {
  return (
    <>
      <FlowHandles />
      <div
        style={{
          padding: '10px 16px',
          background: selected ? '#dbeafe' : 'white',
          border: `2px solid ${selected ? '#5b8dee' : '#93c5fd'}`,
          borderRadius: 8,
          minWidth: 100,
          textAlign: 'center',
          cursor: 'pointer',
          boxShadow: selected ? '0 0 0 3px rgba(91,141,238,0.2)' : 'none',
          fontSize: 13,
          fontWeight: 500,
          color: '#1a2332',
          transition: 'all 0.2s',
        }}
        onDoubleClick={data.onDoubleClick}
      >
        {data.label}
      </div>
    </>
  )
}

function DiamondNode({ data, selected }) {
  const size = 90
  return (
    <>
      <FlowHandles />
      <div
        style={{
          width: size, height: size,
          background: selected ? '#fef3c7' : 'white',
          border: `2px solid ${selected ? '#f59e0b' : '#fcd34d'}`,
          transform: 'rotate(45deg)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: selected ? '0 0 0 3px rgba(245,158,11,0.2)' : 'none',
        }}
        onDoubleClick={data.onDoubleClick}
      >
        <span style={{ transform: 'rotate(-45deg)', fontSize: 11, fontWeight: 500, textAlign: 'center', color: '#1a2332', padding: 4 }}>
          {data.label}
        </span>
      </div>
    </>
  )
}

function TriangleNode({ data, selected }) {
  return (
    <>
      <FlowHandles />
      <div
        style={{
          width: 0, height: 0,
          borderLeft: '45px solid transparent',
          borderRight: '45px solid transparent',
          borderBottom: `78px solid ${selected ? '#bbf7d0' : '#86efac'}`,
          cursor: 'pointer',
          filter: selected ? 'drop-shadow(0 0 6px rgba(74,222,128,0.5))' : 'none',
          position: 'relative',
        }}
        onDoubleClick={data.onDoubleClick}
      >
        <span style={{
          position: 'absolute', top: 30, left: -30, width: 60,
          textAlign: 'center', fontSize: 10, fontWeight: 500, color: '#065f46'
        }}>
          {data.label}
        </span>
      </div>
    </>
  )
}

const nodeTypes = {
  rect: RectNode,
  diamond: DiamondNode,
  triangle: TriangleNode,
}

// ============================================================
// Node Detail Modal
// ============================================================
function NodeDetailModal({ open, node, onClose, onSave, onSubFlowSave, allowSubFlow = true, product }) {
  const [form] = Form.useForm()
  const [customFields, setCustomFields] = useState([])
  const [subFlow, setSubFlow] = useState(emptyFlow)
  const [subFlowOpen, setSubFlowOpen] = useState(false)

  useEffect(() => {
    if (node) {
      form.setFieldsValue({
        label: node.data?.label || '',
        duration: node.data?.duration ?? 1,
      })
      setCustomFields(node.data?.customFields || [])
      setSubFlow(serializeFlow(node.data?.subFlow))
    }
  }, [node, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSave({
      ...values,
      customFields,
      ...(allowSubFlow ? { subFlow } : {}),
    })
  }

  const handleSubFlowSave = async (nextFlow) => {
    const values = await form.validateFields()
    const nextValues = { ...values, customFields, subFlow: nextFlow }

    try {
      if (onSubFlowSave) {
        await onSubFlowSave(nextValues)
      } else {
        message.success('子流程已保存')
      }
      setSubFlow(nextFlow)
      setSubFlowOpen(false)
    } catch (err) {
      message.error('子流程保存失败')
      throw err
    }
  }

  const addField = () => setCustomFields([...customFields, { name: '', value: '' }])
  const updateField = (i, key, val) => {
    const copy = [...customFields]
    copy[i] = { ...copy[i], [key]: val }
    setCustomFields(copy)
  }
  const removeField = (i) => setCustomFields(customFields.filter((_, idx) => idx !== i))

  return (
    <Modal
      title="节点详情编辑"
      open={open}
      onOk={handleOk}
      onCancel={onClose}
      width={560}
      okText="保存"
      cancelText="取消"
    >
      <Form form={form} layout="vertical">
        <Form.Item name="label" label="节点名称" rules={[{ required: true, message: '请输入节点名称' }]}>
          <Input placeholder="如：点胶、测试、包装..." />
        </Form.Item>
        <Form.Item name="duration" label="时长（天）" rules={[{ required: true, message: '请输入时长' }]}>
          <InputNumber min={0} step={0.5} style={{ width: '100%' }} placeholder="请输入时长（天）" />
        </Form.Item>

        {allowSubFlow && (
          <>
            <Divider>子流程</Divider>
            <Button
              block
              icon={<ApartmentOutlined />}
              onClick={() => setSubFlowOpen(true)}
            >
              编辑子流程
              {subFlow.nodes.length > 0 ? `（${subFlow.nodes.length} 个节点）` : ''}
            </Button>
          </>
        )}

        <Divider>自定义字段</Divider>
        {customFields.map((f, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <Input
              placeholder="字段名"
              value={f.name}
              onChange={e => updateField(i, 'name', e.target.value)}
              style={{ width: 120 }}
            />
            <Input
              placeholder="字段值"
              value={f.value}
              onChange={e => updateField(i, 'value', e.target.value)}
              style={{ flex: 1 }}
            />
            <Button danger size="small" onClick={() => removeField(i)}>×</Button>
          </div>
        ))}
        <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={addField}>
          添加字段
        </Button>
      </Form>

      {allowSubFlow && (
        <SubFlowEditorModal
          open={subFlowOpen}
          flow={subFlow}
          parentNodeName={form.getFieldValue('label') || node?.data?.label}
          product={product}
          onClose={() => setSubFlowOpen(false)}
          onSave={handleSubFlowSave}
        />
      )}
    </Modal>
  )
}

// ============================================================
// Sub Flow Editor
// ============================================================
function SubFlowEditorModal({ open, flow, parentNodeName, product, onClose, onSave }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const [selectedNode, setSelectedNode] = useState(null)
  const [nodeModalOpen, setNodeModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const canvasRef = useRef(null)
  const flowInstanceRef = useRef(null)
  const nodeSequenceRef = useRef(0)

  useEffect(() => {
    if (!open) return
    const normalized = serializeFlow(flow)
    setNodes(normalized.nodes)
    setEdges(normalized.edges.map(edge => ({
      ...craftEdgeOptions,
      ...edge,
      markerEnd: edge.markerEnd || craftEdgeOptions.markerEnd,
      style: { ...craftEdgeOptions.style, ...edge.style },
    })))
    setSelectedNode(null)
    setNodeModalOpen(false)
  }, [open, flow, setNodes, setEdges])

  const onConnect = useCallback((params) => {
    setEdges(current => addEdge({
      ...params,
      ...craftEdgeOptions,
    }, current))
  }, [setEdges])

  const addNode = (type) => {
    const labels = { rect: '新节点', diamond: '判断', triangle: '开始' }
    const nodeSizes = {
      rect: { width: 100, height: 44 },
      diamond: { width: 90, height: 90 },
      triangle: { width: 90, height: 78 },
    }
    const size = nodeSizes[type]
    const canvasBounds = canvasRef.current?.getBoundingClientRect()
    const viewport = flowInstanceRef.current?.getViewport?.() || { x: 0, y: 0, zoom: 1 }
    const zoom = viewport.zoom || 1
    const centerX = ((canvasBounds?.width || 800) / 2 - viewport.x) / zoom
    const centerY = ((canvasBounds?.height || 500) / 2 - viewport.y) / zoom
    const sequence = nodeSequenceRef.current
    const offsetStep = sequence % 5
    const offset = offsetStep === 0 ? 0 : Math.ceil(offsetStep / 2) * 36 * (offsetStep % 2 ? 1 : -1)
    const newNode = {
      id: `sub_node_${Date.now()}_${sequence}`,
      type,
      position: {
        x: centerX - size.width / 2 + offset,
        y: centerY - size.height / 2 + offset,
      },
      data: {
        label: labels[type],
        duration: 1,
        customFields: [],
        subFlow: emptyFlow(),
      },
    }

    nodeSequenceRef.current += 1
    setNodes(current => [...current, newNode])

    // React Flow 会先测量新节点再显示；两帧后把视图定位到新节点，
    // 避免全屏弹窗或不同分辨率下节点生成在当前可视区域之外。
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const currentViewport = flowInstanceRef.current?.getViewport?.() || viewport
        const targetZoom = Math.min(Math.max(currentViewport.zoom || 1, 0.85), 1.2)
        flowInstanceRef.current?.setCenter?.(
          newNode.position.x + size.width / 2,
          newNode.position.y + size.height / 2,
          { zoom: targetZoom, duration: 180 }
        )
      })
    })
  }

  const handleAfterOpenChange = (visible) => {
    if (!visible) {
      flowInstanceRef.current = null
      return
    }

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        flowInstanceRef.current?.fitView?.({ padding: 0.2, maxZoom: 1.2, duration: 180 })
      })
    })
  }

  const saveNodeDetail = (values) => {
    setNodes(current => current.map(node => (
      node.id === selectedNode.id
        ? { ...node, data: { ...node.data, ...values } }
        : node
    )))
    setNodeModalOpen(false)
    setSelectedNode(null)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await onSave(serializeFlow({ nodes, edges }, { includeSubFlows: false }))
    } finally {
      setSaving(false)
    }
  }

  const handleDownload = () => {
    downloadFlowSvg(
      serializeFlow({ nodes, edges }, { includeSubFlows: false }),
      { title: `${parentNodeName || '当前节点'}-子流程`, product }
    )
  }

  return (
    <Modal
      className="sub-flow-modal"
      title={`${parentNodeName || '当前节点'} - 子流程编辑`}
      open={open}
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', paddingBottom: 0 }}
      okText="保存子流程"
      cancelText="取消"
      onOk={handleSave}
      onCancel={onClose}
      confirmLoading={saving}
      destroyOnClose
      afterOpenChange={handleAfterOpenChange}
    >
      <div className="sub-flow-layout">
        <div className="toolbar">
          <Text strong style={{ marginRight: 8, color: '#1a2332' }}>添加节点：</Text>

          <Tooltip title="长方形节点">
            <div className="node-shape-btn" onClick={() => addNode('rect')}>
              <svg width="24" height="16" viewBox="0 0 24 16">
                <rect x="1" y="1" width="22" height="14" rx="2" stroke="#5b8dee" strokeWidth="2" fill="none" />
              </svg>
            </div>
          </Tooltip>

          <Tooltip title="菱形节点（判断）">
            <div className="node-shape-btn" onClick={() => addNode('diamond')}>
              <svg width="24" height="24" viewBox="0 0 24 24">
                <polygon points="12,2 22,12 12,22 2,12" stroke="#f59e0b" strokeWidth="2" fill="none" />
              </svg>
            </div>
          </Tooltip>

          <Tooltip title="三角形节点（开始/结束）">
            <div className="node-shape-btn" onClick={() => addNode('triangle')}>
              <svg width="24" height="20" viewBox="0 0 24 20">
                <polygon points="12,2 22,18 2,18" stroke="#22c55e" strokeWidth="2" fill="none" />
              </svg>
            </div>
          </Tooltip>

          <Divider type="vertical" />
          <Text style={{ color: '#8b9ab5', fontSize: 12 }}>
            双击节点可编辑详情 · 拖拽节点四周彩色连接点即可连线
          </Text>
          <div style={{ flex: 1 }} />
          <Button icon={<DownloadOutlined />} onClick={handleDownload}>
            下载子流程
          </Button>
        </div>

        <div ref={canvasRef} className="craft-flow-editor sub-flow-canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDoubleClick={(_, node) => {
              setSelectedNode(node)
              setNodeModalOpen(true)
            }}
            nodeTypes={nodeTypes}
            connectionMode={ConnectionMode.Loose}
            connectionRadius={36}
            defaultEdgeOptions={craftEdgeOptions}
            connectionLineStyle={craftEdgeOptions.style}
            fitView
            onInit={(instance) => {
              flowInstanceRef.current = instance
            }}
            deleteKeyCode="Delete"
          >
            <Background color="#c8d8f8" gap={20} size={1} />
            <Controls />
            <MiniMap nodeStrokeColor="#5b8dee" nodeColor="#e8f0fe" />
            <Panel position="bottom-center">
              <Text style={{ color: '#8b9ab5', fontSize: 11 }}>
                提示：按 Delete 键删除选中节点/连线
              </Text>
            </Panel>
          </ReactFlow>
        </div>
      </div>

      <NodeDetailModal
        open={nodeModalOpen}
        node={selectedNode}
        allowSubFlow={false}
        product={product}
        onClose={() => {
          setNodeModalOpen(false)
          setSelectedNode(null)
        }}
        onSave={saveNodeDetail}
      />
    </Modal>
  )
}

// ============================================================
// Craft Flow (React Flow editor)
// ============================================================
function CraftFlowTab({ productId, product, initialFlows }) {
  const [flows, setFlows] = useState(initialFlows || [])
  const [activeFlowId, setActiveFlowId] = useState(null)
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const [selectedNode, setSelectedNode] = useState(null)
  const [nodeModalOpen, setNodeModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [copyModalOpen, setCopyModalOpen] = useState(false)
  const [flowLibrary, setFlowLibrary] = useState([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [copySourceId, setCopySourceId] = useState()
  const [copyFlowName, setCopyFlowName] = useState('')
  const [copying, setCopying] = useState(false)

  useEffect(() => {
    if (flows.length > 0) loadFlow(flows[0].id)
  }, [])

  const loadFlow = async (flowId) => {
    setActiveFlowId(flowId)
    const flow = flows.find(f => f.id === flowId)
    if (!flow) return
    const json = flow.flow_json || { nodes: [], edges: [] }
    setNodes((json.nodes || []).map(n => ({
      ...n,
      data: {
        ...n.data,
        onDoubleClick: () => openNodeDetail(n)
      }
    })))
    setEdges((json.edges || []).map(edge => ({
      ...craftEdgeOptions,
      ...edge,
      markerEnd: edge.markerEnd || craftEdgeOptions.markerEnd,
      style: { ...craftEdgeOptions.style, ...edge.style },
    })))
  }

  const openNodeDetail = (node) => {
    setSelectedNode(node)
    setNodeModalOpen(true)
  }

  const onConnect = useCallback((params) => {
    setEdges(eds => addEdge({
      ...params,
      ...craftEdgeOptions,
    }, eds))
  }, [setEdges])

  const addNode = (type) => {
    const id = `node_${Date.now()}`
    const labels = { rect: '新节点', diamond: '判断', triangle: '开始' }
    const newNode = {
      id,
      type,
      position: { x: 100 + Math.random() * 300, y: 100 + Math.random() * 200 },
      data: {
        label: labels[type],
        duration: 1,
        customFields: [],
        subFlow: emptyFlow(),
        onDoubleClick: () => openNodeDetail({
          id,
          type,
          data: {
            label: labels[type],
            duration: 1,
            customFields: [],
            subFlow: emptyFlow(),
          },
        })
      }
    }
    setNodes(nds => [...nds, newNode])
  }

  const saveNodeDetail = (values) => {
    setNodes(nds => nds.map(n => {
      if (n.id === selectedNode.id) {
        return {
          ...n,
          data: {
            ...n.data,
            ...values,
            onDoubleClick: () => openNodeDetail({ ...n, data: { ...n.data, ...values } })
          }
        }
      }
      return n
    }))
    setNodeModalOpen(false)
    setSelectedNode(null)
  }

  const activeFlow = flows.find(flow => flow.id === activeFlowId)
  const activeFlowName = activeFlow?.name || '工艺流程图'

  const saveCraftFlow = async (nextNodes = nodes, nextEdges = edges, successText = '工艺流程已保存') => {
    const flowJson = serializeFlow({ nodes: nextNodes, edges: nextEdges })
    const flowName = activeFlow?.name || '工艺流程'
    setSaving(true)
    try {
      if (!activeFlowId) {
        const res = await api.post(`/products/${productId}/craft-flows`, {
          name: flowName,
          flow_json: flowJson
        })
        setFlows(prev => [...prev, res])
        setActiveFlowId(res.id)
      } else {
        const res = await api.put(`/products/${productId}/craft-flows/${activeFlowId}`, {
          name: flowName,
          flow_json: flowJson
        })
        setFlows(prev => prev.map(flow => (
          flow.id === activeFlowId ? { ...flow, ...(res || {}), flow_json: flowJson } : flow
        )))
      }
      message.success(successText)
    } finally {
      setSaving(false)
    }
  }

  const saveSubFlowDirectly = async (values) => {
    if (!selectedNode) return

    const nextNodes = nodes.map(n => {
      if (n.id !== selectedNode.id) return n
      const nextNode = {
        ...n,
        data: {
          ...n.data,
          ...values,
        }
      }
      return {
        ...nextNode,
        data: {
          ...nextNode.data,
          onDoubleClick: () => openNodeDetail(nextNode)
        }
      }
    })

    await saveCraftFlow(nextNodes, edges, '子流程已保存')
    setNodes(nextNodes)
    const nextSelected = nextNodes.find(n => n.id === selectedNode.id)
    setSelectedNode(nextSelected || null)
  }

  const handleSave = async () => {
    if (!activeFlowId) {
      // Create new flow
      try {
        await saveCraftFlow()
      } catch { message.error('保存失败') }
    } else {
      try {
        await saveCraftFlow()
      } catch { message.error('保存失败') }
    }
  }

  const handleDownload = () => {
    downloadFlowSvg(
      serializeFlow({ nodes, edges }),
      { title: activeFlowName, product }
    )
  }

  const openCopyModal = async () => {
    setCopyModalOpen(true)
    setCopySourceId(undefined)
    setCopyFlowName('')
    setLibraryLoading(true)
    try {
      const library = await api.get('/products/craft-flow-library')
      setFlowLibrary(library)
    } catch (err) {
      message.error(err?.error || '工艺流程库加载失败')
    } finally {
      setLibraryLoading(false)
    }
  }

  const handleCopyFlow = async () => {
    if (!copySourceId) {
      message.warning('请选择要复制的工艺流程')
      return
    }
    if (!copyFlowName.trim()) {
      message.warning('请填写新流程名称')
      return
    }

    setCopying(true)
    try {
      const copied = await api.post(`/products/${productId}/craft-flows/copy`, {
        source_flow_id: copySourceId,
        name: copyFlowName.trim(),
      })
      setFlows(current => [...current, copied])
      setActiveFlowId(copied.id)

      const json = copied.flow_json || { nodes: [], edges: [] }
      setNodes((json.nodes || []).map(node => ({
        ...node,
        data: {
          ...node.data,
          onDoubleClick: () => openNodeDetail(node),
        },
      })))
      setEdges((json.edges || []).map(edge => ({
        ...craftEdgeOptions,
        ...edge,
        markerEnd: edge.markerEnd || craftEdgeOptions.markerEnd,
        style: { ...craftEdgeOptions.style, ...edge.style },
      })))
      setCopyModalOpen(false)
      message.success('工艺流程已复制，可以直接继续修改')
    } catch (err) {
      message.error(err?.error || '复制工艺流程失败')
    } finally {
      setCopying(false)
    }
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="toolbar" style={{ marginBottom: 8, borderRadius: 8 }}>
        <Text strong style={{ marginRight: 8, color: '#1a2332' }}>添加节点：</Text>

        <Tooltip title="长方形节点">
          <div className="node-shape-btn" onClick={() => addNode('rect')}>
            <svg width="24" height="16" viewBox="0 0 24 16">
              <rect x="1" y="1" width="22" height="14" rx="2" stroke="#5b8dee" strokeWidth="2" fill="none" />
            </svg>
          </div>
        </Tooltip>

        <Tooltip title="菱形节点（判断）">
          <div className="node-shape-btn" onClick={() => addNode('diamond')}>
            <svg width="24" height="24" viewBox="0 0 24 24">
              <polygon points="12,2 22,12 12,22 2,12" stroke="#f59e0b" strokeWidth="2" fill="none" />
            </svg>
          </div>
        </Tooltip>

        <Tooltip title="三角形节点（开始/结束）">
          <div className="node-shape-btn" onClick={() => addNode('triangle')}>
            <svg width="24" height="20" viewBox="0 0 24 20">
              <polygon points="12,2 22,18 2,18" stroke="#22c55e" strokeWidth="2" fill="none" />
            </svg>
          </div>
        </Tooltip>

        <Divider type="vertical" />
        <Text style={{ color: '#8b9ab5', fontSize: 12 }}>双击节点可编辑详情 · 拖拽节点四周彩色连接点即可连线</Text>

        <div style={{ flex: 1 }} />

        {flows.length > 1 && (
          <Select
            value={activeFlowId}
            onChange={loadFlow}
            options={flows.map(f => ({ label: f.name, value: f.id }))}
            style={{ width: 160 }}
          />
        )}

        <Button icon={<CopyOutlined />} onClick={openCopyModal}>
          复制已有流程
        </Button>

        <Button
          icon={<DownloadOutlined />}
          onClick={handleDownload}
        >
          下载流程图
        </Button>

        <Button
          type="primary" icon={<SaveOutlined />}
          loading={saving}
          onClick={handleSave}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
        >
          保存流程图
        </Button>
      </div>

      {/* React Flow canvas */}
      <div className="craft-flow-editor" style={{ height: 500 }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={36}
          defaultEdgeOptions={craftEdgeOptions}
          connectionLineStyle={craftEdgeOptions.style}
          fitView
          deleteKeyCode="Delete"
        >
          <Background color="#c8d8f8" gap={20} size={1} />
          <Controls />
          <MiniMap nodeStrokeColor="#5b8dee" nodeColor="#e8f0fe" />
          <Panel position="bottom-center">
            <Text style={{ color: '#8b9ab5', fontSize: 11 }}>
              提示：按 Delete 键删除选中节点/连线
            </Text>
          </Panel>
        </ReactFlow>
      </div>

      <NodeDetailModal
        open={nodeModalOpen}
        node={selectedNode}
        product={product}
        onSubFlowSave={saveSubFlowDirectly}
        onClose={() => { setNodeModalOpen(false); setSelectedNode(null) }}
        onSave={saveNodeDetail}
      />

      <Modal
        title="复制已有工艺流程"
        open={copyModalOpen}
        onOk={handleCopyFlow}
        onCancel={() => setCopyModalOpen(false)}
        okText="复制并创建"
        cancelText="取消"
        confirmLoading={copying}
        width={560}
      >
        <Form layout="vertical">
          <Form.Item label="来源流程" required>
            <Select
              showSearch
              optionFilterProp="label"
              loading={libraryLoading}
              value={copySourceId}
              placeholder="选择其他产品或当前产品已保存的流程"
              onChange={(value) => {
                setCopySourceId(value)
                const source = flowLibrary.find(flow => flow.id === value)
                setCopyFlowName(source ? `${source.name || '工艺流程'} - 副本` : '')
              }}
              options={flowLibrary.map(flow => {
                const productLabel = flow.product_model || flow.project_number || flow.project_code || '未命名产品'
                return {
                  value: flow.id,
                  label: `${productLabel} / ${flow.name || '未命名流程'}`,
                }
              })}
              notFoundContent={libraryLoading ? <Spin size="small" /> : '暂无包含节点的已保存流程'}
            />
          </Form.Item>
          <Form.Item label="新流程名称" required>
            <Input
              value={copyFlowName}
              maxLength={200}
              placeholder="请输入复制后新流程的名称"
              onChange={event => setCopyFlowName(event.target.value)}
              onPressEnter={handleCopyFlow}
            />
          </Form.Item>
          <Text type="secondary">
            将完整复制节点、连线、节点详情和子流程；来源流程不会被修改。
          </Text>
        </Form>
      </Modal>
    </div>
  )
}

// ============================================================
// Business Process Tab (业务流程)
// ============================================================
function ProcessFlowTab({ productId, initialFlows }) {
  const [flows, setFlows] = useState(initialFlows || [])
  const [activeFlow, setActiveFlow] = useState(initialFlows?.[0] || null)
  const [nodes, setNodes] = useState(activeFlow?.nodes || [])
  const [saving, setSaving] = useState(false)
  const [newFlowModal, setNewFlowModal] = useState(false)
  const [newFlowName, setNewFlowName] = useState('')

  const loadFlow = (flow) => {
    setActiveFlow(flow)
    setNodes(flow.nodes || [])
  }

  const updateNodeValues = (i, values) => {
    const copy = [...nodes]
    copy[i] = { ...copy[i], ...values }
    setNodes(copy)
  }

  const updateNode = (i, key, val) => updateNodeValues(i, { [key]: val })

  const addNode = () => {
    setNodes([...nodes, {
      name: '',
      duration_rule: { type: 'fixed', days: 3, quantity_mode: 'plan', quantity_multiplier: 1 },
      start_date: null, quantity: null
    }])
  }

  const removeNode = (i) => setNodes(nodes.filter((_, idx) => idx !== i))

  const moveNode = (i, dir) => {
    const copy = [...nodes]
    const j = i + dir
    if (j < 0 || j >= copy.length) return
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
    setNodes(copy)
  }

  const handleSave = async () => {
    if (!activeFlow) return
    const emptyNameIndex = nodes.findIndex(node => !String(node?.name || '').trim())
    if (emptyNameIndex >= 0) {
      message.error(`第 ${emptyNameIndex + 1} 个节点名称不能为空`)
      return
    }

    setSaving(true)
    try {
      if (activeFlow.id) {
        const res = await api.put(`/products/${productId}/process-flows/${activeFlow.id}`, {
          name: activeFlow.name, nodes
        })
        if (res?.nodes) {
          const updatedFlow = { ...activeFlow, nodes: res.nodes }
          setActiveFlow(updatedFlow)
          setFlows(prev => prev.map(f => f.id === activeFlow.id ? updatedFlow : f))
          setNodes(res.nodes)
        }
      } else {
        const res = await api.post(`/products/${productId}/process-flows`, {
          name: activeFlow.name || '业务流程', nodes
        })
        setFlows(prev => [...prev.filter(f => f.id !== undefined), res])
        setActiveFlow(res)
      }
      message.success('业务流程已保存')
    } catch (err) { message.error(err?.error || '保存失败') }
    finally { setSaving(false) }
  }

  const handleNewFlow = async () => {
    if (!newFlowName) return
    const newFlow = { name: newFlowName, nodes: [] }
    setFlows(prev => [...prev, newFlow])
    loadFlow(newFlow)
    setNewFlowModal(false)
    setNewFlowName('')
  }

  const deleteFlow = async (flow) => {
    if (!flow.id) return
    try {
      await api.delete(`/products/${productId}/process-flows/${flow.id}`)
      const remaining = flows.filter(f => f.id !== flow.id)
      setFlows(remaining)
      if (remaining.length > 0) loadFlow(remaining[0])
      else { setActiveFlow(null); setNodes([]) }
      message.success('删除成功')
    } catch { message.error('删除失败') }
  }

  const ruleTypeOptions = [
    { label: '固定天数', value: 'fixed' },
    { label: '阶梯规则', value: 'tiered' },
    { label: '自定义（待配置）', value: 'custom' },
  ]

  const quantityModeOptions = [
    { label: '跟随计划总数量', value: 'plan' },
    { label: '自定义本节点数量', value: 'custom' },
    { label: '按倍数计算', value: 'multiplier' },
  ]

  return (
    <div>
      {/* Flow selector */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        {flows.map((f, i) => (
          <Tag.CheckableTag
            key={i}
            checked={activeFlow === f || activeFlow?.id === f.id}
            onChange={() => loadFlow(f)}
            style={{ padding: '4px 12px', borderRadius: 6, fontSize: 13 }}
          >
            {f.name || '未命名'}
          </Tag.CheckableTag>
        ))}
        <Button size="small" icon={<PlusOutlined />} onClick={() => setNewFlowModal(true)}>
          新建流程
        </Button>
      </div>

      {activeFlow ? (
        <>
          {/* Nodes */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {nodes.map((node, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'flex-start', gap: 12,
                background: 'white', borderRadius: 10, padding: '12px 16px',
                border: i === 0 ? '2px solid #5b8dee' : '1px solid #e8edf5',
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
              }}>
                {/* Order indicator */}
                <div style={{
                  width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                  background: i === 0 ? '#5b8dee' : '#e8edf5',
                  color: i === 0 ? 'white' : '#5b8dee',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 700, fontSize: 13, marginTop: 4
                }}>{i + 1}</div>

                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Input
                      placeholder="节点名称（如：物料、到货检验、委外焊接）"
                      value={node.name}
                      onChange={e => updateNode(i, 'name', e.target.value)}
                      style={{ flex: 1 }}
                    />
                    {i === 0 && (
                      <Tag color="blue" style={{ flexShrink: 0 }}>首道工序</Tag>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Text style={{ color: '#8b9ab5', fontSize: 12, width: 60, flexShrink: 0 }}>周期规则：</Text>
                    <Select
                      value={node.duration_rule?.type || 'fixed'}
                      onChange={v => {
                        const nextRule = { quantity_mode: 'plan', quantity_multiplier: 1, ...node.duration_rule, type: v }
                        if (v === 'fixed') {
                          nextRule.days = nextRule.days || 3
                        }
                        if (v === 'tiered') {
                          nextRule.base_qty = nextRule.base_qty || 10
                          nextRule.base_days = nextRule.base_days || 3
                          nextRule.extra_per_qty = nextRule.extra_per_qty || 1
                        }
                        updateNode(i, 'duration_rule', nextRule)
                      }}
                      options={ruleTypeOptions}
                      style={{ width: 150 }}
                      size="small"
                    />
                    {(node.duration_rule?.type || 'fixed') === 'fixed' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <InputNumber
                          size="small"
                          min={0}
                          step={0.5}
                          value={node.duration_rule?.days ?? 3}
                          onChange={v => updateNode(i, 'duration_rule', { ...node.duration_rule, type: 'fixed', days: v })}
                          style={{ width: 80 }}
                        />
                        <Text style={{ fontSize: 12, color: '#8b9ab5' }}>天</Text>
                      </div>
                    )}
                    {node.duration_rule?.type === 'tiered' && (
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Text style={{ fontSize: 12, color: '#8b9ab5' }}>基础数量</Text>
                          <InputNumber
                            size="small"
                            min={1}
                            value={node.duration_rule?.base_qty}
                            onChange={v => updateNode(i, 'duration_rule', { ...node.duration_rule, base_qty: v })}
                            style={{ width: 110 }}
                            addonAfter="件"
                          />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Text style={{ fontSize: 12, color: '#8b9ab5' }}>基础天数</Text>
                          <InputNumber
                            size="small"
                            min={1}
                            value={node.duration_rule?.base_days}
                            onChange={v => updateNode(i, 'duration_rule', { ...node.duration_rule, base_days: v })}
                            style={{ width: 110 }}
                            addonAfter="天"
                          />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Text style={{ fontSize: 12, color: '#8b9ab5' }}>超出每件加</Text>
                          <InputNumber
                            size="small"
                            min={0}
                            step={0.5}
                            value={node.duration_rule?.extra_per_qty}
                            onChange={v => updateNode(i, 'duration_rule', { ...node.duration_rule, extra_per_qty: v })}
                            style={{ width: 110 }}
                            addonAfter="天"
                          />
                        </div>
                        <Text style={{ fontSize: 12, color: '#8b9ab5' }}>
                          计算数量
                        </Text>
                        <Select
                          size="small"
                          value={node.duration_rule?.quantity_mode || 'plan'}
                          options={quantityModeOptions}
                          style={{ width: 150 }}
                          onChange={v => {
                            const nextRule = { ...node.duration_rule, quantity_mode: v }
                            if (v === 'multiplier') nextRule.quantity_multiplier = nextRule.quantity_multiplier || 1
                            updateNodeValues(i, {
                              duration_rule: nextRule,
                              quantity: v === 'custom' ? (node.quantity || 1) : null,
                            })
                          }}
                        />
                        {(node.duration_rule?.quantity_mode || 'plan') === 'plan' && (
                          <Text style={{ fontSize: 12, color: '#8b9ab5' }}>
                            使用生产计划里的计划总数量
                          </Text>
                        )}
                        {node.duration_rule?.quantity_mode === 'custom' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Text style={{ fontSize: 12, color: '#8b9ab5' }}>本节点数量</Text>
                            <InputNumber
                              size="small"
                              min={1}
                              value={node.quantity}
                              onChange={v => updateNode(i, 'quantity', v)}
                              style={{ width: 120 }}
                              addonAfter="件"
                            />
                          </div>
                        )}
                        {node.duration_rule?.quantity_mode === 'multiplier' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Text style={{ fontSize: 12, color: '#8b9ab5' }}>计划总数量 ×</Text>
                            <InputNumber
                              size="small"
                              min={0}
                              step={0.1}
                              value={node.duration_rule?.quantity_multiplier}
                              onChange={v => updateNode(i, 'duration_rule', { ...node.duration_rule, quantity_multiplier: v })}
                              style={{ width: 100 }}
                              addonAfter="倍"
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {node.duration_rule?.type === 'custom' && (
                      <Tag color="orange">自定义规则（待后续配置）</Tag>
                    )}
                  </div>
                </div>

                <Space direction="vertical" size={4} style={{ flexShrink: 0 }}>
                  <Button size="small" onClick={() => moveNode(i, -1)} disabled={i === 0}>↑</Button>
                  <Button size="small" onClick={() => moveNode(i, 1)} disabled={i === nodes.length - 1}>↓</Button>
                  <Popconfirm title="删除此节点？" onConfirm={() => removeNode(i)}>
                    <Button danger size="small" icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              </div>
            ))}
          </div>

          {/* Add node */}
          <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <Button type="dashed" icon={<PlusOutlined />} onClick={addNode} style={{ flex: 1 }}>
              添加节点
            </Button>
          </div>

          {/* Save */}
          <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between' }}>
            {activeFlow.id && (
              <Popconfirm title="确认删除此流程？" onConfirm={() => deleteFlow(activeFlow)}>
                <Button danger icon={<DeleteOutlined />}>删除流程</Button>
              </Popconfirm>
            )}
            <Button
              type="primary" icon={<SaveOutlined />}
              loading={saving} onClick={handleSave}
              style={{ marginLeft: 'auto', background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
            >
              保存业务流程
            </Button>
          </div>
        </>
      ) : (
        <div style={{ textAlign: 'center', padding: 40, color: '#8b9ab5' }}>
          请先新建一个业务流程
        </div>
      )}

      <Modal
        title="新建业务流程"
        open={newFlowModal}
        onOk={handleNewFlow}
        onCancel={() => setNewFlowModal(false)}
        okText="创建"
        cancelText="取消"
      >
        <Input
          placeholder="流程名称（如：标准流程、A型流程）"
          value={newFlowName}
          onChange={e => setNewFlowName(e.target.value)}
        />
      </Modal>
    </div>
  )
}

// ============================================================
// Main Product Flow Page
// ============================================================
export default function ProductFlowPage() {
  const { productId } = useParams()
  const navigate = useNavigate()
  const [product, setProduct] = useState(null)
  const [processFlows, setProcessFlows] = useState([])
  const [craftFlows, setCraftFlows] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true)
      try {
        const [prod, pFlows, cFlows] = await Promise.all([
          api.get(`/products/${productId}`),
          api.get(`/products/${productId}/process-flows`),
          api.get(`/products/${productId}/craft-flows`),
        ])
        setProduct(prod)
        setProcessFlows(pFlows)
        setCraftFlows(cFlows)
      } catch {
        message.error('加载失败')
      } finally {
        setLoading(false)
      }
    }
    loadAll()
  }, [productId])

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}><Spin size="large" /></div>

  return (
    <div className="page-container fade-in">
      {/* Header */}
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/craft')}>
            返回
          </Button>
          <div>
            <div className="page-title" style={{ fontSize: 18 }}>
              📋 {product?.model || '产品流程'}
            </div>
            <div style={{ color: '#8b9ab5', fontSize: 12, marginTop: 2 }}>
              项目号：{product?.project_number} &nbsp;·&nbsp; 编号：{product?.project_code}
            </div>
          </div>
        </div>

        {/* Custom fields display */}
        <div>
          {(product?.custom_fields || []).map((f, i) => (
            <Tag key={i} color="blue">{f.name}: {f.value}</Tag>
          ))}
        </div>
      </div>

      <Card style={{ borderRadius: 12, border: '1px solid #e8edf5' }}>
        <Tabs
          defaultActiveKey="process"
          items={[
            {
              key: 'process',
              label: '📊 业务流程',
              children: <ProcessFlowTab productId={productId} initialFlows={processFlows} />
            },
            {
              key: 'craft',
              label: '🔧 工艺流程图',
              children: <CraftFlowTab productId={productId} product={product} initialFlows={craftFlows} />
            }
          ]}
        />
      </Card>
    </div>
  )
}
