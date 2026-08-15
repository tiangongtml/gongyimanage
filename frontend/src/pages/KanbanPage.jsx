import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Button, Card, Progress, Table, Tag, Typography, message } from 'antd';
import {
  FullscreenExitOutlined, FullscreenOutlined,
  ReloadOutlined, SyncOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import api from '../utils/api';

const { Title } = Typography;

export default function KanbanPage() {
  const [loading, setLoading] = useState(false);
  const [taskDetails, setTaskDetails] = useState([]);
  const [progressTracking, setProgressTracking] = useState([]);
  const [nowTime, setNowTime] = useState(dayjs().format('YYYY-MM-DD HH:mm:ss'));
  const [lastUpdated, setLastUpdated] = useState(dayjs().format('HH:mm:ss'));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef(null);

  // 轮播页码状态（每页展示 10 条）
  const [taskPageIndex, setTaskPageIndex] = useState(0);
  const [trackingPageIndex, setTrackingPageIndex] = useState(0);

  // 1 秒真实时钟
  useEffect(() => {
    const clockTimer = setInterval(() => {
      setNowTime(dayjs().format('YYYY-MM-DD HH:mm:ss'));
    }, 1000);
    return () => clearInterval(clockTimer);
  }, []);

  const fetchKanbanData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.get('/production/kanban');
      setTaskDetails(data.taskDetailsTable || []);
      setProgressTracking(data.progressTrackingTable || []);
      setLastUpdated(dayjs().format('HH:mm:ss'));
    } catch (err) {
      console.error('加载看板数据失败:', err);
      if (!silent) message.error('加载看板数据失败');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // 3 分钟（180,000 ms）自动轮询数据
  useEffect(() => {
    fetchKanbanData();
    const intervalTimer = setInterval(() => {
      fetchKanbanData(true);
    }, 180000);
    return () => clearInterval(intervalTimer);
  }, []);

  // 每 6 秒自动翻页轮播（10 条/页）
  const totalTaskPages = Math.ceil(taskDetails.length / 10) || 1;
  const totalTrackingPages = Math.ceil(progressTracking.length / 10) || 1;

  useEffect(() => {
    const carouselTimer = setInterval(() => {
      setTaskPageIndex(prev => (prev + 1) % (Math.ceil(taskDetails.length / 10) || 1));
      setTrackingPageIndex(prev => (prev + 1) % (Math.ceil(progressTracking.length / 10) || 1));
    }, 6000);
    return () => clearInterval(carouselTimer);
  }, [taskDetails.length, progressTracking.length]);

  // 全屏切换处理
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
        setIsFullscreen(false);
      }
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // 切片计算当前轮播展现的 10 条数据
  const currentTaskRows = useMemo(() => {
    const start = taskPageIndex * 10;
    return taskDetails.slice(start, start + 10);
  }, [taskDetails, taskPageIndex]);

  const currentTrackingRows = useMemo(() => {
    const start = trackingPageIndex * 10;
    return progressTracking.slice(start, start + 10);
  }, [progressTracking, trackingPageIndex]);

  // 表 1 字段定义（去掉任务类型）
  const taskColumns = [
    { title: '序号', dataIndex: 'seq', key: 'seq', width: 60, align: 'center' },
    { title: '项目名', dataIndex: 'project_name', key: 'project_name', width: 110, ellipsis: true },
    { title: '产品型号', dataIndex: 'product_model', key: 'product_model', width: 150, ellipsis: true },
    { title: '总数量', dataIndex: 'total_quantity', key: 'total_quantity', width: 75, align: 'center', render: v => <span style={{ color: '#ffffff', fontWeight: 600 }}>{v}</span> },
    { title: '未投产', dataIndex: 'unstarted', key: 'unstarted', width: 75, align: 'center', render: v => <span style={{ color: '#94a3b8' }}>{v}</span> },
    { title: '生产中', dataIndex: 'in_progress', key: 'in_progress', width: 75, align: 'center', render: v => <span style={{ color: '#38bdf8', fontWeight: 600 }}>{v}</span> },
    { title: '已完成', dataIndex: 'completed', key: 'completed', width: 75, align: 'center', render: v => <span style={{ color: '#4ade80', fontWeight: 600 }}>{v}</span> },
    { title: '不良数', dataIndex: 'defective', key: 'defective', width: 75, align: 'center', render: v => <span style={{ color: v > 0 ? '#ef4444' : '#94a3b8', fontWeight: v > 0 ? 700 : 400 }}>{v}</span> }
  ];

  // 表 2 字段定义（去掉任务类型）
  const trackingColumns = [
    { title: '序号', dataIndex: 'seq', key: 'seq', width: 55, align: 'center' },
    { title: '产品编号', dataIndex: 'barcode', key: 'barcode', width: 160, render: v => <span style={{ fontFamily: 'monospace', color: '#38bdf8', fontWeight: 600 }}>{v}</span> },
    { title: '产品型号', dataIndex: 'product_model', key: 'product_model', width: 140, ellipsis: true },
    { title: '项目号', dataIndex: 'project_number', key: 'project_number', width: 100, ellipsis: true },
    { title: '当前完工工序', dataIndex: 'current_node', key: 'current_node', width: 110, align: 'center', render: v => <Tag color={v === '未投产' ? 'default' : 'cyan'}>{v}</Tag> },
    { title: '下一项待做工序', dataIndex: 'next_node', key: 'next_node', width: 110, align: 'center', render: v => <Tag color={v === '已完工' ? 'success' : 'processing'}>{v}</Tag> },
    {
      title: '完成进度', dataIndex: 'progress_percent', key: 'progress_percent', width: 110,
      render: v => <Progress percent={v} size="small" strokeColor={v === 100 ? '#22c55e' : '#3b82f6'} />
    },
    {
      title: '产品状态', dataIndex: 'product_status', key: 'product_status', width: 85, align: 'center',
      render: v => {
        let color = 'default';
        if (v === '已完工') color = 'success';
        if (v === '生产中') color = 'processing';
        if (v === '不合格') color = 'error';
        return <Tag color={color}>{v}</Tag>;
      }
    }
  ];

  return (
    <div className={`kanban-container ${isFullscreen ? 'fullscreen-mode' : ''}`} ref={containerRef}>
      {/* 顶部看板 Header */}
      <div className="kanban-header">
        <div className="kanban-title-group">
          <div className="kanban-logo">📊</div>
          <Title level={2} className="kanban-main-title">生产管理看板</Title>
        </div>

        <div className="kanban-header-actions">
          <span className="kanban-clock-time">{nowTime}</span>
          <span className="kanban-refresh-tip">
            {loading ? <SyncOutlined spin /> : <ReloadOutlined />} 3分钟轮询（上次：{lastUpdated}）
          </span>
          <Button
            type="primary"
            ghost
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => fetchKanbanData()}
          >
            刷新数据
          </Button>
          <Button
            type="primary"
            icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? '退出全屏' : '全屏显示'}
          </Button>
        </div>
      </div>

      {/* 左右并排双表 Grid 布局 */}
      <div className="kanban-grid-layout">
        {/* 左侧表：生产任务明细表 */}
        <Card className="kanban-card" bordered={false}>
          <div className="kanban-card-header">
            <div className="kanban-card-title">
              <span className="title-bar"></span>
              <span>生产任务明细表</span>
              <Tag className="kanban-count-tag">{taskDetails.length} 项</Tag>
            </div>
            {totalTaskPages > 1 && (
              <span className="kanban-carousel-indicator">
                轮播 {taskPageIndex + 1}/{totalTaskPages} 页
              </span>
            )}
          </div>
          <Table
            rowKey="id"
            columns={taskColumns}
            dataSource={currentTaskRows}
            loading={loading}
            pagination={false}
            size="small"
            scroll={{ x: 'max-content' }}
            className="kanban-dark-table"
          />
        </Card>

        {/* 右侧表：产品生产进度实时追踪 */}
        <Card className="kanban-card" bordered={false}>
          <div className="kanban-card-header">
            <div className="kanban-card-title">
              <span className="title-bar cyan"></span>
              <span>产品生产进度实时追踪</span>
              <Tag className="kanban-count-tag cyan">{progressTracking.length} 条产品</Tag>
            </div>
            {totalTrackingPages > 1 && (
              <span className="kanban-carousel-indicator cyan">
                轮播 {trackingPageIndex + 1}/{totalTrackingPages} 页
              </span>
            )}
          </div>
          <Table
            rowKey="id"
            columns={trackingColumns}
            dataSource={currentTrackingRows}
            loading={loading}
            pagination={false}
            size="small"
            scroll={{ x: 'max-content' }}
            className="kanban-dark-table"
          />
        </Card>
      </div>
    </div>
  );
}
