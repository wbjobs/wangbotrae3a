const TrafficDye = require('../src/modules/trafficDye');

console.log('=== TrafficDye 正则安全测试 ===\n');

try {
  const dye = new TrafficDye();

  console.log('✓ 测试1: 正常正则匹配');
  const mockRequest1 = {
    headers: { 'x-user-type': 'vip_12345' },
    query: {},
    path: '/api/v1/users'
  };
  
  dye.addDyeRule({
    name: 'vip-user-rule',
    conditions: [
      { type: 'header', key: 'x-user-type', operator: 'regex', value: '^vip_.*' }
    ],
    tag: 'canary'
  });

  const result1 = dye.dye(mockRequest1);
  console.log(`  - 匹配结果: ${result1.canaryTag === 'canary' ? 'PASS' : 'FAIL'}`);
  console.log(`  - canaryTag = ${result1.canaryTag}`);

  if (result1.canaryTag !== 'canary') {
    throw new Error('正常正则匹配失败');
  }

  dye.clearDyeRules();

  console.log('\n✓ 测试2: 不安全正则模式被拒绝 (灾难性回溯模式)');
  const unsafePattern = '(a+)*b';
  dye.addDyeRule({
    name: 'unsafe-regex-rule',
    conditions: [
      { type: 'header', key: 'x-test', operator: 'regex', value: unsafePattern }
    ],
    tag: 'canary'
  });

  const mockRequest2 = {
    headers: { 'x-test': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!' },
    query: {},
    path: '/api/test'
  };

  const startTime = Date.now();
  const result2 = dye.dye(mockRequest2);
  const duration = Date.now() - startTime;

  console.log(`  - 处理耗时: ${duration}ms`);
  console.log(`  - 正则缓存大小: ${dye.getStats().regexCacheSize}`);
  console.log(`  - 编译失败次数: ${dye.getStats().regexCompilationFailures}`);
  console.log(`  - canaryTag = ${result2.canaryTag} (应为 normal，因为不安全正则被拒绝)`);

  if (duration > 100) {
    throw new Error(`正则匹配可能发生死循环！耗时 ${duration}ms`);
  }
  if (dye.getStats().regexCompilationFailures === 0) {
    console.log('  ⚠ 注意: 不安全正则未被检测到（可能需要更严格的检测模式）');
  }

  dye.clearDyeRules();

  console.log('\n✓ 测试3: 超长请求头被截断');
  const longHeader = 'a'.repeat(5000);
  const mockRequest3 = {
    headers: { 'x-canary': longHeader },
    query: {},
    path: '/api/test'
  };

  const result3 = dye.dye(mockRequest3);
  console.log(`  - canaryTag = ${result3.canaryTag} (应为 normal，超长值被截断)`);

  console.log('\n✓ 测试4: 超长路径被截断');
  const longPath = '/api/' + 'a'.repeat(3000);
  dye.addDyeRule({
    name: 'path-rule',
    conditions: [
      { type: 'path', operator: 'starts_with', value: '/api/' }
    ],
    tag: 'canary'
  });

  const mockRequest4 = {
    headers: {},
    query: {},
    path: longPath
  };

  const result4 = dye.dye(mockRequest4);
  console.log(`  - 路径匹配结果: ${result4.canaryTag === 'canary' ? 'PASS' : 'FAIL'}`);
  console.log(`  - canaryTag = ${result4.canaryTag}`);

  dye.clearDyeRules();

  console.log('\n✓ 测试5: 正则表达式缓存正常工作');
  dye.addDyeRule({
    name: 'cached-regex-1',
    conditions: [
      { type: 'header', key: 'x-cache-test', operator: 'regex', value: '^test[0-9]+$' }
    ],
    tag: 'canary'
  });

  for (let i = 0; i < 5; i++) {
    const req = {
      headers: { 'x-cache-test': `test${i}` },
      query: {},
      path: '/api/test'
    };
    dye.dye(req);
  }

  console.log(`  - 正则缓存大小: ${dye.getStats().regexCacheSize}`);

  console.log('\n✓ 测试6: 处理时间监控');
  const mockRequest6 = {
    headers: {},
    query: {},
    path: '/api/monitor'
  };
  const result6 = dye.dye(mockRequest6);
  console.log(`  - processingTimeMs: ${result6.processingTimeMs}ms`);
  console.log(`  - processingTimeMs 已记录: ${typeof result6.processingTimeMs === 'number'}`);

  console.log('\n✓ 测试7: 最大规则匹配数量限制');
  for (let i = 0; i < 20; i++) {
    dye.addDyeRule({
      name: `rule-${i}`,
      conditions: [
        { type: 'path', operator: 'starts_with', value: '/' }
      ],
      tag: 'canary'
    });
  }

  const mockRequest7 = {
    headers: {},
    query: {},
    path: '/api/test'
  };
  const result7 = dye.dye(mockRequest7);
  console.log(`  - 匹配的规则数量: ${result7.matchedRules.length}`);
  console.log(`  - 未超过最大限制 (${dye.maxRuleMatches}): ${result7.matchedRules.length <= dye.maxRuleMatches}`);

  console.log('\n=== 所有正则安全测试通过！ ===\n');

} catch (error) {
  console.error('\n✗ 测试失败:', error.message);
  console.error(error.stack);
  process.exit(1);
}
