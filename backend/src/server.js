require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static files for uploads
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../uploads');
app.use('/uploads', express.static(UPLOAD_DIR));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/files', require('./routes/files'));
app.use('/api/plans', require('./routes/plans'));
app.use('/api/production', require('./routes/production'));
app.use('/api/scanning', require('./routes/scanning'));
app.use('/api/quality', require('./routes/quality'));
app.use('/api/equipment', require('./routes/equipment'));
app.use('/api/repairs', require('./routes/repairs'));

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// 404 handler
app.use((req, res) => res.status(404).json({ error: '接口不存在' }));

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: '服务器内部错误' });
});

const { startAutoPhotoScanner } = require('./services/autoPhotoScanner');

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Manufacturing System Backend running on port ${PORT}`);
  startAutoPhotoScanner();
});

module.exports = app;
