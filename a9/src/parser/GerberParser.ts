import type { Aperture, GerberPrimitive, Point, InterpolationMode, QuadrantMode, LayerType, ArcSegment } from '../types';

interface ParserState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  currentAperture: number | null;
  interpolation: InterpolationMode;
  quadrantMode: QuadrantMode;
  offsetI: number;
  offsetJ: number;
  isInRegion: boolean;
  regionPoints: Point[];
  regionArcs: ArcSegment[];
}

export class GerberParser {
  private content: string;
  private lines: string[];
  private lineIndex: number;
  private state: ParserState;
  private apertures: Map<number, Aperture>;
  private primitives: GerberPrimitive[];
  private units: 'mm' | 'inch';
  private coordinateFormat: { integer: number; decimal: number };
  private minPoint: Point;
  private maxPoint: Point;

  constructor(content: string) {
    this.content = content;
    this.lines = this.preprocess(content);
    this.lineIndex = 0;
    this.state = {
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      currentAperture: null,
      interpolation: 'linear',
      quadrantMode: 'multi',
      offsetI: 0,
      offsetJ: 0,
      isInRegion: false,
      regionPoints: [],
      regionArcs: [],
    };
    this.apertures = new Map();
    this.primitives = [];
    this.units = 'mm';
    this.coordinateFormat = { integer: 2, decimal: 4 };
    this.minPoint = { x: Infinity, y: Infinity };
    this.maxPoint = { x: -Infinity, y: -Infinity };
  }

