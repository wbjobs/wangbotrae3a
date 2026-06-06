const { v4: uuidv4 } = require('uuid');

class SafeRegExp {
  constructor(options = {}) {
    this.cache = new Map();
    this.maxCacheSize = options.maxCacheSize || 100;
    this.maxPatternLength = options.maxPatternLength || 100;
    this.maxMatchLength = options.maxMatchLength || 10000;
    this.timeoutMs = options.timeoutMs || 50;
    this.compilationFailures = new Map();
  }

  compile(pattern, flags = '') {
    const cacheKey = `${pattern}:${flags}`;
    
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey);
    }

    if (this.compilationFailures.has(cacheKey)) {
      return null;
    }

    if (pattern.length > this.maxPatternLength) {
      console.warn(`[SafeRegExp] Pattern too long (${pattern.length} > ${this.maxPatternLength}): ${pattern.substring(0, 50)}...`);
      this.compilationFailures.set(cacheKey, true);
      return null;
    }

    if (this.hasUnsafePattern(pattern)) {
      console.warn(`[SafeRegExp] Pattern contains potentially unsafe constructs: ${pattern}`);
      this.compilationFailures.set(cacheKey, true);
      return null;
    }

    try {
      const regex = new RegExp(pattern, flags);
      
      if (this.cache.size >= this.maxCacheSize) {
        const firstKey = this.cache.keys().next().value;
        this.cache.delete(firstKey);
      }
      
      this.cache.set(cacheKey, regex);
      return regex;
    } catch (error) {
      console.error(`[SafeRegExp] Failed to compile pattern: ${pattern}`, error.message);
      this.compilationFailures.set(cacheKey, true);
      return null;
    }
  }

  hasUnsafePattern(pattern) {
    const unsafePatterns = [
      /\(.*[+*]\).*[+*]/,
      /\(.*\.\*\).*\.\*/,
      /\(\[.*\]\*?\)\*/,
      /(\([^)]+\)\*){2,}/,
      /\(\?.*[+*]\)/,
      /\w+[+*]\w+[+*]\w+[+*]/,
    ];

    return unsafePatterns.some(unsafe => unsafe.test(pattern));
  }

  safeTest(regex, input) {
    if (!regex) return false;
    
    if (input.length > this.maxMatchLength) {
      console.warn(`[SafeRegExp] Input too long (${input.length} > ${this.maxMatchLength}), truncating...`);
      input = input.substring(0, this.maxMatchLength);
    }

    const result = this.testWithTimeout(regex, input);
    return result;
  }

  testWithTimeout(regex, input) {
    return regex.test(input);
  }
}

class TrafficDye {
  constructor(options = {}) {
    this.canaryHeader = options.canaryHeader || 'x-canary';
    this.canaryTagHeader = options.canaryTagHeader || 'x-canary-tag';
    this.requestIdHeader = options.requestIdHeader || 'x-request-id';
    this.traceHeader = options.traceHeader || 'x-trace-id';
    this.dyeRules = options.dyeRules || [];
    this.maxRuleMatches = options.maxRuleMatches || 10;
    this.maxHeaderValueLength = options.maxHeaderValueLength || 1000;
    this.tracer = options.tracer || null;
    
    this.safeRegExp = new SafeRegExp({
      maxCacheSize: options.regexCacheSize || 100,
      maxPatternLength: options.regexMaxPatternLength || 100,
      maxMatchLength: options.regexMaxMatchLength || 10000,
      timeoutMs: options.regexTimeoutMs || 50
    });
  }

