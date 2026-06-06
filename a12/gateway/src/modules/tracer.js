const { v4: uuidv4 } = require('uuid');

class Span {
  constructor(traceId, name, options = {}) {
    this.traceId = traceId;
    this.spanId = options.spanId || uuidv4().replace(/-/g, '').substring(0, 16);
    this.name = name;
    this.kind = options.kind || 'INTERNAL';
    this.startTime = Date.now();
    this.startTimeHR = process.hrtime.bigint();
    this.endTime = null;
    this.durationNs = null;
    this.durationMs = 0;
    this.status = { code: 'UNSET' };
    this.attributes = {};
    this.events = [];
    this.parentSpanId = options.parentSpanId || null;
    this.links = [];
  }

  setAttribute(key, value) {
    this.attributes[key] = value;
    return this;
  }

  setAttributes(attrs) {
    Object.assign(this.attributes, attrs);
    return this;
  }

  addEvent(name, attributes = {}) {
    this.events.push({
      name,
      timestamp: Date.now(),
      attributes
    });
    return this;
  }

  setStatus(code, message = '') {
    this.status = { code, message };
    return this;
  }

  end() {
    this.endTime = Date.now();
    this.durationNs = Number(process.hrtime.bigint() - this.startTimeHR);
    this.durationMs = this.endTime - this.startTime;
    return this;
  }

  isError() {
    return this.status.code === 'ERROR';
  }

  toJSON() {
    return {
      traceId: this.traceId,
      spanId: this.spanId,
      name: this.name,
      kind: this.kind,
      startTime: new Date(this.startTime).toISOString(),
      endTime: this.endTime ? new Date(this.endTime).toISOString() : null,
      durationMs: this.durationMs,
      durationNs: this.durationNs,
      status: this.status,
      attributes: this.attributes,
      events: this.events,
      parentSpanId: this.parentSpanId,
      links: this.links
    };
  }
}

class TraceStore {
  constructor(options = {}) {
    this.maxTraces = options.maxTraces || 10000;
    this.maxSpansPerTrace = options.maxSpansPerTrace || 50;
    this.traceTtlMs = options.traceTtlMs || 30 * 60 * 1000;
    this.traces = new Map();
    this.completedTraces = new Map();
    this.maxCompletedTraces = options.maxCompletedTraces || 5000;
    this._gcInterval = null;
    this.startGC();
  }

  createTrace(traceId = null) {
    const id = traceId || uuidv4();
    const trace = {
      traceId: id,
      startTime: Date.now(),
      endTime: null,
      durationMs: 0,
      rootSpan: null,
      spans: [],
      status: { code: 'UNSET' },
      attributes: {}
    };
    
    if (this.traces.size >= this.maxTraces) {
      this.evictOldest();
    }
    
    this.traces.set(id, trace);
    return trace;
  }

  getOrCreateTrace(traceId) {
    let trace = this.traces.get(traceId) || this.completedTraces.get(traceId);
    if (!trace) {
      trace = this.createTrace(traceId);
    }
    return trace;
  }

  addSpan(traceId, span) {
    const trace = this.getOrCreateTrace(traceId);
    
    if (trace.spans.length >= this.maxSpansPerTrace) {
      console.warn(`[TraceStore] Max spans (${this.maxSpansPerTrace}) reached for trace ${traceId}`);
      return;
    }
    
    trace.spans.push(span);
    
    if (!span.parentSpanId) {
      trace.rootSpan = span;
    }
    
    return span;
  }

  completeTrace(traceId, status = { code: 'OK' }) {
    const trace = this.traces.get(traceId);
    if (!trace) return null;
    
    trace.endTime = Date.now();
    trace.durationMs = trace.endTime - trace.startTime;
    trace.status = status;
    
    if (trace.rootSpan && !trace.rootSpan.endTime) {
      trace.rootSpan.setAttributes({
        'gateway.total_latency_ms': trace.durationMs
      });
      if (status.code === 'ERROR') {
        trace.rootSpan.setStatus('ERROR', status.message || '');
      } else {
        trace.rootSpan.setStatus('OK');
      }
    }
    
    for (const span of trace.spans) {
      if (!span.endTime) {
        span.end();
      }
    }
    
    this.traces.delete(traceId);
    
    if (this.completedTraces.size >= this.maxCompletedTraces) {
      const oldestKey = this.completedTraces.keys().next().value;
      this.completedTraces.delete(oldestKey);
    }
    
    this.completedTraces.set(traceId, trace);
    return trace;
  }

  getTrace(traceId) {
    return this.traces.get(traceId) || this.completedTraces.get(traceId) || null;
  }

