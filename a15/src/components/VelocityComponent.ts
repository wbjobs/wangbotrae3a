import { Component } from '../ecs';

export class VelocityComponent extends Component {
  static readonly TYPE = 'Velocity';
  dx: number;
  dy: number;

  constructor(dx: number = 0, dy: number = 0) {
    super();
    this.dx = dx;
    this.dy = dy;
  }
}
