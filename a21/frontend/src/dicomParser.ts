export interface DicomTag {
  group: number;
  element: number;
  vr: string;
  value: string;
}

export interface DicomImageData {
  tags: Record<string, DicomTag>;
  width: number;
  height: number;
  bitsAllocated: number;
  bitsStored: number;
  pixelData: Uint16Array;
}

export class DicomParser {
  private data: DataView;
  private littleEndian: boolean = true;
  private offset: number = 0;

  constructor(buffer: ArrayBuffer) {
    this.data = new DataView(buffer);
  }

  private readUint16(offset: number): number {
    return this.data.getUint16(offset, this.littleEndian);
  }

  private readUint32(offset: number): number {
    return this.data.getUint32(offset, this.littleEndian);
  }

  private readString(offset: number, length: number): string {
    let result = '';
    for (let i = 0; i < length; i++) {
      const charCode = this.data.getUint8(offset + i);
      if (charCode === 0) break;
      result += String.fromCharCode(charCode);
    }
    return result.trim();
  }

  parse(): DicomImageData {
    const tags: Record<string, DicomTag> = {};
    let width = 512;
    let height = 512;
    let bitsAllocated = 16;
    let bitsStored = 12;
    let pixelData = new Uint16Array(0);

    if (this.data.byteLength > 132) {
      const preamble = this.readString(128, 4);
      if (preamble === 'DICM') {
        this.offset = 132;
        this.detectTransferSyntax();
      } else {
        this.offset = 0;
      }
    } else {
      this.offset = 0;
    }

    while (this.offset < this.data.byteLength - 8) {
      const group = this.readUint16(this.offset);
      const element = this.readUint16(this.offset + 2);
      this.offset += 4;

      if (group === 0xfffe && (element === 0xe000 || element === 0xe00d || element === 0xe0dd)) {
        this.offset += 4;
        continue;
      }

      const vr = this.readString(this.offset, 2);
      this.offset += 2;

      let length: number;
      if (vr === 'OB' || vr === 'OW' || vr === 'OF' || vr === 'SQ' || vr === 'UT' || vr === 'UN') {
        this.offset += 2;
        length = this.readUint32(this.offset);
        this.offset += 4;
      } else {
        length = this.readUint16(this.offset);
        this.offset += 2;
      }

      if (group === 0x7fe0 && element === 0x0010) {
        pixelData = this.extractPixelData(length);
      } else if (length !== 0xffffffff && length > 0 && this.offset + length <= this.data.byteLength) {
        const value = this.readValue(vr, length);
        const key = `${group.toString(16).padStart(4, '0')}${element.toString(16).padStart(4, '0')}`.toUpperCase();
        tags[key] = { group, element, vr, value };

        if (group === 0x0028 && element === 0x0010) height = parseInt(value, 10) || 512;
        if (group === 0x0028 && element === 0x0011) width = parseInt(value, 10) || 512;
        if (group === 0x0028 && element === 0x0100) bitsAllocated = parseInt(value, 10) || 16;
        if (group === 0x0028 && element === 0x0101) bitsStored = parseInt(value, 10) || 12;

        this.offset += length;
      } else if (length === 0xffffffff) {
        this.offset = this.findSequenceEnd();
      } else {
        this.offset += length;
      }

      if (this.offset % 2 !== 0) this.offset++;
    }

    if (pixelData.length === 0) {
      pixelData = this.generateTestPattern(width, height);
    }

    return { tags, width, height, bitsAllocated, bitsStored, pixelData };
  }

  private detectTransferSyntax(): void {
    let tempOffset = this.offset;
    while (tempOffset < this.data.byteLength - 8) {
      const group = this.readUint16(tempOffset);
      const element = this.readUint16(tempOffset + 2);
      tempOffset += 4;

      const vr = this.readString(tempOffset, 2);
      tempOffset += 2;

      let length: number;
      if (vr === 'OB' || vr === 'OW' || vr === 'SQ') {
        tempOffset += 2;
        length = this.readUint32(tempOffset);
        tempOffset += 4;
      } else {
        length = this.readUint16(tempOffset);
        tempOffset += 2;
      }

      if (group === 0x0002 && element === 0x0010 && length > 0) {
        const ts = this.readString(tempOffset, length);
        if (ts.includes('1.2.840.10008.1.2.2')) {
          this.littleEndian = false;
        }
        break;
      }

      if (group > 0x0002) break;
      tempOffset += length;
    }
  }

  private readValue(vr: string, length: number): string {
    switch (vr) {
      case 'US':
        return this.readUint16(this.offset).toString();
      case 'SS':
        return String(this.data.getInt16(this.offset, this.littleEndian));
      case 'UL':
        return this.readUint32(this.offset).toString();
      case 'SL':
        return String(this.data.getInt32(this.offset, this.littleEndian));
      case 'FL':
        return String(this.data.getFloat32(this.offset, this.littleEndian));
      case 'FD':
        return String(this.data.getFloat64(this.offset, this.littleEndian));
      default:
        return this.readString(this.offset, length);
    }
  }

