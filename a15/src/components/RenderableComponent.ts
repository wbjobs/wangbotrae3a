import { Component } from '../ecs';

export class RenderableComponent extends Component {
  static readonly TYPE = 'Renderable';
  glyph: string;
  color: string;
  bgColor: string;

  constructor(glyph: string = '@', color: string = '#c8a84e', bgColor: string = 'transparent') {
    super();
    this.glyph = glyph;
    this.color = color;
    this.bgColor = bgColor;
  }
}