  getTraceDetail(traceId) {
    const trace = this.getTrace(traceId);
    if (!trace) return null;
    
    const spanTree = this.buildSpanTree(trace);
    
    return {
      traceId: trace.traceId,
      startTime: new Date(trace.startTime).toISOString(),
      endTime: trace.endTime ? new Date(trace.endTime).toISOString() : null,
      durationMs: trace.durationMs,
      status: trace.status,
      attributes: trace.attributes,
      totalSpans: trace.spans.length,
      spanTree,
      spans: trace.spans.map(s => s.toJSON()),
      serviceMap: this.buildServiceMap(trace)
    };
  }

  buildSpanTree(trace) {
    const spanMap = new Map();
    const roots = [];
    
    for (const span of trace.spans) {
      spanMap.set(span.spanId, {
        ...span.toJSON(),
        children: []
      });
    }
    
    for (const span of trace.spans) {
      const node = spanMap.get(span.spanId);
      if (span.parentSpanId && spanMap.has(span.parentSpanId)) {
        spanMap.get(span.parentSpanId).children.push(node);
      } else {
        roots.push(node);
      }
    }
    
    return roots;
  }

  buildServiceMap(trace) {
    const services = new Map();
    
    for (const span of trace.spans) {
      const service = span.attributes['service'] || span.attributes['component'] || 'gateway';
      if (!services.has(service)) {
        services.set(service, {
          name: service,
          spanCount: 0,
          totalDurationMs: 0,
          errors: 0
        });
      }
      
      const s = services.get(service);
      s.spanCount++;
      s.totalDurationMs += span.durationMs;
      if (span.isError()) s.errors++;
    }
    
    return Object.fromEntries(services);
  }

  evictOldest() {
    let oldestKey = null;
    let oldestTime = Infinity;
    
    for (const [key, trace] of this.traces) {
      if (trace.startTime < oldestTime) {
        oldestTime = trace.startTime;
        oldestKey = key;
      }
    }
    
    if (oldestKey) {
      this.traces.delete(oldestKey);
    }
  }

  searchTraces(options = {}) {
    const {
      limit = 20,
      serviceName = null,
      minDuration = null,
      maxDuration = null,
      status = null
    } = options;
    
    const results = [];
    const allTraces = [...this.traces.values(), ...this.completedTraces.values()];
    
    for (const trace of allTraces) {
      if (results.length >= limit) break;
      
      if (status && trace.status.code !== status) continue;
      if (minDuration && trace.durationMs < minDuration) continue;
      if (maxDuration && trace.durationMs > maxDuration) continue;
      
      if (serviceName) {
        const hasService = trace.spans.some(
          s => s.attributes['service'] === serviceName || s.attributes['component'] === serviceName
        );
        if (!hasService) continue;
      }
      
      results.push({
        traceId: trace.traceId,
        startTime: new Date(trace.startTime).toISOString(),
        durationMs: trace.durationMs,
        status: trace.status,
        spanCount: trace.spans.length,
        rootSpanName: trace.rootSpan?.name || null
      });
    }
    
    return results.sort((a, b) => b.startTime.localeCompare(a.startTime));
  }

  getStats() {
    let activeCount = 0;
    let completedCount = 0;
    let totalSpans = 0;
    let errorCount = 0;
    
    for (const trace of this.traces.values()) {
      activeCount++;
      totalSpans += trace.spans.length;
      if (trace.status.code === 'ERROR') errorCount++;
    }
    
    for (const trace of this.completedTraces.values()) {
      completedCount++;
      totalSpans += trace.spans.length;
      if (trace.status.code === 'ERROR') errorCount++;
    }
    
    return {
      activeTraces: activeCount,
      completedTraces: completedCount,
      totalTraces: activeCount + completedCount,
      totalSpans,
      errorTraces: errorCount,
      storeSize: this.traces.size + this.completedTraces.size
    };
  }

  startGC() {
    this._gcInterval = setInterval(() => this.garbageCollect(), 60 * 1000);
    if (this._gcInterval.unref) {
      this._gcInterval.unref();
    }
  }

  garbageCollect() {
    const now = Date.now();
    let collected = 0;
    
    for (const [key, trace] of this.completedTraces) {
      if (now - trace.endTime > this.traceTtlMs) {
        this.completedTraces.delete(key);
        collected++;
      }
    }
    
    for (const [key, trace] of this.traces) {
      if (now - trace.startTime > this.traceTtlMs && !trace.endTime) {
        this.completeTrace(key, { code: 'ERROR', message: 'Trace TTL expired' });
        collected++;
      }
    }
    
    if (collected > 0) {
      console.log(`[TraceStore] GC collected ${collected} expired traces`);
    }
  }

  stopGC() {
    if (this._gcInterval) {
      clearInterval(this._gcInterval);
      this._gcInterval = null;
    }
  }

