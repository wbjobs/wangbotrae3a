import { ProtocolHandshake, PROTOCOL_MAGIC, PROTOCOL_VERSION, CAP_WADO_RS, CAP_QIDO_RS } from './types';

export function createClientHandshake(): ProtocolHandshake {
  return {
    magic: PROTOCOL_MAGIC,
    version: PROTOCOL_VERSION,
    capabilities: CAP_WADO_RS | CAP_QIDO_RS,
    reserved: new Uint8Array(8),
  };
}

export function serializeHandshake(hs: ProtocolHandshake): ArrayBuffer {
  const buffer = new ArrayBuffer(20);
  const view = new DataView(buffer);
  view.setUint32(0, hs.magic, false);
  view.setUint16(4, hs.version, false);
  view.setUint16(6, hs.capabilities, false);
  for (let i = 0; i < 8; i++) {
    view.setUint8(8 + i, hs.reserved[i] || 0);
  }
  return buffer;
}

export function deserializeHandshake(buffer: ArrayBuffer): ProtocolHandshake | null {
  if (buffer.byteLength < 20) return null;
  const view = new DataView(buffer);
  const magic = view.getUint32(0, false);
  if (magic !== PROTOCOL_MAGIC) return null;
  return {
    magic,
    version: view.getUint16(4, false),
    capabilities: view.getUint16(6, false),
    reserved: new Uint8Array(buffer.slice(8, 16)),
  };
}

export async function performHandshake(baseUrl: string): Promise<ProtocolHandshake | null> {
  try {
    const clientHandshake = createClientHandshake();
    const serialized = serializeHandshake(clientHandshake);

    const response = await fetch(`${baseUrl}/api/handshake`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: serialized,
    });

    if (!response.ok) {
      throw new Error(`Handshake failed: ${response.status}`);
    }

    const responseBuffer = await response.arrayBuffer();
    const serverHandshake = deserializeHandshake(responseBuffer);

    if (serverHandshake) {
      console.log('Protocol handshake successful');
      console.log('Server version:', serverHandshake.version);
      console.log('Server capabilities:', serverHandshake.capabilities);
    }

    return serverHandshake;
  } catch (error) {
    console.error('Handshake error:', error);
    return null;
  }
}

export class PacsApiClient {
  private baseUrl: string;
  private handshakeCompleted: boolean = false;
  private serverHandshake: ProtocolHandshake | null = null;

  constructor(baseUrl: string = '') {
    this.baseUrl = baseUrl;
  }

  async connect(): Promise<boolean> {
    this.serverHandshake = await performHandshake(this.baseUrl);
    this.handshakeCompleted = !!this.serverHandshake;
    return this.handshakeCompleted;
  }

