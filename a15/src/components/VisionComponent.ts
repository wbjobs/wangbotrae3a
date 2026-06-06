import { Component } from '../ecs';

export class VisionComponent extends Component {
  static readonly TYPE = 'Vision';
  radius: number;

  constructor(radius: number = 8) {
    super();
    this.radius = radius;
  }
}
