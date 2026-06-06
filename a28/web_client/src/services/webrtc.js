import { Device } from 'mediasoup-client';
import { signalingService } from './signaling';

export class WebRTCClient {
  constructor() {
    this.device = null;
    this.rtpCapabilities = null;
    this.sendTransport = null;
    this.recvTransport = null;
    this.consumers = new Map();
    this.dataProducers = new Map();
    this.dataConsumers = new Map();
    this.iceServers = [];
    this.robotId = null;
    this.sessionId = null;
    this.eventListeners = new Map();
    this.statsInterval = null;
    this.statsUpdateInterval = 1000;
  }

  async initialize() {
    if (this.device) {
      return;
    }

    console.log('[WebRTC] Initializing...');

    try {
      this.device = new Device();
    } catch (err) {
      console.error('[WebRTC] mediasoup-client not supported:', err);
      throw new Error('WebRTC not supported in this browser');
    }

    const response = await fetch('/api/ice-servers');
    const data = await response.json();
    this.iceServers = data.ice_servers || [];

    console.log('[WebRTC] ICE servers:', this.iceServers);
  }

  async loadRouterCapabilities(robotId) {
    if (!this.device) {
      await this.initialize();
    }

    this.robotId = robotId;

    const { rtp_capabilities } = await signalingService.send('get_rtp_capabilities', {
      robot_id: robotId,
    });

    this.rtpCapabilities = rtp_capabilities;

    if (!this.device.loaded) {
      await this.device.load({ routerRtpCapabilities: rtp_capabilities });
    }

    console.log('[WebRTC] Router capabilities loaded');
  }

