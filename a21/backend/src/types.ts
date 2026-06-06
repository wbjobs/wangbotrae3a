export interface ProtocolHandshake {
  magic: number;
  version: number;
  capabilities: number;
  reserved: number[];
}

export interface Study {
  uid: string;
  id?: string;
  date?: string;
  description?: string;
  patientName?: string;
  patientId?: string;
  seriesCount: number;
}

export interface Series {
  uid: string;
  number?: number;
  description?: string;
  modality?: string;
  instanceCount: number;
}

export interface Instance {
  uid: string;
  number?: number;
  rows?: number;
  columns?: number;
  bitsStored?: number;
}

export const PROTOCOL_MAGIC = 0x4449434d;
export const PROTOCOL_VERSION = 1;
export const CAP_WADO_RS = 1 << 0;
export const CAP_QIDO_RS = 1 << 1;
export const CAP_STOW_RS = 1 << 2;

export function createHandshake(): ProtocolHandshake {
  return {
    magic: PROTOCOL_MAGIC,
    version: PROTOCOL_VERSION,
    capabilities: CAP_WADO_RS | CAP_QIDO_RS,
    reserved: [0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function serializeHandshake(hs: ProtocolHandshake): Buffer {
  const buf = Buffer.alloc(20);
  buf.writeUInt32BE(hs.magic, 0);
  buf.writeUInt16BE(hs.version, 4);
  buf.writeUInt16BE(hs.capabilities, 6);
  for (let i = 0; i < 8; i++) {
    buf.writeUInt8(hs.reserved[i] || 0, 8 + i);
  }
  return buf;
}

export function deserializeHandshake(buf: Buffer): ProtocolHandshake | null {
  if (buf.length < 20) return null;
  const magic = buf.readUInt32BE(0);
  if (magic !== PROTOCOL_MAGIC) return null;
  return {
    magic,
    version: buf.readUInt16BE(4),
    capabilities: buf.readUInt16BE(6),
    reserved: Array.from(buf.slice(8, 16)),
  };
}
