import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Empty, Input, Progress, Select, Space, Tag, Typography, message } from 'antd'
import {
  BarcodeOutlined, CheckCircleOutlined, ClockCircleOutlined, FileExcelOutlined,
  ExclamationCircleOutlined, StopOutlined
} from '@ant-design/icons'
import api from '../../utils/api'

const { Text, Title } = Typography

const STATUS_OPTIONS = [
  { value: 'qualified', label: '合格' },
  { value: 'unqualified', label: '不合格' },
  { value: 'concession', label: '让步' },
  { value: 'uninspected', label: '未检验' }
]

const STATUS_META = {
  qualified: { label: '合格', icon: <CheckCircleOutlined /> },
  unqualified: { label: '不合格', icon: <StopOutlined /> },
  concession: { label: '让步', icon: <ExclamationCircleOutlined /> },
  uninspected: { label: '等待检验', icon: <ClockCircleOutlined /> }
}

export default function QualityChecklistTable({
  task,
  node,
  template,
  activeBarcode,
  operatorId,
  productGrade,
  manufacturer,
  isRework,
  onBarcodeChange,
  onChanged
}) {
  const [savingId, setSavingId] = useState(null)
  const [savingRemarkId, setSavingRemarkId] = useState(null)
  const [remarkDrafts, setRemarkDrafts] = useState({})
  const [confirming, setConfirming] = useState(false)
  const barcodeOptions = useMemo(() => {
    const seen = new Set()
    return (task.records || [])
      .filter(record => {
        if (record.node_key !== node.key || seen.has(record.barcode)) return false
        seen.add(record.barcode)
        return true
      })
      .map(record => ({ value: record.barcode, label: record.barcode }))
  }, [task.records, node.key])

  // 切换一维码时才更新备注草稿，避免后台刷新覆盖正在输入的内容。
  useEffect(() => {
    setRemarkDrafts({})
  }, [node.key, activeBarcode])

  const checksByContent = useMemo(() => {
    const map = new Map()
    for (const check of (task.quality_checks || [])) {
      if (check.node_key === node.key && check.barcode === activeBarcode) {
        map.set(check.content_id, check)
      }
    }
    return map
  }, [task.quality_checks, node.key, activeBarcode])

  const totalContents = template.items.reduce((sum, item) => sum + (item.contents || []).length, 0)
  const completedCount = [...checksByContent.values()].filter(check => check.status !== 'uninspected').length
  const percent = totalContents ? Math.round(completedCount / totalContents * 100) : 0

  const confirmAndGenerateReport = async () => {
    if (!activeBarcode || confirming) return
    if (percent !== 100) {
      message.warning('请先完成全部检验明细')
      return
    }
    if (!operatorId || !String(productGrade || '').trim() || !String(manufacturer || '').trim()) {
      message.warning('请先在页面上方填写操作人员、产品等级和生产厂家')
      return
    }
    setConfirming(true)
    try {
      const result = await api.post('/scanning/quality-checks/confirm', {
        batch_id: task.id,
        node_key: node.key,
        barcode: activeBarcode,
        operator_id: operatorId,
        product_grade: String(productGrade).trim(),
        manufacturer: String(manufacturer).trim(),
        is_rework: isRework
      })

      try {
        const blob = await api.get('/scanning/quality-checks/export', {
          params: {
            batch_id: task.id,
            node_key: node.key,
            barcode: activeBarcode
          },
          responseType: 'blob'
        })
        const url = window.URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = result.filename || `质检报告_${activeBarcode}.xls`
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.URL.revokeObjectURL(url)
      } catch (downloadErr) {
        console.error('报告浏览器下载失败:', downloadErr)
      }

      message.success(`已确认并生成报告：${result.report_path}`)
      await onChanged()
    } catch (err) {
      message.error(err?.error || '质检确认并生成报告失败')
    } finally {
      setConfirming(false)
    }
  }

  const saveRemark = async (check) => {
    if (!check || savingRemarkId === check.id) return
    const remark = remarkDrafts[check.id] ?? check.remark ?? ''
    if (remark === (check.remark || '')) return
    setSavingRemarkId(check.id)
    try {
      await api.patch(`/scanning/quality-checks/${check.id}/remark`, { remark })
      message.success('备注已保存')
      await onChanged()
    } catch (err) {
      message.error(err?.error || '备注保存失败')
    } finally {
      setSavingRemarkId(null)
    }
  }

  const updateStatus = async (check, status) => {
    if (!check || savingId) return
    if (status !== 'uninspected' && !operatorId) {
      message.warning('请先在页面上方选择操作人员')
      return
    }
    setSavingId(check.id)
    try {
      const result = await api.patch(`/scanning/quality-checks/${check.id}`, {
        status,
        operator_id: operatorId || null,
        product_grade: productGrade,
        manufacturer
      })
      message.success(status === 'uninspected' ? '已恢复为未检验' : `检验结论：${STATUS_META[status].label}`)
      await onChanged()
    } catch (err) {
      message.error(err?.error || '检验状态保存失败')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="quality-checklist-panel">
      <Alert
        type="info"
        showIcon
        message="质量检验工序"
        description="扫描产品一维码后，检验状态默认合格；可逐条修改结论和填写备注。全部确认无误后，点击表格底部“确认并生成报告”。"
      />
      <div className="quality-checklist-toolbar">
        <div>
          <Title level={5}><BarcodeOutlined /> 当前产品一维码</Title>
          <Select
            showSearch
            value={activeBarcode || undefined}
            onChange={onBarcodeChange}
            placeholder="请先扫描条码，或选择已扫描条码"
            options={barcodeOptions}
            style={{ minWidth: 300 }}
          />
        </div>
        <div className="quality-checklist-progress">
          <Text>{completedCount} / {totalContents} 条已完成</Text>
          <Progress percent={percent} size="small" status={percent === 100 ? 'success' : 'active'} />
        </div>
      </div>

      {!activeBarcode ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="扫描一个产品一维码后开始填写检验状态" />
      ) : !totalContents ? (
        <Alert type="warning" showIcon message="该质检工序还没有配置检验内容" />
      ) : (
        <div className="quality-checklist-table-wrap">
          <table className="quality-checklist-table">
            <thead>
              <tr>
                <th>检验项目</th>
                <th>检验内容</th>
                <th>检验状态</th>
                <th>备注</th>
              </tr>
            </thead>
            <tbody>
              {template.items.flatMap(item => {
                const contents = item.contents || []
                return contents.map((content, contentIndex) => {
                  const check = checksByContent.get(content.content_id)
                  return (
                    <tr key={content.content_id}>
                      {contentIndex === 0 && (
                        <td rowSpan={contents.length} className="quality-item-cell">
                          <Text strong>{check?.item_name || item.name}</Text>
                          <Tag color="blue">{contents.length} 条</Tag>
                        </td>
                      )}
                      <td className="quality-content-cell">
                        <span className="quality-content-index">{contentIndex + 1}</span>
                        <Text>{check?.content_snapshot || content.content}</Text>
                      </td>
                      <td className="quality-status-cell">
                        <Select
                          value={check?.status || 'qualified'}
                          options={STATUS_OPTIONS}
                          disabled={!check}
                          loading={savingId === check?.id}
                          onChange={status => updateStatus(check, status)}
                          className={`quality-status-${check?.status || 'qualified'}`}
                        />
                        <Space size={4} className={`quality-status-meta ${check?.status || 'qualified'}`}>
                          {check ? STATUS_META[check.status]?.icon : <CheckCircleOutlined />}
                          <span>
                            {!check
                              ? '请重新扫描以生成明细'
                              : check.status === 'uninspected'
                                ? STATUS_META.uninspected.label
                                : `${STATUS_META[check.status]?.label || check.status} · ${check.inspected_operator_name || '未选择操作人员'}`}
                          </span>
                        </Space>
                      </td>
                      <td className="quality-remark-cell">
                        <Input.TextArea
                          value={remarkDrafts[check?.id] ?? check?.remark ?? ''}
                          disabled={!check || savingRemarkId === check?.id}
                          autoSize={{ minRows: 1, maxRows: 4 }}
                          maxLength={2000}
                          placeholder="填写备注（可选）"
                          onChange={event => setRemarkDrafts(current => ({
                            ...current,
                            [check.id]: event.target.value
                          }))}
                          onBlur={() => saveRemark(check)}
                        />
                      </td>
                    </tr>
                  )
                })
              })}
            </tbody>
          </table>
          <div className="quality-checklist-confirm">
            <Text type="secondary">确认后会锁定本次报告生成时间，并将报告归档到质检记录目录。</Text>
            <Button
              type="primary"
              icon={<FileExcelOutlined />}
              loading={confirming}
              disabled={!activeBarcode || percent !== 100 || !operatorId || !String(productGrade || '').trim() || !String(manufacturer || '').trim()}
              onClick={confirmAndGenerateReport}
            >
              确认并生成报告
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