  private preprocess(content: string): string[] {
    return content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('*') && !line.startsWith('G04'));
  }

  public parse(): {
    primitives: GerberPrimitive[];
    units: 'mm' | 'inch';
    bounds: { min: Point; max: Point };
  } {
    while (this.lineIndex < this.lines.length) {
      const line = this.lines[this.lineIndex];
      this.parseLine(line);
      this.lineIndex++;
    }

    if (this.state.isInRegion && this.state.regionPoints.length > 0) {
      this.finishRegion();
    }

    return {
      primitives: this.primitives,
      units: this.units,
      bounds: {
        min: this.minPoint,
        max: this.maxPoint,
      },
    };
  }

  private parseLine(line: string): void {
    if (line.startsWith('%')) {
      this.parseExtendedCommand(line);
      return;
    }

    if (line.startsWith('G')) {
      this.parseGCommand(line);
      return;
    }

    if (line.startsWith('D')) {
      this.parseDCommand(line);
      return;
    }

    if (line.startsWith('M')) {
      this.parseMCommand(line);
      return;
    }

    this.parseCoordinateBlock(line);
  }

  private parseExtendedCommand(line: string): void {
    const content = line.slice(1, -1);

    if (content.startsWith('FS')) {
      this.parseFormatStatement(content);
    } else if (content.startsWith('MO')) {
      this.parseMode(content);
    } else if (content.startsWith('AD')) {
      this.parseApertureDefinition(content);
    } else if (content.startsWith('AM')) {
    }
  }

  private parseFormatStatement(content: string): void {
    const match = content.match(/FS.*?LAX(\d)(\d)Y(\d)(\d)/);
    if (match) {
      this.coordinateFormat = {
        integer: parseInt(match[1]),
        decimal: parseInt(match[2]),
      };
    }
  }

  private parseMode(content: string): void {
    if (content.includes('MM')) {
      this.units = 'mm';
    } else if (content.includes('IN')) {
      this.units = 'inch';
    }
  }

  private parseApertureDefinition(content: string): void {
    const match = content.match(/ADD(\d+)([A-Z]+),(.+)/);
    if (match) {
      const number = parseInt(match[1]);
      const type = match[2];
      const params = match[3];

      let aperture: Aperture;

      switch (type) {
        case 'C': {
          const sizeMatch = params.match(/^([\d.]+)/);
          if (sizeMatch) {
            aperture = { type: 'circle', size: parseFloat(sizeMatch[1]) };
          } else {
            return;
          }
          break;
        }
        case 'R': {
          const sizeMatch = params.match(/^([\d.]+)X([\d.]+)/);
          if (sizeMatch) {
            aperture = {
              type: 'rectangle',
              size: [parseFloat(sizeMatch[1]), parseFloat(sizeMatch[2])],
            };
          } else {
            return;
          }
          break;
        }
        case 'O': {
          const sizeMatch = params.match(/^([\d.]+)X([\d.]+)/);
          if (sizeMatch) {
            aperture = {
              type: 'obround',
              size: [parseFloat(sizeMatch[1]), parseFloat(sizeMatch[2])],
            };
          } else {
            return;
          }
          break;
        }
        case 'P': {
          const sizeMatch = params.match(/^([\d.]+)X(\d+)/);
          if (sizeMatch) {
            aperture = { type: 'polygon', size: parseFloat(sizeMatch[1]) };
          } else {
            return;
          }
          break;
        }
        default:
          return;
      }

      this.apertures.set(number, aperture);
    }
  }

  private parseGCommand(line: string): void {
    const match = line.match(/^G(\d+)/);
    if (!match) return;

    const code = parseInt(match[1]);

    switch (code) {
      case 1:
        this.state.interpolation = 'linear';
        break;
      case 2:
        this.state.interpolation = 'clockwise';
        break;
      case 3:
        this.state.interpolation = 'counterclockwise';
        break;
      case 36:
        this.state.isInRegion = true;
        this.state.regionPoints = [{ x: this.state.x, y: this.state.y }];
        this.state.regionArcs = [];
        break;
      case 37:
        this.finishRegion();
        break;
      case 70:
        this.units = 'inch';
        break;
      case 71:
        this.units = 'mm';
        break;
      case 74:
        this.state.quadrantMode = 'single';
        break;
      case 75:
        this.state.quadrantMode = 'multi';
        break;
    }

    const rest = line.slice(match[0].length);
    if (rest.trim().length > 0 && (rest.includes('X') || rest.includes('Y') || rest.includes('I') || rest.includes('J'))) {
      this.parseCoordinateBlock(rest);
    }
  }

  private parseDCommand(line: string): void {
    const match = line.match(/^D(\d+)/);
    if (!match) return;

    const code = parseInt(match[1]);

    if (code >= 10) {
      this.state.currentAperture = code;
      return;
    }

    switch (code) {
      case 1: {
        this.parseCoordinateBlock(line.slice(match[0].length));
        this.emitDraw();
        break;
      }
      case 2:
        this.parseCoordinateBlock(line.slice(match[0].length));
        break;
      case 3:
        this.parseCoordinateBlock(line.slice(match[0].length));
        this.flash();
        break;
    }
  }

  private parseMCommand(line: string): void {}

  private parseCoordinateBlock(line: string): void {
    const xMatch = line.match(/X(-?\d+)/);
    const yMatch = line.match(/Y(-?\d+)/);
    const iMatch = line.match(/I(-?\d+)/);
    const jMatch = line.match(/J(-?\d+)/);

    if (xMatch) {
      this.state.prevX = this.state.x;
      this.state.x = this.convertCoordinate(xMatch[1]);
    }
    if (yMatch) {
      this.state.prevY = this.state.y;
      this.state.y = this.convertCoordinate(yMatch[1]);
    }

    if (iMatch) {
      this.state.offsetI = this.convertCoordinate(iMatch[1]);
    } else {
      this.state.offsetI = 0;
    }

    if (jMatch) {
      this.state.offsetJ = this.convertCoordinate(jMatch[1]);
    } else {
      this.state.offsetJ = 0;
    }

    this.updateBounds();
  }

  private convertCoordinate(value: string): number {
    const num = parseInt(value);
    const divisor = Math.pow(10, this.coordinateFormat.decimal);
    return num / divisor;
  }

  private updateBounds(): void {
    this.minPoint.x = Math.min(this.minPoint.x, this.state.x);
    this.minPoint.y = Math.min(this.minPoint.y, this.state.y);
    this.maxPoint.x = Math.max(this.maxPoint.x, this.state.x);
    this.maxPoint.y = Math.max(this.maxPoint.y, this.state.y);
  }

  private computeArcCenter(startX: number, startY: number, endX: number, endY: number, iOffset: number, jOffset: number, quadrantMode: QuadrantMode): Point {
    if (quadrantMode === 'multi') {
      return {
        x: startX + iOffset,
        y: startY + jOffset,
      };
    }

    const dx = endX - startX;
    const dy = endY - startY;
    const r2 = iOffset * iOffset + jOffset * jOffset;

    if (r2 < 1e-10) {
      return { x: startX, y: startY };
    }

    const d2 = dx * dx + dy * dy;
    const h2 = r2 - d2 / 4;

    if (h2 < 0) {
      return {
        x: startX + iOffset,
        y: startY + jOffset,
      };
    }

    const h = Math.sqrt(Math.max(0, h2));
    const mx = (startX + endX) / 2;
    const my = (startY + endY) / 2;

    let cx: number;
    let cy: number;

    if (Math.abs(iOffset) < 1e-10 && Math.abs(jOffset) < 1e-10) {
      return { x: startX, y: startY };
    }

    const signI = jOffset >= 0 ? 1 : -1;
    const signJ = iOffset >= 0 ? -1 : 1;

    cx = mx + signI * h * dx / Math.sqrt(Math.max(1e-10, d2));
    cy = my + signI * h * dy / Math.sqrt(Math.max(1e-10, d2));

    const rFromCenter = Math.sqrt((cx - startX) * (cx - startX) + (cy - startY) * (cy - startY));
    const declaredR = Math.sqrt(r2);

    if (Math.abs(rFromCenter - declaredR) > declaredR * 0.5) {
      cx = startX + iOffset;
      cy = startY + jOffset;
    }

    return { x: cx, y: cy };
  }

  private emitDraw(): void {
    const startX = this.state.prevX;
    const startY = this.state.prevY;
    const endX = this.state.x;
    const endY = this.state.y;

    const aperture = this.state.currentAperture
      ? this.apertures.get(this.state.currentAperture)
      : undefined;

    if (this.state.interpolation === 'linear') {
      if (this.state.isInRegion) {
        this.state.regionPoints.push({ x: endX, y: endY });
        this.state.regionArcs.push({
          interpolation: 'clockwise',
          center: { x: 0, y: 0 },
        });
      } else {
        this.primitives.push({
          type: 'line',
          points: [{ x: startX, y: startY }, { x: endX, y: endY }],
          aperture,
          interpolation: 'linear',
        });
      }
    } else {
      const center = this.computeArcCenter(
        startX, startY,
        endX, endY,
        this.state.offsetI, this.state.offsetJ,
        this.state.quadrantMode,
      );

      if (this.state.isInRegion) {
        this.state.regionPoints.push({ x: endX, y: endY });
        this.state.regionArcs.push({
          interpolation: this.state.interpolation,
          center,
          quadrantMode: this.state.quadrantMode,
        });
      } else {
        this.primitives.push({
          type: 'arc',
          points: [{ x: startX, y: startY }, { x: endX, y: endY }],
          aperture,
          interpolation: this.state.interpolation,
          center,
          quadrantMode: this.state.quadrantMode,
        });
      }
    }
  }

  private flash(): void {
    const aperture = this.state.currentAperture
      ? this.apertures.get(this.state.currentAperture)
      : undefined;

    if (aperture) {
      this.primitives.push({
        type: 'flash',
        points: [{ x: this.state.x, y: this.state.y }],
        aperture,
      });
    }
  }

  private finishRegion(): void {
    if (this.state.regionPoints.length > 2) {
      this.primitives.push({
        type: 'region',
        points: [...this.state.regionPoints],
      });
    }
    this.state.isInRegion = false;
    this.state.regionPoints = [];
    this.state.regionArcs = [];
  }
}

export function detectLayerType(filename: string): LayerType {
  const lower = filename.toLowerCase();

  if (lower.includes('.gbl') || lower.includes('bot') || lower.includes('bottom')) {
    return 'copper';
  }
  if (lower.includes('.gtl') || lower.includes('top')) {
    return 'copper';
  }
  if (lower.includes('.gts') || lower.includes('smt') || lower.includes('soldermask')) {
    return 'solder_mask';
  }
  if (lower.includes('.gto') || lower.includes('silk') || lower.includes('silkscreen')) {
    return 'silkscreen';
  }
  if (lower.includes('.gm1') || lower.includes('outline') || lower.includes('edge')) {
    return 'outline';
  }
  if (lower.includes('.drl') || lower.includes('drill')) {
    return 'drill';
  }
  if (lower.includes('.gbr')) {
    return 'copper';
  }

  return 'unknown';
}
