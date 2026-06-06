import { Study, Series, Instance } from './types';

export const mockStudies: Study[] = [
  {
    uid: '1.2.3.4.5.1001',
    id: 'STUDY001',
    date: '20240115',
    description: 'Brain CT - Contrast Enhanced',
    patientName: 'Doe^John',
    patientId: 'P10001',
    seriesCount: 2,
  },
  {
    uid: '1.2.3.4.5.1002',
    id: 'STUDY002',
    date: '20240116',
    description: 'Chest X-Ray - PA View',
    patientName: 'Smith^Jane',
    patientId: 'P10002',
    seriesCount: 1,
  },
];

export const mockSeries: Record<string, Series[]> = {
  '1.2.3.4.5.1001': [
    {
      uid: '1.2.3.4.5.2001',
      number: 1,
      description: 'Axial Brain Series',
      modality: 'CT',
      instanceCount: 32,
    },
    {
      uid: '1.2.3.4.5.2002',
      number: 2,
      description: 'Sagittal Reconstruction',
      modality: 'CT',
      instanceCount: 24,
    },
  ],
  '1.2.3.4.5.1002': [
    {
      uid: '1.2.3.4.5.2003',
      number: 1,
      description: 'PA Chest X-Ray',
      modality: 'CR',
      instanceCount: 1,
    },
  ],
};

export const mockInstances: Record<string, Instance[]> = {
  '1.2.3.4.5.2001': Array.from({ length: 32 }, (_, i) => ({
    uid: `1.2.3.4.5.3001.${i + 1}`,
    number: i + 1,
    rows: 512,
    columns: 512,
    bitsStored: 12,
  })),
  '1.2.3.4.5.2002': Array.from({ length: 24 }, (_, i) => ({
    uid: `1.2.3.4.5.3002.${i + 1}`,
    number: i + 1,
    rows: 512,
    columns: 512,
    bitsStored: 12,
  })),
  '1.2.3.4.5.2003': [
    {
      uid: '1.2.3.4.5.3003.1',
      number: 1,
      rows: 2048,
      columns: 2500,
      bitsStored: 12,
    },
  ],
};

export function generateDicomPixelData(rows: number, columns: number, sliceIndex: number, totalSlices: number): Buffer {
  const pixelCount = rows * columns;
  const buffer = Buffer.alloc(pixelCount * 2);
  const centerX = columns / 2;
  const centerY = rows / 2;
  const maxRadius = Math.min(rows, columns) / 2;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const dx = x - centerX;
      const dy = y - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const sliceFactor = sliceIndex / totalSlices;
      const ringEffect = Math.sin(dist / 10 + sliceFactor * Math.PI * 2) * 0.5 + 0.5;
      const radialDecay = 1 - dist / maxRadius;
      let value = Math.floor(ringEffect * radialDecay * 4095);
      if (dist < maxRadius * 0.3) {
        value += Math.floor((1 - sliceFactor) * 2000);
      }
      value = Math.max(0, Math.min(4095, value));
      const idx = (y * columns + x) * 2;
      buffer.writeUInt16LE(value, idx);
    }
  }
  return buffer;
}
