import * as THREE from 'three';
import { levelDamage, levelFireRate, levelRange, MAX_LEVEL, upgradeCost } from './config';
import type { TowerSpec } from './config';
import type { Enemy } from './enemy';

export interface TowerMesh {
  group: THREE.Group;
  head: THREE.Group;
  muzzle: THREE.Object3D;
  pillar: THREE.Mesh;
}

/**
 * Builds the visual for a coastal battery from primitives.
 * Shared by live batteries and the translucent placement ghost.
 * Each weapon's barrels are baked to point along +Z (the head's lookAt forward).
 */
export function buildTowerMesh(spec: TowerSpec): TowerMesh {
  const group = new THREE.Group();
  const std = (color: number, opts: Record<string, unknown> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...opts });
  const accent = std(spec.color, { emissive: spec.color, emissiveIntensity: 0.6, metalness: 0.3 });
  const dark = std(0x394150, { metalness: 0.3 });
  const steel = std(0x6b7079, { metalness: 0.5, roughness: 0.5 });
  const olive = std(0x4d5640, { metalness: 0.2 });
  const sand = std(0xc9b083);

  // Shore emplacement: a low concrete pad ringed with sandbags.
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.92, 0.36, 6), std(0x9c9484));
  base.position.y = 0.18;
  group.add(base);
  const bagGeo = new THREE.SphereGeometry(0.16, 8, 6);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const bag = new THREE.Mesh(bagGeo, sand);
    bag.position.set(Math.cos(a) * 0.8, 0.34, Math.sin(a) * 0.8);
    bag.scale.set(1.25, 0.8, 1);
    group.add(bag);
  }
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 0.62, 12), steel);
  pillar.position.y = 0.62;

  const head = new THREE.Group();
  head.position.y = 1.1;
  const muzzle = new THREE.Object3D();

  const barrelGeo = (radius: number, length: number) => {
    const g = new THREE.CylinderGeometry(radius, radius, length, 10);
    g.rotateX(Math.PI / 2);
    return g;
  };

  switch (spec.id) {
    case 'rapid': { // CIWS / Phalanx: white radar dome + a gatling barrel cluster
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        std(0xe8eef2, { roughness: 0.6 }));
      dome.position.y = 0.05;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.22, 12), olive);
      collar.position.set(0, 0.02, 0.34);
      collar.rotation.x = Math.PI / 2;
      const cluster = new THREE.Mesh(barrelGeo(0.16, 0.5), dark);
      cluster.position.set(0, 0.02, 0.62);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const b = new THREE.Mesh(barrelGeo(0.035, 0.6), steel);
        b.position.set(Math.cos(a) * 0.09, 0.02 + Math.sin(a) * 0.09, 0.66);
        head.add(b);
      }
      muzzle.position.set(0, 0.02, 0.95);
      head.add(dome, collar, cluster);
      break;
    }
    case 'sniper': { // Coastal railgun: twin rails with a glowing slug channel
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.5), dark);
      for (const rx of [-0.1, 0.1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 1.7), steel);
        rail.position.set(rx, 0.05, 0.85);
        head.add(rail);
      }
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 1.6), accent);
      glow.position.set(0, 0.05, 0.85);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.18), accent);
      tip.position.set(0, 0.05, 1.7);
      muzzle.position.set(0, 0.05, 1.8);
      head.add(cradle, glow, tip);
      break;
    }
    case 'frost': { // Oil-slick sprayer: a tank + a wide spray nozzle
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.5, 14), std(0x2c2c2c));
      tank.rotation.z = Math.PI / 2;
      tank.position.y = 0.05;
      const neck = new THREE.Mesh(barrelGeo(0.1, 0.5), steel);
      neck.position.set(0, 0.05, 0.45);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.26, 0.3, 12), accent);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(0, 0.05, 0.78);
      muzzle.position.set(0, 0.1, 0.95);
      head.add(tank, neck, nozzle);
      break;
    }
    case 'cannon': { // Shore howitzer: a heavy angled barrel + recoil sleeve
      const breech = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.55), olive);
      const barrel = new THREE.Mesh(barrelGeo(0.16, 1.0), dark);
      barrel.position.set(0, 0.12, 0.55);
      barrel.rotation.x = -0.32; // elevated for lobbing shells
      const sleeve = new THREE.Mesh(barrelGeo(0.21, 0.4), steel);
      sleeve.position.set(0, 0.07, 0.35);
      sleeve.rotation.x = -0.32;
      const muzzleBrake = new THREE.Mesh(barrelGeo(0.2, 0.16), steel);
      muzzleBrake.position.set(0, 0.42, 1.02);
      muzzleBrake.rotation.x = -0.32;
      muzzle.position.set(0, 0.46, 1.12);
      head.add(breech, barrel, sleeve, muzzleBrake);
      break;
    }
    case 'lightning': { // Missile battery: a boxed launcher with a bank of tubes
      const boxL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.62), olive);
      boxL.position.y = 0.05;
      head.add(boxL);
      for (const tx of [-0.16, 0, 0.16]) {
        for (const ty of [-0.12, 0.12]) {
          const tube = new THREE.Mesh(barrelGeo(0.08, 0.5), dark);
          tube.position.set(tx, 0.05 + ty, 0.42);
          head.add(tube);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 8), accent);
          cap.rotation.x = Math.PI / 2;
          cap.position.set(tx, 0.05 + ty, 0.66);
          head.add(cap);
        }
      }
      muzzle.position.set(0, 0.05, 0.7);
      break;
    }
    default: { // Deck gun: a naval turret with a single medium barrel
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.4, 14), olive);
      turret.position.y = 0.0;
      const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.3), olive);
      mantlet.position.set(0, 0.05, 0.25);
      const barrel = new THREE.Mesh(barrelGeo(0.09, 0.95), dark);
      barrel.position.set(0, 0.08, 0.7);
      const tip = new THREE.Mesh(barrelGeo(0.12, 0.16), accent);
      tip.position.set(0, 0.08, 1.12);
      muzzle.position.set(0, 0.08, 1.2);
      head.add(turret, mantlet, barrel, tip);
    }
  }

  head.add(muzzle);
  group.add(pillar, head);
  group.traverse((o) => (o.castShadow = true));
  return { group, head, muzzle, pillar };
}

