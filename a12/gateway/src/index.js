const express = require('express');
const http = require('http');
const path = require('path');
const url = require('url');

const DynamicRouter = require('./modules/dynamicRouter');
const TrafficDye = require('./modules/trafficDye');
const LoadBalancer = require('./modules/loadBalancer');
const { Tracer } = require('./modules/tracer');

const PORT = process.env.PORT || 8080;
const CONFIG_PATH = process.env.CONFIG_PATH || path.join(__dirname, '../../config/routes.json');
const LB_STRATEGY = process.env.LB_STRATEGY || 'weighted_round_robin';

const app = express();
const server = http.createServer(app);

const dynamicRouter = new DynamicRouter(CONFIG_PATH, true);
const tracer = new Tracer({
  serviceName: 'api-gateway',
  version: '1.0.0',
  maxTraces: 10000,
  maxCompletedTraces: 5000,
  traceTtlMs: 30 * 60 * 1000
});
const trafficDye = new TrafficDye({ tracer });
const loadBalancer = new LoadBalancer(LB_STRATEGY);

trafficDye.addDyeRule({
  name: 'canary-ip-rule',
  conditions: [
    { type: 'ip', operator: 'equals', value: '192.168.1.100' }
  ],
  tag: 'canary'
});

app.use(express.json());
app.use(trafficDye.middleware());

app.use('/gateway', (req, res, next) => {
  const traceId = req.dyeInfo?.traceId;
  
  res.on('finish', () => {
    if (traceId && tracer) {
      const rawTrace = tracer.getTraceRaw(traceId);
      if (rawTrace && !rawTrace.endTime) {
        if (rawTrace.rootSpan && !rawTrace.rootSpan.endTime) {
          rawTrace.rootSpan.setAttributes({
            'http.status_code': res.statusCode,
            'gateway.total_latency_ms': Date.now() - req.dyeInfo.timestamp
          });
          rawTrace.rootSpan.setStatus(res.statusCode >= 400 ? 'ERROR' : 'OK');
        }
        tracer.endTrace(traceId, res.statusCode >= 400 ? { code: 'ERROR' } : { code: 'OK' });
      }
    }
  });
  
  next();
});

app.get('/gateway/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'api-gateway',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    config: dynamicRouter.getConfigInfo(),
    loadBalancer: {
      strategy: loadBalancer.strategy
    },
    tracing: tracer.getStats()
  });
});

app.get('/gateway/routes', (req, res) => {
  res.json({
    routes: dynamicRouter.getRoutes(),
    configInfo: dynamicRouter.getConfigInfo()
  });
});

app.get('/gateway/stats', (req, res) => {
  res.json({
    loadBalancerStats: loadBalancer.getStats(),
    clusterStats: loadBalancer.getStatsByCluster()
  });
});

app.post('/gateway/reload', (req, res) => {
  const success = dynamicRouter.reload();
  res.json({
    success,
    message: success ? 'Routes reloaded successfully' : 'Failed to reload routes',
    configInfo: dynamicRouter.getConfigInfo()
  });
});

app.get('/gateway/trace/:traceId', (req, res) => {
  const { traceId } = req.params;
  const traceDetail = tracer.getTrace(traceId);
  
  if (!traceDetail) {
    return res.status(404).json({
      error: 'Trace not found',
      traceId,
      hint: 'The trace may have expired (TTL: 30min) or the traceId may be incorrect'
    });
  }
  
  res.json(traceDetail);
});

app.get('/gateway/traces', (req, res) => {
  const { limit, service, minDuration, maxDuration, status } = req.query;
  
  const traces = tracer.searchTraces({
    limit: parseInt(limit) || 20,
    serviceName: service || null,
    minDuration: minDuration ? parseInt(minDuration) : null,
    maxDuration: maxDuration ? parseInt(maxDuration) : null,
    status: status || null
  });
  
  res.json({
    total: traces.length,
    traces
  });
});

app.get('/gateway/tracing/stats', (req, res) => {
  res.json(tracer.getStats());
});

