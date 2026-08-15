import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Spin } from 'antd'
import AppLayout from './components/Layout/AppLayout'
import LoginPage from './pages/LoginPage'
import { useAuthStore } from './store/authStore'

const CraftPage = lazy(() => import('./pages/CraftPage'))
const FilesPage = lazy(() => import('./pages/FilesPage'))
const PlansPage = lazy(() => import('./pages/PlansPage'))
const ProductionPage = lazy(() => import('./pages/ProductionPage'))
const ScanWorkPage = lazy(() => import('./pages/ScanWorkPage'))
const QualityPage = lazy(() => import('./pages/QualityPage'))
const EquipmentPage = lazy(() => import('./pages/EquipmentPage'))
const RepairPage = lazy(() => import('./pages/RepairPage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const KanbanPage = lazy(() => import('./pages/KanbanPage'))

function PrivateRoute({ children }) {
  const token = useAuthStore(s => s.token)
  if (!token) return <Navigate to="/login" replace />
  return children
}

const LoadingFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
    <Spin size="large" tip="加载中..." />
  </div>
)

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={
            <PrivateRoute>
              <AppLayout />
            </PrivateRoute>
          }>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="kanban" element={<KanbanPage />} />
            <Route path="craft/*" element={<CraftPage />} />
            <Route path="files" element={<FilesPage />} />
            <Route path="plans" element={<PlansPage />} />
            <Route path="production" element={<ProductionPage />} />
            <Route path="scanning" element={<ScanWorkPage />} />
            <Route path="quality" element={<QualityPage />} />
            <Route path="equipment" element={<EquipmentPage />} />
            <Route path="repair" element={<RepairPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