  private extractPixelData(length: number): Uint16Array {
    const pixelCount = length === 0xffffffff
      ? Math.floor((this.data.byteLength - this.offset) / 2)
      : Math.floor(length / 2);

    const pixels = new Uint16Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      pixels[i] = this.readUint16(this.offset + i * 2);
    }
    return pixels;
  }

  private findSequenceEnd(): number {
    let pos = this.offset;
    while (pos < this.data.byteLength - 8) {
      const group = this.readUint16(pos);
      const element = this.readUint16(pos + 2);
      if (group === 0xfffe && element === 0xe0dd) {
        return pos + 8;
      }
      pos += 8;
    }
    return this.data.byteLength;
  }

  private generateTestPattern(width: number, height: number): Uint16Array {
    const pixels = new Uint16Array(width * height);
    const centerX = width / 2;
    const centerY = height / 2;
    const maxRadius = Math.min(width, height) / 2;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - centerX;
        const dy = y - centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const value = Math.floor((1 - dist / maxRadius) * 4095);
        pixels[y * width + x] = Math.max(0, Math.min(4095, value));
      }
    }
    return pixels;
  }
}

export function parseDicom(buffer: ArrayBuffer): DicomImageData {
  const parser = new DicomParser(buffer);
  return parser.parse();
}

export function applyWindowLevel(
  pixelData: Uint16Array,
  windowCenter: number,
  windowWidth: number,
  bitsStored: number
): Uint8ClampedArray {
  const maxPixelValue = Math.pow(2, bitsStored) - 1;
  const result = new Uint8ClampedArray(pixelData.length * 4);
  const minWindow = windowCenter - windowWidth / 2.0;
  const maxWindow = windowCenter + windowWidth / 2.0;
  const range = maxWindow - minWindow;

  for (let i = 0; i < pixelData.length; i++) {
    let normalized: number;
    const pixel = pixelData[i];

    if (pixel <= minWindow) {
      normalized = 0;
    } else if (pixel >= maxWindow) {
      normalized = 255;
    } else {
      normalized = Math.round(((pixel - minWindow) / range) * 255.0);
    }

    const idx = i * 4;
    result[idx] = normalized;
    result[idx + 1] = normalized;
    result[idx + 2] = normalized;
    result[idx + 3] = 255;
  }
  return result;
}

export function applyWindowLevelToBuffer(
  pixelData: Uint8Array,
  windowCenter: number,
  windowWidth: number,
  bitsStored: number,
  littleEndian: boolean = true
): Uint8ClampedArray {
  const maxPixelValue = Math.pow(2, bitsStored) - 1;
  const pixelCount = Math.floor(pixelData.length / 2);
  const result = new Uint8ClampedArray(pixelCount * 4);
  const minWindow = windowCenter - windowWidth / 2.0;
  const maxWindow = windowCenter + windowWidth / 2.0;
  const range = maxWindow - minWindow;

  const view = new DataView(pixelData.buffer, pixelData.byteOffset, pixelData.byteLength);

  for (let i = 0; i < pixelCount; i++) {
    const pixel = view.getUint16(i * 2, littleEndian);
    let normalized: number;

    if (pixel <= minWindow) {
      normalized = 0;
    } else if (pixel >= maxWindow) {
      normalized = 255;
    } else {
      normalized = Math.round(((pixel - minWindow) / range) * 255.0);
    }

    const idx = i * 4;
    result[idx] = normalized;
    result[idx + 1] = normalized;
    result[idx + 2] = normalized;
    result[idx + 3] = 255;
  }
  return result;
}

export function createGrayscaleLUT(
  windowCenter: number,
  windowWidth: number,
  bitsStored: number
): Uint8Array {
  const maxPixelValue = Math.pow(2, bitsStored) - 1;
  const lutSize = maxPixelValue + 1;
  const lut = new Uint8Array(lutSize);
  const minWindow = windowCenter - windowWidth / 2.0;
  const maxWindow = windowCenter + windowWidth / 2.0;
  const range = maxWindow - minWindow;

  for (let i = 0; i <= maxPixelValue; i++) {
    if (i <= minWindow) {
      lut[i] = 0;
    } else if (i >= maxWindow) {
      lut[i] = 255;
    } else {
      lut[i] = Math.round(((i - minWindow) / range) * 255.0);
    }
  }
  return lut;
}

export function applyLUT(
  pixelData: Uint16Array,
  lut: Uint8Array
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(pixelData.length * 4);
  for (let i = 0; i < pixelData.length; i++) {
    const value = lut[pixelData[i]] || 0;
    const idx = i * 4;
    result[idx] = value;
    result[idx + 1] = value;
    result[idx + 2] = value;
    result[idx + 3] = 255;
  }
  return result;
}
