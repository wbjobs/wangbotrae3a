import { Component } from '../ecs';

export class PositionComponent extends Component {
  readonly type = 'Position';
  
  constructor(
    public x: number,
    public y: number
  ) {
    super();
  }
}
