import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

import { WebRTCManager } from './webrtc.js';
import { SignalingServer } from './signaling.js';
import { Storage } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const config = {
  port: process.env.PORT || 8080,
  nodeEnv: process.env.NODE_ENV || 'development',
  rtcMinPort: parseInt(process.env.RTC_MIN_PORT || '30000'),
  rtcMaxPort: parseInt(process.env.RTC_MAX_PORT || '31000'),
  announcedIp: process.env.RTC_ANNOUNCED_IP || '127.0.0.1',
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'teleop.db'),
  logLevel: process.env.LOG_LEVEL || 'info',
  iceServers: (process.env.ICE_SERVERS || 'stun:stun.l.google.com:19302').split(','),
};

const dataDir = path.dirname(config.dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

async function main() {
  console.log('============================================');
  console.log('  Robot Teleoperation SFU Server');
  console.log('============================================');
  console.log(`Environment: ${config.nodeEnv}`);
  console.log(`Port: ${config.port}`);
  console.log(`RTC Port Range: ${config.rtcMinPort} - ${config.rtcMaxPort}`);
  console.log(`Announced IP: ${config.announcedIp}`);
  console.log(`Database: ${config.dbPath}`);
  console.log('--------------------------------------------');

  const app = express();
  const server = http.createServer(app);

  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  const storage = new Storage(config.dbPath);

  const webrtcManager = new WebRTCManager({
    logLevel: config.logLevel,
    rtcMinPort: config.rtcMinPort,
    rtcMaxPort: config.rtcMaxPort,
    announcedIp: config.announcedIp,
  }, storage);

  await webrtcManager.initialize();

  const signalingServer = new SignalingServer(server, webrtcManager);
  signalingServer.start();

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      robots: webrtcManager.getRobotIds(),
      active_connections: signalingServer.wss.clients.size,
    });
  });

  app.get('/api/ice-servers', (req, res) => {
    const iceServers = config.iceServers.map(url => {
      const parsed = new URL(url);
      return {
        urls: url,
        username: parsed.username || undefined,
        credential: parsed.password || undefined,
      };
    });
    res.json({ ice_servers: iceServers });
  });

  app.get('/api/robots', (req, res) => {
    const robots = [];
    const robotIds = webrtcManager.getRobotIds();
    for (const robotId of robotIds) {
      robots.push(webrtcManager.getRobotInfo(robotId));
    }
    res.json({ robots });
  });

  app.get('/api/robots/:robotId', (req, res) => {
    const { robotId } = req.params;
    const info = webrtcManager.getRobotInfo(robotId);
    if (!info) {
      return res.status(404).json({ error: 'Robot not found' });
    }
    res.json(info);
  });

  app.get('/api/robots/:robotId/sessions', (req, res) => {
    const { robotId } = req.params;
    const { limit = 100 } = req.query;
    const sessions = storage.getSessions(robotId, parseInt(limit));
    res.json({ sessions });
  });

  app.get('/api/sessions/:sessionId', (req, res) => {
    const { sessionId } = req.params;
    const stats = storage.getSessionStats(sessionId);
    res.json(stats);
  });

  app.get('/api/sessions/:sessionId/trajectory', (req, res) => {
    const { sessionId } = req.params;
    const { start_time, end_time } = req.query;
    const trajectory = storage.getTrajectory(sessionId, start_time, end_time);
    res.json({ trajectory });
  });

  server.listen(config.port, () => {
    console.log('');
    console.log('🚀 SFU Server is running!');
    console.log(`   HTTP API: http://localhost:${config.port}`);
    console.log(`   WebSocket: ws://localhost:${config.port}/signaling`);
    console.log(`   Health check: http://localhost:${config.port}/api/health`);
    console.log('');
  });

  process.on('SIGTERM', async () => {
    console.log('Received SIGTERM, shutting down...');
    await webrtcManager.close();
    signalingServer.stop();
    server.close();
    process.exit(0);
  });

  process.on('SIGINT', async () => {
    console.log('Received SIGINT, shutting down...');
    await webrtcManager.close();
    signalingServer.stop();
    server.close();
    process.exit(0);
  });

  process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
  });

  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