function forwardRequest(req, res, upstream, route, traceId, proxySpan) {
  const targetUrl = new URL(req.originalUrl || req.url, upstream.targetUrl);
  
  const options = {
    hostname: upstream.target.host,
    port: upstream.target.port,
    path: targetUrl.pathname + targetUrl.search,
    method: req.method,
    headers: {
      ...req.headers,
      host: `${upstream.target.host}:${upstream.target.port}`,
      'x-gateway-timestamp': Date.now().toString(),
      'x-forwarded-for': req.ip || req.connection?.remoteAddress || '',
      'x-forwarded-proto': req.protocol || 'http',
      'x-forwarded-host': req.hostname || ''
    },
    timeout: route.timeout || 30000
  };

  delete options.headers['content-length'];

  if (traceId && proxySpan) {
    const injectHeaders = tracer.injectContext(traceId, proxySpan.spanId, {});
    Object.assign(options.headers, injectHeaders);
  }

  const proxyReq = http.request(options, (proxyRes) => {
    const totalLatency = Date.now() - req.dyeInfo.timestamp;
    
    loadBalancer.decrementConnections(upstream.target);

    if (proxySpan && tracer) {
      proxySpan.setAttributes({
        'http.status_code': proxyRes.statusCode,
        'upstream.latency_ms': totalLatency
      });
      
      if (proxyRes.statusCode >= 400) {
        proxySpan.setStatus('ERROR', `HTTP ${proxyRes.statusCode}`);
      } else {
        proxySpan.setStatus('OK');
      }
      tracer.endSpan(proxySpan);
    }

    if (traceId && tracer) {
      const traceStatus = proxyRes.statusCode >= 500
        ? { code: 'ERROR', message: `Upstream returned ${proxyRes.statusCode}` }
        : { code: 'OK' };
      
      const rawTrace = tracer.getTraceRaw(traceId);
      if (rawTrace?.rootSpan && !rawTrace.rootSpan.endTime) {
        rawTrace.rootSpan.setAttributes({
          'http.status_code': proxyRes.statusCode,
          'gateway.total_latency_ms': totalLatency
        });
        rawTrace.rootSpan.setStatus(traceStatus.code === 'ERROR' ? 'ERROR' : 'OK');
      }
      
      tracer.endTrace(traceId, traceStatus);
    }

    const responseHeaders = {
      ...proxyRes.headers,
      'x-upstream-cluster': upstream.cluster,
      'x-upstream-service': upstream.service,
      'x-upstream-target': `${upstream.target.host}:${upstream.target.port}`,
      'x-proxy-latency': totalLatency.toString(),
      'x-trace-id': traceId || ''
    };

    res.writeHead(proxyRes.statusCode, responseHeaders);
    proxyRes.pipe(res);

    console.log(`[Gateway] Response: ${req.method} ${req.path} -> ${proxyRes.statusCode} (cluster=${upstream.cluster}, latency=${totalLatency}ms, traceId=${traceId})`);
  });

  proxyReq.on('error', (err) => {
    loadBalancer.decrementConnections(upstream.target);
    console.error(`[Gateway] Proxy error: ${err.message}`, err);
    
    if (proxySpan && tracer) {
      proxySpan.setStatus('ERROR', err.message);
      proxySpan.addEvent('exception', {
        'exception.type': err.code || 'ProxyError',
        'exception.message': err.message
      });
      tracer.endSpan(proxySpan);
    }

    if (traceId && tracer) {
      tracer.endTrace(traceId, { code: 'ERROR', message: err.message });
    }
    
    if (!res.headersSent) {
      res.status(503).json({
        error: 'Service unavailable',
        message: err.message,
        upstream: {
          cluster: upstream.cluster,
          target: `${upstream.target.host}:${upstream.target.port}`,
          service: upstream.service
        },
        requestId: req.dyeInfo?.requestId,
        traceId,
        timestamp: new Date().toISOString()
      });
    }
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error(`Upstream timeout after ${route.timeout || 30000}ms`));
  });

  if (req.body && Object.keys(req.body).length > 0) {
    proxyReq.write(JSON.stringify(req.body));
  }
  
  req.pipe(proxyReq);
}

