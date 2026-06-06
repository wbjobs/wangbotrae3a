import { Component } from '../ecs';

export class VelocityComponent extends Component {
  readonly type = 'Velocity';
  
  constructor(
    public vx: number,
    public vy: number
  ) {
    super();
  }
}
