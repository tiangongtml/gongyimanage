import React, { useState, useEffect, useRef } from 'react'
import {
  Layout, Upload, Button, Input, Modal, message, Tag,
  Tooltip, Progress, Typography, Empty, Alert
} from 'antd'
import {
  SearchOutlined, EyeOutlined, StopOutlined, CheckCircleOutlined, DeleteOutlined,
  CloudUploadOutlined, FileTextOutlined, DownloadOutlined, EditOutlined
} from '@ant-design/icons'
import api from '../utils/api'
import { useAuthStore } from '../store/authStore'
import axios from 'axios'

const { Sider, Content } = Layout
const { Text } = Typography

function FileCard({ file, isAdmin, onPreview, onDownload, onReplace, onToggleDisable, onDelete }) {
  const isPdf = file.mime_type === 'application/pdf' || file.original_name?.endsWith('.pdf')
  const isVisio = /\.(vsd|vsdx|vsdm|vss|vssx|vssm|vst|vstx|vstm|vdx|vsx|vtx)$/i.test(file.original_name || '')
  const size = (file.file_size / 1024 / 1024).toFixed(2)

  return (
    <div
      className={`file-card ${file.is_disabled ? 'disabled' : ''}`}
      onClick={() => onPreview(file)}
      style={{ marginBottom: 10 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 10,
          background: isPdf ? '#fff1f0' : isVisio ? '#e6f7ff' : '#f0f5ff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 24, flexShrink: 0
        }}>
          {isPdf ? '📄' : isVisio ? '📐' : '📁'}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 500, color: '#1a2332', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {file.original_name}
          </div>
          <div style={{ color: '#8b9ab5', fontSize: 11, marginTop: 2 }}>
            {size} MB · 更新于 {new Date(file.updated_at || file.created_at).toLocaleDateString('zh-CN')}
            {file.product_name && ` · ${file.product_name}`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
          <Tooltip title="预览">
            <Button size="small" type="text" icon={<EyeOutlined />} onClick={() => onPreview(file)} />
          </Tooltip>
          {!file.is_disabled && (
            <>
              <Tooltip title="下载到本地编辑">
                <Button size="small" type="text" icon={<DownloadOutlined />} onClick={() => onDownload(file)} />
              </Tooltip>
              <Tooltip title="上传覆盖">
                <Button size="small" type="text" icon={<EditOutlined />} onClick={() => onReplace(file)} />
              </Tooltip>
            </>
          )}
          {isAdmin && (
            <>
              <Tooltip title={file.is_disabled ? '启用' : '停用'}>
                <Button
                  size="small" type="text"
                  icon={file.is_disabled ? <CheckCircleOutlined style={{ color: '#52c41a' }} /> : <StopOutlined style={{ color: '#f5222d' }} />}
                  onClick={() => onToggleDisable(file)}
                />
              </Tooltip>
              <Tooltip title="删除">
                <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => onDelete(file)} />
              </Tooltip>
            </>
          )}
        </div>
      </div>
      {file.is_disabled && (
        <Tag color="error" style={{ marginTop: 6, fontSize: 11 }}>已停用</Tag>
      )}
    </div>
  )
}