app.use((req, res, next) => {
  const traceId = req.dyeInfo?.traceId;
  const spanId = req.dyeInfo?.spanId;

  if (traceId && tracer) {
    const authSpan = tracer.startSpan(traceId, 'gateway.auth_check', {
      kind: 'INTERNAL',
      parentSpanId: spanId,
      attributes: {
        'component': 'auth',
        'service': 'gateway',
        'auth.required': 'false'
      }
    });
    authSpan.setStatus('OK');
    authSpan.setAttribute('auth.result', 'passed');
    tracer.endSpan(authSpan);
  }

  let route;
  if (traceId && tracer) {
    const routeSpan = tracer.startSpan(traceId, 'gateway.route_match', {
      kind: 'INTERNAL',
      attributes: {
        'component': 'router',
        'service': 'gateway',
        'http.method': req.method,
        'http.target': req.path
      }
    });

    route = dynamicRouter.matchRoute(req.path, req.method);

    if (!route) {
      routeSpan.setStatus('ERROR', 'Route not found');
      routeSpan.setAttributes({
        'router.match_result': 'not_found',
        'router.request_path': req.path,
        'router.request_method': req.method
      });
      tracer.endSpan(routeSpan);

      tracer.endTrace(traceId, { code: 'ERROR', message: 'Route not found' });

      return res.status(404).json({
        error: 'Route not found',
        path: req.path,
        method: req.method,
        requestId: req.dyeInfo?.requestId,
        traceId,
        timestamp: new Date().toISOString()
      });
    }

    routeSpan.setAttributes({
      'router.match_result': 'matched',
      'router.route_id': route.id,
      'router.route_path': route.path,
      'router.upstream_service': route.upstream?.service
    });
    routeSpan.setStatus('OK');
    tracer.endSpan(routeSpan);
  } else {
    route = dynamicRouter.matchRoute(req.path, req.method);
    if (!route) {
      return res.status(404).json({
        error: 'Route not found',
        path: req.path,
        method: req.method,
        requestId: req.dyeInfo?.requestId,
        timestamp: new Date().toISOString()
      });
    }
  }

  try {
    let upstream;
    let proxySpan = null;

    if (traceId && tracer) {
      const lbSpan = tracer.startSpan(traceId, 'gateway.load_balance', {
        kind: 'INTERNAL',
        attributes: {
          'component': 'load-balancer',
          'service': 'gateway',
          'lb.strategy': loadBalancer.strategy,
          'lb.canary_tag': req.dyeInfo.canaryTag
        }
      });

      upstream = loadBalancer.selectTarget(route, req.dyeInfo.canaryTag);

      lbSpan.setAttributes({
        'lb.selected_target': `${upstream.target.host}:${upstream.target.port}`,
        'lb.selected_cluster': upstream.cluster,
        'lb.selected_service': upstream.service
      });
      lbSpan.setStatus('OK');
      tracer.endSpan(lbSpan);

      proxySpan = tracer.startSpan(traceId, 'gateway.upstream_forward', {
        kind: 'CLIENT',
        attributes: {
          'component': 'proxy',
          'service': 'gateway',
          'http.method': req.method,
          'http.url': `${upstream.targetUrl}${req.path}`,
          'upstream.cluster': upstream.cluster,
          'upstream.service': upstream.service,
          'upstream.target': `${upstream.target.host}:${upstream.target.port}`
        }
      });
    } else {
      upstream = loadBalancer.selectTarget(route, req.dyeInfo.canaryTag);
    }

    req.upstreamInfo = upstream;
    loadBalancer.incrementConnections(upstream.target);

    console.log(`[Gateway] Forwarding: ${req.method} ${req.path} -> ${upstream.targetUrl}${req.path} (cluster=${upstream.cluster})`);

    forwardRequest(req, res, upstream, route, traceId, proxySpan);
  } catch (error) {
    console.error('[Gateway] Failed to select upstream target:', error.message);
    
    if (traceId && tracer) {
      tracer.endTrace(traceId, { code: 'ERROR', message: error.message });
    }
    
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      requestId: req.dyeInfo?.requestId,
      traceId,
      timestamp: new Date().toISOString()
    });
  }
});

dynamicRouter.on('routesUpdated', (routes) => {
  console.log(`[Gateway] Routes updated, total: ${routes.length}`);
});

server.listen(PORT, () => {
  console.log('========================================');
  console.log('  API Gateway Service');
  console.log('========================================');
  console.log(`  Port:              ${PORT}`);
  console.log(`  Config Path:       ${CONFIG_PATH}`);
  console.log(`  LB Strategy:       ${LB_STRATEGY}`);
  console.log(`  Routes Loaded:     ${dynamicRouter.getRoutes().length}`);
  console.log(`  Tracing:           ENABLED`);
  console.log('----------------------------------------');
  console.log('  Endpoints:');
  console.log('  GET  /gateway/health        - Gateway health');
  console.log('  GET  /gateway/routes        - View routes');
  console.log('  GET  /gateway/stats         - Load balancer stats');
  console.log('  POST /gateway/reload        - Reload routes config');
  console.log('  GET  /gateway/trace/:id     - Query trace by ID');
  console.log('  GET  /gateway/traces        - Search traces');
  console.log('  GET  /gateway/tracing/stats - Tracing stats');
  console.log('========================================');
  console.log('');
});

process.on('SIGTERM', () => {
  console.log('[Gateway] SIGTERM received, shutting down gracefully...');
  dynamicRouter.stopWatcher();
  tracer.shutdown();
  server.close(() => {
    console.log('[Gateway] Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('[Gateway] SIGINT received, shutting down gracefully...');
  dynamicRouter.stopWatcher();
  tracer.shutdown();
  server.close(() => {
    console.log('[Gateway] Server closed');
    process.exit(0);
  });
});
