const { Tracer, Span, TraceStore } = require('../src/modules/tracer');

console.log('=== Tracer 全链路追踪模块测试 ===\n');

try {
  console.log('✓ 测试1: 创建 Trace 和 Root Span');
  const tracer = new Tracer({ serviceName: 'test-gateway' });
  const traceCtx = tracer.startTrace('gateway.request', {
    attributes: {
      'http.method': 'GET',
      'http.url': '/api/users'
    }
  });
  
  console.log(`  - TraceID: ${traceCtx.traceId}`);
  console.log(`  - SpanID: ${traceCtx.spanId}`);
  console.log(`  - Root Span Name: ${traceCtx.span.name}`);
  console.log(`  - Root Span Kind: ${traceCtx.span.kind}`);
  
  if (!traceCtx.traceId || !traceCtx.spanId) {
    throw new Error('TraceID 或 SpanID 未生成');
  }

  console.log('\n✓ 测试2: 创建子 Span 并记录处理阶段');
  const authSpan = tracer.startSpan(traceCtx.traceId, 'gateway.auth_check', {
    kind: 'INTERNAL',
    attributes: { 'component': 'auth' }
  });
  authSpan.setAttribute('auth.result', 'passed');
  authSpan.setStatus('OK');
  tracer.endSpan(authSpan);
  
  const routeSpan = tracer.startSpan(traceCtx.traceId, 'gateway.route_match', {
    kind: 'INTERNAL',
    attributes: { 'component': 'router' }
  });
  routeSpan.setAttribute('router.route_id', 'api-users');
  routeSpan.setStatus('OK');
  tracer.endSpan(routeSpan);
  
  const lbSpan = tracer.startSpan(traceCtx.traceId, 'gateway.load_balance', {
    kind: 'INTERNAL',
    attributes: { 'component': 'load-balancer' }
  });
  lbSpan.setAttributes({
    'lb.selected_target': 'localhost:3001',
    'lb.selected_cluster': 'normal'
  });
  lbSpan.setStatus('OK');
  tracer.endSpan(lbSpan);
  
  const proxySpan = tracer.startSpan(traceCtx.traceId, 'gateway.upstream_forward', {
    kind: 'CLIENT',
    attributes: { 'component': 'proxy', 'http.status_code': 200 }
  });
  proxySpan.setStatus('OK');
  tracer.endSpan(proxySpan);

  const trace = tracer.getTraceRaw(traceCtx.traceId);
  console.log(`  - 已创建 Span 数量: ${trace.spans.length}`);
  console.log(`  - Auth Span 耗时: ${authSpan.durationMs}ms`);
  console.log(`  - Route Span 耗时: ${routeSpan.durationMs}ms`);
  console.log(`  - LB Span 耗时: ${lbSpan.durationMs}ms`);
  console.log(`  - Proxy Span 耗时: ${proxySpan.durationMs}ms`);
  
  if (trace.spans.length !== 5) {
    throw new Error(`预期5个Span，实际${trace.spans.length}个`);
  }

  console.log('\n✓ 测试3: 结束 Trace 并查询详情');
  tracer.endTrace(traceCtx.traceId, { code: 'OK' });
  
  const traceDetail = tracer.getTrace(traceCtx.traceId);
  console.log(`  - TraceID: ${traceDetail.traceId}`);
  console.log(`  - 总耗时: ${traceDetail.durationMs}ms`);
  console.log(`  - 状态: ${traceDetail.status.code}`);
  console.log(`  - Span 总数: ${traceDetail.totalSpans}`);
  console.log(`  - Span 树根节点数: ${traceDetail.spanTree.length}`);
  console.log(`  - 服务地图: ${JSON.stringify(traceDetail.serviceMap)}`);
  
  if (traceDetail.status.code !== 'OK') {
    throw new Error('Trace状态应为OK');
  }

  console.log('\n✓ 测试4: 通过 TraceID 查询完整执行轨迹');
  const detail = tracer.getTrace(traceCtx.traceId);
  console.log(`  - Span 列表:`);
  for (const span of detail.spans) {
    console.log(`    ${span.name} [${span.kind}] - ${span.durationMs}ms - status: ${span.status.code}`);
  }
  
  if (detail.spans.length !== 5) {
    throw new Error(`查询到的Span数量不正确: ${detail.spans.length}`);
  }

  console.log('\n✓ 测试5: W3C Trace Context 注入/提取');
  const carrier = {};
  tracer.injectContext(traceCtx.traceId, authSpan.spanId, carrier);
  console.log(`  - traceparent: ${carrier.traceparent}`);
  console.log(`  - tracestate: ${carrier.tracestate}`);
  console.log(`  - x-trace-id: ${carrier['x-trace-id']}`);
  console.log(`  - x-span-id: ${carrier['x-span-id']}`);
  
  const extracted = tracer.extractContext(carrier);
  console.log(`  - 提取的 TraceID: ${extracted.traceId}`);
  console.log(`  - 提取的 ParentSpanID: ${extracted.parentSpanId}`);
  
  if (extracted.traceId !== traceCtx.traceId) {
    throw new Error('TraceContext 注入/提取不一致');
  }

  console.log('\n✓ 测试6: 搜索 Traces');
  const traceCtx2 = tracer.startTrace('gateway.request', {
    attributes: { 'http.method': 'POST' }
  });
  tracer.endTrace(traceCtx2.traceId, { code: 'OK' });
  
  const searchResults = tracer.searchTraces({ limit: 10 });
  console.log(`  - 搜索结果数量: ${searchResults.length}`);
  
  const okTraces = tracer.searchTraces({ status: 'OK' });
  console.log(`  - 状态为OK的Trace数: ${okTraces.length}`);

  console.log('\n✓ 测试7: 错误 Trace 追踪');
  const errorTraceCtx = tracer.startTrace('gateway.request', {
    attributes: { 'http.method': 'DELETE' }
  });
  const errorSpan = tracer.startSpan(errorTraceCtx.traceId, 'gateway.auth_check', {
    kind: 'INTERNAL'
  });
  errorSpan.setStatus('ERROR', 'Unauthorized');
  errorSpan.addEvent('exception', {
    'exception.type': 'AuthError',
    'exception.message': 'Invalid token'
  });
  tracer.endSpan(errorSpan);
  tracer.endTrace(errorTraceCtx.traceId, { code: 'ERROR', message: 'Unauthorized' });
  
  const errorDetail = tracer.getTrace(errorTraceCtx.traceId);
  console.log(`  - 错误Trace状态: ${errorDetail.status.code}`);
  console.log(`  - 错误Span事件数: ${errorDetail.spans[1].events.length}`);
  console.log(`  - 错误事件名: ${errorDetail.spans[1].events[0].name}`);

  console.log('\n✓ 测试8: Tracer 统计信息');
  const stats = tracer.getStats();
  console.log(`  - 活跃Trace数: ${stats.activeTraces}`);
  console.log(`  - 已完成Trace数: ${stats.completedTraces}`);
  console.log(`  - 总Span数: ${stats.totalSpans}`);
  console.log(`  - 错误Trace数: ${stats.errorTraces}`);

  console.log('\n✓ 测试9: recordSpan 同步追踪');
  const syncTraceCtx = tracer.startTrace('sync.test');
  const result = tracer.recordSpan(syncTraceCtx.traceId, 'sync.operation', (span) => {
    span.setAttribute('test.key', 'test.value');
    return 'operation-result';
  }, { attributes: { 'test': true } });
  tracer.endTrace(syncTraceCtx.traceId);
  
  console.log(`  - 同步操作结果: ${result}`);
  const syncDetail = tracer.getTrace(syncTraceCtx.traceId);
  console.log(`  - 同步Span状态: ${syncDetail.spans[1].status.code}`);

  console.log('\n✓ 测试10: TraceStore 容量限制');
  const smallStore = new TraceStore({ maxTraces: 3, maxCompletedTraces: 3, traceTtlMs: 60000 });
  for (let i = 0; i < 5; i++) {
    smallStore.createTrace(`trace-${i}`);
  }
  console.log(`  - 存储中的Trace数量 (限制3): ${smallStore.traces.size}`);
  if (smallStore.traces.size > 3) {
    throw new Error('TraceStore 容量限制未生效');
  }

  console.log('\n=== 所有全链路追踪模块测试通过！ ===\n');
  
  tracer.shutdown();

} catch (error) {
  console.error('\n✗ 测试失败:', error.message);
  console.error(error.stack);
  process.exit(1);
}
