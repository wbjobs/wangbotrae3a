import { System, World } from '../ecs';
import { PositionComponent, RenderComponent } from '../components';

export class RenderSystem extends System {
  protected requiredComponents = ['Position', 'Render'];
  private ctx: CanvasRenderingContext2D;

  constructor(world: World, ctx: CanvasRenderingContext2D) {
    super(world);
    this.ctx = ctx;
  }

  update(deltaTime: number): void {
    const entities = this.getMatchingEntities();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const position = entity.getComponent<PositionComponent>('Position');
      const render = entity.getComponent<RenderComponent>('Render');

      if (position && render) {
        this.ctx.fillStyle = render.color;

        if (render.shape === 'rectangle') {
          this.ctx.fillRect(
            position.x - render.width / 2,
            position.y - render.height / 2,
            render.width,
            render.height
          );
        } else if (render.shape === 'circle') {
          this.ctx.beginPath();
          this.ctx.arc(position.x, position.y, render.width / 2, 0, Math.PI * 2);
          this.ctx.fill();
        }
      }
    }
  }
}
