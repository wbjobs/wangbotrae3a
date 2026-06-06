import type { DrillHole, Point } from '../types';

interface ParserState {
  x: number;
  y: number;
  currentTool: number | null;
  units: 'mm' | 'inch';
  coordinateFormat: { integer: number; decimal: number };
  zeroMode: 'leading' | 'trailing';
}

export class ExcellonParser {
  private content: string;
  private lines: string[];
  private lineIndex: number;
  private state: ParserState;
  private tools: Map<number, number>;
  private holes: DrillHole[];
  private minPoint: Point;
  private maxPoint: Point;

  constructor(content: string) {
    this.content = content;
    this.lines = this.preprocess(content);
    this.lineIndex = 0;
    this.state = {
      x: 0,
      y: 0,
      currentTool: null,
      units: 'mm',
      coordinateFormat: { integer: 2, decimal: 4 },
      zeroMode: 'trailing',
    };
    this.tools = new Map();
    this.holes = [];
    this.minPoint = { x: Infinity, y: Infinity };
    this.maxPoint = { x: -Infinity, y: -Infinity };
  }

  private preprocess(content: string): string[] {
    return content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith(';'));
  }

  public parse(): {
    holes: DrillHole[];
    units: 'mm' | 'inch';
    bounds: { min: Point; max: Point };
  } {
    while (this.lineIndex < this.lines.length) {
      const line = this.lines[this.lineIndex];
      this.parseLine(line);
      this.lineIndex++;
    }

    return {
      holes: this.holes,
      units: this.state.units,
      bounds: {
        min: this.minPoint,
        max: this.maxPoint,
      },
    };
  }

  private parseLine(line: string): void {
    if (line.startsWith('M48') || line.startsWith('%')) {
      this.parseHeader(line);
      return;
    }

    if (line.startsWith('G')) {
      this.parseGCommand(line);
      return;
    }

    if (line.startsWith('T')) {
      this.parseToolCommand(line);
      return;
    }

    if (line.startsWith('M')) {
      return;
    }

    this.parseDrillCoordinate(line);
  }

  private parseHeader(line: string): void {
    if (line.includes('METRIC')) {
      this.state.units = 'mm';
    } else if (line.includes('INCH')) {
      this.state.units = 'inch';
    }

    if (line.includes('LZ')) {
      this.state.zeroMode = 'leading';
    } else if (line.includes('TZ')) {
      this.state.zeroMode = 'trailing';
    }

    const formatMatch = line.match(/,(\d+)\.(\d+)/);
    if (formatMatch) {
      this.state.coordinateFormat = {
        integer: parseInt(formatMatch[1]),
        decimal: parseInt(formatMatch[2]),
      };
    }

    const toolMatch = line.match(/T(\d+)C([\d.]+)/);
    if (toolMatch) {
      const toolNumber = parseInt(toolMatch[1]);
      const diameter = parseFloat(toolMatch[2]);
      this.tools.set(toolNumber, diameter);
    }
  }

  private parseGCommand(line: string): void {
    const match = line.match(/^G(\d+)/);
    if (!match) return;

    const code = parseInt(match[1]);

    switch (code) {
      case 5:
        break;
      case 90:
        break;
      case 91:
        break;
    }
  }

  private parseToolCommand(line: string): void {
    const match = line.match(/^T(\d+)/);
    if (!match) return;

    const toolNumber = parseInt(match[1]);
    if (this.tools.has(toolNumber)) {
      this.state.currentTool = toolNumber;
    }
  }

  private parseDrillCoordinate(line: string): void {
    const xMatch = line.match(/X(-?\d+)/);
    const yMatch = line.match(/Y(-?\d+)/);

    if (xMatch) {
      this.state.x = this.convertCoordinate(xMatch[1]);
    }
    if (yMatch) {
      this.state.y = this.convertCoordinate(yMatch[1]);
    }

    if (this.state.currentTool !== null && (xMatch || yMatch)) {
      this.addHole();
    }
  }

  private convertCoordinate(value: string): number {
    let numStr = value;
    const isNegative = numStr.startsWith('-');
    if (isNegative) {
      numStr = numStr.slice(1);
    }

    if (this.state.zeroMode === 'trailing') {
      while (numStr.length < this.state.coordinateFormat.integer + this.state.coordinateFormat.decimal) {
        numStr = '0' + numStr;
      }
    } else {
      while (numStr.length < this.state.coordinateFormat.integer + this.state.coordinateFormat.decimal) {
        numStr = numStr + '0';
      }
    }

    const divisor = Math.pow(10, this.state.coordinateFormat.decimal);
    let result = parseInt(numStr) / divisor;
    if (isNegative) {
      result = -result;
    }

    return result;
  }

  private addHole(): void {
    const diameter = this.state.currentTool ? this.tools.get(this.state.currentTool) : 1;

    if (diameter) {
      this.holes.push({
        x: this.state.x,
        y: this.state.y,
        diameter,
      });

      this.updateBounds();
    }
  }

  private updateBounds(): void {
    this.minPoint.x = Math.min(this.minPoint.x, this.state.x);
    this.minPoint.y = Math.min(this.minPoint.y, this.state.y);
    this.maxPoint.x = Math.max(this.maxPoint.x, this.state.x);
    this.maxPoint.y = Math.max(this.maxPoint.y, this.state.y);
  }
}
