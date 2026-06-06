import { System, ComponentManager, SystemPhase } from '../ecs';
import { PositionComponent, PlayerComponent, VelocityComponent } from '../components';
import { dequeueDirection, hasPendingInput } from './InputSystem';

export class MovementSystem extends System {
  readonly phase = SystemPhase.Logic;
  readonly order = 0;

  update(_dt: number, componentManager: ComponentManager): void {
    if (!hasPendingInput()) return;

    const dir = dequeueDirection();
    if (!dir) return;

    const playerEntities = componentManager.getEntitiesWith([
      PositionComponent.TYPE,
      PlayerComponent.TYPE,
    ]);

    for (const entityId of playerEntities) {
      let velocity = componentManager.get<VelocityComponent>(entityId, VelocityComponent.TYPE);
      if (!velocity) {
        velocity = new VelocityComponent(dir.dx, dir.dy);
        componentManager.add(entityId, velocity);
      } else {
        velocity.dx = dir.dx;
        velocity.dy = dir.dy;
      }
    }
  }
}