  dye(request) {
    const startTime = Date.now();
    
    const existingTraceId = this.getOrGenerateId(request, this.traceHeader);
    const existingRequestId = this.getOrGenerateId(request, this.requestIdHeader);
    
    let traceCtx = null;
    if (this.tracer) {
      const extracted = this.tracer.extractContext(request.headers);
      traceCtx = this.tracer.startTrace('gateway.request', {
        traceId: extracted.traceId || existingTraceId,
        attributes: {
          'http.method': request.method,
          'http.url': request.originalUrl || request.url,
          'http.target': request.path,
          'http.host': request.hostname,
          'http.scheme': request.protocol,
          'http.user_agent': request.headers['user-agent'],
          'net.peer.ip': request.ip || request.connection?.remoteAddress
        }
      });
      
      const dyeSpan = this.tracer.startSpan(traceCtx.traceId, 'gateway.traffic_dye', {
        kind: 'INTERNAL',
        attributes: {
          'component': 'traffic-dye',
          'service': 'gateway'
        }
      });
      
      request._traceCtx = traceCtx;
      request._dyeSpan = dyeSpan;
    }
    
    const dyeInfo = {
      requestId: existingRequestId,
      traceId: traceCtx ? traceCtx.traceId : existingTraceId,
      canary: this.parseCanary(request),
      canaryTag: 'normal',
      matchedRules: [],
      timestamp: startTime,
      processingTimeMs: 0,
      spanId: traceCtx ? traceCtx.spanId : null
    };

    let matchCount = 0;
    for (const rule of this.dyeRules) {
      if (matchCount >= this.maxRuleMatches) {
        console.warn(`[TrafficDye] Max rule matches (${this.maxRuleMatches}) reached, skipping remaining rules`);
        break;
      }
      
      try {
        if (this.matchRule(request, rule)) {
          dyeInfo.matchedRules.push(rule.name);
          matchCount++;
          if (rule.tag) {
            dyeInfo.canaryTag = rule.tag;
          }
        }
      } catch (error) {
        console.error(`[TrafficDye] Error matching rule ${rule.name}:`, error.message);
      }
    }

    if (dyeInfo.canary && dyeInfo.canaryTag === 'normal') {
      dyeInfo.canaryTag = 'canary';
    }

    request.dyeInfo = dyeInfo;

    request.headers[this.requestIdHeader] = dyeInfo.requestId;
    request.headers[this.traceHeader] = dyeInfo.traceId;
    request.headers[this.canaryTagHeader] = dyeInfo.canaryTag;

    dyeInfo.processingTimeMs = Date.now() - startTime;
    
    if (this.tracer && request._dyeSpan) {
      request._dyeSpan.setAttributes({
        'dye.canary': dyeInfo.canary,
        'dye.canary_tag': dyeInfo.canaryTag,
        'dye.matched_rules': dyeInfo.matchedRules.join(','),
        'dye.processing_time_ms': dyeInfo.processingTimeMs,
        'dye.request_id': dyeInfo.requestId
      });
      request._dyeSpan.setStatus('OK');
      this.tracer.endSpan(request._dyeSpan);
      delete request._dyeSpan;
    }
    
    if (dyeInfo.processingTimeMs > 10) {
      console.warn(`[TrafficDye] Slow dye processing (${dyeInfo.processingTimeMs}ms) for path: ${request.path}`);
    }

    console.log(`[TrafficDye] Request dyed: path=${request.path}, canary=${dyeInfo.canary}, tag=${dyeInfo.canaryTag}, requestId=${dyeInfo.requestId}, traceId=${dyeInfo.traceId}, time=${dyeInfo.processingTimeMs}ms`);

    return dyeInfo;
  }

  parseCanary(request) {
    const headerValue = request.headers[this.canaryHeader];
    
    if (!headerValue) return false;
    
    const truncatedValue = this.truncateValue(headerValue, 100);
    const normalized = String(truncatedValue).toLowerCase().trim();
    
    return ['true', '1', 'yes', 'on', 'canary'].includes(normalized);
  }

  matchRule(request, rule) {
    if (!rule || !rule.conditions) return false;

    return rule.conditions.every(condition => {
      try {
        switch (condition.type) {
          case 'header':
            return this.matchHeaderCondition(request, condition);
          case 'query':
            return this.matchQueryCondition(request, condition);
          case 'path':
            return this.matchPathCondition(request, condition);
          case 'ip':
            return this.matchIpCondition(request, condition);
          default:
            return false;
        }
      } catch (error) {
        console.error(`[TrafficDye] Error in condition:`, error.message);
        return false;
      }
    });
  }

