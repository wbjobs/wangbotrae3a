import { EventEmitter } from 'events';
import { CompressedFrame, FrameHeader, ClientConfig, DEFAULT_CLIENT_CONFIG } from './types';

export class WebRTCClient extends EventEmitter {
  private config: ClientConfig;
  private ws: WebSocket | null = null;
  private peerConnection: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private isConnectedFlag: boolean = false;
  private reconnectAttempts: number = 0;
  private reconnectTimer: number | null = null;
  private iceCandidates: RTCIceCandidate[] = [];
  private receivedFrameCount: number = 0;
  private lastFrameTimes: number[] = [];
  private frameBuffer: CompressedFrame[] = [];
  private stats: { receivedFps: number; averageLatency: number } = { receivedFps: 0, averageLatency: 0 };
  private isNegotiating: boolean = false;

  constructor(config: Partial<ClientConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CLIENT_CONFIG, ...config };
  }

  public async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.config.signalingUrl);
        
        this.ws.onopen = () => {
          console.log('Signaling WebSocket connected');
          this.createOffer();
        };

        this.ws.onmessage = async (event) => {
          try {
            const message = JSON.parse(event.data);
            await this.handleSignalingMessage(message);
            if (message.type === 'answer' && this.isConnectedFlag) {
              resolve();
            }
          } catch (err) {
            console.error('Error parsing signaling message:', err);
          }
        };

        this.ws.onerror = (error) => {
          console.error('Signaling WebSocket error:', error);
          this.emit('error', error);
          reject(error);
        };

        this.ws.onclose = () => {
          console.log('Signaling WebSocket closed');
          this.handleDisconnect();
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  private async createOffer(): Promise<void> {
    if (this.isNegotiating) return;
    this.isNegotiating = true;

    try {
      this.peerConnection = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      });

      this.peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          this.sendSignalingMessage({
            type: 'candidate',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      this.peerConnection.onconnectionstatechange = () => {
        const state = this.peerConnection?.connectionState;
        console.log('Connection state:', state);
        
        if (state === 'connected') {
          this.isConnectedFlag = true;
          this.reconnectAttempts = 0;
          this.isNegotiating = false;
          this.emit('connected');
        } else if (state === 'disconnected' || state === 'failed') {
          this.handleDisconnect();
        } else if (state === 'closed') {
          this.isConnectedFlag = false;
          this.isNegotiating = false;
        }
      };

      this.peerConnection.ondatachannel = (event) => {
        this.handleDataChannel(event.channel);
      };

      this.dataChannel = this.peerConnection.createDataChannel('pointcloud', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.handleDataChannel(this.dataChannel);

      const offer = await this.peerConnection.createOffer();
      await this.peerConnection.setLocalDescription(offer);

      this.sendSignalingMessage({
        type: 'offer',
        offer: offer.toJSON(),
      });
    } catch (err) {
      console.error('Error creating offer:', err);
      this.isNegotiating = false;
      this.emit('error', err);
    }
  }

  private async handleSignalingMessage(message: any): Promise<void> {
    switch (message.type) {
      case 'answer':
        await this.handleAnswer(message.answer);
        break;
      case 'candidate':
        await this.handleCandidate(message.candidate);
        break;
      case 'error':
        console.error('Server error:', message.message);
        this.emit('error', new Error(message.message));
        break;
    }
  }

  private async handleAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (this.peerConnection) {
      await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      
      for (const candidate of this.iceCandidates) {
        await this.peerConnection.addIceCandidate(candidate);
      }
      this.iceCandidates = [];
    }
  }

  private async handleCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!candidate) return;
    
    const iceCandidate = new RTCIceCandidate(candidate);
    if (this.peerConnection?.remoteDescription) {
      await this.peerConnection.addIceCandidate(iceCandidate);
    } else {
      this.iceCandidates.push(iceCandidate);
    }
  }

  private handleDataChannel(channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer';

    channel.onopen = () => {
      console.log('Data channel opened');
      this.isConnectedFlag = true;
      this.emit('dataChannelOpen');
    };

    channel.onmessage = (event) => {
      this.handleDataChannelMessage(event.data);
    };

    channel.onclose = () => {
      console.log('Data channel closed');
      this.isConnectedFlag = false;
      this.emit('dataChannelClose');
    };

    channel.onerror = (error) => {
      console.error('Data channel error:', error);
      this.emit('error', error);
    };
  }

  private handleDataChannelMessage(data: ArrayBuffer): void {
    try {
      const buffer = new Uint8Array(data);
      
      const headerLength = new DataView(buffer.buffer, buffer.byteOffset, 4).getUint32(0, true);
      const headerJson = new TextDecoder().decode(buffer.subarray(4, 4 + headerLength));
      const header: FrameHeader = JSON.parse(headerJson);
      
      const compressedData = buffer.subarray(4 + headerLength);
      
      const compressedFrame: CompressedFrame = {
        ...header,
        data: compressedData,
      };
      
      this.receivedFrameCount++;
      const now = performance.now();
      this.lastFrameTimes.push(now);
      while (this.lastFrameTimes.length > 60) {
        this.lastFrameTimes.shift();
      }
      
      if (this.lastFrameTimes.length >= 2) {
        const timespan = this.lastFrameTimes[this.lastFrameTimes.length - 1] - this.lastFrameTimes[0];
        this.stats.receivedFps = (this.lastFrameTimes.length - 1) * 1000 / timespan;
      }
      
      const latency = now - header.timestamp;
      this.stats.averageLatency = this.stats.averageLatency > 0 
        ? this.stats.averageLatency * 0.9 + latency * 0.1
        : latency;
      
      if (this.frameBuffer.length < this.config.maxBufferSize) {
        this.frameBuffer.push(compressedFrame);
      }
      
      this.emit('frame', compressedFrame);
    } catch (err) {
      console.error('Error parsing frame:', err);
    }
  }

  public getNextFrame(): CompressedFrame | null {
    return this.frameBuffer.shift() || null;
  }

  public getFrameBufferSize(): number {
    return this.frameBuffer.length;
  }

  public getReceivedFps(): number {
    return this.stats.receivedFps;
  }

  public getAverageLatency(): number {
    return this.stats.averageLatency;
  }

  public isConnected(): boolean {
    return this.isConnectedFlag && this.dataChannel?.readyState === 'open';
  }

  public sendStats(stats: any): void {
    const message = JSON.stringify({
      type: 'stats',
      stats,
    });
    
    if (this.dataChannel?.readyState === 'open') {
      try {
        this.dataChannel.send(message);
      } catch (err) {
        console.error('Error sending stats:', err);
      }
    }
    
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(message);
      } catch (err) {
      }
    }
  }

  private sendSignalingMessage(message: any): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private handleDisconnect(): void {
    this.isConnectedFlag = false;
    this.frameBuffer = [];
    
    if (this.config.autoReconnect && this.reconnectAttempts < this.config.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.log(`Attempting reconnection (${this.reconnectAttempts}/${this.config.maxReconnectAttempts})...`);
      
      this.reconnectTimer = window.setTimeout(() => {
        this.connect().catch((err) => {
          console.error('Reconnection failed:', err);
        });
      }, this.config.reconnectInterval);
    } else {
      this.emit('disconnected');
    }
  }

  public close(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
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
      this.ws = null;
    }
    
    this.isConnectedFlag = false;
    this.frameBuffer = [];
    this.removeAllListeners();
  }