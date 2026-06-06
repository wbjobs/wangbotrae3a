import { Request, Response, NextFunction } from 'express';

interface RateLimiterOptions {
  maxConcurrent?: number;
  maxRequestsPerMinute?: number;
  maxBandwidthBytesPerSec?: number;
}

class ConcurrentLimiter {
  private activeConnections: Map<string, number> = new Map();
  private requestTimestamps: Map<string, number[]> = new Map();
  private bandwidthUsage: Map<string, { bytes: number; windowStart: number }> = new Map();
  private maxConcurrent: number;
  private maxRequestsPerMinute: number;
  private maxBandwidthBytesPerSec: number;

  constructor(options: RateLimiterOptions = {}) {
    this.maxConcurrent = options.maxConcurrent || 6;
    this.maxRequestsPerMinute = options.maxRequestsPerMinute || 60;
    this.maxBandwidthBytesPerSec = options.maxBandwidthBytesPerSec || 50 * 1024 * 1024;
  }

  private getClientId(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0].trim();
    }
    if (Array.isArray(forwarded)) {
      return forwarded[0].trim();
    }
    return req.ip || req.socket.remoteAddress || 'unknown';
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const clientId = this.getClientId(req);

      const active = this.activeConnections.get(clientId) || 0;
      if (active >= this.maxConcurrent) {
        res.setHeader('Retry-After', '5');
        res.status(429).json({
          error: 'Too Many Concurrent Connections',
          message: `Maximum ${this.maxConcurrent} concurrent connections per client`,
          retryAfter: 5,
        });
        return;
      }

      const now = Date.now();
      const timestamps = this.requestTimestamps.get(clientId) || [];
      const recentTimestamps = timestamps.filter((t) => now - t < 60000);
      if (recentTimestamps.length >= this.maxRequestsPerMinute) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({
          error: 'Rate Limit Exceeded',
          message: `Maximum ${this.maxRequestsPerMinute} requests per minute per client`,
          retryAfter: 60,
        });
        return;
      }

      this.activeConnections.set(clientId, active + 1);
      recentTimestamps.push(now);
      this.requestTimestamps.set(clientId, recentTimestamps);

      const originalWrite = res.write.bind(res);
      const originalEnd = res.end.bind(res);
      const limiter = this;

      let bytesSent = 0;
      const trackBandwidth = (chunk: any) => {
        const size = typeof chunk === 'string' ? Buffer.byteLength(chunk) : (chunk as Buffer).length;
        bytesSent += size;

        const usage = limiter.bandwidthUsage.get(clientId);
        if (usage) {
          const elapsed = (now - usage.windowStart) / 1000;
          if (elapsed > 0) {
            const rate = (usage.bytes + bytesSent) / elapsed;
            if (rate > limiter.maxBandwidthBytesPerSec) {
              console.warn(`Bandwidth limit reached for client ${clientId}: ${Math.round(rate / 1024 / 1024)}MB/s`);
            }
          }
        }
      };

      res.write = function (chunk: any, ...args: any[]): boolean {
        trackBandwidth(chunk);
        return originalWrite(chunk, ...args);
      };

      const releaseConnection = () => {
        const current = limiter.activeConnections.get(clientId) || 0;
        if (current <= 1) {
          limiter.activeConnections.delete(clientId);
        } else {
          limiter.activeConnections.set(clientId, current - 1);
        }

        const usage = limiter.bandwidthUsage.get(clientId);
        if (usage) {
          usage.bytes += bytesSent;
          usage.windowStart = now;
        } else {
          limiter.bandwidthUsage.set(clientId, { bytes: bytesSent, windowStart: now });
        }
      };

      res.on('finish', releaseConnection);
      res.on('close', releaseConnection);

      next();
    };
  }

  getStats(): Record<string, { active: number; recentRequests: number }> {
    const stats: Record<string, { active: number; recentRequests: number }> = {};
    const now = Date.now();

    for (const [clientId, active] of this.activeConnections) {
      const timestamps = this.requestTimestamps.get(clientId) || [];
      const recent = timestamps.filter((t) => now - t < 60000);
      stats[clientId] = { active, recentRequests: recent.length };
    }

    return stats;
  }

  cleanup(): void {
    const now = Date.now();
    for (const [clientId, timestamps] of this.requestTimestamps) {
      const recent = timestamps.filter((t) => now - t < 60000);
      if (recent.length === 0) {
        this.requestTimestamps.delete(clientId);
      } else {
        this.requestTimestamps.set(clientId, recent);
      }
    }

    for (const [clientId] of this.bandwidthUsage) {
      const usage = this.bandwidthUsage.get(clientId)!;
      if (now - usage.windowStart > 120000) {
        this.bandwidthUsage.delete(clientId);
      }
    }
  }
}

const globalLimiter = new ConcurrentLimiter({
  maxConcurrent: 6,
  maxRequestsPerMinute: 60,
  maxBandwidthBytesPerSec: 50 * 1024 * 1024,
});

setInterval(() => {
  globalLimiter.cleanup();
}, 60000);

export { ConcurrentLimiter, globalLimiter };