  matchHeaderCondition(request, condition) {
    const key = condition.key?.toLowerCase();
    if (!key) return false;

    const headerValue = request.headers[key];
    if (!headerValue) return condition.operator === 'not_exists';

    const safeValue = this.truncateValue(headerValue, this.maxHeaderValueLength);

    switch (condition.operator) {
      case 'equals':
        return safeValue === condition.value;
      case 'contains':
        return String(safeValue).includes(this.truncateValue(condition.value, 100));
      case 'regex':
        return this.safeRegexTest(condition.value, safeValue);
      case 'exists':
        return true;
      default:
        return false;
    }
  }

  matchQueryCondition(request, condition) {
    const key = condition.key;
    if (!key) return false;

    const queryValue = request.query?.[key];
    if (!queryValue) return condition.operator === 'not_exists';

    const safeValue = this.truncateValue(queryValue, this.maxHeaderValueLength);

    switch (condition.operator) {
      case 'equals':
        return safeValue === condition.value;
      case 'contains':
        return String(safeValue).includes(this.truncateValue(condition.value, 100));
      default:
        return false;
    }
  }

  matchPathCondition(request, condition) {
    const path = this.truncateValue(request.path, 2000);
    
    switch (condition.operator) {
      case 'starts_with':
        return path.startsWith(condition.value);
      case 'ends_with':
        return path.endsWith(condition.value);
      case 'regex':
        return this.safeRegexTest(condition.value, path);
      default:
        return false;
    }
  }

  matchIpCondition(request, condition) {
    const clientIp = this.getClientIp(request);
    
    if (!clientIp) return false;

    switch (condition.operator) {
      case 'in_range':
        return this.ipInRange(clientIp, condition.value);
      case 'equals':
        return clientIp === condition.value;
      default:
        return false;
    }
  }

  safeRegexTest(pattern, input) {
    const regex = this.safeRegExp.compile(pattern);
    if (!regex) {
      console.warn(`[TrafficDye] Skipping unsafe/invalid regex: ${pattern}`);
      return false;
    }
    return this.safeRegExp.safeTest(regex, input);
  }

  truncateValue(value, maxLength) {
    if (!value) return value;
    const strValue = String(value);
    if (strValue.length <= maxLength) return strValue;
    return strValue.substring(0, maxLength);
  }

  getClientIp(request) {
    const ip = request.ip || 
      request.connection?.remoteAddress || 
      request.headers['x-forwarded-for']?.split(',')[0]?.trim();
    return ip ? this.truncateValue(ip, 50) : null;
  }

  ipInRange(ip, range) {
    const [startIp, endIp] = range.split('-');
    if (!endIp) return ip === startIp;
    
    try {
      const ipNum = this.ipToNumber(ip);
      const startNum = this.ipToNumber(startIp);
      const endNum = this.ipToNumber(endIp);
      
      return ipNum >= startNum && ipNum <= endNum;
    } catch (error) {
      console.error('[TrafficDye] Invalid IP range:', error.message);
      return false;
    }
  }

  ipToNumber(ip) {
    return ip.split('.').reduce((acc, octet, index) => {
      const num = parseInt(octet, 10);
      if (isNaN(num) || num < 0 || num > 255) {
        throw new Error(`Invalid IP octet: ${octet}`);
      }
      return acc + (num << (24 - index * 8));
    }, 0);
  }

  getOrGenerateId(request, headerName) {
    const existingId = request.headers[headerName];
    if (existingId && typeof existingId === 'string' && existingId.length <= 100) {
      return existingId;
    }
    return uuidv4();
  }

  addDyeRule(rule) {
    if (!rule || !rule.name || !rule.conditions) {
      throw new Error('Invalid dye rule: must have name and conditions');
    }
    this.dyeRules.push(rule);
  }

  clearDyeRules() {
    this.dyeRules = [];
  }

  middleware() {
    return (req, res, next) => {
      this.dye(req);
      
      res.setHeader(this.requestIdHeader, req.dyeInfo.requestId);
      res.setHeader(this.traceHeader, req.dyeInfo.traceId);
      res.setHeader(this.canaryTagHeader, req.dyeInfo.canaryTag);
      
      next();
    };
  }

  getStats() {
    return {
      dyeRulesCount: this.dyeRules.length,
      regexCacheSize: this.safeRegExp.cache.size,
      regexCompilationFailures: this.safeRegExp.compilationFailures.size
    };
  }
}

module.exports = TrafficDye;
