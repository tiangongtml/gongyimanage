import React, { useState } from 'react'
import { Form, Input, Button, message, Checkbox } from 'antd'
import { UserOutlined, LockOutlined, LoginOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../utils/api'
import { useAuthStore } from '../store/authStore'

export default function LoginPage() {
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const setAuth = useAuthStore(s => s.setAuth)

  const onFinish = async (values) => {
    setLoading(true)
    try {
      const res = await api.post('/auth/login', values)
      setAuth(res.token, res.user)
      message.success(`欢迎回来，${res.user.display_name || res.user.username}！`)
      navigate('/dashboard')
    } catch (err) {
      message.error(err?.error || '登录失败，请检查用户名和密码')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #0f1724 0%, #1a2a45 50%, #0f1724 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Background decoration */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: `radial-gradient(circle at 20% 20%, rgba(91,141,238,0.12) 0%, transparent 50%),
                          radial-gradient(circle at 80% 80%, rgba(124,91,240,0.12) 0%, transparent 50%)`,
      }} />

      {/* Grid pattern */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: `linear-gradient(rgba(91,141,238,0.04) 1px, transparent 1px),
                          linear-gradient(90deg, rgba(91,141,238,0.04) 1px, transparent 1px)`,
        backgroundSize: '40px 40px',
      }} />

      <div style={{
        position: 'relative', zIndex: 1,
        width: 420,
        background: 'rgba(255,255,255,0.05)',
        backdropFilter: 'blur(20px)',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 20,
        padding: '48px 40px',
        boxShadow: '0 24px 80px rgba(0,0,0,0.4)',
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <div style={{
            width: 72, height: 72,
            background: 'linear-gradient(135deg, #5b8dee 0%, #7c5bf0 100%)',
            borderRadius: 20,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 36, margin: '0 auto 16px',
            boxShadow: '0 8px 32px rgba(91,141,238,0.4)',
          }}>
            🏭
          </div>
          <h1 style={{ color: '#e8edf5', fontSize: 24, fontWeight: 700, margin: '0 0 6px' }}>
            MES 制造管理系统
          </h1>
          <p style={{ color: '#8b9ab5', fontSize: 13, margin: 0 }}>
            Manufacturing Execution System
          </p>
        </div>

        <Form layout="vertical" onFinish={onFinish} initialValues={{ username: 'admin', password: 'admin123' }}>
          <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input
              prefix={<UserOutlined style={{ color: '#5b8dee' }} />}
              placeholder="用户名"
              size="large"
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: 10,
                color: '#e8edf5',
              }}
            />
          </Form.Item>

          <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password
              prefix={<LockOutlined style={{ color: '#5b8dee' }} />}
              placeholder="密码"
              size="large"
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: 10,
                color: '#e8edf5',
              }}
            />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            size="large"
            loading={loading}
            icon={<LoginOutlined />}
            block
            style={{
              height: 48,
              borderRadius: 10,
              background: 'linear-gradient(135deg, #5b8dee 0%, #7c5bf0 100%)',
              border: 'none',
              fontSize: 15,
              fontWeight: 600,
              boxShadow: '0 4px 20px rgba(91,141,238,0.4)',
              marginTop: 8,
            }}
          >
            登录
          </Button>
        </Form>

        <div style={{ textAlign: 'center', marginTop: 24, color: '#8b9ab5', fontSize: 12 }}>
          默认账号: admin / admin123 &nbsp;|&nbsp; user1 / admin123
        </div>
      </div>
    </div>
  )
}