  private async fetchWithHeaders<T>(url: string): Promise<T> {
    if (!this.handshakeCompleted) {
      throw new Error('Protocol handshake not completed');
    }

    const response = await fetch(`${this.baseUrl}${url}`, {
      headers: {
        'X-Protocol-Magic': PROTOCOL_MAGIC.toString(16),
        'X-Protocol-Version': PROTOCOL_VERSION.toString(),
      },
    });

    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`);
    }

    return response.json();
  }

  async getStudies(): Promise<Study[]> {
    const data = await this.fetchWithHeaders<any[]>('/api/studies');
    return data.map((item: any) => ({
      uid: item['0020000D']?.Value?.[0] || '',
      id: item['00080050']?.Value?.[0],
      date: item['00080020']?.Value?.[0],
      description: item['00081030']?.Value?.[0],
      patientName: item['00100010']?.Value?.[0]?.Alphabetic,
      patientId: item['00100020']?.Value?.[0],
      seriesCount: parseInt(item['00201206']?.Value?.[0] || '0', 10),
    }));
  }

  async getSeries(studyUid: string): Promise<Series[]> {
    const data = await this.fetchWithHeaders<any[]>(`/api/studies/${studyUid}/series`);
    return data.map((item: any) => ({
      uid: item['0020000E']?.Value?.[0] || '',
      number: parseInt(item['00200011']?.Value?.[0] || '0', 10),
      description: item['0008103E']?.Value?.[0],
      modality: item['00080060']?.Value?.[0],
      instanceCount: parseInt(item['00201209']?.Value?.[0] || '0', 10),
    }));
  }

  async getInstances(studyUid: string, seriesUid: string): Promise<Instance[]> {
    const data = await this.fetchWithHeaders<any[]>(
      `/api/studies/${studyUid}/series/${seriesUid}/instances`
    );
    return data.map((item: any) => ({
      uid: item['00080018']?.Value?.[0] || '',
      number: parseInt(item['00200013']?.Value?.[0] || '0', 10),
      rows: item['00280010']?.Value?.[0],
      columns: item['00280011']?.Value?.[0],
      bitsStored: item['00280101']?.Value?.[0],
    }));
  }

  async getPixelData(
    studyUid: string,
    seriesUid: string,
    instanceUid: string,
    abortSignal?: AbortSignal
  ): Promise<ArrayBuffer> {
    if (!this.handshakeCompleted) {
      throw new Error('Protocol handshake not completed');
    }

    const response = await fetch(
      `${this.baseUrl}/api/studies/${studyUid}/series/${seriesUid}/instances/${instanceUid}/bulkdata/7FE00010`,
      {
        headers: {
          'X-Protocol-Magic': PROTOCOL_MAGIC.toString(16),
          'X-Protocol-Version': PROTOCOL_VERSION.toString(),
          'Accept': 'application/octet-stream',
        },
        signal: abortSignal,
      }
    );

    if (!response.ok) {
      if (response.status === 416) {
        throw new Error('Range request not satisfiable');
      }
      throw new Error(`Request failed: ${response.status} ${response.statusText}`);
    }

    const fullBuffer = await response.arrayBuffer();

    if (fullBuffer.byteLength < 4) {
      throw new Error(`Invalid response: too short (${fullBuffer.byteLength} bytes)`);
    }

    const view = new DataView(fullBuffer);
    const handshakeLength = view.getUint32(0, false);

    if (handshakeLength < 20 || handshakeLength > 1024) {
      throw new Error(`Invalid handshake length: ${handshakeLength}`);
    }

    const pixelDataOffset = 4 + handshakeLength;

    if (pixelDataOffset >= fullBuffer.byteLength) {
      throw new Error(`Invalid pixel data offset: ${pixelDataOffset} >= ${fullBuffer.byteLength}`);
    }

    const handshakeBuffer = fullBuffer.slice(4, pixelDataOffset);
    const handshake = deserializeHandshake(handshakeBuffer);

    if (!handshake) {
      throw new Error('Invalid protocol handshake in response');
    }

    const pixelData = fullBuffer.slice(pixelDataOffset);

    const bulkDataLengthHeader = response.headers.get('X-BulkData-Length');
    if (bulkDataLengthHeader) {
      const expectedLength = parseInt(bulkDataLengthHeader, 10);
      if (pixelData.byteLength !== expectedLength) {
        console.warn(`Pixel data length mismatch: expected ${expectedLength}, got ${pixelData.byteLength}`);
      }
    }

    if (pixelData.byteLength % 2 !== 0) {
      console.warn('Pixel data length is not even, may have alignment issues');
    }

    return pixelData;
  }

  async getPixelDataStreaming(
    studyUid: string,
    seriesUid: string,
    instanceUid: string,
    onProgress?: (loaded: number, total: number) => void,
    abortSignal?: AbortSignal
  ): Promise<ArrayBuffer> {
    if (!this.handshakeCompleted) {
      throw new Error('Protocol handshake not completed');
    }

    const response = await fetch(
      `${this.baseUrl}/api/studies/${studyUid}/series/${seriesUid}/instances/${instanceUid}/bulkdata/7FE00010`,
      {
        headers: {
          'X-Protocol-Magic': PROTOCOL_MAGIC.toString(16),
          'X-Protocol-Version': PROTOCOL_VERSION.toString(),
          'Accept': 'application/octet-stream',
        },
        signal: abortSignal,
      }
    );

    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`);
    }

    const contentLength = response.headers.get('Content-Length');
    const total = contentLength ? parseInt(contentLength, 10) : 0;
    const reader = response.body?.getReader();

    if (!reader) {
      return this.getPixelData(studyUid, seriesUid, instanceUid, abortSignal);
    }

    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (abortSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      chunks.push(value);
      received += value.length;
      if (onProgress && total > 0) {
        onProgress(received, total);
      }
    }

    const fullLength = chunks.reduce((sum, c) => sum + c.length, 0);
    const fullBuffer = new Uint8Array(fullLength);
    let offset = 0;
    for (const chunk of chunks) {
      fullBuffer.set(chunk, offset);
      offset += chunk.length;
    }

    if (fullLength < 4) {
      throw new Error(`Invalid response: too short (${fullLength} bytes)`);
    }

    const view = new DataView(fullBuffer.buffer, fullBuffer.byteOffset, fullBuffer.byteLength);
    const handshakeLength = view.getUint32(0, false);
    const pixelDataOffset = 4 + handshakeLength;

    if (pixelDataOffset >= fullLength) {
      throw new Error(`Invalid pixel data offset: ${pixelDataOffset} >= ${fullLength}`);
    }

    const pixelData = fullBuffer.buffer.slice(
      fullBuffer.byteOffset + pixelDataOffset,
      fullBuffer.byteOffset + fullLength
    );

    return pixelData;
  }

  isConnected(): boolean {
    return this.handshakeCompleted;
  }

  getServerCapabilities(): number {
    return this.serverHandshake?.capabilities || 0;
  }
}

interface Study {
  uid: string;
  id?: string;
  date?: string;
  description?: string;
  patientName?: string;
  patientId?: string;
  seriesCount: number;
}

interface Series {
  uid: string;
  number?: number;
  description?: string;
  modality?: string;
  instanceCount: number;
}

interface Instance {
  uid: string;
  number?: number;
  rows?: number;
  columns?: number;
  bitsStored?: number;
}
