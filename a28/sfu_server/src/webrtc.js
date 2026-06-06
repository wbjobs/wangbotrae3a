import mediasoup from 'mediasoup';
import { v4 as uuidv4 } from 'uuid';

class BitrateController {
  constructor() {
    this.minBitrateRatio = 0.1;
    this.maxBitrateRatio = 1.0;
    this.currentRatio = 1.0;
    this.targetRatio = 1.0;
    this.increaseFactor = 0.05;
    this.decreaseFactor = 0.15;
    this.lastAdjustTime = 0;
    this.adjustInterval = 2000;
    this.packetLossThreshold = 0.02;
    this.rttThreshold = 200;
    this.historySize = 10;
    this.lossHistory = [];
  }

  update(rtt, packetLoss, jitter) {
    const now = Date.now();
    if (now - this.lastAdjustTime < this.adjustInterval) {
      return this.currentRatio;
    }
    this.lastAdjustTime = now;

    this.lossHistory.push(packetLoss);
    if (this.lossHistory.length > this.historySize) {
      this.lossHistory.shift();
    }

    const avgLoss = this.lossHistory.reduce((a, b) => a + b, 0) / this.lossHistory.length;
    const lossScore = avgLoss > this.packetLossThreshold ? 0 : 1;
    const rttScore = rtt > this.rttThreshold ? 0 : 1;
    const combinedScore = lossScore * 0.7 + rttScore * 0.3;

    if (combinedScore < 0.5) {
      this.targetRatio = Math.max(
        this.minBitrateRatio,
        this.currentRatio - this.decreaseFactor
      );
    } else if (combinedScore > 0.8 && avgLoss < this.packetLossThreshold * 0.5) {
      this.targetRatio = Math.min(
        this.maxBitrateRatio,
        this.currentRatio + this.increaseFactor
      );
    }

    this.currentRatio += (this.targetRatio - this.currentRatio) * 0.3;
    this.currentRatio = Math.max(this.minBitrateRatio, Math.min(this.maxBitrateRatio, this.currentRatio));

    return this.currentRatio;
  }

  reset() {
    this.currentRatio = 1.0;
    this.targetRatio = 1.0;
    this.lossHistory = [];
    this.lastAdjustTime = 0;
  }

  getRatio() {
    return this.currentRatio;
  }
}

export class WebRTCManager {
  constructor(config, storage) {
    this.config = config;
    this.storage = storage;
    this.mediasoupWorker = null;
    this.routers = new Map();
    this.transports = new Map();
    this.producers = new Map();
    this.consumers = new Map();
    this.dataChannels = new Map();
    this.robotConnections = new Map();
    this.clientConnections = new Map();
    this.sessions = new Map();

    this.frameBuffers = new Map();
    this.networkQuality = new Map();
    this.bitrateControllers = new Map();
    this.qualityMonitorInterval = null;

    this.targetFrameRate = 30;
    this.minFrameRate = 5;
    this.maxBufferSize = 10;
    this.frameDropThreshold = 0.3;
    this.qualityUpdateInterval = 1000;

    this.eventListeners = new Map();
  }

