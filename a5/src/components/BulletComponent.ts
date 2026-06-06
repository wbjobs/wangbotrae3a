import { Component } from '../ecs';

export type BulletOwner = 'player' | 'enemy';

export class BulletComponent extends Component {
  readonly type = 'Bullet';
  
  constructor(
    public damage: number = 1,
    public owner: BulletOwner = 'player'
  ) {
    super();
  }
}