  async createRecvTransport() {
    const transportData = await signalingService.send('create_transport', {
      robot_id: this.robotId,
      direction: 'recv',
    });

    this.recvTransport = this.device.createRecvTransport({
      ...transportData,
      iceServers: this.iceServers,
    });

    this.recvTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
      try {
        await signalingService.send('connect_transport', {
          transport_id: transportData.id,
          dtls_parameters: dtlsParameters,
        });
        callback();
      } catch (err) {
        errback(err);
      }
    });

    this.recvTransport.on('connectionstatechange', (state) => {
      console.log(`[WebRTC] Recv transport state: ${state}`);
      this.emit('connection_state_change', { direction: 'recv', state });

      if (state === 'connected') {
        this.emit('connected');
      } else if (state === 'failed' || state === 'disconnected') {
        this.emit('disconnected');
      }
    });

    console.log('[WebRTC] Receive transport created');
    return transportData.id;
  }

  async consume(producerId) {
    if (!this.recvTransport) {
      throw new Error('Receive transport not created');
    }

    const consumerData = await signalingService.send('consume', {
      transport_id: this.recvTransport.id,
      producer_id: producerId,
      rtp_capabilities: this.device.rtpCapabilities,
    });

    const consumer = await this.recvTransport.consume({
      ...consumerData,
    });

    this.consumers.set(consumer.id, { consumer, producerId });

    consumer.on('trackended', () => {
      console.log(`[WebRTC] Consumer track ended: ${consumer.id}`);
      this.consumers.delete(consumer.id);
      this.emit('consumer_ended', { consumerId: consumer.id, producerId });
    });

    consumer.on('transportclose', () => {
      console.log(`[WebRTC] Transport closed for consumer: ${consumer.id}`);
      this.consumers.delete(consumer.id);
    });

    await signalingService.send('resume_consumer', { consumer_id: consumer.id });

    console.log(`[WebRTC] Consumer created: ${consumer.id} (${consumer.kind})`);
    return consumer;
  }

  async consumeData(dataProducerId) {
    if (!this.recvTransport) {
      throw new Error('Receive transport not created');
    }

    const dataConsumerData = await signalingService.send('consume_data', {
      transport_id: this.recvTransport.id,
      data_producer_id: dataProducerId,
    });

    const dataConsumer = await this.recvTransport.consumeData({
      ...dataConsumerData,
    });

    this.dataConsumers.set(dataConsumer.id, { dataConsumer, dataProducerId });

    dataConsumer.on('message', (message) => {
      if (message instanceof ArrayBuffer) {
        this.emit('binary_message', new Uint8Array(message));
      } else if (message instanceof Uint8Array) {
        this.emit('binary_message', message);
      } else {
        try {
          const data = JSON.parse(message.toString());
          this.emit('data_message', data);
        } catch (err) {
          this.emit('text_message', message.toString());
        }
      }
    });

    dataConsumer.on('close', () => {
      console.log(`[WebRTC] Data consumer closed: ${dataConsumer.id}`);
      this.dataConsumers.delete(dataConsumer.id);
    });

    console.log(`[WebRTC] Data consumer created: ${dataConsumer.id}`);
    return dataConsumer;
  }

  async startSession(robotId) {
    await this.loadRouterCapabilities(robotId);
    await this.createRecvTransport();

    const { session_id } = await signalingService.send('start_session', {
      robot_id: robotId,
    });

    this.sessionId = session_id;
    this.startStatsMonitoring();
    console.log(`[WebRTC] Session started: ${session_id}`);
    return session_id;
  }

  startStatsMonitoring() {
    this.stopStatsMonitoring();
    this.statsInterval = setInterval(() => {
      this.collectStats();
    }, this.statsUpdateInterval);
  }

  stopStatsMonitoring() {
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
  }

  async collectStats() {
    if (!this.recvTransport) return;

    try {
      const stats = await this.recvTransport.getStats();
      let rtt = 0;
      let packetLoss = 0;
      let bitrate = 0;
      let jitter = 0;
      let packetsReceived = 0;
      let packetsLost = 0;
      let bytesReceived = 0;
      let lastBytesReceived = this._lastBytesReceived || 0;
      let lastStatsTime = this._lastStatsTime || Date.now();

      for (const report of stats.values()) {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          rtt = report.currentRoundTripTime ? report.currentRoundTripTime * 1000 : 0;
        }
        if (report.type === 'inbound-rtp' && report.mediaType === 'video') {
          packetsLost = report.packetsLost || 0;
          packetsReceived = report.packetsReceived || 0;
          bytesReceived = report.bytesReceived || 0;
          jitter = report.jitter ? report.jitter * 1000 : 0;
        }
      }

      const now = Date.now();
      const timeDiff = (now - lastStatsTime) / 1000;
      if (timeDiff > 0 && bytesReceived >= lastBytesReceived) {
        bitrate = ((bytesReceived - lastBytesReceived) * 8) / timeDiff / 1000;
      }

      if (packetsReceived > 0) {
        packetLoss = (packetsLost / (packetsReceived + packetsLost)) * 100;
      }

      const rttScore = rtt < 50 ? 1.0 : rtt < 100 ? 0.8 : rtt < 200 ? 0.6 : rtt < 300 ? 0.4 : 0.2;
      const lossScore = packetLoss < 1 ? 1.0 : packetLoss < 3 ? 0.8 : packetLoss < 5 ? 0.6 : packetLoss < 10 ? 0.4 : 0.2;
      const jitterScore = jitter < 30 ? 1.0 : jitter < 50 ? 0.8 : jitter < 100 ? 0.6 : jitter < 200 ? 0.4 : 0.2;
      const score = (rttScore * 0.4 + lossScore * 0.4 + jitterScore * 0.2);

      this._lastBytesReceived = bytesReceived;
      this._lastStatsTime = now;

      this.emit('network_quality', {
        score: Math.max(0, Math.min(1, score)),
        rtt: Math.round(rtt),
        packetLoss: Math.round(packetLoss * 10) / 10,
        bitrate: Math.round(bitrate),
        jitter: Math.round(jitter),
      });
    } catch (err) {
      console.debug('[WebRTC] Failed to collect stats:', err);
    }
  }

  async endSession() {
    this.stopStatsMonitoring();
    
    if (this.sessionId) {
      await signalingService.send('end_session', {
        session_id: this.sessionId,
      });
      console.log(`[WebRTC] Session ended: ${this.sessionId}`);
      this.sessionId = null;
    }

    for (const [, { consumer }] of this.consumers) {
      consumer.close();
    }
    this.consumers.clear();

    for (const [, { dataConsumer }] of this.dataConsumers) {
      dataConsumer.close();
    }
    this.dataConsumers.clear();

    if (this.recvTransport) {
      this.recvTransport.close();
      this.recvTransport = null;
    }

    if (this.sendTransport) {
      this.sendTransport.close();
      this.sendTransport = null;
    }
  }

  getTracks() {
    const tracks = [];
    for (const [, { consumer }] of this.consumers) {
      if (consumer.track) {
        tracks.push({
          kind: consumer.kind,
          track: consumer.track,
          producerId: consumer.producerId,
        });
      }
    }
    return tracks;
  }

  getVideoTrack() {
    for (const [, { consumer }] of this.consumers) {
      if (consumer.kind === 'video' && consumer.track) {
        return consumer.track;
      }
    }
    return null;
  }

  getStats() {
    const stats = {
      consumers: this.consumers.size,
      dataConsumers: this.dataConsumers.size,
      recvTransportState: this.recvTransport?.connectionState || 'disconnected',
    };
    return stats;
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
          console.error(`[WebRTC] Error in ${event} listener:`, err);
        }
      }
    }
  }

  close() {
    this.endSession().catch(console.error);
    this.eventListeners.clear();
  }
}

export const webRTCClient = new WebRTCClient();
