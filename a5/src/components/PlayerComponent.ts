import { Component } from '../ecs';

export class PlayerComponent extends Component {
  readonly type = 'Player';
  
  constructor(
    public speed: number = 300,
    public shootCooldown: number = 0.2,
    public lastShootTime: number = 0,
    public isAlive: boolean = true
  ) {
    super();
  }
}
