import { Component } from '../ecs';

export class CollidableComponent extends Component {
  static readonly TYPE = 'Collidable';
  solid: boolean;

  constructor(solid: boolean = true) {
    super();
    this.solid = solid;
  }
}
