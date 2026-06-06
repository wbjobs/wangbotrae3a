const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const Tail = require('tail').Tail;
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 3000;
const LOG_FILE = path.join(__dirname, 'access.log');

app.use(cors());
app.use(express.static('public'));

let metricsData = [];
const MAX_DATA_POINTS = 100;

let secondData = {};
let currentSecond = null;

const LOG_PATTERN = /^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) (\S+) [^"]+" (\d+) (\d+)/;

function parseLogLine(line) {
  const match = line.match(LOG_PATTERN);
  if (match) {
    return {
      ip: match[1],
      timestamp: match[2],
      status: parseInt(match[5]),
      bytes: parseInt(match[6])
    };
  }
  return null;
}

function getSecondKey() {
  const now = new Date();
  return now.toISOString().slice(0, 19);
}

function calculateMean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, val) => sum + val, 0) / values.length;
}

function calculateStdDev(values, mean) {
  if (values.length === 0) return 0;
  const squaredDiffs = values.map(val => Math.pow(val - mean, 2));
  const avgSquaredDiff = squaredDiffs.reduce((sum, val) => sum + val, 0) / values.length;
  return Math.sqrt(avgSquaredDiff);
}

function detectAnomaly(currentMetrics) {
  const qps = currentMetrics.total || 0;
  const errorRate500 = currentMetrics.total ? (currentMetrics.status500 / currentMetrics.total) * 100 : 0;
  
  const recentQps = metricsData.slice(-60).map(d => d.qps);
  if (recentQps.length < 10) {
    const isErrorAnomaly = errorRate500 > 30;
    return {
      isAnomaly: isErrorAnomaly,
      type: isErrorAnomaly ? 'high_error_rate' : null,
      mean: qps,
      stdDev: 0,
      lowerBound: 0,
      upperBound: qps * 2
    };
  }
  
  const mean = calculateMean(recentQps);
  const stdDev = calculateStdDev(recentQps, mean);
  
  const sigma3 = 3;
  const lowerBound = mean - sigma3 * stdDev;
  const upperBound = mean + sigma3 * stdDev;
  
  const isQpsAnomaly = qps < lowerBound || qps > upperBound;
  const isErrorAnomaly = errorRate500 > 30;
  
  let anomalyType = null;
  if (isErrorAnomaly) {
    anomalyType = 'high_error_rate';
  } else if (qps > upperBound) {
    anomalyType = 'spike';
  } else if (qps < lowerBound) {
    anomalyType = 'drop';
  }
  
  return {
    isAnomaly: isQpsAnomaly || isErrorAnomaly,
    type: anomalyType,
    mean: Math.round(mean * 100) / 100,
    stdDev: Math.round(stdDev * 100) / 100,
    lowerBound: Math.round(lowerBound * 100) / 100,
    upperBound: Math.round(upperBound * 100) / 100
  };
}

function aggregateSecondData() {
  if (currentSecond && Object.keys(secondData).length > 0) {
    const anomalyResult = detectAnomaly(secondData);
    const metrics = {
      timestamp: currentSecond,
      total: secondData.total || 0,
      qps: secondData.total || 0,
      status200: secondData.status200 || 0,
      status404: secondData.status404 || 0,
      status500: secondData.status500 || 0,
      errorRate500: secondData.total ? (secondData.status500 / secondData.total) * 100 : 0,
      anomaly: anomalyResult.isAnomaly,
      anomalyType: anomalyResult.type,
      stats: {
        mean: anomalyResult.mean,
        stdDev: anomalyResult.stdDev,
        lowerBound: anomalyResult.lowerBound,
        upperBound: anomalyResult.upperBound
      }
    };
    
    metricsData.push(metrics);
    if (metricsData.length > MAX_DATA_POINTS) {
      metricsData.shift();
    }
    
    broadcastMetrics(metrics);
  }
  
  const newSecond = getSecondKey();
  if (newSecond !== currentSecond) {
    currentSecond = newSecond;
    secondData = {
      total: 0,
      status200: 0,
      status404: 0,
      status500: 0
    };
  }
}

function processLogLine(line) {
  const parsed = parseLogLine(line);
  if (!parsed) return;
  
  const secondKey = getSecondKey();
  if (secondKey !== currentSecond) {
    aggregateSecondData();
  }
  
  secondData.total = (secondData.total || 0) + 1;
  
  if (parsed.status === 200) {
    secondData.status200 = (secondData.status200 || 0) + 1;
  } else if (parsed.status === 404) {
    secondData.status404 = (secondData.status404 || 0) + 1;
  } else if (parsed.status === 500) {
    secondData.status500 = (secondData.status500 || 0) + 1;
  }
}

function broadcastMetrics(metrics) {
  const message = JSON.stringify({
    type: 'metrics',
    data: metrics,
    history: metricsData
  });
  
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

wss.on('connection', (ws) => {
  console.log('新的WebSocket连接已建立');
  
  ws.send(JSON.stringify({
    type: 'init',
    history: metricsData
  }));
  
  ws.on('close', () => {
    console.log('WebSocket连接已关闭');
  });
  
  ws.on('error', (error) => {
    console.error('WebSocket错误:', error);
  });
});

function startLogMonitoring() {
  console.log(`开始监控日志文件: ${LOG_FILE}`);
  
  if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, '', 'utf8');
  }
  
  const tail = new Tail(LOG_FILE, {
    nLines: 0,
    follow: true,
    useWatchFile: true,
    fsWatchOptions: { interval: 100 }
  });
  
  tail.on("line", (data) => {
    processLogLine(data);
  });
  
  tail.on("error", (error) => {
    console.error('Tail错误:', error);
  });
  
  setInterval(() => {
    aggregateSecondData();
  }, 1000);
}

app.get('/api/metrics', (req, res) => {
  res.json({
    history: metricsData,
    current: metricsData[metricsData.length - 1] || null
  });
});

server.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
  console.log(`WebSocket服务运行在 ws://localhost:${PORT}`);
  startLogMonitoring();
});
