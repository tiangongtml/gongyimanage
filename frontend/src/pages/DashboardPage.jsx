import React, { useEffect, useState } from 'react'
import { Row, Col, Card, Statistic, List, Tag, Typography, Progress } from 'antd'
import {
  ToolOutlined, FileTextOutlined, CalendarOutlined,
  PlayCircleOutlined, SafetyOutlined, AppstoreOutlined,
  RetweetOutlined, TrophyOutlined
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../utils/api'
import { useAuthStore } from '../store/authStore'

const { Title, Text } = Typography

const moduleCards = [
  { title: '工艺管理', icon: <ToolOutlined />, color: '#5b8dee', path: '/craft', desc: '产品信息与工艺流程' },
  { title: '文件管理', icon: <FileTextOutlined />, color: '#7c5bf0', path: '/files', desc: '文件上传与查阅' },
  { title: '生产计划', icon: <CalendarOutlined />, color: '#52c41a', path: '/plans', desc: '任务排程与进度' },
  { title: '生产模块', icon: <PlayCircleOutlined />, color: '#fa8c16', path: '/production', desc: '生产流程记录' },
  { title: '质量检验', icon: <SafetyOutlined />, color: '#eb2f96', path: '/quality', desc: '检验工序与项目管理' },
  { title: '设备管理', icon: <AppstoreOutlined />, color: '#13c2c2', path: '/equipment', desc: '设备保养记录' },
  { title: '返修模块', icon: <RetweetOutlined />, color: '#f5222d', path: '/repair', desc: '产品返修追踪' },
]

export default function DashboardPage() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const [stats, setStats] = useState({ products: 0, plans: 0, files: 0, repairs: 0 })

  useEffect(() => {
    Promise.all([
      api.get('/products?pageSize=1').catch(() => ({ total: 0 })),
      api.get('/plans?pageSize=1').catch(() => ({ total: 0 })),
      api.get('/files?pageSize=1').catch(() => ({ total: 0 })),
      api.get('/repairs?pageSize=1').catch(() => ({ total: 0 })),
    ]).then(([p, pl, f, r]) => {
      setStats({ products: p.total || 0, plans: pl.total || 0, files: f.total || 0, repairs: r.total || 0 })
    })
  }, [])

  return (
    <div className="page-container fade-in">
      {/* Welcome */}
      <div style={{
        background: 'linear-gradient(135deg, #5b8dee 0%, #7c5bf0 100%)',
        borderRadius: 16, padding: '28px 32px', marginBottom: 24,
        color: 'white', position: 'relative', overflow: 'hidden'
      }}>
        <div style={{
          position: 'absolute', right: -20, top: -20,
          width: 200, height: 200,
          background: 'rgba(255,255,255,0.08)',
          borderRadius: '50%',
        }} />
        <div style={{
          position: 'absolute', right: 60, bottom: -40,
          width: 150, height: 150,
          background: 'rgba(255,255,255,0.05)',
          borderRadius: '50%',
        }} />
        <Title level={3} style={{ color: 'white', margin: 0, fontSize: 22 }}>
          🏭 欢迎回来，{user?.display_name || user?.username}
        </Title>
        <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, display: 'block', marginTop: 6 }}>
          {new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}
          &nbsp;·&nbsp; MES 制造管理系统
        </Text>
      </div>

      {/* Stats */}
      <Row gutter={16} style={{ marginBottom: 24 }}>
        {[
          { label: '产品总数', value: stats.products, icon: '🔧', color: '#5b8dee' },
          { label: '生产计划', value: stats.plans, icon: '📋', color: '#52c41a' },
          { label: '文件数量', value: stats.files, icon: '📄', color: '#7c5bf0' },
          { label: '返修记录', value: stats.repairs, icon: '🔄', color: '#fa8c16' },
        ].map(item => (
          <Col xs={12} sm={6} key={item.label}>
            <div className="stat-card" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>{item.icon}</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: item.color }}>{item.value}</div>
              <div style={{ color: '#8b9ab5', fontSize: 13, marginTop: 2 }}>{item.label}</div>
            </div>
          </Col>
        ))}
      </Row>

      {/* Module navigation cards */}
      <Title level={5} style={{ color: '#1a2332', marginBottom: 16, fontWeight: 600 }}>
        功能模块
      </Title>
      <Row gutter={[16, 16]}>
        {moduleCards.map(mod => (
          <Col xs={24} sm={12} md={8} lg={6} key={mod.title}>
            <div
              className="stat-card"
              onClick={() => navigate(mod.path)}
              style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 16 }}
            >
              <div style={{
                width: 48, height: 48,
                background: `${mod.color}18`,
                borderRadius: 12,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 22, color: mod.color, flexShrink: 0
              }}>
                {mod.icon}
              </div>
              <div>
                <div style={{ fontWeight: 600, color: '#1a2332', fontSize: 15 }}>{mod.title}</div>
                <div style={{ color: '#8b9ab5', fontSize: 12, marginTop: 2 }}>{mod.desc}</div>
              </div>
            </div>
          </Col>
        ))}
      </Row>
    </div>
  )
}
