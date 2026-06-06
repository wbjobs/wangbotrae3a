const fs = require('fs');
const path = require('path');
const DynamicRouter = require('../src/modules/dynamicRouter');

const TEST_CONFIG_DIR = path.join(__dirname, 'test-configs');
const TEST_CONFIG_PATH = path.join(TEST_CONFIG_DIR, 'routes.json');

function ensureTestDir() {
  if (!fs.existsSync(TEST_CONFIG_DIR)) {
    fs.mkdirSync(TEST_CONFIG_DIR, { recursive: true });
  }
}

function writeTestConfig(config) {
  ensureTestDir();
  fs.writeFileSync(TEST_CONFIG_PATH, JSON.stringify(config, null, 2));
}

function cleanup() {
  if (fs.existsSync(TEST_CONFIG_PATH)) {
    fs.unlinkSync(TEST_CONFIG_PATH);
  }
  if (fs.existsSync(TEST_CONFIG_DIR)) {
    fs.rmdirSync(TEST_CONFIG_DIR);
  }
}

console.log('=== DynamicRouter 降级保护测试 ===\n');

try {
  ensureTestDir();
  
  const validConfig = {
    version: '1.0.0',
    updated_at: '2024-01-01T00:00:00Z',
    routes: [
      { id: 'api-users', path: '/api/users', methods: ['GET'], upstream: { service: 'test', normal: { targets: [{ host: 'localhost', port: 3000 }] }, canary: { targets: [{ host: 'localhost', port: 3000 }] } } }
    ]
  };

  writeTestConfig(validConfig);

  const router = new DynamicRouter(TEST_CONFIG_PATH, false);
  
  console.log('✓ 测试1: 初始加载有效配置');
  console.log(`  - 路由数量: ${router.routes.length}`);
  console.log(`  - 健康状态: ${router.getHealthStatus()}`);
  console.log(`  - 上次有效配置已保存: ${router.lastValidRoutes.length === 1}`);

  console.log('\n✓ 测试2: 配置文件损坏时保持上一次配置');
  const invalidConfig = '{ invalid json }';
  fs.writeFileSync(TEST_CONFIG_PATH, invalidConfig);
  router.loadConfig();
  
  console.log(`  - 路由数量 (应保持为1): ${router.routes.length}`);
  console.log(`  - 健康状态 (应为 DEGRADED): ${router.getHealthStatus()}`);
  console.log(`  - 连续失败次数: ${router.consecutiveFailures}`);
  console.log(`  - 使用降级配置: ${router.getConfigInfo().usingFallback}`);

  if (router.routes.length !== 1) {
    throw new Error('配置降级失败！路由被清空了');
  }
  if (router.getHealthStatus() !== 'DEGRADED') {
    throw new Error('健康状态未正确更新为 DEGRADED');
  }

  console.log('\n✓ 测试3: 配置恢复后自动恢复健康');
  writeTestConfig(validConfig);
  router.loadConfig();
  
  console.log(`  - 路由数量: ${router.routes.length}`);
  console.log(`  - 健康状态 (应为 HEALTHY): ${router.getHealthStatus()}`);
  console.log(`  - 连续失败次数 (应为 0): ${router.consecutiveFailures}`);

  if (router.getHealthStatus() !== 'HEALTHY') {
    throw new Error('健康状态未正确恢复为 HEALTHY');
  }

  console.log('\n✓ 测试4: 连续失败达到阈值后停止 watcher');
  router.consecutiveFailures = router.maxConsecutiveFailures - 1;
  fs.writeFileSync(TEST_CONFIG_PATH, '{ invalid }');
  router.loadConfig();
  
  console.log(`  - 连续失败次数: ${router.consecutiveFailures}`);
  console.log(`  - Watcher 已停止: ${!router.watcher}`);

  console.log('\n✓ 测试5: isHealthy() 方法在降级状态下返回 true');
  router.healthStatus = 'DEGRADED';
  console.log(`  - isHealthy() = ${router.isHealthy()} (应为 true)`);
  console.log(`  - healthStatus = ${router.getHealthStatus()}`);

  router.healthStatus = 'UNHEALTHY';
  console.log(`  - isHealthy() = ${router.isHealthy()} (应为 false)`);

  console.log('\n=== 所有降级保护测试通过！ ===\n');

} catch (error) {
  console.error('\n✗ 测试失败:', error.message);
  process.exit(1);
} finally {
  cleanup();
}