  on(event, callback) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(callback);
    }
  }

  emit(event, data) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      for (const callback of listeners) {
        try {
          callback(data);
        } catch (err) {
          console.error('[WebRTC] Error in event listener:', err);
        }
      }
    }
  }

  async initialize() {
    console.log('[WebRTC] Initializing mediasoup worker...');

    this.mediasoupWorker = await mediasoup.createWorker({
      logLevel: this.config.logLevel || 'warn',
      rtcMinPort: this.config.rtcMinPort || 30000,
      rtcMaxPort: this.config.rtcMaxPort || 31000,
    });

    this.mediasoupWorker.on('died', () => {
      console.error('[WebRTC] mediasoup worker died!');
      process.exit(1);
    });

    this.startQualityMonitoring();

    console.log('[WebRTC] mediasoup worker initialized');
    return this;
  }

  startQualityMonitoring() {
    if (this.qualityMonitorInterval) {
      clearInterval(this.qualityMonitorInterval);
    }

    this.qualityMonitorInterval = setInterval(() => {
      this.updateNetworkQuality();
    }, this.qualityUpdateInterval);
  }

  stopQualityMonitoring() {
    if (this.qualityMonitorInterval) {
      clearInterval(this.qualityMonitorInterval);
      this.qualityMonitorInterval = null;
    }
  }

  updateNetworkQuality() {
    for (const [clientId, quality] of this.networkQuality) {
      const rtt = quality.rtt || 0;
      const packetLoss = quality.packetLoss || 0;
      const jitter = quality.jitter || 0;

      let score = 1.0;
      if (rtt > 50) score *= Math.max(0.3, 1 - (rtt - 50) / 450);
      if (packetLoss > 0.01) score *= Math.max(0.3, 1 - packetLoss * 10);
      if (jitter > 30) score *= Math.max(0.5, 1 - (jitter - 30) / 200);

      quality.score = Math.max(0, Math.min(1, score));
      quality.lastUpdate = Date.now();

      this.adaptiveDegrade(clientId, quality);

      if (!this.bitrateControllers.has(clientId)) {
        this.bitrateControllers.set(clientId, new BitrateController());
      }

      const bitrateCtrl = this.bitrateControllers.get(clientId);
      const bitrateRatio = bitrateCtrl.update(rtt, packetLoss, jitter);
      quality.bitrateRatio = bitrateRatio;

      const session = Array.from(this.sessions.values()).find(
        (s) => s.clientId === clientId && s.status === 'active'
      );
      if (session && bitrateRatio < 0.95) {
        this.sendToRobot(session.robotId, {
          type: 'adjust_bitrate',
          ratio: bitrateRatio,
        });
      }

      const clientConn = this.clientConnections.get(clientId);
      if (clientConn) {
        try {
          clientConn.connection.send(JSON.stringify({
            type: 'network_quality',
            payload: quality,
          }));
        } catch (err) {
          console.error('[WebRTC] Error sending network quality:', err);
        }
      }

      this.emit('network_quality', { clientId, ...quality });
    }
  }

  adaptiveDegrade(clientId, quality) {
    const currentFps = quality.currentFps || this.targetFrameRate;
    let targetFps = this.targetFrameRate;

    if (quality.score < 0.3) {
      targetFps = this.minFrameRate;
    } else if (quality.score < 0.5) {
      targetFps = Math.max(this.minFrameRate, 10);
    } else if (quality.score < 0.7) {
      targetFps = Math.max(this.minFrameRate, 15);
    } else if (quality.score < 0.85) {
      targetFps = Math.max(this.minFrameRate, 20);
    }

    quality.targetFps = targetFps;

    if (quality.frameInterval === undefined) {
      quality.frameInterval = 0;
    }
    quality.frameInterval = Math.floor(this.targetFrameRate / targetFps);

    if (targetFps !== currentFps) {
      console.log(`[WebRTC] Adaptive degrade for ${clientId}: ${currentFps}fps -> ${targetFps}fps (score: ${quality.score.toFixed(2)})`);
    }
  }

  shouldSendFrame(clientId) {
    const quality = this.networkQuality.get(clientId);
    if (!quality || quality.frameInterval <= 1) {
      return true;
    }

    if (quality.frameCounter === undefined) {
      quality.frameCounter = 0;
    }

    quality.frameCounter++;
    return quality.frameCounter % quality.frameInterval === 0;
  }

  updateTransportStats(transportId, stats) {
    const transportData = this.transports.get(transportId);
    if (!transportData || !transportData.clientId) return;

    const clientId = transportData.clientId;
    let quality = this.networkQuality.get(clientId);

    if (!quality) {
      quality = {
        rtt: 0,
        packetLoss: 0,
        jitter: 0,
        bitrate: 0,
        score: 1.0,
        currentFps: this.targetFrameRate,
        targetFps: this.targetFrameRate,
        lastUpdate: Date.now(),
      };
      this.networkQuality.set(clientId, quality);
    }

    if (stats.roundTripTime !== undefined) {
      quality.rtt = stats.roundTripTime;
    }
    if (stats.packetsLost !== undefined) {
      quality.packetLoss = stats.packetsLost / Math.max(1, stats.packetsReceived || 1);
    }
    if (stats.jitter !== undefined) {
      quality.jitter = stats.jitter;
    }
    if (stats.bitrate !== undefined) {
      quality.bitrate = stats.bitrate;
    }
  }

  async createRouter(robotId) {
    if (this.routers.has(robotId)) {
      return this.routers.get(robotId);
    }

    const mediaCodecs = [
      {
        kind: 'video',
        mimeType: 'video/H264',
        clockRate: 90000,
        parameters: {
          'packetization-mode': 1,
          'profile-level-id': '42e01f',
          'level-asymmetry-allowed': 1,
        },
      },
      {
        kind: 'video',
        mimeType: 'video/VP8',
        clockRate: 90000,
      },
    ];

    const router = await this.mediasoupWorker.createRouter({ mediaCodecs });
    this.routers.set(robotId, router);

    router.observer.on('close', () => {
      this.routers.delete(robotId);
    });

    console.log(`[WebRTC] Router created for robot: ${robotId}`);
    return router;
  }

  getRouter(robotId) {
    return this.routers.get(robotId);
  }

  getRtpCapabilities(robotId) {
    const router = this.routers.get(robotId);
    return router ? router.rtpCapabilities : null;
  }

  async createWebRtcTransport(robotId, direction, clientId = null) {
    const router = this.routers.get(robotId);
    if (!router) {
      throw new Error(`Router not found for robot: ${robotId}`);
    }

    const transport = await router.createWebRtcTransport({
      listenIps: [
        {
          ip: '0.0.0.0',
          announcedIp: this.config.announcedIp || '127.0.0.1',
        },
      ],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: 1000000,
    });

    const transportId = transport.id;
    this.transports.set(transportId, { transport, robotId, direction, clientId });

    transport.on('dtlsstatechange', (dtlsState) => {
      console.log(`[WebRTC] Transport ${transportId} DTLS state: ${dtlsState}`);
      if (dtlsState === 'closed') {
        transport.close();
      }
    });

    transport.on('close', () => {
      console.log(`[WebRTC] Transport closed: ${transportId}`);
      this.transports.delete(transportId);
    });

    console.log(`[WebRTC] ${direction} transport created: ${transportId}`);
    return {
      id: transportId,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
      sctpParameters: transport.sctpParameters,
    };
  }

  async connectTransport(transportId, dtlsParameters) {
    const transportData = this.transports.get(transportId);
    if (!transportData) {
      throw new Error(`Transport not found: ${transportId}`);
    }

    await transportData.transport.connect({ dtlsParameters });
    console.log(`[WebRTC] Transport connected: ${transportId}`);
  }

  async createProducer(transportId, kind, rtpParameters, appData = {}) {
    const transportData = this.transports.get(transportId);
    if (!transportData) {
      throw new Error(`Transport not found: ${transportId}`);
    }

    const producer = await transportData.transport.produce({
      kind,
      rtpParameters,
      appData,
    });

    this.producers.set(producer.id, {
      producer,
      robotId: transportData.robotId,
      kind,
    });

    producer.on('score', (score) => {
      console.log(`[WebRTC] Producer ${producer.id} score:`, score);
    });

    producer.on('close', () => {
      console.log(`[WebRTC] Producer closed: ${producer.id}`);
      this.producers.delete(producer.id);
    });

    console.log(`[WebRTC] Producer created: ${producer.id} (${kind})`);
    return producer.id;
  }

  async createConsumer(transportId, producerId, rtpCapabilities) {
    const transportData = this.transports.get(transportId);
    if (!transportData) {
      throw new Error(`Transport not found: ${transportId}`);
    }

    const producerData = this.producers.get(producerId);
    if (!producerData) {
      throw new Error(`Producer not found: ${producerId}`);
    }

    const router = this.routers.get(transportData.robotId);
    if (!router) {
      throw new Error(`Router not found for robot: ${transportData.robotId}`);
    }

    if (!router.canConsume({ producerId, rtpCapabilities })) {
      throw new Error(`Cannot consume producer ${producerId}`);
    }

    const consumer = await transportData.transport.consume({
      producerId,
      rtpCapabilities,
      paused: false,
    });

    this.consumers.set(consumer.id, {
      consumer,
      producerId,
      robotId: transportData.robotId,
      clientId: transportData.clientId,
    });

    consumer.on('close', () => {
      console.log(`[WebRTC] Consumer closed: ${consumer.id}`);
      this.consumers.delete(consumer.id);
    });

    console.log(`[WebRTC] Consumer created: ${consumer.id}`);
    return {
      id: consumer.id,
      producerId,
      kind: consumer.kind,
      rtpParameters: consumer.rtpParameters,
      type: consumer.type,
      producerPaused: consumer.producerPaused,
    };
  }

  async createDataProducer(transportId, label = 'data-channel') {
    const transportData = this.transports.get(transportId);
    if (!transportData) {
      throw new Error(`Transport not found: ${transportId}`);
    }

    const dataProducer = await transportData.transport.produceData({
      label,
      protocol: 'binary',
    });

    this.dataChannels.set(dataProducer.id, {
      type: 'producer',
      dataProducer,
      robotId: transportData.robotId,
    });

    dataProducer.on('close', () => {
      console.log(`[WebRTC] Data producer closed: ${dataProducer.id}`);
      this.dataChannels.delete(dataProducer.id);
    });

    console.log(`[WebRTC] Data producer created: ${dataProducer.id}`);
    return dataProducer.id;
  }

  async createDataConsumer(transportId, dataProducerId) {
    const transportData = this.transports.get(transportId);
    if (!transportData) {
      throw new Error(`Transport not found: ${transportId}`);
    }

    const dataConsumer = await transportData.transport.consumeData({
      dataProducerId,
    });

    this.dataChannels.set(dataConsumer.id, {
      type: 'consumer',
      dataConsumer,
      clientId: transportData.clientId,
      robotId: transportData.robotId,
    });

    dataConsumer.on('message', (message) => {
      this.handleDataChannelMessage(dataConsumer.id, message);
    });

    dataConsumer.on('close', () => {
      console.log(`[WebRTC] Data consumer closed: ${dataConsumer.id}`);
      this.dataChannels.delete(dataConsumer.id);
    });

    console.log(`[WebRTC] Data consumer created: ${dataConsumer.id}`);
    return {
      id: dataConsumer.id,
      dataProducerId,
      sctpStreamParameters: dataConsumer.sctpStreamParameters,
      label: dataConsumer.label,
      protocol: dataConsumer.protocol,
    };
  }

  handleDataChannelMessage(channelId, message) {
    const channel = this.dataChannels.get(channelId);
    if (!channel) return;

    try {
      if (message instanceof Buffer || message instanceof Uint8Array) {
        this.handleBinaryMessage(channel, message);
      } else {
        this.handleTextMessage(channel, message.toString());
      }
    } catch (err) {
      console.error('[WebRTC] Error handling data channel message:', err);
    }
  }

  handleBinaryMessage(channel, data) {
    if (data.length < 8) return;

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const magic = view.getUint32(0, true);

    if (magic === 0x52544F50) {
      this.handlePointCloudFrame(channel, data);
    }
  }

  handlePointCloudFrame(channel, data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 4;

    const version = view.getUint8(offset++);
    const type = view.getUint8(offset++);

    let robotX = 0, robotY = 0, robotZ = 0;
    let yaw = 0, roll = 0, pitch = 0;
    let pointCount = 0;
    let timestamp = 0n;

    if (version === 1) {
      offset += 6;
      timestamp = view.getBigUint64(offset, true);
      offset += 8;
      pointCount = view.getUint32(offset, true);
      offset += 4;
      robotX = view.getFloat64(offset, true);
      offset += 8;
      robotY = view.getFloat64(offset, true);
      offset += 8;
    } else if (version === 2) {
      const frameIdLen = view.getUint8(offset++);
      offset += frameIdLen;
      timestamp = view.getBigUint64(offset, true);
      offset += 8;
      pointCount = view.getUint32(offset, true);
      offset += 4;

      robotX = view.getFloat64(offset, true);
      offset += 8;
      robotY = view.getFloat64(offset, true);
      offset += 8;
      robotZ = view.getFloat64(offset, true);
      offset += 8;

      offset += 32;

      roll = view.getFloat64(offset, true);
      offset += 8;
      pitch = view.getFloat64(offset, true);
      offset += 8;
      yaw = view.getFloat64(offset, true);
      offset += 8;
    } else if (version === 3) {
      const frameIdLen = view.getUint8(offset++);
      offset += frameIdLen;
      timestamp = view.getBigUint64(offset, true);
      offset += 8;
      pointCount = view.getUint32(offset, true);
      offset += 4;
      offset += 4;
      offset += 12;

      robotX = view.getFloat64(offset, true);
      offset += 8;
      robotY = view.getFloat64(offset, true);
      offset += 8;
      robotZ = view.getFloat64(offset, true);
      offset += 8;

      offset += 32;

      roll = view.getFloat64(offset, true);
      offset += 8;
      pitch = view.getFloat64(offset, true);
      offset += 8;
      yaw = view.getFloat64(offset, true);
      offset += 8;
    }

    const session = Array.from(this.sessions.values()).find(
      (s) => s.robotId === channel.robotId && s.status === 'active'
    );

    if (session) {
      this.storage.addTrajectoryPoint(
        session.id,
        robotX,
        robotY,
        robotZ,
        roll,
        pitch,
        yaw,
        pointCount
      );
    }

    this.broadcastToClients(channel.robotId, data, 'binary');
  }

  handleEmergencyStop(robotId, clientId) {
    console.log(`[WebRTC] Emergency stop from client ${clientId} for robot ${robotId}`);
    this.sendToRobot(robotId, {
      type: 'emergency_stop',
    });
  }

  handleReleaseStop(robotId, clientId) {
    console.log(`[WebRTC] Emergency stop release from client ${clientId} for robot ${robotId}`);
    this.sendToRobot(robotId, {
      type: 'emergency_stop_release',
    });
  }

  handleTextMessage(channel, message) {
    try {
      const data = JSON.parse(message);
      const { type, payload } = data;

      if (type === 'twist_command') {
        const session = Array.from(this.sessions.values()).find(
          (s) => s.clientId === channel.clientId && s.status === 'active'
        );

        if (session) {
          this.storage.addControlCommand(
            session.id,
            payload.linear_x,
            payload.linear_y,
            payload.linear_z,
            payload.angular_x,
            payload.angular_y,
            payload.angular_z
          );
        }

        this.sendToRobot(channel.robotId, {
          type: 'twist_command',
          ...payload,
        });
      } else if (type === 'emergency_stop') {
        this.handleEmergencyStop(channel.robotId, channel.clientId);
      } else if (type === 'emergency_stop_release') {
        this.handleReleaseStop(channel.robotId, channel.clientId);
      }
    } catch (err) {
      console.error('[WebRTC] Error parsing text message:', err);
    }
  }

  broadcastToClients(robotId, data, type) {
    for (const [, channel] of this.dataChannels) {
      if (channel.type === 'consumer' && channel.robotId === robotId) {
        try {
          if (!this.shouldSendFrame(channel.clientId)) {
            continue;
          }

          if (type === 'binary') {
            channel.dataConsumer.send(data);
          } else {
            channel.dataConsumer.send(JSON.stringify(data));
          }
        } catch (err) {
          console.error('[WebRTC] Error broadcasting to client:', err);

          const quality = this.networkQuality.get(channel.clientId);
          if (quality) {
            quality.consecutiveErrors = (quality.consecutiveErrors || 0) + 1;
            if (quality.consecutiveErrors > 5) {
              console.warn(`[WebRTC] Too many errors for client ${channel.clientId}, reducing quality`);
              quality.score = Math.max(0.1, quality.score - 0.1);
              quality.consecutiveErrors = 0;
            }
          }
        }
      }
    }
  }

  sendToRobot(robotId, data) {
    for (const [, channel] of this.dataChannels) {
      if (channel.type === 'producer' && channel.robotId === robotId) {
        try {
          channel.dataProducer.send(JSON.stringify(data));
        } catch (err) {
          console.error('[WebRTC] Error sending to robot:', err);
        }
      }
    }
  }

  registerRobot(robotId, connection, capabilities) {
    this.robotConnections.set(robotId, { connection, capabilities });
    this.storage.registerRobot(robotId, robotId, capabilities);
    this.createRouter(robotId);
    console.log(`[WebRTC] Robot registered: ${robotId}`);
  }

  unregisterRobot(robotId) {
    this.robotConnections.delete(robotId);
    this.storage.updateRobotStatus(robotId, 'offline');

    const router = this.routers.get(robotId);
    if (router) {
      router.close();
    }

    for (const [id, transport] of this.transports) {
      if (transport.robotId === robotId) {
        transport.transport.close();
      }
    }

    console.log(`[WebRTC] Robot unregistered: ${robotId}`);
  }

  registerClient(clientId, connection) {
    this.clientConnections.set(clientId, { connection });
    console.log(`[WebRTC] Client registered: ${clientId}`);
  }

  unregisterClient(clientId) {
    this.clientConnections.delete(clientId);
    this.networkQuality.delete(clientId);
    this.bitrateControllers.delete(clientId);

    for (const [id, session] of this.sessions) {
      if (session.clientId === clientId && session.status === 'active') {
        this.endSession(id);
      }
    }

    for (const [id, transport] of this.transports) {
      if (transport.clientId === clientId) {
        transport.transport.close();
      }
    }

    console.log(`[WebRTC] Client unregistered: ${clientId}`);
  }

  async startSession(robotId, clientId) {
    const sessionId = uuidv4();

    this.sessions.set(sessionId, {
      id: sessionId,
      robotId,
      clientId,
      status: 'active',
      startTime: Date.now(),
    });

    this.storage.createSession(sessionId, robotId, clientId);

    const robotConn = this.robotConnections.get(robotId);
    if (robotConn) {
      robotConn.connection.send(JSON.stringify({
        type: 'start_stream',
        sessionId,
        clientId,
      }));
    }

    console.log(`[WebRTC] Session started: ${sessionId} (robot: ${robotId}, client: ${clientId})`);
    return sessionId;
  }

  endSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.status = 'ended';
    session.endTime = Date.now();
    this.storage.endSession(sessionId);

    const robotConn = this.robotConnections.get(session.robotId);
    if (robotConn) {
      robotConn.connection.send(JSON.stringify({
        type: 'stop_stream',
        sessionId,
      }));
    }

    console.log(`[WebRTC] Session ended: ${sessionId}`);
  }

  getProducersForRobot(robotId) {
    const result = [];
    for (const [id, data] of this.producers) {
      if (data.robotId === robotId) {
        result.push({ id, kind: data.kind });
      }
    }
    return result;
  }

  getDataProducersForRobot(robotId) {
    const result = [];
    for (const [id, data] of this.dataChannels) {
      if (data.type === 'producer' && data.robotId === robotId) {
        result.push({ id });
      }
    }
    return result;
  }

  getRobotIds() {
    return Array.from(this.robotConnections.keys());
  }

  getRobotInfo(robotId) {
    const robotConn = this.robotConnections.get(robotId);
    const robotDb = this.storage.getRobot(robotId);

    return {
      id: robotId,
      status: robotConn ? 'online' : 'offline',
      capabilities: robotConn?.capabilities || robotDb?.capabilities || {},
      producers: this.getProducersForRobot(robotId),
      dataProducers: this.getDataProducersForRobot(robotId),
    };
  }

  async close() {
    for (const [id, session] of this.sessions) {
      if (session.status === 'active') {
        this.endSession(id);
      }
    }

    for (const [id, router] of this.routers) {
      router.close();
    }

    if (this.mediasoupWorker) {
      await this.mediasoupWorker.close();
    }

    this.storage.close();
  }
}
