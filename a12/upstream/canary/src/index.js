const express = require('express');

const app = express();
const PORT = process.env.PORT || 3002;
const VERSION = 'v2.0.0';
const SERVICE_TYPE = 'canary';

app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    version: VERSION,
    service: SERVICE_TYPE,
    timestamp: new Date().toISOString(),
    upstream: {
      host: req.hostname,
      receivedHeaders: Object.keys(req.headers).filter(h => h.startsWith('x-'))
    }
  });
});

app.get('/api/users', (req, res) => {
  res.json({
    version: VERSION,
    service: SERVICE_TYPE,
    timestamp: new Date().toISOString(),
    requestId: req.headers['x-request-id'] || 'none',
    canaryTag: req.headers['x-canary-tag'] || 'normal',
    data: [
      { id: 1, name: 'John Doe', email: 'john@example.com', version: 'canary-v2', feature: 'new-email-field' },
      { id: 2, name: 'Jane Smith', email: 'jane@example.com', version: 'canary-v2', feature: 'new-email-field' }
    ],
    _trace: {
      receivedBy: `${SERVICE_TYPE}-${VERSION}`,
      headers: Object.keys(req.headers).filter(h => h.startsWith('x-')).reduce((acc, h) => {
        acc[h] = req.headers[h];
        return acc;
      }, {})
    }
  });
});

app.post('/api/users', (req, res) => {
  res.status(201).json({
    version: VERSION,
    service: SERVICE_TYPE,
    timestamp: new Date().toISOString(),
    requestId: req.headers['x-request-id'] || 'none',
    canaryTag: req.headers['x-canary-tag'] || 'normal',
    data: { 
      id: Date.now(), 
      ...req.body, 
      version: 'canary-v2',
      feature: 'new-user-validation-v2'
    },
    _trace: {
      receivedBy: `${SERVICE_TYPE}-${VERSION}`,
      headers: Object.keys(req.headers).filter(h => h.startsWith('x-')).reduce((acc, h) => {
        acc[h] = req.headers[h];
        return acc;
      }, {})
    }
  });
});

app.get('/api/orders', (req, res) => {
  res.json({
    version: VERSION,
    service: SERVICE_TYPE,
    timestamp: new Date().toISOString(),
    requestId: req.headers['x-request-id'] || 'none',
    canaryTag: req.headers['x-canary-tag'] || 'normal',
    data: [
      { id: 1001, product: 'Laptop', price: 999, discount: 50, version: 'canary-v2', feature: 'discount-engine-v2' },
      { id: 1002, product: 'Mouse', price: 29, discount: 5, version: 'canary-v2', feature: 'discount-engine-v2' }
    ],
    _trace: {
      receivedBy: `${SERVICE_TYPE}-${VERSION}`,
      headers: Object.keys(req.headers).filter(h => h.startsWith('x-')).reduce((acc, h) => {
        acc[h] = req.headers[h];
        return acc;
      }, {})
    }
  });
});

app.get('/api/orders/:id', (req, res) => {
  res.json({
    version: VERSION,
    service: SERVICE_TYPE,
    timestamp: new Date().toISOString(),
    requestId: req.headers['x-request-id'] || 'none',
    canaryTag: req.headers['x-canary-tag'] || 'normal',
    data: { 
      id: parseInt(req.params.id), 
      product: 'Sample Product', 
      price: 99, 
      discount: 10,
      version: 'canary-v2',
      feature: 'new-discount-v2',
      message: 'This response comes from CANARY cluster v2'
    },
    _trace: {
      receivedBy: `${SERVICE_TYPE}-${VERSION}`,
      headers: Object.keys(req.headers).filter(h => h.startsWith('x-')).reduce((acc, h) => {
        acc[h] = req.headers[h];
        return acc;
      }, {})
    }
  });
});

app.use((req, res) => {
  res.status(404).json({
    version: VERSION,
    service: SERVICE_TYPE,
    error: 'Not Found',
    path: req.path
  });
});

app.listen(PORT, () => {
  console.log(`[${SERVICE_TYPE}] Upstream service ${VERSION} listening on port ${PORT}`);
});
