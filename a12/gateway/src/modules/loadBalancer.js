class LoadBalancer {
  constructor(strategy = 'weighted_round_robin') {
    this.strategy = strategy;
    this.targetStats = new Map();
    this.roundRobinCounters = new Map();
  }

  selectTarget(route, canaryTag = 'normal') {
    const upstreamConfig = route?.upstream;
    if (!upstreamConfig) {
      throw new Error('No upstream configuration found');
    }

    const clusterConfig = canaryTag === 'canary' 
      ? upstreamConfig.canary 
      : upstreamConfig.normal;

    if (!clusterConfig || !clusterConfig.targets || clusterConfig.targets.length === 0) {
      throw new Error(`No targets available for cluster: ${canaryTag}`);
    }

    const targets = clusterConfig.targets;
    const serviceKey = `${upstreamConfig.service}-${canaryTag}`;

    let selectedTarget;
    switch (this.strategy) {
      case 'round_robin':
        selectedTarget = this.roundRobin(targets, serviceKey);
        break;
      case 'weighted_round_robin':
        selectedTarget = this.weightedRoundRobin(targets, serviceKey);
        break;
      case 'random':
        selectedTarget = this.random(targets);
        break;
      case 'least_connections':
        selectedTarget = this.leastConnections(targets, serviceKey);
        break;
      default:
        selectedTarget = this.weightedRoundRobin(targets, serviceKey);
    }

    this.updateStats(selectedTarget, canaryTag, upstreamConfig.service);

    console.log(`[LoadBalancer] Selected target: ${selectedTarget.host}:${selectedTarget.port} (cluster=${canaryTag}, strategy=${this.strategy})`);

    return {
      target: selectedTarget,
      cluster: canaryTag,
      service: upstreamConfig.service,
      targetUrl: `http://${selectedTarget.host}:${selectedTarget.port}`
    };
  }

  roundRobin(targets, serviceKey) {
    if (!this.roundRobinCounters.has(serviceKey)) {
      this.roundRobinCounters.set(serviceKey, 0);
    }
    
    const counter = this.roundRobinCounters.get(serviceKey);
    const target = targets[counter % targets.length];
    this.roundRobinCounters.set(serviceKey, (counter + 1) % targets.length);
    
    return target;
  }

  weightedRoundRobin(targets, serviceKey) {
    if (!this.roundRobinCounters.has(serviceKey)) {
      this.roundRobinCounters.set(serviceKey, 0);
    }

    const totalWeight = targets.reduce((sum, t) => sum + (t.weight || 1), 0);
    const counter = this.roundRobinCounters.get(serviceKey);
    let currentWeight = counter % totalWeight;

    for (const target of targets) {
      const weight = target.weight || 1;
      if (currentWeight < weight) {
        this.roundRobinCounters.set(serviceKey, (counter + 1) % totalWeight);
        return target;
      }
      currentWeight -= weight;
    }

    this.roundRobinCounters.set(serviceKey, (counter + 1) % totalWeight);
    return targets[0];
  }

  random(targets) {
    const totalWeight = targets.reduce((sum, t) => sum + (t.weight || 1), 0);
    let random = Math.random() * totalWeight;

    for (const target of targets) {
      random -= target.weight || 1;
      if (random <= 0) {
        return target;
      }
    }

    return targets[targets.length - 1];
  }

  leastConnections(targets, serviceKey) {
    let minConnections = Infinity;
    let selectedTargets = [];

    for (const target of targets) {
      const key = this.getTargetKey(target);
      const stats = this.targetStats.get(key) || { connections: 0 };
      
      if (stats.connections < minConnections) {
        minConnections = stats.connections;
        selectedTargets = [target];
      } else if (stats.connections === minConnections) {
        selectedTargets.push(target);
      }
    }

    return selectedTargets.length === 1 
      ? selectedTargets[0] 
      : this.random(selectedTargets);
  }

  getTargetKey(target) {
    return `${target.host}:${target.port}`;
  }

  updateStats(target, cluster, service) {
    const key = this.getTargetKey(target);
    if (!this.targetStats.has(key)) {
      this.targetStats.set(key, {
        host: target.host,
        port: target.port,
        cluster,
        service,
        requests: 0,
        connections: 0,
        lastUsed: Date.now()
      });
    }
    
    const stats = this.targetStats.get(key);
    stats.requests++;
    stats.lastUsed = Date.now();
  }

  incrementConnections(target) {
    const key = this.getTargetKey(target);
    const stats = this.targetStats.get(key);
    if (stats) {
      stats.connections++;
    }
  }

  decrementConnections(target) {
    const key = this.getTargetKey(target);
    const stats = this.targetStats.get(key);
    if (stats && stats.connections > 0) {
      stats.connections--;
    }
  }

  getStats() {
    const stats = [];
    for (const [key, value] of this.targetStats) {
      stats.push({
        target: key,
        ...value,
        lastUsed: new Date(value.lastUsed).toISOString()
      });
    }
    return stats;
  }

  getStatsByCluster() {
    const clusterStats = { normal: {}, canary: {} };
    
    for (const [, value] of this.targetStats) {
      const cluster = value.cluster;
      if (!clusterStats[cluster][value.service]) {
        clusterStats[cluster][value.service] = {
          totalRequests: 0,
          targets: []
        };
      }
      clusterStats[cluster][value.service].totalRequests += value.requests;
      clusterStats[cluster][value.service].targets.push({
        host: value.host,
        port: value.port,
        requests: value.requests,
        connections: value.connections
      });
    }
    
    return clusterStats;
  }

  resetStats() {
    this.targetStats.clear();
    this.roundRobinCounters.clear();
  }

  setStrategy(strategy) {
    this.strategy = strategy;
  }
}

module.exports = LoadBalancer;
