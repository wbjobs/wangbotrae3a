import { Component } from '../ecs';

export type ShapeType = 'rectangle' | 'circle';

export class RenderComponent extends Component {
  readonly type = 'Render';
  
  constructor(
    public shape: ShapeType,
    public width: number,
    public height: number,
    public color: string
  ) {
    super();
  }
}
