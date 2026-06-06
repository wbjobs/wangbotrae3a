import * as path from 'path';
import * as express from 'express';
import * as cors from 'cors';
import { PointCloudReader } from './PointCloudReader';
import { PointCloudCompressor } from './PointCloudCompressor';
import { WebRTCServer } from './WebRTCServer';
import { AdaptiveBitrateController } from './AdaptiveBitrateController';
import { FrameScheduler } from './FrameScheduler';
import { DEFAULT_CONFIG, ServerConfig } from './types';

async function main() {
  const config: ServerConfig = {
    ...DEFAULT_CONFIG,
    dataDir: path.resolve(process.env.DATA_DIR || './data'),
    websocketPort: parseInt(process.env.WS_PORT || '8081', 10),
    port: parseInt(process.env.HTTP_PORT || '3000', 10),
    maxClients: parseInt(process.env.MAX_CLIENTS || '10', 10),
    targetFps: parseInt(process.env.TARGET_FPS || '30', 10),
    compressionLevel: parseInt(process.env.COMPRESSION_LEVEL || '3', 10),
  };

  console.log('Starting Point Cloud Streaming Server...');
  console.log('Configuration:', JSON.stringify(config, null, 2));

  const app = express();
  app.use(cors());
  app.use(express.static(path.resolve(__dirname, '../../dist/client')));

  const reader = new PointCloudReader(config.dataDir);
  console.log(`Loaded ${reader.getFrameCount()} point cloud frames`);

  const compressor = new PointCloudCompressor(config.compressionLevel);
  await compressor.init();
  console.log('Zstandard compressor initialized');

  const webrtcServer = new WebRTCServer(config);
  await webrtcServer.start();

  (global as any).clients = webrtcServer.getClients();

  const abrController = new AdaptiveBitrateController(config);
  const frameScheduler = new FrameScheduler(config, reader, compressor, webrtcServer, abrController);

  app.get('/api/status', (req, res) => {
    const states = abrController.getAllStates();
    const clientsInfo: any[] = [];
    
    webrtcServer.getClients().forEach((client, id) => {
      const state = states.get(id);
      clientsInfo.push({
        clientId: id,
        isReady: client.isReady(),
        sendFps: client.getSendFps(),
        stats: client.getStats(),
        targetFps: state?.targetFps,
      });
    });

    res.json({
      serverStatus: 'running',
      frameCount: reader.getFrameCount(),
      currentFrameIndex: reader.getCurrentFrameIndex(),
      clientCount: webrtcServer.getClientCount(),
      clients: clientsInfo,
    });
  });

  app.get('/api/frames/:index', (req, res) => {
    try {
      const index = parseInt(req.params.index, 10);
      const frame = reader.getFrame(index);
      res.json({
        frameIndex: frame.frameIndex,
        pointCount: frame.pointCount,
        timestamp: frame.timestamp,
      });
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  frameScheduler.start();

  const httpServer = app.listen(config.port, () => {
    console.log(`HTTP server listening on port ${config.port}`);
    console.log(`Client available at http://localhost:${config.port}`);
    console.log(`WebSocket signaling server on port ${config.websocketPort}`);
    console.log('Server ready to stream point cloud data!');
  });

  const shutdown = async () => {
    console.log('\nShutting down server...');
    frameScheduler.stop();
    await webrtcServer.stop();
    compressor.close();
    reader.close();
    httpServer.close(() => {
      console.log('Server shutdown complete');
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err);
    shutdown();
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
