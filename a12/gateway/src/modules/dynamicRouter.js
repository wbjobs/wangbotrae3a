const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');

class DynamicRouter extends EventEmitter {
  constructor(configPath, watchEnabled = true, options = {}) {
    super();
    this.configPath = configPath;
    this.routes = [];
    this.config = null;
    this.lastModified = 0;
    this.watchEnabled = watchEnabled;
    this.watcher = null;
    
    this.lastValidConfig = null;
    this.lastValidRoutes = [];
    this.lastValidModified = 0;
    this.healthStatus = 'INITIALIZING';
    this.consecutiveFailures = 0;
    this.maxConsecutiveFailures = options.maxConsecutiveFailures || 5;
    this.debounceMs = options.debounceMs || 100;
    this.debounceTimer = null;
    
    this.loadConfig();
    this.startWatcher();
  }

  loadConfig() {
    try {
      if (!fs.existsSync(this.configPath)) {
        throw new Error(`Config file not found: ${this.configPath}`);
      }
      
      const configContent = fs.readFileSync(this.configPath, 'utf8');
      
      if (!configContent || configContent.trim() === '') {
        throw new Error('Config file is empty');
      }
      
      const config = JSON.parse(configContent);
      
      if (!config.routes || !Array.isArray(config.routes)) {
        throw new Error('Invalid config format: routes array is missing');
      }
      
      this.lastValidConfig = config;
      this.lastValidRoutes = [...config.routes];
      this.lastValidModified = Date.now();
      
      this.config = config;
      this.routes = config.routes;
      this.lastModified = Date.now();
      this.healthStatus = 'HEALTHY';
      this.consecutiveFailures = 0;
      
      console.log(`[DynamicRouter] Loaded ${this.routes.length} routes from config (version: ${config.version})`);
      this.emit('routesUpdated', this.routes);
      
      return true;
    } catch (error) {
      this.consecutiveFailures++;
      
      console.error(`[DynamicRouter] Failed to load config (attempt ${this.consecutiveFailures}):`, error.message);
      
      if (this.lastValidRoutes.length > 0) {
        this.routes = this.lastValidRoutes;
        this.config = this.lastValidConfig;
        this.healthStatus = 'DEGRADED';
        
        console.warn(`[DynamicRouter] Falling back to last valid config (${this.lastValidRoutes.length} routes, loaded at ${new Date(this.lastValidModified).toISOString()})`);
        console.warn(`[DynamicRouter] Health status: ${this.healthStatus}`);
      } else {
        this.healthStatus = 'UNHEALTHY';
        console.error('[DynamicRouter] No valid fallback config available! Health status: UNHEALTHY');
      }
      
      if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
        console.error(`[DynamicRouter] Max consecutive failures (${this.maxConsecutiveFailures}) reached. Pausing auto-reload until next manual trigger.`);
        this.stopWatcher();
      }
      
      this.emit('configError', {
        error: error.message,
        attempt: this.consecutiveFailures,
        healthStatus: this.healthStatus,
        usingFallback: this.lastValidRoutes.length > 0
      });
      
      return false;
    }
  }

  startWatcher() {
    if (!this.watchEnabled) return;
    
    try {
      this.watcher = fs.watch(this.configPath, (eventType, filename) => {
        if (eventType === 'change') {
          console.log('[DynamicRouter] Config file changed, scheduling reload...');
          
          if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
          }
          
          this.debounceTimer = setTimeout(() => {
            console.log('[DynamicRouter] Executing delayed config reload...');
            this.loadConfig();
          }, this.debounceMs);
        }
      });
      console.log('[DynamicRouter] Config watcher started');
    } catch (error) {
      console.error('[DynamicRouter] Failed to start watcher:', error.message);
    }
  }

  stopWatcher() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
      console.log('[DynamicRouter] Config watcher stopped');
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  matchRoute(path, method) {
    for (const route of this.routes) {
      if (this.matchPath(route.path, path) && this.matchMethod(route.methods, method)) {
        return route;
      }
    }
    return null;
  }

  matchPath(routePath, requestPath) {
    const routeParts = routePath.split('/').filter(p => p);
    const requestParts = requestPath.split('/').filter(p => p);
    
    if (requestParts.length < routeParts.length) return false;
    
    for (let i = 0; i < routeParts.length; i++) {
      if (routeParts[i] !== requestParts[i] && !routeParts[i].startsWith(':')) {
        return false;
      }
    }
    
    return requestPath.startsWith(routePath);
  }

  matchMethod(allowedMethods, requestMethod) {
    return allowedMethods.includes(requestMethod.toUpperCase());
  }

  getRoutes() {
    return this.routes;
  }

  getConfigInfo() {
    return {
      version: this.config?.version,
      updatedAt: this.config?.updated_at,
      lastReload: new Date(this.lastModified).toISOString(),
      routeCount: this.routes.length,
      healthStatus: this.healthStatus,
      consecutiveFailures: this.consecutiveFailures,
      usingFallback: this.healthStatus === 'DEGRADED',
      lastValidConfig: this.lastValidConfig ? {
        version: this.lastValidConfig.version,
        loadedAt: new Date(this.lastValidModified).toISOString(),
        routeCount: this.lastValidRoutes.length
      } : null
    };
  }

  reload() {
    if (!this.watcher && this.watchEnabled) {
      console.log('[DynamicRouter] Restarting config watcher before reload...');
      this.startWatcher();
    }
    return this.loadConfig();
  }

  getHealthStatus() {
    return this.healthStatus;
  }

  isHealthy() {
    return this.healthStatus === 'HEALTHY' || this.healthStatus === 'DEGRADED';
  }

  forceReset() {
    this.consecutiveFailures = 0;
    if (!this.watcher && this.watchEnabled) {
      this.startWatcher();
    }
    console.log('[DynamicRouter] Force reset: cleared failure counter, restarted watcher');
  }
}

module.exports = DynamicRouter;
