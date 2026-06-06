import { Component } from '../ecs';

export class ColliderComponent extends Component {
  readonly type = 'Collider';
  
  constructor(
    public width: number,
    public height: number,
    public isActive: boolean = true
  ) {
    super();
  }
}
