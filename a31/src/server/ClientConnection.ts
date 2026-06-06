import { EventEmitter } from 'events';
import { WebSocket } from 'ws';
import { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate, RTCDataChannel } from 'wrtc';
import { CompressedFrame, ClientStats, ServerConfig, FrameHeader, POINT_STRIDE } from './types';

export class ClientConnection extends EventEmitter {
  private clientId: string;
  private ws: WebSocket;
  private config: ServerConfig;
  private peerConnection: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private isReadyFlag: boolean = false;
  private stats: ClientStats;
  private lastFrameTimes: number[] = [];
  private frameSendInterval: number = 1000 / 30;
  private lastSendTime: number = 0;
  private pendingFrame: CompressedFrame | null = null;

  constructor(clientId: string, ws: WebSocket, config: ServerConfig) {
    super();
    this.clientId = clientId;
    this.ws = ws;
    this.config = config;
    this.stats = {
      clientId,
      renderFps: 0,
      receivedFps: 0,
      averageLatency: 0,
      bufferSize: 0,
    };
    this.frameSendInterval = 1000 / config.targetFps;
    this.setupSignaling();
  }

  private setupSignaling(): void {
    this.ws.on('message', async (data) => {
      try {
        const message = JSON.parse(data.toString());
        await this.handleSignalingMessage(message);
      } catch (err) {
        console.error(`Error handling signaling message from ${this.clientId}:`, err);
      }
    });

    this.ws.on('close', () => {
      this.close();
    });

    this.ws.on('error', (err) => {
      console.error(`WebSocket error for ${this.clientId}:`, err);
      this.close();
    });
  }

  private async handleSignalingMessage(message: any): Promise<void> {
    switch (message.type) {
      case 'offer':
        await this.handleOffer(message.offer);
        break;
      case 'answer':
        await this.handleAnswer(message.answer);
        break;
      case 'candidate':
        await this.handleCandidate(message.candidate);
        break;
      case 'stats':
        this.handleStatsUpdate(message.stats);
        break;
      case 'request':
        if (this.pendingFrame && this.isReadyFlag) {
          this.sendFrameImpl(this.pendingFrame);
        }
        break;
    }
  }

  private async handleOffer(offer: RTCSessionDescription): Promise<void> {
    this.peerConnection = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    });

    this.peerConnection.ondatachannel = (event) => {
      this.handleDataChannel(event.channel);
    };

    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        this.ws.send(JSON.stringify({
          type: 'candidate',
          candidate: event.candidate.toJSON(),
        }));
      }
    };

    this.peerConnection.onconnectionstatechange = () => {
      const state = this.peerConnection?.connectionState;
      if (state === 'connected') {
        console.log(`Peer connected: ${this.clientId}`);
      } else if (state === 'disconnected' || state === 'failed' || state === 'closed') {
        this.close();
      }
    };

    this.peerConnection.onicegatheringstatechange = () => {
      if (this.peerConnection?.iceGatheringState === 'complete' && !this.isReadyFlag) {
        if (this.peerConnection.localDescription) {
          this.ws.send(JSON.stringify({
            type: 'answer',
            answer: this.peerConnection.localDescription.toJSON(),
          }));
        }
      }
    };

    this.dataChannel = this.peerConnection.createDataChannel('pointcloud', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.handleDataChannel(this.dataChannel);

    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);

    this.ws.send(JSON.stringify({
      type: 'answer',
      answer: answer.toJSON(),
    }));
  }

  private async handleAnswer(answer: RTCSessionDescription): Promise<void> {
    if (this.peerConnection) {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
    }
  }

  private async handleCandidate(candidate: any): Promise<void> {
    if (this.peerConnection && candidate) {
      await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }

  private handleStatsUpdate(stats: Partial<ClientStats>): void {
    this.stats = { ...this.stats, ...stats, clientId: this.clientId };
    this.emit('stats', this.stats);
  }

  private handleDataChannel(channel: RTCDataChannel): void {
    channel.onopen = () => {
      console.log(`Data channel open for ${this.clientId}`);
      this.isReadyFlag = true;
      this.emit('ready', this);
    };

    channel.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data.toString());
        if (message.type === 'stats') {
          this.handleStatsUpdate(message.stats);
        }
      } catch (err) {
      }
    };

    channel.onclose = () => {
      console.log(`Data channel closed for ${this.clientId}`);
      this.isReadyFlag = false;
    };

    channel.onerror = (err) => {
      console.error(`Data channel error for ${this.clientId}:`, err);
    };
  }

  public sendFrame(compressedFrame: CompressedFrame): boolean {
    if (!this.isReadyFlag || !this.dataChannel) {
      return false;
    }

    const now = Date.now();
    if (now - this.lastSendTime < this.frameSendInterval) {
      this.pendingFrame = compressedFrame;
      return false;
    }

    return this.sendFrameImpl(compressedFrame);
  }

  private sendFrameImpl(compressedFrame: CompressedFrame): boolean {
    try {
      const header: FrameHeader = {
        frameIndex: compressedFrame.frameIndex,
        timestamp: compressedFrame.timestamp,
        pointCount: compressedFrame.pointCount,
        originalSize: compressedFrame.originalSize,
        compressedSize: compressedFrame.compressedSize,
      };

      const headerJson = JSON.stringify(header);
      const headerBuffer = Buffer.alloc(4 + headerJson.length);
      headerBuffer.writeUInt32LE(headerJson.length, 0);
      headerBuffer.write(headerJson, 4);

      const packet = Buffer.concat([headerBuffer, compressedFrame.data]);

      if (this.dataChannel && this.dataChannel.readyState === 'open') {
        this.dataChannel.send(packet);
        this.lastSendTime = Date.now();
        this.lastFrameTimes.push(this.lastSendTime);
        if (this.lastFrameTimes.length > 60) {
          this.lastFrameTimes.shift();
        }
        this.pendingFrame = null;
        return true;
      }
      return false;
    } catch (err) {
      console.error(`Error sending frame to ${this.clientId}:`, err);
      return false;
    }
  }

  public setTargetFps(fps: number): void {
    const clampedFps = Math.max(this.config.minFps, Math.min(this.config.maxFps, fps));
    this.frameSendInterval = 1000 / clampedFps;
  }

  public getSendFps(): number {
    if (this.lastFrameTimes.length < 2) return 0;
    const timespan = this.lastFrameTimes[this.lastFrameTimes.length - 1] - this.lastFrameTimes[0];
    if (timespan === 0) return 0;
    return (this.lastFrameTimes.length - 1) * 1000 / timespan;
  }

  public getStats(): ClientStats {
    return { ...this.stats };
  }

  public isReady(): boolean {
    return this.isReadyFlag && this.dataChannel?.readyState === 'open';
  }

  public getClientId(): string {
    return this.clientId;
  }

  public close(): void {
    this.isReadyFlag = false;
    if (this.dataChannel) {
      try {
        this.dataChannel.close();
      } catch (e) {}
      this.dataChannel = null;
    }
    if (this.peerConnection) {
      try {
        this.peerConnection.close();
      } catch (e) {}
      this.peerConnection = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {}
    }
    this.emit('close', this.clientId);
    this.removeAllListeners();
  }
}
