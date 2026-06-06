export type LayerType = 'copper' | 'solder_mask' | 'silkscreen' | 'drill' | 'outline' | 'unknown';

export type ApertureType = 'circle' | 'rectangle' | 'obround' | 'polygon';

export type InterpolationMode = 'linear' | 'clockwise' | 'counterclockwise';

export type QuadrantMode = 'single' | 'multi';

export interface Aperture {
  type: ApertureType;
  size: number | [number, number];
  holeDiameter?: number;
  rotation?: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface GerberPrimitive {
  type: 'line' | 'arc' | 'flash' | 'region';
  points: Point[];
  aperture?: Aperture;
  interpolation?: InterpolationMode;
  center?: Point;
  quadrantMode?: QuadrantMode;
}

export interface ArcSegment {
  interpolation: 'clockwise' | 'counterclockwise';
  center: Point;
  quadrantMode?: QuadrantMode;
}

export interface DrillHole {
  x: number;
  y: number;
  diameter: number;
}

export interface Layer {
  id: string;
  name: string;
  type: LayerType;
  side: 'top' | 'bottom' | 'internal';
  visible: boolean;
  opacity: number;
  zIndex: number;
  primitives: GerberPrimitive[];
}

export interface PCBData {
  width: number;
  height: number;
  origin: Point;
  layers: Layer[];
  holes: DrillHole[];
  units: 'mm' | 'inch';
}

export interface ParsedFile {
  name: string;
  type: 'gerber' | 'excellon';
  content: string;
  layerType: LayerType;
}

export interface PCBStore {
  pcbData: PCBData | null;
  isLoading: boolean;
  error: string | null;
  files: ParsedFile[];
  setPCBData: (data: PCBData | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setFiles: (files: ParsedFile[]) => void;
  toggleLayerVisibility: (layerId: string) => void;
  setLayerOpacity: (layerId: string, opacity: number) => void;
  reset: () => void;
  loadSample: () => void;
}

export interface SamplePCB {
  generateSample: () => PCBData;
}
