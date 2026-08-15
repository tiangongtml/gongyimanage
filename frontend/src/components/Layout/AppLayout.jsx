import React, { useState } from 'react'
import { Layout, Menu, Avatar, Dropdown, Badge, Tooltip } from 'antd'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  DashboardOutlined, ToolOutlined, FileTextOutlined,
  CalendarOutlined, PlayCircleOutlined, SafetyOutlined,
  AppstoreOutlined, RetweetOutlined, LogoutOutlined,
  UserOutlined, MenuFoldOutlined, MenuUnfoldOutlined,
  BellOutlined, BarcodeOutlined, FundOutlined
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'

const { Sider, Header, Content } = Layout

const menuItems = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: '工作台' },
  { key: '/kanban', icon: <FundOutlined />, label: '看板模块' },
  { key: '/craft', icon: <ToolOutlined />, label: '工艺管理' },
  { key: '/files', icon: <FileTextOutlined />, label: '文件管理' },
  { key: '/plans', icon: <CalendarOutlined />, label: '生产计划' },
  { key: '/production', icon: <PlayCircleOutlined />, label: '生产模块' },
  { key: '/scanning', icon: <BarcodeOutlined />, label: '生产作业' },
  { key: '/quality', icon: <SafetyOutlined />, label: '质量检验' },
  { key: '/equipment', icon: <AppstoreOutlined />, label: '设备管理' },
  { key: '/repair', icon: <RetweetOutlined />, label: '返修模块' },
]

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout } = useAuthStore()

  const selectedKey = '/' + location.pathname.split('/')[1]

  const userMenu = {
    items: [
      { key: 'info', label: `${user?.display_name || user?.username}`, disabled: true, icon: <UserOutlined /> },
      { type: 'divider' },
      { key: 'logout', label: '退出登录', icon: <LogoutOutlined />, danger: true },
    ],
    onClick: ({ key }) => {
      if (key === 'logout') {
        logout()
        navigate('/login')
      }
    }
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsed={collapsed}
        collapsible
        trigger={null}
        width={220}
        theme="dark"
        style={{
          background: '#0f1724',
          boxShadow: '2px 0 16px rgba(0,0,0,0.3)',
          position: 'fixed',
          left: 0, top: 0, bottom: 0,
          zIndex: 100,
          overflow: 'auto',
        }}
      >
        <div className="sidebar-logo">
          <div className="logo-icon">🏭</div>
          {!collapsed && <span className="logo-text">MES 管理系统</span>}
        </div>

        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey]}
          style={{ background: 'transparent', border: 'none', marginTop: 8 }}
          items={menuItems.map(item => ({
            ...item,
            onClick: () => navigate(item.key),
            style: {
              margin: '2px 8px',
              borderRadius: 8,
              height: 44,
              lineHeight: '44px',
            }
          }))}
        />

        {/* Role badge */}
        {!collapsed && (
          <div style={{
            position: 'absolute', bottom: 16, left: 12, right: 12,
            background: '#1a2332', borderRadius: 8, padding: '8px 12px',
            display: 'flex', alignItems: 'center', gap: 8
          }}>
            <div style={{
              width: 8, height: 8, borderRadius: '50%',
              background: user?.role === 'admin' ? '#52c41a' : '#5b8dee'
            }} />
            <span style={{ color: '#8b9ab5', fontSize: 12 }}>
              {user?.role === 'admin' ? '管理员' : '普通用户'}
            </span>
          </div>
        )}
      </Sider>

      <Layout style={{ marginLeft: collapsed ? 80 : 220, transition: 'margin-left 0.2s' }}>
        <Header style={{
          padding: '0 24px',
          background: 'white',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid #e8edf5',
          boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
          position: 'sticky', top: 0, zIndex: 99,
          height: 56,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              onClick={() => setCollapsed(!collapsed)}
              style={{ cursor: 'pointer', fontSize: 18, color: '#5b8dee', padding: 4 }}
            >
              {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            </div>
            <div style={{ color: '#8b9ab5', fontSize: 13 }}>
              {menuItems.find(m => m.key === selectedKey)?.label || '工作台'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Tooltip title="通知">
              <Badge count={0} size="small">
                <BellOutlined style={{ fontSize: 18, color: '#8b9ab5', cursor: 'pointer' }} />
              </Badge>
            </Tooltip>
            <Dropdown menu={userMenu} placement="bottomRight" arrow>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <Avatar
                  size={32}
                  style={{ background: 'var(--gradient-primary)', fontSize: 14 }}
                >
                  {(user?.display_name || user?.username || 'U')[0].toUpperCase()}
                </Avatar>
                <span style={{ color: '#1a2332', fontWeight: 500, fontSize: 13 }}>
                  {user?.display_name || user?.username}
                </span>
              </div>
            </Dropdown>
          </div>
        </Header>

        <Content style={{ background: '#f0f4f8', minHeight: 'calc(100vh - 56px)' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}
