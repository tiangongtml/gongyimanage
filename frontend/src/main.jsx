import React from 'react'
import ReactDOM from 'react-dom/client'
import { ConfigProvider } from 'antd'
import { StyleProvider, legacyLogicalPropertiesTransformer } from '@ant-design/cssinjs'
import zhCN from 'antd/locale/zh_CN'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import '@fontsource/inter/300.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import App from './App'
import './index.css'

dayjs.locale('zh-cn')

ReactDOM.createRoot(document.getElementById('root')).render(
  <StyleProvider
    hashPriority="high"
    transformers={[legacyLogicalPropertiesTransformer]}
  >
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#5b8dee',
          colorSuccess: '#52c41a',
          colorWarning: '#faad14',
          colorError: '#ff4d4f',
          borderRadius: 8,
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        },
        components: {
          Layout: {
            siderBg: '#0f1724',
            triggerBg: '#1a2332',
          },
          Menu: {
            darkItemBg: '#0f1724',
            darkSubMenuItemBg: '#0d1520',
            darkItemSelectedBg: '#5b8dee22',
            darkItemSelectedColor: '#5b8dee',
          }
        }
      }}
    >
      <App />
    </ConfigProvider>
  </StyleProvider>
)
