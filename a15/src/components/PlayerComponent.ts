import { Component } from '../ecs';

export class PlayerComponent extends Component {
  static readonly TYPE = 'Player';
  steps: number;
  floor: number;

  constructor(steps: number = 0, floor: number = 1) {
    super();
    this.steps = steps;
    this.floor = floor;
  }
}
