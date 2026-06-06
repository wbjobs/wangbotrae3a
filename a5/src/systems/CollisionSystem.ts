import { System, World, Entity } from '../ecs';
import {
  PositionComponent,
  ColliderComponent,
  BulletComponent,
  EnemyComponent,
  PlayerComponent
} from '../components';
import { SpatialHashSystem } from './SpatialHashSystem';

interface CollisionInfo {
  entity: Entity;
  position: PositionComponent;
  collider: ColliderComponent;
}

export class CollisionSystem extends System {
  protected requiredComponents = ['Position', 'Collider'];
  private onEnemyKilled: (points: number) => void;
  private onPlayerHit: () => void;
  private spatialHashSystem: SpatialHashSystem;
  private checkedPairs: Set<string> = new Set();

  constructor(
    world: World,
    spatialHashSystem: SpatialHashSystem,
    onEnemyKilled: (points: number) => void,
    onPlayerHit: () => void
  ) {
    super(world);
    this.spatialHashSystem = spatialHashSystem;
    this.onEnemyKilled = onEnemyKilled;
    this.onPlayerHit = onPlayerHit;
  }

  update(deltaTime: number): void {
    const entities = this.getMatchingEntities();
    this.checkedPairs.clear();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const position = entity.getComponent<PositionComponent>('Position');
      const collider = entity.getComponent<ColliderComponent>('Collider');

      if (!position || !collider || !collider.isActive) {
        continue;
      }

      const infoA: CollisionInfo = { entity, position, collider };
      const candidates = this.spatialHashSystem.query(entity);

      for (const candidate of candidates) {
        if (this.world.isEntityMarkedForRemoval(candidate.id)) {
          continue;
        }

        const pairKey = this.getPairKey(entity.id, candidate.id);
        if (this.checkedPairs.has(pairKey)) {
          continue;
        }
        this.checkedPairs.add(pairKey);

        const candidatePosition = candidate.getComponent<PositionComponent>('Position');
        const candidateCollider = candidate.getComponent<ColliderComponent>('Collider');

        if (!candidatePosition || !candidateCollider || !candidateCollider.isActive) {
          continue;
        }

        const infoB: CollisionInfo = {
          entity: candidate,
          position: candidatePosition,
          collider: candidateCollider
        };

        this.checkCollision(infoA, infoB);
      }
    }
  }

  private getPairKey(idA: number, idB: number): string {
    return idA < idB ? `${idA}-${idB}` : `${idB}-${idA}`;
  }

  private isEntityAlive(entity: Entity): boolean {
    return !this.world.isEntityMarkedForRemoval(entity.id);
  }

  private checkCollision(a: CollisionInfo, b: CollisionInfo): void {
    if (!this.isEntityAlive(a.entity) || !this.isEntityAlive(b.entity)) {
      return;
    }

    const dx = Math.abs(a.position.x - b.position.x);
    const dy = Math.abs(a.position.y - b.position.y);
    const halfWidthA = a.collider.width / 2;
    const halfWidthB = b.collider.width / 2;
    const halfHeightA = a.collider.height / 2;
    const halfHeightB = b.collider.height / 2;

    if (dx < halfWidthA + halfWidthB && dy < halfHeightA + halfHeightB) {
      this.handleCollision(a.entity, b.entity);
    }
  }

  private handleCollision(a: Entity, b: Entity): void {
    if (!this.isEntityAlive(a) || !this.isEntityAlive(b)) {
      return;
    }

    const aIsBullet = a.hasComponent('Bullet');
    const bIsBullet = b.hasComponent('Bullet');
    const aIsEnemy = a.hasComponent('Enemy');
    const bIsEnemy = b.hasComponent('Enemy');
    const aIsPlayer = a.hasComponent('Player');
    const bIsPlayer = b.hasComponent('Player');

    if ((aIsBullet && bIsEnemy) || (aIsEnemy && bIsBullet)) {
      const bullet = aIsBullet ? a : b;
      const enemy = aIsEnemy ? a : b;
      const bulletComp = bullet.getComponent<BulletComponent>('Bullet');
      const enemyComp = enemy.getComponent<EnemyComponent>('Enemy');

      if (bulletComp && enemyComp && bulletComp.owner === 'player') {
        this.onEnemyKilled(enemyComp.points);
        this.world.removeEntity(bullet.id);
        this.world.removeEntity(enemy.id);
        return;
      }
    }

    if ((aIsPlayer && bIsEnemy) || (aIsEnemy && bIsPlayer)) {
      const player = aIsPlayer ? a : b;
      const playerComp = player.getComponent<PlayerComponent>('Player');

      if (playerComp && playerComp.isAlive) {
        playerComp.isAlive = false;
        this.onPlayerHit();
      }
    }

    if (aIsBullet || bIsBullet) {
      const bullet = aIsBullet ? a : b;
      if (!this.isEntityAlive(bullet)) return;

      const position = bullet.getComponent<PositionComponent>('Position');
      if (position && (position.y < -20 || position.y > 620)) {
        this.world.removeEntity(bullet.id);
      }
    }
  }
}
