const express = require('express');
const cors = require('cors');
const path = require('path');
const levelsRouter = require('./routes/levels');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use('/api/levels', levelsRouter);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: '关卡配置 API 服务运行中' });
});

app.listen(PORT, () => {
  console.log(`关卡配置 API 服务运行在 http://localhost:${PORT}`);
});