  clear() {
    this.traces.clear();
    this.completedTraces.clear();
  }
}

class Tracer {
  constructor(options = {}) {
    this.serviceName = options.serviceName || 'api-gateway';
    this.version = options.version || '1.0.0';
    this.traceStore = new TraceStore(options);
    this._activeSpans = new Map();
  }

  startTrace(name, options = {}) {
    const traceId = options.traceId || null;
    const trace = this.traceStore.createTrace(traceId);
    
    const rootSpan = new Span(trace.traceId, name, {
      kind: 'SERVER',
      parentSpanId: null,
      spanId: options.spanId
    });
    
    rootSpan.setAttributes({
      'service.name': this.serviceName,
      'service.version': this.version,
      ...options.attributes
    });
    
    this.traceStore.addSpan(trace.traceId, rootSpan);
    trace.rootSpan = rootSpan;
    trace.attributes = { ...options.attributes };
    
    this._activeSpans.set(trace.traceId, rootSpan);
    
    return {
      traceId: trace.traceId,
      spanId: rootSpan.spanId,
      trace,
      span: rootSpan
    };
  }

  startSpan(traceId, name, options = {}) {
    const activeSpan = this._activeSpans.get(traceId);
    const parentSpanId = options.parentSpanId || (activeSpan ? activeSpan.spanId : null);
    
    const span = new Span(traceId, name, {
      kind: options.kind || 'INTERNAL',
      parentSpanId,
      spanId: options.spanId
    });
    
    span.setAttributes({
      'service.name': this.serviceName,
      ...options.attributes
    });
    
    this.traceStore.addSpan(traceId, span);
    
    return span;
  }

  endSpan(span) {
    span.end();
    return span;
  }

  endTrace(traceId, status = { code: 'OK' }) {
    const activeSpan = this._activeSpans.get(traceId);
    if (activeSpan && !activeSpan.endTime) {
      activeSpan.end();
    }
    
    this._activeSpans.delete(traceId);
    return this.traceStore.completeTrace(traceId, status);
  }

  getTrace(traceId) {
    return this.traceStore.getTraceDetail(traceId);
  }

  getTraceRaw(traceId) {
    return this.traceStore.getTrace(traceId);
  }

  searchTraces(options = {}) {
    return this.traceStore.searchTraces(options);
  }

  getStats() {
    return this.traceStore.getStats();
  }

  injectContext(traceId, spanId, carrier = {}) {
    const w3cTraceId = traceId.replace(/-/g, '');
    const w3cSpanId = spanId.replace(/-/g, '').substring(0, 16);
    carrier['traceparent'] = `00-${w3cTraceId}-${w3cSpanId}-01`;
    carrier['tracestate'] = `gw=${this.serviceName}`;
    carrier['x-trace-id'] = traceId;
    carrier['x-span-id'] = spanId;
    return carrier;
  }

  extractContext(carrier = {}) {
    const traceparent = carrier['traceparent'] || carrier['Traceparent'];
    if (traceparent) {
      const match = traceparent.match(/^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i);
      if (match) {
        const rawTraceId = match[2];
        const formattedTraceId = [
          rawTraceId.substring(0, 8),
          rawTraceId.substring(8, 12),
          rawTraceId.substring(12, 16),
          rawTraceId.substring(16, 20),
          rawTraceId.substring(20, 32)
        ].join('-');
        
        return {
          traceId: formattedTraceId,
          parentSpanId: match[3],
          sampled: match[4] === '01'
        };
      }
    }
    
    return {
      traceId: carrier['x-trace-id'] || null,
      parentSpanId: carrier['x-span-id'] || null,
      sampled: true
    };
  }

  recordSpan(traceId, spanName, fn, options = {}) {
    const span = this.startSpan(traceId, spanName, options);
    try {
      const result = fn(span);
      span.setStatus('OK');
      return result;
    } catch (error) {
      span.setStatus('ERROR', error.message);
      span.addEvent('exception', {
        'exception.type': error.constructor.name,
        'exception.message': error.message,
        'exception.stacktrace': error.stack
      });
      throw error;
    } finally {
      this.endSpan(span);
    }
  }

  async recordSpanAsync(traceId, spanName, fn, options = {}) {
    const span = this.startSpan(traceId, spanName, options);
    try {
      const result = await fn(span);
      span.setStatus('OK');
      return result;
    } catch (error) {
      span.setStatus('ERROR', error.message);
      span.addEvent('exception', {
        'exception.type': error.constructor.name,
        'exception.message': error.message,
        'exception.stacktrace': error.stack
      });
      throw error;
    } finally {
      this.endSpan(span);
    }
  }

  shutdown() {
    this.traceStore.stopGC();
    this._activeSpans.clear();
  }
}

module.exports = { Tracer, Span, TraceStore };
