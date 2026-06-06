import { Component } from '../ecs';

export class PositionComponent extends Component {
  static readonly TYPE = 'Position';
  x: number;
  y: number;

  constructor(x: number = 0, y: number = 0) {
    super();
    this.x = x;
    this.y = y;
  }
}
