import React, { useCallback, useEffect, useState } from 'react'
import { Button, Empty, Image, Popconfirm, Tag, Typography, message } from 'antd'
import {
  CameraOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  PictureOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'

const { Text, Title } = Typography

function PhotoCard({ photo, onConfirm, onDelete }) {
  return (
    <div className={`scan-photo-card ${photo.status}`}>
      <Image src={photo.url} alt={photo.original_name} className="scan-photo-image" />
      <div className="scan-photo-meta">
        <Text ellipsis title={photo.original_name}>{photo.original_name}</Text>
        <span><ClockCircleOutlined /> {dayjs(photo.captured_at).format('MM-DD HH:mm:ss')}</span>
        <span>{photo.captured_by_name || '当前用户'}</span>
      </div>
      <div className="scan-photo-actions">
        {photo.status === 'pending' && (
          <Button type="primary" size="small" icon={<CheckOutlined />} onClick={() => onConfirm(photo.id)}>
            确认填入
          </Button>
        )}
        <Popconfirm title="确认删除这张照片？" onConfirm={() => onDelete(photo.id)}>
          <Button danger size="small" icon={<DeleteOutlined />} />
        </Popconfirm>
      </div>
    </div>
  )
}

export default function MobilePhotoPanel({ task, activeNode, photos, onChanged }) {
  const [capturing, setCapturing] = useState(false)
  const [checkingCamera, setCheckingCamera] = useState(false)
  const [cameraStatus, setCameraStatus] = useState(null)

  const refreshCameraStatus = useCallback(async () => {
    if (!activeNode?.allows_photo) return
    setCheckingCamera(true)
    try {
      setCameraStatus(await api.get('/scanning/camera/status'))
    } catch (err) {
      setCameraStatus({ available: false, error: err?.error || '无法连接手机拍照服务' })
    } finally {
      setCheckingCamera(false)
    }
  }, [activeNode?.allows_photo])

  useEffect(() => {
    void refreshCameraStatus()
  }, [refreshCameraStatus])

  const capturePhoto = async () => {
    if (!task?.id || !activeNode?.key) return
    setCapturing(true)
    try {
      await api.post('/scanning/camera/capture', {
        batch_id: task.id,
        node_key: activeNode.key,
      })
      message.success('拍照完成，照片已关联当前工序')
      await Promise.resolve(onChanged?.())
      await refreshCameraStatus()
    } catch (err) {
      message.error(err?.error || '手机立即拍照失败')
      await refreshCameraStatus()
    } finally {
      setCapturing(false)
    }
  }

  const confirmPhoto = async (id) => {
    try {
      await api.patch(`/scanning/photos/${id}/confirm`)
      message.success('照片已确认填入')
      onChanged?.()
    } catch (err) {
      message.error(err?.error || '照片确认失败')
    }
  }

  const deletePhoto = async (id) => {
    try {
      await api.delete(`/scanning/photos/${id}`)
      message.success('照片已删除')
      onChanged?.()
    } catch (err) {
      message.error(err?.error || '照片删除失败')
    }
  }

  const statusText = cameraStatus?.available
    ? `手机已连接${cameraStatus.device?.serial ? `（${cameraStatus.device.serial}）` : ''}`
    : (cameraStatus?.error || '正在检查手机连接')

  return (
    <div className="scan-photo-panel">
      <div className="scan-section-heading">
        <div>
          <Title level={5}><PictureOutlined /> 现场照片</Title>
          <Text type="secondary">点击“立即拍照”后，电脑会控制已连接的手机拍照并自动关联当前工序。</Text>
          <div className="camera-connection-status">
            <Tag color={cameraStatus?.available ? 'success' : 'default'}>
              {cameraStatus?.available ? '拍照设备正常' : '拍照设备未就绪'}
            </Tag>
            <Text type={cameraStatus?.available ? 'success' : 'secondary'}>{statusText}</Text>
            <Button
              type="link"
              size="small"
              icon={<ReloadOutlined />}
              loading={checkingCamera}
              onClick={refreshCameraStatus}
            >
              刷新
            </Button>
          </div>
        </div>
        <Button
          type="primary"
          icon={<CameraOutlined />}
          loading={capturing}
          disabled={checkingCamera}
          onClick={capturePhoto}
        >
          立即拍照
        </Button>
      </div>
      {photos.length ? (
        <div className="scan-photo-grid">
          {photos.map(photo => (
            <PhotoCard
              key={photo.id}
              photo={photo}
              onConfirm={confirmPhoto}
              onDelete={deletePhoto}
            />
          ))}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前工序暂无照片" />}
    </div>
  )
}
