export interface ProtocolHandshake {
  magic: number;
  version: number;
  capabilities: number;
  reserved: Uint8Array;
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

export interface DicomImageData {
  tags: Record<string, { vr: string; value: string }>;
  width: number;
  height: number;
  bitsAllocated: number;
  bitsStored: number;
  pixelData: Uint16Array;
}

export const PROTOCOL_MAGIC = 0x4449434d;
export const PROTOCOL_VERSION = 1;
export const CAP_WADO_RS = 1 << 0;
export const CAP_QIDO_RS = 1 << 1;
export const CAP_STOW_RS = 1 << 2;