export default function FilesPage() {
  const { user, token } = useAuthStore()
  const isAdmin = user?.role === 'admin'
  const [files, setFiles] = useState([])
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [previewFile, setPreviewFile] = useState(null)
  const [uploadModal, setUploadModal] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [productNameInput, setProductNameInput] = useState('')
  const [replaceTarget, setReplaceTarget] = useState(null)
  const [replacementFile, setReplacementFile] = useState(null)
  const [replacing, setReplacing] = useState(false)
  const [replaceProgress, setReplaceProgress] = useState(0)
  const fileInputRef = useRef()

  const fetchFiles = async () => {
    setLoading(true)
    try {
      const res = await api.get('/files', { params: { search, page, pageSize: 30 } })
      setFiles(res.data)
      setTotal(res.total)
    } catch { message.error('加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchFiles() }, [search, page])

  const handleUpload = async (file) => {
    setUploading(true)
    setUploadProgress(0)
    const formData = new FormData()
    formData.append('file', file)
    formData.append('product_name', productNameInput)
    try {
      await axios.post('/api/files/upload', formData, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => {
          setUploadProgress(Math.round(e.loaded / e.total * 100))
        }
      })
      message.success('上传成功')
      setUploadModal(false)
      setProductNameInput('')
      fetchFiles()
    } catch (err) {
      if (err.response?.status === 409) {
        message.warning(err.response?.data?.error || '文件已存在')
      } else {
        message.error(err.response?.data?.error || '上传失败')
      }
    }
    finally { setUploading(false) }
    return false
  }

  const handleToggleDisable = async (file) => {
    try {
      await api.patch(`/files/${file.id}/toggle-disable`)
      fetchFiles()
      message.success(file.is_disabled ? '文件已启用' : '文件已停用')
    } catch { message.error('操作失败') }
  }

  const handleDelete = async (file) => {
    Modal.confirm({
      title: '确认删除？',
      content: `将删除文件：${file.original_name}`,
      onOk: async () => {
        await api.delete(`/files/${file.id}`)
        fetchFiles()
        message.success('删除成功')
      }
    })
  }

  const handleDownload = (file) => {
    const link = document.createElement('a')
    link.href = `/api/files/${file.id}/download?token=${encodeURIComponent(token)}`
    link.download = file.original_name
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const openReplaceModal = (file) => {
    setReplaceTarget(file)
    setReplacementFile(null)
    setReplaceProgress(0)
  }

  const closeReplaceModal = () => {
    if (replacing) return
    setReplaceTarget(null)
    setReplacementFile(null)
    setReplaceProgress(0)
  }

  const handleReplace = async () => {
    if (!replaceTarget || !replacementFile) {
      message.warning('请选择修改后保存的文件')
      return
    }
    setReplacing(true)
    setReplaceProgress(0)
    const formData = new FormData()
    formData.append('file', replacementFile)
    formData.append('expected_updated_at', replaceTarget.updated_at || '')
    try {
      await axios.put(`/api/files/${replaceTarget.id}/replace`, formData, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => {
          if (event.total) setReplaceProgress(Math.round(event.loaded / event.total * 100))
        }
      })
      message.success('文件已覆盖更新')
      setReplaceTarget(null)
      setReplacementFile(null)
      fetchFiles()
    } catch (err) {
      message.error(err.response?.data?.error || '文件覆盖失败，原文件未修改')
    } finally {
      setReplacing(false)
    }
  }

  const previewUrl = previewFile ? `/api/files/${previewFile.id}/preview?token=${token}` : ''

  return (
    <div className="page-container fade-in">
      <div className="page-header">
        <div className="page-title">
          <div className="icon"><FileTextOutlined /></div>
          文件管理
        </div>
        <Button
          type="primary" icon={<CloudUploadOutlined />}
          onClick={() => setUploadModal(true)}
          style={{ background: 'linear-gradient(135deg,#5b8dee,#7c5bf0)', border: 'none' }}
        >
          上传文件
        </Button>
      </div>

      <Layout style={{ background: 'transparent', gap: 16 }}>
        {/* Left sidebar */}
        <Sider width={260} style={{ background: 'transparent' }}>
          <div style={{ background: 'white', borderRadius: 12, padding: 16, border: '1px solid #e8edf5', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
            <div style={{ fontWeight: 600, marginBottom: 12, color: '#1a2332', fontSize: 14 }}>
              🔍 筛选条件
            </div>
            <Input
              placeholder="产品名称模糊查询..."
              prefix={<SearchOutlined style={{ color: '#5b8dee' }} />}
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }}
              allowClear
              style={{ borderRadius: 8 }}
            />
            <div style={{ marginTop: 16, color: '#8b9ab5', fontSize: 12, lineHeight: 1.8 }}>
              <div>共 {total} 个文件</div>
              {isAdmin && <div style={{ color: '#fa8c16' }}>👑 管理员模式</div>}
            </div>
          </div>
        </Sider>

        {/* Main content */}
        <Content>
          <div style={{
            background: 'white', borderRadius: 12, padding: 16,
            border: '1px solid #e8edf5', boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
            minHeight: 400,
          }}>
            {loading ? (
              <div style={{ textAlign: 'center', padding: 40 }}>加载中...</div>
            ) : files.length === 0 ? (
              <Empty description="暂无文件" />
            ) : (
              files.map(f => (
                <FileCard
                  key={f.id}
                  file={f}
                  isAdmin={isAdmin}
                  onPreview={setPreviewFile}
                  onDownload={handleDownload}
                  onReplace={openReplaceModal}
                  onToggleDisable={handleToggleDisable}
                  onDelete={handleDelete}
                />
              ))
            )}
          </div>
        </Content>

        {/* Right sidebar */}
        <Sider width={220} style={{ background: 'transparent' }}>
          <div style={{ background: 'white', borderRadius: 12, padding: 16, border: '1px solid #e8edf5', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
            <div style={{ fontWeight: 600, marginBottom: 12, color: '#1a2332', fontSize: 14 }}>
              📊 文件统计
            </div>
            <div style={{ color: '#8b9ab5', fontSize: 12, lineHeight: 2 }}>
              <div>📄 PDF 文件：{files.filter(f => f.mime_type === 'application/pdf').length}</div>
              <div>📁 其他文件：{files.filter(f => f.mime_type !== 'application/pdf').length}</div>
              {isAdmin && <div style={{ color: '#f5222d' }}>🚫 已停用：{files.filter(f => f.is_disabled).length}</div>}
            </div>
          </div>
        </Sider>
      </Layout>

      {/* Preview Modal */}
      <Modal
        title={previewFile?.original_name}
        open={!!previewFile}
        onCancel={() => setPreviewFile(null)}
        footer={null}
        width="100vw"
        style={{ top: 0, maxWidth: '100vw', paddingBottom: 0 }}
        className="file-preview-modal"
      >
        {previewFile && (
          <iframe
            src={`${previewUrl}#toolbar=0`}
            className="file-preview-frame"
            title={previewFile.original_name}
          />
        )}
      </Modal>

      {/* Upload Modal */}
      <Modal
        title="上传文件"
        open={uploadModal}
        onCancel={() => setUploadModal(false)}
        footer={null}
        width={480}
      >
        <div style={{ marginBottom: 12 }}>
          <Text style={{ fontSize: 13 }}>关联产品名称（可选）：</Text>
          <Input
            placeholder="输入产品名称便于后续搜索"
            value={productNameInput}
            onChange={e => setProductNameInput(e.target.value)}
            style={{ marginTop: 6, borderRadius: 8 }}
          />
        </div>
        <Upload.Dragger
          beforeUpload={handleUpload}
          showUploadList={false}
          multiple={false}
          disabled={uploading}
          style={{ borderRadius: 12 }}
        >
          <p style={{ fontSize: 48 }}>📂</p>
          <p style={{ fontWeight: 600, color: '#1a2332' }}>点击或拖拽文件到此处</p>
          <p style={{ color: '#8b9ab5', fontSize: 12 }}>支持 PDF、Visio 及其他文件，最大 500MB</p>
          <p style={{ color: '#8b9ab5', fontSize: 12 }}>Visio 文件上传后会自动生成 PDF 在线预览</p>
        </Upload.Dragger>
        {uploading && (
          <div style={{ marginTop: 16 }}>
            <Progress percent={uploadProgress} status="active" />
            <Text style={{ color: '#8b9ab5', fontSize: 12 }}>正在上传...{uploadProgress}%</Text>
          </div>
        )}
      </Modal>

      {/* Replace file modal */}
      <Modal
        title="上传覆盖文件"
        open={!!replaceTarget}
        onCancel={closeReplaceModal}
        onOk={handleReplace}
        okText="确认覆盖"
        cancelText="取消"
        confirmLoading={replacing}
        maskClosable={!replacing}
        closable={!replacing}
        width={520}
      >
        <Alert
          type="warning"
          showIcon
          message="覆盖后只保留新文件，原文件无法恢复"
          description={`当前文件：${replaceTarget?.original_name || ''}`}
          style={{ marginBottom: 16 }}
        />
        <Upload.Dragger
          beforeUpload={(file) => { setReplacementFile(file); return false }}
          onRemove={() => setReplacementFile(null)}
          fileList={replacementFile ? [replacementFile] : []}
          maxCount={1}
          multiple={false}
          disabled={replacing}
          style={{ borderRadius: 12 }}
        >
          <p style={{ fontSize: 42 }}>📝</p>
          <p style={{ fontWeight: 600, color: '#1a2332' }}>选择本地软件修改后保存的文件</p>
          <p style={{ color: '#8b9ab5', fontSize: 12 }}>支持拖拽上传，最大 500MB</p>
        </Upload.Dragger>
        {replacing && (
          <div style={{ marginTop: 16 }}>
            <Progress percent={replaceProgress} status="active" />
            <Text style={{ color: '#8b9ab5', fontSize: 12 }}>正在上传并覆盖，请勿关闭页面</Text>
          </div>
        )}
      </Modal>
    </div>
  )
}
