import * as THREE from 'three';
import type { Enemy } from './enemy';
import type { Tower } from './tower';

const _aim = new THREE.Vector3();
const _world = new THREE.Vector3();

/** Visual kind of a fired projectile (matches the battery that fired it). */
export type ShotKind = 'shell' | 'tracer' | 'oil' | 'missile';

/** Damage payload captured at fire time (towers level up, so don't read spec live). */
export interface ShotParams {
  damage: number;
  speed: number;
  color: number;
  splashRadius?: number;
  slowFactor?: number;
  slowDuration?: number;
  exposesMult?: number;
  big: boolean;
  kind?: ShotKind;
}

/** Homing projectile fired by batteries with projectileSpeed > 0. */
export class Projectile {
  readonly params: ShotParams;
  readonly target: Enemy;
  readonly owner: Tower;
  readonly mesh: THREE.Mesh;
  done = false;
  /** Elongated shots (tracers, missiles) rotate to face their travel direction. */
  private readonly oriented: boolean;

  constructor(params: ShotParams, start: THREE.Vector3, target: Enemy, owner: Tower) {
    this.params = params;
    this.target = target;
    this.owner = owner;
    const kind = params.kind ?? 'shell';
    this.oriented = kind === 'tracer' || kind === 'missile';

    let geo: THREE.BufferGeometry;
    let mat: THREE.MeshBasicMaterial;
    if (kind === 'oil') {
      // A dark, non-glowing glob of oil.
      mat = new THREE.MeshBasicMaterial({ color: 0x20262a });
      geo = new THREE.SphereGeometry(0.18, 10, 8);
    } else if (kind === 'tracer') {
      // A thin, bright CIWS tracer round.
      mat = new THREE.MeshBasicMaterial({ color: params.color });
      mat.color.multiplyScalar(2.8);
      geo = new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6).rotateX(Math.PI / 2);
    } else if (kind === 'missile') {
      // A small guided missile (nose toward +Z / its target).
      mat = new THREE.MeshBasicMaterial({ color: params.color });
      mat.color.multiplyScalar(2.2);
      geo = new THREE.CylinderGeometry(0.045, 0.09, 0.5, 8).rotateX(Math.PI / 2);
    } else {
      // A round gun shell.
      mat = new THREE.MeshBasicMaterial({ color: params.color });
      mat.color.multiplyScalar(2.2);
      geo = new THREE.SphereGeometry(params.big ? 0.24 : 0.13, 8, 6);
    }
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(start);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  /** Advances the projectile; returns true on the frame it reaches its target. */
  update(dt: number): boolean {
    if (this.target.reachedEnd || (!this.target.alive && !this.params.splashRadius)) {
      this.done = true; // target gone, nothing to hit
      return false;
    }
    _world.copy(this.target.group.position);
    _world.y += this.target.hitY;
    if (this.oriented) this.mesh.lookAt(_world); // baked nose points +Z toward the target
    _aim.copy(_world).sub(this.mesh.position);
    const dist = _aim.length();
    const step = this.params.speed * dt;
    if (step >= dist) {
      this.done = true;
      return true;
    }
    this.mesh.position.addScaledVector(_aim.normalize(), step);
    return false;
  }
}
