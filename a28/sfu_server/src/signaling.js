import { WebSocketServer } from 'ws';
import { v4 as uuidv4 } from 'uuid';

export class SignalingServer {
  constructor(server, webrtcManager) {
    this.server = server;
    this.webrtcManager = webrtcManager;
    this.wss = null;
    this.robotSockets = new Map();
    this.clientSockets = new Map();
    this.socketInfo = new Map();
  }

  start() {
    this.wss = new WebSocketServer({
      server: this.server,
      path: '/signaling',
    });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req);
    });

    console.log('[Signaling] WebSocket signaling server started on /signaling');
  }

  handleConnection(ws, req) {
    const socketId = uuidv4();
    const url = new URL(req.url, `http://${req.headers.host}`);
    const robotId = url.searchParams.get('robot_id');
    const clientId = url.searchParams.get('client_id');
    const type = robotId ? 'robot' : (clientId ? 'client' : null);

    if (!type) {
      ws.close(1008, 'Must provide robot_id or client_id');
      return;
    }

    this.socketInfo.set(ws, { socketId, type, robotId, clientId });

    console.log(`[Signaling] New ${type} connection: ${socketId}`);

    if (type === 'robot') {
      this.robotSockets.set(robotId, ws);
    } else {
      this.clientSockets.set(clientId, ws);
      this.webrtcManager.registerClient(clientId, ws);
      
      this.webrtcManager.on(`network_quality:${clientId}`, (quality) => {
        this.broadcastNetworkQuality(clientId, quality);
      });
    }

    ws.on('message', (data) => {
      this.handleMessage(ws, data);
    });

    ws.on('close', (code, reason) => {
      this.handleClose(ws, code, reason);
    });

    ws.on('error', (error) => {
      console.error(`[Signaling] Socket error:`, error);
    });
  }

  handleMessage(ws, data) {
    const info = this.socketInfo.get(ws);
    if (!info) return;

    try {
      const message = JSON.parse(data.toString());
      this.dispatchMessage(ws, info, message);
    } catch (err) {
      console.error('[Signaling] Error parsing message:', err);
      this.sendError(ws, 'invalid_message', 'Invalid JSON format');
    }
  }

  async dispatchMessage(ws, info, message) {
    const { type, payload } = message;

    try {
      switch (type) {
        case 'register':
          await this.handleRegister(ws, info, payload);
          break;

        case 'get_routers':
          await this.handleGetRouters(ws, info);
          break;

        case 'get_rtp_capabilities':
          await this.handleGetRtpCapabilities(ws, info, payload);
          break;

        case 'create_transport':
          await this.handleCreateTransport(ws, info, payload);
          break;

        case 'connect_transport':
          await this.handleConnectTransport(ws, info, payload);
          break;

        case 'produce':
          await this.handleProduce(ws, info, payload);
          break;

        case 'produce_data':
          await this.handleProduceData(ws, info, payload);
          break;

        case 'consume':
          await this.handleConsume(ws, info, payload);
          break;

        case 'consume_data':
          await this.handleConsumeData(ws, info, payload);
          break;

        case 'resume_consumer':
          await this.handleResumeConsumer(ws, info, payload);
          break;

        case 'start_session':
          await this.handleStartSession(ws, info, payload);
          break;

        case 'end_session':
          await this.handleEndSession(ws, info, payload);
          break;

        case 'twist_command':
          await this.handleTwistCommand(ws, info, payload);
          break;

        case 'get_robots':
          await this.handleGetRobots(ws, info);
          break;

        case 'get_robot_info':
          await this.handleGetRobotInfo(ws, info, payload);
          break;

        case 'get_trajectory':
          await this.handleGetTrajectory(ws, info, payload);
          break;

        case 'get_sessions':
          await this.handleGetSessions(ws, info, payload);
          break;

        case 'ice_candidate':
          await this.handleIceCandidate(ws, info, payload);
          break;

        case 'emergency_stop':
          await this.handleEmergencyStop(ws, info, payload);
          break;

        case 'release_stop':
          await this.handleReleaseStop(ws, info, payload);
          break;

        case 'network_quality':
          await this.handleNetworkQuality(ws, info, payload);
          break;

        default:
          console.warn(`[Signaling] Unknown message type: ${type}`);
          this.sendError(ws, 'unknown_type', `Unknown message type: ${type}`);
      }
    } catch (err) {
      console.error(`[Signaling] Error handling ${type}:`, err);
      this.sendError(ws, type, err.message);
    }
  }

  async handleRegister(ws, info, payload) {
    if (info.type === 'robot') {
      const { robot_id, capabilities } = payload;
      this.webrtcManager.registerRobot(robot_id, ws, capabilities);
      this.sendSuccess(ws, 'register', { registered: true, robot_id });
      this.broadcastRobotList();
    } else {
      this.sendSuccess(ws, 'register', { registered: true, client_id: info.clientId });
    }
  }

  async handleGetRouters(ws, info) {
    const robotIds = this.webrtcManager.getRobotIds();
    this.sendSuccess(ws, 'get_routers', { robot_ids: robotIds });
  }

  async handleGetRtpCapabilities(ws, info, payload) {
    const { robot_id } = payload;
    const capabilities = this.webrtcManager.getRtpCapabilities(robot_id);
    this.sendSuccess(ws, 'get_rtp_capabilities', { rtp_capabilities: capabilities });
  }

  async handleCreateTransport(ws, info, payload) {
    const { robot_id, direction, client_id } = payload;
    const transport = await this.webrtcManager.createWebRtcTransport(
      robot_id,
      direction,
      client_id || info.clientId
    );
    this.sendSuccess(ws, 'create_transport', transport);
  }

  async handleConnectTransport(ws, info, payload) {
    const { transport_id, dtls_parameters } = payload;
    await this.webrtcManager.connectTransport(transport_id, dtls_parameters);
    this.sendSuccess(ws, 'connect_transport', { connected: true });
  }

  async handleProduce(ws, info, payload) {
    const { transport_id, kind, rtp_parameters, app_data } = payload;
    const producerId = await this.webrtcManager.createProducer(
      transport_id,
      kind,
      rtp_parameters,
      app_data
    );
    this.sendSuccess(ws, 'produce', { producer_id: producerId });

    if (info?.robotId) {
      this.broadcastRobotInfo(info.robotId);
    }
  }

  async handleProduceData(ws, info, payload) {
    const { transport_id, label } = payload;
    const dataProducerId = await this.webrtcManager.createDataProducer(
      transport_id,
      label
    );
    this.sendSuccess(ws, 'produce_data', { data_producer_id: dataProducerId });

    if (info?.robotId) {
      this.broadcastRobotInfo(info.robotId);
    }
  }

  async handleConsume(ws, info, payload) {
    const { transport_id, producer_id, rtp_capabilities } = payload;
    const consumer = await this.webrtcManager.createConsumer(
      transport_id,
      producer_id,
      rtp_capabilities
    );
    this.sendSuccess(ws, 'consume', consumer);
  }

  async handleConsumeData(ws, info, payload) {
    const { transport_id, data_producer_id } = payload;
    const dataConsumer = await this.webrtcManager.createDataConsumer(
      transport_id,
      data_producer_id
    );
    this.sendSuccess(ws, 'consume_data', dataConsumer);
  }

  async handleResumeConsumer(ws, info, payload) {
    const { consumer_id } = payload;
    this.sendSuccess(ws, 'resume_consumer', { resumed: true });
  }

  async handleStartSession(ws, info, payload) {
    const { robot_id } = payload;
    const sessionId = await this.webrtcManager.startSession(robot_id, info.clientId);
    this.sendSuccess(ws, 'start_session', { session_id: sessionId });
  }

  async handleEndSession(ws, info, payload) {
    const { session_id } = payload;
    this.webrtcManager.endSession(session_id);
    this.sendSuccess(ws, 'end_session', { ended: true });
  }

  async handleTwistCommand(ws, info, payload) {
    this.sendSuccess(ws, 'twist_command', { sent: true });
  }

  async handleGetRobots(ws, info) {
    const robots = [];
    const robotIds = this.webrtcManager.getRobotIds();
    for (const robotId of robotIds) {
      robots.push(this.webrtcManager.getRobotInfo(robotId));
    }
    this.sendSuccess(ws, 'get_robots', { robots });
  }

  async handleGetRobotInfo(ws, info, payload) {
    const { robot_id } = payload;
    const robotInfo = this.webrtcManager.getRobotInfo(robot_id);
    this.sendSuccess(ws, 'get_robot_info', robotInfo);
  }

  async handleGetTrajectory(ws, info, payload) {
    const { session_id, start_time, end_time } = payload;
    const trajectory = this.webrtcManager.storage.getTrajectory(
      session_id,
      start_time,
      end_time
    );
    this.sendSuccess(ws, 'get_trajectory', { trajectory });
  }

  async handleGetSessions(ws, info, payload) {
    const { robot_id, limit } = payload;
    const sessions = this.webrtcManager.storage.getSessions(robot_id, limit || 100);
    this.sendSuccess(ws, 'get_sessions', { sessions });
  }

  async handleIceCandidate(ws, info, payload) {
    this.sendSuccess(ws, 'ice_candidate', { received: true });
  }

  async handleEmergencyStop(ws, info, payload) {
    const { robot_id } = payload;
    if (!robot_id) {
      this.sendError(ws, 'emergency_stop', 'robot_id is required');
      return;
    }
    this.webrtcManager.handleEmergencyStop(robot_id, info.clientId);
    this.sendSuccess(ws, 'emergency_stop', { stopped: true });
    this.broadcastEmergencyStop(robot_id, true);
  }

  async handleReleaseStop(ws, info, payload) {
    const { robot_id } = payload;
    if (!robot_id) {
      this.sendError(ws, 'release_stop', 'robot_id is required');
      return;
    }
    this.webrtcManager.handleReleaseStop(robot_id, info.clientId);
    this.sendSuccess(ws, 'release_stop', { released: true });
    this.broadcastEmergencyStop(robot_id, false);
  }

  async handleNetworkQuality(ws, info, payload) {
    this.sendSuccess(ws, 'network_quality', { received: true });
  }

  broadcastEmergencyStop(robotId, isStopped) {
    const message = JSON.stringify({
      type: 'emergency_stop_update',
      payload: { robot_id: robotId, is_stopped: isStopped },
    });

    for (const [, ws] of this.clientSockets) {
      if (ws.readyState === ws.OPEN) {
        ws.send(message);
      }
    }

    const robotSocket = this.robotSockets.get(robotId);
    if (robotSocket && robotSocket.readyState === robotSocket.OPEN) {
      robotSocket.send(message);
    }
  }

  broadcastNetworkQuality(clientId, quality) {
    const clientSocket = this.clientSockets.get(clientId);
    if (!clientSocket) return;

    const message = JSON.stringify({
      type: 'network_quality_update',
      payload: quality,
    });

    if (clientSocket.readyState === clientSocket.OPEN) {
      clientSocket.send(message);
    }
  }

  handleClose(ws, code, reason) {
    const info = this.socketInfo.get(ws);
    if (!info) return;

    console.log(`[Signaling] ${info.type} disconnected: ${info.socketId}, code: ${code}`);

    if (info.type === 'robot' && info.robotId) {
      this.robotSockets.delete(info.robotId);
      this.webrtcManager.unregisterRobot(info.robotId);
      this.broadcastRobotList();
    } else if (info.type === 'client' && info.clientId) {
      this.clientSockets.delete(info.clientId);
      this.webrtcManager.unregisterClient(info.clientId);
    }

    this.socketInfo.delete(ws);
  }

  sendSuccess(ws, type, payload) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({
        type,
        success: true,
        payload,
      }));
    }
  }

  sendError(ws, type, message) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({
        type,
        success: false,
        error: message,
      }));
    }
  }

  broadcastRobotList() {
    const robots = [];
    const robotIds = this.webrtcManager.getRobotIds();
    for (const robotId of robotIds) {
      robots.push(this.webrtcManager.getRobotInfo(robotId));
    }

    const message = JSON.stringify({
      type: 'robot_list_update',
      payload: { robots },
    });

    for (const [, ws] of this.clientSockets) {
      if (ws.readyState === ws.OPEN) {
        ws.send(message);
      }
    }
  }

  broadcastRobotInfo(robotId) {
    const robotInfo = this.webrtcManager.getRobotInfo(robotId);
    const message = JSON.stringify({
      type: 'robot_info_update',
      payload: robotInfo,
    });

    for (const [, ws] of this.clientSockets) {
      if (ws.readyState === ws.OPEN) {
        ws.send(message);
      }
    }
  }

  stop() {
    if (this.wss) {
      this.wss.close();
    }
  }
}
