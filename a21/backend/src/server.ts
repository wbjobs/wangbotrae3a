import express from 'express';
import cors from 'cors';
import wadoRsRouter from './wado-rs';
import { handshakeHandler, validateHandshake } from './handshake';
import { PROTOCOL_MAGIC } from './types';
import { globalLimiter } from './rateLimiter';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3001;

app.use(cors({
  origin: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174'],
  credentials: true,
  exposedHeaders: [
    'X-Protocol-Magic',
    'X-Protocol-Version',
    'X-Transfer-Syntax',
    'X-BulkData-Length',
    'X-Handshake-Length',
    'Retry-After',
  ],
}));

app.use(express.json());
app.use(express.raw({ type: 'application/octet-stream', limit: '100mb' }));

app.get('/api/health', (req, res) => {
  const stats = globalLimiter.getStats();
  const totalActive = Object.values(stats).reduce((sum, s) => sum + s.active, 0);
  res.json({
    status: 'ok',
    service: 'PACS Gateway',
    version: '1.0.0',
    protocolMagic: `0x${PROTOCOL_MAGIC.toString(16)}`,
    rateLimiter: {
      activeConnections: totalActive,
      clients: Object.keys(stats).length,
    },
  });
});

app.all('/api/handshake', handshakeHandler);

app.use('/api/wado-rs', validateHandshake, globalLimiter.middleware(), wadoRsRouter);

app.use('/api', validateHandshake, globalLimiter.middleware(), wadoRsRouter);

app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`PACS Gateway Server running on http://localhost:${PORT}`);
  console.log(`  Health check: http://localhost:${PORT}/api/health`);
  console.log(`  Handshake: http://localhost:${PORT}/api/handshake`);
  console.log(`  WADO-RS: http://localhost:${PORT}/api/wado-rs/studies`);
});