export class Tower {
  readonly spec: TowerSpec;
  readonly col: number;
  readonly row: number;
  readonly group: THREE.Group;
  kills = 0;
  level = 1;
  /** Total gold spent on this tower (purchase + upgrades), used for sell refunds. */
  invested: number;

  // Run-mutator stat multipliers (1 = unmodified). The Game keeps these in sync
  // with the active mutator set on every tower.
  damageMult = 1;
  rangeMult = 1;
  fireRateMult = 1;
  /** Flat enemy armor this tower ignores per hit. */
  armorPierce = 0;

  private head: THREE.Group;
  private muzzle: THREE.Object3D;
  private cooldown = 0;

  constructor(spec: TowerSpec, position: THREE.Vector3, col: number, row: number) {
    this.spec = spec;
    this.col = col;
    this.row = row;
    this.invested = spec.cost;
    const mesh = buildTowerMesh(spec);
    this.group = mesh.group;
    this.head = mesh.head;
    this.muzzle = mesh.muzzle;
    this.group.position.copy(position);
  }

  // Leveled stats (with active run-mutator multipliers folded in).
  get damage(): number { return Math.round(levelDamage(this.spec, this.level) * this.damageMult); }
  get range(): number { return levelRange(this.spec, this.level) * this.rangeMult; }
  get fireRate(): number { return levelFireRate(this.spec, this.level) * this.fireRateMult; }
  get upgradePrice(): number | null {
    return this.level >= MAX_LEVEL ? null : upgradeCost(this.spec, this.level);
  }
  /** Missile battery only: missiles launched per salvo (Lv.1 = 1, +1 per level). */
  get missileCount(): number {
    return this.spec.missiles ? this.spec.missiles + (this.level - 1) : 0;
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  /** Applies the next level: stats via getters, visuals via a glowing ring. */
  upgrade(): void {
    if (this.level >= MAX_LEVEL) return;
    this.invested += this.upgradePrice ?? 0;
    this.level++;
    // A plain dark gunmetal rank-ring (no glow) so upgrades read as reinforcement,
    // not magic.
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.06, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.55, metalness: 0.6 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.62 + 0.28 * (this.level - 2);
    this.group.add(ring);
    this.group.scale.setScalar(1 + 0.07 * (this.level - 1));
  }

  getMuzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.muzzle.getWorldPosition(out);
  }

  update(
    dt: number,
    enemies: Enemy[],
    fire: (tower: Tower, target: Enemy) => void,
    rateMult: number,
  ): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    const target = this.findTarget(enemies);
    if (!target) return;

    // Aim: yaw only, keep the head level.
    const p = target.group.position;
    this.head.lookAt(p.x, this.group.position.y + this.head.position.y, p.z);

    if (this.cooldown === 0) {
      fire(this, target);
      this.cooldown = 1 / (this.fireRate * rateMult);
    }
  }

  /** "First" targeting: the in-range enemy furthest along the path. */
  private findTarget(enemies: Enemy[]): Enemy | null {
    let best: Enemy | null = null;
    const r2 = this.range * this.range;
    for (const e of enemies) {
      if (!e.alive) continue;
      const dx = e.group.position.x - this.group.position.x;
      const dz = e.group.position.z - this.group.position.z;
      if (dx * dx + dz * dz > r2) continue;
      if (!best || e.dist > best.dist) best = e;
    }
    return best;
  }
}
