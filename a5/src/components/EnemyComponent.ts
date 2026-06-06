import { Component } from '../ecs';

export class EnemyComponent extends Component {
  readonly type = 'Enemy';
  
  constructor(
    public health: number = 1,
    public points: number = 100
  ) {
    super();
  }
}
