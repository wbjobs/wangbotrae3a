import type { PCBData, Layer, GerberPrimitive, DrillHole, Point } from '../types';

export function generateSamplePCB(): PCBData {
  const width = 80;
  const height = 60;

  const copperPrimitives: GerberPrimitive[] = [];

  const gridSize = 5;
  const spacing = 5;
  const gridCountX = 12;
  const gridCountY = 8;
  const offsetX = -((gridCountX - 1) * spacing) / 2;
  const offsetY = -((gridCountY - 1) * spacing) / 2;

  for (let gy = 0; gy < gridCountY; gy++) {
    for (let gx = 0; gx < gridCountX; gx++) {
      const cx = offsetX + gx * spacing;
      const cy = offsetY + gy * spacing;

      copperPrimitives.push({
        type: 'flash',
        points: [{ x: cx, y: cy }],
        aperture: { type: 'circle', size: 1.2 },
      });

      copperPrimitives.push({
        type: 'flash',
        points: [{ x: cx - 1.5, y: cy + 1.5 }],
        aperture: { type: 'rectangle', size: [1, 1] },
      });

      copperPrimitives.push({
        type: 'flash',
        points: [{ x: cx + 1.5, y: cy + 1.5 }],
        aperture: { type: 'rectangle', size: [1, 1] },
      });

      if (gx < gridCountX - 1) {
        copperPrimitives.push({
          type: 'line',
          points: [
            { x: cx + 0.6, y: cy },
            { x: cx + spacing - 0.6, y: cy },
          ],
          aperture: { type: 'circle', size: 0.3 },
          interpolation: 'linear',
        });
      }

      if (gy < gridCountY - 1) {
        copperPrimitives.push({
          type: 'line',
          points: [
            { x: cx, y: cy + 0.6 },
            { x: cx, y: cy + spacing - 0.6 },
          ],
          aperture: { type: 'circle', size: 0.3 },
          interpolation: 'linear',
        });
      }

      if ((gx + gy) % 3 === 0 && gx < gridCountX - 1 && gy < gridCountY - 1) {
        copperPrimitives.push({
          type: 'arc',
          points: [
            { x: cx + 1, y: cy },
            { x: cx, y: cy + 1 },
          ],
          aperture: { type: 'circle', size: 0.3 },
          interpolation: 'clockwise',
          center: { x: cx, y: cy },
          quadrantMode: 'single',
        });
      }

      if (gx % 2 === 0 && gy % 2 === 0) {
        copperPrimitives.push({
          type: 'line',
          points: [
            { x: cx - 1.5, y: cy + 1.5 },
            { x: cx + 1.5, y: cy + 1.5 },
          ],
          aperture: { type: 'circle', size: 0.2 },
          interpolation: 'linear',
        });
      }
    }
  }

  const busY = offsetY - 4;
  copperPrimitives.push({
    type: 'line',
    points: [
      { x: offsetX - 2, y: busY },
      { x: offsetX + (gridCountX - 1) * spacing + 2, y: busY },
    ],
    aperture: { type: 'circle', size: 1.0 },
    interpolation: 'linear',
  });

  for (let gx = 0; gx < gridCountX; gx++) {
    const cx = offsetX + gx * spacing;
    copperPrimitives.push({
      type: 'line',
      points: [
        { x: cx, y: busY + 0.5 },
        { x: cx, y: offsetY - 0.6 },
      ],
      aperture: { type: 'circle', size: 0.3 },
      interpolation: 'linear',
    });
  }

  const silkscreenPrimitives: GerberPrimitive[] = [
    {
      type: 'line',
      points: [
        { x: offsetX - 3, y: offsetY - 6 },
        { x: offsetX + (gridCountX - 1) * spacing + 3, y: offsetY - 6 },
      ],
      aperture: { type: 'circle', size: 0.2 },
      interpolation: 'linear',
    },
    {
      type: 'line',
      points: [
        { x: offsetX - 3, y: offsetY + (gridCountY - 1) * spacing + 3 },
        { x: offsetX + (gridCountX - 1) * spacing + 3, y: offsetY + (gridCountY - 1) * spacing + 3 },
      ],
      aperture: { type: 'circle', size: 0.2 },
      interpolation: 'linear',
    },
  ];

  const holes: DrillHole[] = [];
  for (let gy = 0; gy < gridCountY; gy++) {
    for (let gx = 0; gx < gridCountX; gx++) {
      holes.push({
        x: offsetX + gx * spacing,
        y: offsetY + gy * spacing,
        diameter: 0.6,
      });
    }
  }

  holes.push(
    { x: offsetX - 3, y: offsetY - 6, diameter: 2.5 },
    { x: offsetX + (gridCountX - 1) * spacing + 3, y: offsetY - 6, diameter: 2.5 },
    { x: offsetX - 3, y: offsetY + (gridCountY - 1) * spacing + 3, diameter: 2.5 },
    { x: offsetX + (gridCountX - 1) * spacing + 3, y: offsetY + (gridCountY - 1) * spacing + 3, diameter: 2.5 },
  );

  const layers: Layer[] = [
    {
      id: 'copper-top',
      name: 'Top Copper',
      type: 'copper',
      side: 'top',
      visible: true,
      opacity: 1,
      zIndex: 5,
      primitives: copperPrimitives,
    },
    {
      id: 'silkscreen-top',
      name: 'Top Silkscreen',
      type: 'silkscreen',
      side: 'top',
      visible: true,
      opacity: 1,
      zIndex: 10,
      primitives: silkscreenPrimitives,
    },
  ];

  return {
    width,
    height,
    origin: { x: -width / 2, y: -height / 2 },
    layers,
    holes,
    units: 'mm',
  };
}
