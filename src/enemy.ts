import * as THREE from 'three';
import type { EnemySpec } from './config';
import type { GameMap } from './map';

const _tmp = new THREE.Vector3();
const _invParent = new THREE.Quaternion();

/** A battleship holds station offshore for at least this long before it can be
 *  driven off by clearing its escorts (it can still be forced off early by fire). */
const BOSS_MIN_ANCHOR = 9;

/** Per-instance stat multipliers from wave scaling + wave modifiers. */
export interface EnemyOpts {
  hpMult: number;
  speedMult: number;
  armorBonus: number;
  regenBonus: number;
  rewardMult: number;
}

function makeBossLabel(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(20, 30, 44, 0.88)';
  ctx.beginPath();
  ctx.roundRect(6, 8, 308, 64, 14);
  ctx.fill();
  ctx.strokeStyle = '#7fb0ff';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#dcecff';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('US NAVY', 160, 42);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false,
  }));
  sprite.scale.set(2.8, 0.7, 1);
  return sprite;
}

type BossState = 'approach' | 'anchored' | 'leaving';

export class Enemy {
  readonly spec: EnemySpec;
  readonly group = new THREE.Group();
  /** Height of the body's centre — projectiles aim here. */
  readonly hitY: number;
  /** Oil granted on kill (after modifier scaling). */
  readonly reward: number;
  readonly armor: number;
  /** Fractional reduction applied to missile-salvo damage, 0-1. */
  readonly lightningResist: number;
  /** US Navy battleship — anchors offshore, shells your batteries, can't be sunk. */
  readonly isBoss: boolean;

  hp: number;
  maxHp: number;
  /** Distance travelled along the lane; also used for "first" targeting priority. */
  dist = 0;
  alive = true;
  reachedEnd = false;

  // Battleship state.
  private bossState: BossState = 'approach';
  private anchorDist = Infinity;
  private anchorClock = 0;
  /** Set true once fire drives the battleship's HP to zero (forces early retreat). */
  suppressed = false;
  /** Battleship shelling timer (seconds until the next salvo); driven by the Game. */
  bombardCooldown = 0;

  private speedMult: number;
  private regenRate: number;
  private slowTimer = 0;
  private slowFactor = 1;
  private exposedMult = 1;
  private bodyMat: THREE.MeshStandardMaterial;
  private baseColor: THREE.Color;
  private hpBar = new THREE.Group();
  private hpFill: THREE.Mesh;
  private hpFillMat: THREE.MeshBasicMaterial;

  constructor(spec: EnemySpec, opts: EnemyOpts) {
    this.spec = spec;
    this.isBoss = spec.shape === 'boss';
    this.maxHp = Math.round(spec.hp * opts.hpMult);
    this.hp = this.maxHp;
    this.speedMult = opts.speedMult;
    this.armor = (spec.armor ?? 0) + opts.armorBonus;
    this.regenRate = (spec.regen ?? 0) + opts.regenBonus;
    this.lightningResist = spec.lightningResist ?? 0;
    this.reward = Math.max(1, Math.round(spec.reward * opts.rewardMult));

    this.baseColor = new THREE.Color(spec.color);
    this.bodyMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.65, metalness: 0.25 });
    const { body, bodyY } = this.buildBody(spec);
    this.hitY = bodyY;
    this.group.add(body);

    // Billboarded health bar: black backing + left-anchored fill.
    const barW = Math.max(1.3, spec.size * 1.5);
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(barW, 0.18),
      new THREE.MeshBasicMaterial({ color: 0x10141f }),
    );
    const fillGeo = new THREE.PlaneGeometry(barW - 0.06, 0.11);
    fillGeo.translate((barW - 0.06) / 2, 0, 0.01); // origin at left edge so scale.x shrinks rightwards
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: 0x44dd55 });
    this.hpFill = new THREE.Mesh(fillGeo, this.hpFillMat);
    this.hpFill.position.x = -(barW - 0.06) / 2;
    this.hpBar.add(bg, this.hpFill);
    this.hpBar.position.y = bodyY * 2 + 0.8;
    this.group.add(this.hpBar);

    if (this.isBoss) {
      const label = makeBossLabel();
      label.position.y = bodyY * 2 + 1.6;
      this.group.add(label);
    }
  }

  // ------------------------------------------------------------ ship hulls

  /** A waterline hull: a long flat deck (aft ~70%) that tapers to a sharp prow at
   *  the bow (forward ~30%, +z forward). Cargo sits on the flat deck, clear of the
   *  prow. The aft end and bow tip keep the same extents whatever the bow length. */
  private hull(len: number, beam: number, depth: number, mat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const main = new THREE.Mesh(new THREE.BoxGeometry(beam, depth, len * 0.72), mat);
    main.position.z = -len * 0.07; // flat deck spans z ∈ [-0.43, +0.29]·len
    g.add(main);
    const bowGeo = new THREE.ConeGeometry(beam * 0.5, len * 0.28, 4);
    bowGeo.rotateX(Math.PI / 2); // apex toward +z (the bow points forward)
    bowGeo.rotateZ(Math.PI / 4); // square the base to the hull
    const bow = new THREE.Mesh(bowGeo, mat);
    bow.position.z = len * 0.43; // base at +0.29·len, apex at +0.57·len
    g.add(bow);
    const stern = new THREE.Mesh(new THREE.BoxGeometry(beam, depth, len * 0.07), mat);
    stern.position.z = -len * 0.42;
    g.add(stern);
    return g;
  }

  /** Distinct ship silhouette per archetype, all from primitives. Bow faces +z. */
  private buildBody(spec: EnemySpec): { body: THREE.Group; bodyY: number } {
    const s = spec.size;
    const body = new THREE.Group();
    let bodyY: number;
    const darker = new THREE.MeshStandardMaterial({
      color: this.baseColor.clone().multiplyScalar(0.55), roughness: 0.8,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: this.baseColor.clone().multiplyScalar(1.25), roughness: 0.7,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9fd4ff, emissive: 0x2a4a66, emissiveIntensity: 0.6, roughness: 0.3,
    });

    switch (spec.shape) {
      case 'cone': { // Speedboat: small, sharp, fast
        const h = this.hull(s * 2.4, s * 0.8, s * 0.45, this.bodyMat);
        h.position.y = s * 0.18;
        body.add(h);
        bodyY = s * 0.4;
        // Low windscreen.
        const screen = new THREE.Mesh(new THREE.BoxGeometry(s * 0.6, s * 0.28, s * 0.1), glassMat);
        screen.position.set(0, s * 0.5, s * 0.1);
        body.add(screen);
        break;
      }
      case 'swarm': { // Drone Skiff: tiny open boat
        const h = this.hull(s * 2.0, s * 1.0, s * 0.5, this.bodyMat);
        h.position.y = s * 0.2;
        body.add(h);
        bodyY = s * 0.4;
        const core = new THREE.Mesh(new THREE.SphereGeometry(s * 0.3, 10, 8),
          new THREE.MeshStandardMaterial({ color: 0xfff1a8, emissive: 0xffd24d, emissiveIntensity: 1.6 }));
        core.position.y = s * 0.55;
        body.add(core);
        break;
      }
      case 'sphere': { // Oil Tanker: enormous, long, low, pipe-laden deck
        const h = this.hull(s * 4.8, s * 1.5, s * 0.7, this.bodyMat);
        h.position.y = s * 0.2;
        body.add(h);
        bodyY = s * 0.55;
        // Deck manifold: a row of round tank domes along the flat deck (clear of the prow).
        const domeMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.85 });
        for (let i = 0; i < 5; i++) {
          const dome = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.3, s * 0.3, s * 0.22, 14), domeMat);
          dome.position.set(0, s * 0.62, (i - 2) * s * 0.525);
          body.add(dome);
        }
        // Aft bridge/superstructure + funnel.
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(s * 1.1, s * 0.7, s * 0.7), deckMat);
        bridge.position.set(0, s * 0.75, -s * 1.7);
        const funnel = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.18, s * 0.22, s * 0.5, 10), darker);
        funnel.position.set(0, s * 1.25, -s * 1.9);
        body.add(bridge, funnel);
        break;
      }
      case 'armored': { // Container Ship: long hull stacked with containers (the "armor")
        const h = this.hull(s * 4.6, s * 1.4, s * 0.7, this.bodyMat);
        h.position.y = s * 0.2;
        body.add(h);
        bodyY = s * 0.7;
        const palette = [0xb5483a, 0x2f6f9e, 0xd8a13a, 0x3d8a5a, 0x8a8f99];
        // Five bays of containers on the flat deck (clear of the prow and the bridge).
        for (let row = 0; row < 5; row++) {
          for (let col = -1; col <= 1; col++) {
            for (let lvl = 0; lvl < 2; lvl++) {
              const cmat = new THREE.MeshStandardMaterial({
                color: palette[(row + col + lvl + 5) % palette.length], roughness: 0.7,
              });
              const box = new THREE.Mesh(new THREE.BoxGeometry(s * 0.36, s * 0.3, s * 0.5), cmat);
              box.position.set(col * s * 0.4, s * 0.55 + lvl * s * 0.32, (row - 2) * s * 0.5);
              body.add(box);
            }
          }
        }
        // Aft bridge.
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(s * 1.1, s * 0.8, s * 0.6), deckMat);
        bridge.position.set(0, s * 0.85, -s * 1.5);
        body.add(bridge);
        break;
      }
      case 'regen': { // Repair Tender: white hull, green cross, crane, repair drones
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.7 });
        const h = this.hull(s * 2.6, s * 1.2, s * 0.6, whiteMat);
        h.position.y = s * 0.2;
        body.add(h);
        bodyY = s * 0.6;
        const house = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, s * 0.6, s * 1.0), whiteMat);
        house.position.set(0, s * 0.7, -s * 0.2);
        body.add(house);
        // Green cross panel.
        const crossMat = new THREE.MeshStandardMaterial({ color: 0x2ecc71, emissive: 0x1f8f4f, emissiveIntensity: 0.6 });
        const cv = new THREE.Mesh(new THREE.BoxGeometry(s * 0.12, s * 0.4, s * 0.04), crossMat);
        const ch = new THREE.Mesh(new THREE.BoxGeometry(s * 0.4, s * 0.12, s * 0.04), crossMat);
        cv.position.set(0, s * 0.85, s * 0.31); ch.position.set(0, s * 0.85, s * 0.31);
        body.add(cv, ch);
        // A deck crane.
        const crane = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.05, s * 0.05, s * 0.7, 6), darker);
        crane.position.set(s * 0.3, s * 0.9, s * 0.5);
        crane.rotation.z = 0.5;
        body.add(crane);
        // Orbiting "repair drone" lights (the heal indicator).
        const orbMat = new THREE.MeshStandardMaterial({ color: 0x6dff9e, emissive: 0x2ecc71, emissiveIntensity: 1.6 });
        for (let i = 0; i < 3; i++) {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), orbMat);
          const a = (i / 3) * Math.PI * 2;
          orb.position.set(Math.cos(a) * s * 0.8, bodyY + 0.3, Math.sin(a) * s * 0.8);
          body.add(orb);
        }
        break;
      }
      case 'boss': { // US Navy battleship: long grey hull, superstructure, gun turrets
        const navy = new THREE.MeshStandardMaterial({ color: 0x4a5562, roughness: 0.55, metalness: 0.4 });
        const h = this.hull(s * 3.8, s * 1.4, s * 0.8, navy);
        h.position.y = s * 0.22;
        body.add(h);
        bodyY = s * 0.85;
        // Stacked superstructure amidships.
        const deckMatN = new THREE.MeshStandardMaterial({ color: 0x5a6573, roughness: 0.6, metalness: 0.35 });
        const sup1 = new THREE.Mesh(new THREE.BoxGeometry(s * 1.0, s * 0.6, s * 1.2), deckMatN);
        sup1.position.set(0, s * 0.8, -s * 0.1);
        const sup2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.7, s * 0.5, s * 0.7), deckMatN);
        sup2.position.set(0, s * 1.25, -s * 0.1);
        body.add(sup1, sup2);
        // Lattice mast + radar.
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.05, s * 0.06, s * 1.0, 6), darker);
        mast.position.set(0, s * 1.9, -s * 0.1);
        const radar = new THREE.Mesh(new THREE.BoxGeometry(s * 0.5, s * 0.12, s * 0.06), deckMatN);
        radar.position.set(0, s * 2.2, -s * 0.1);
        body.add(mast, radar);
        // Main gun turrets fore & aft, each with twin barrels.
        const turretMat = new THREE.MeshStandardMaterial({ color: 0x3c4651, roughness: 0.5, metalness: 0.45 });
        for (const tz of [s * 1.1, -s * 1.25]) {
          const turret = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.32, s * 0.36, s * 0.3, 12), turretMat);
          turret.position.set(0, s * 0.62, tz);
          body.add(turret);
          for (const bx of [-0.1, 0.1]) {
            const barrel = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.05, s * 0.05, s * 0.8, 8), turretMat);
            barrel.rotation.x = Math.PI / 2;
            barrel.position.set(bx * s, s * 0.66, tz + Math.sign(tz) * s * 0.55);
            body.add(barrel);
          }
        }
        // Hull "number" stripe glow so it reads as a warship at a glance.
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(s * 0.06, s * 0.3, s * 0.06),
          new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xbcd6ff, emissiveIntensity: 0.5 }));
        stripe.position.set(s * 0.7, s * 0.4, s * 1.7);
        body.add(stripe);
        break;
      }
      default: { // Patrol Boat (box): small workmanlike craft with a cabin + gun
        const h = this.hull(s * 2.4, s * 1.0, s * 0.55, this.bodyMat);
        h.position.y = s * 0.2;
        body.add(h);
        bodyY = s * 0.5;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(s * 0.7, s * 0.45, s * 0.8), deckMat);
        cabin.position.set(0, s * 0.65, -s * 0.2);
        const window = new THREE.Mesh(new THREE.BoxGeometry(s * 0.72, s * 0.2, s * 0.5), glassMat);
        window.position.set(0, s * 0.78, -s * 0.2);
        body.add(cabin, window);
        // A small bow gun.
        const gun = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.04, s * 0.04, s * 0.5, 6), darker);
        gun.rotation.x = Math.PI / 2;
        gun.position.set(0, s * 0.55, s * 0.8);
        body.add(gun);
      }
    }

    body.traverse((o) => (o.castShadow = true));
    return { body, bodyY };
  }

  // ------------------------------------------------------------ battleship API

  /** Tell a newly-spawned battleship where along the strait to hold station. */
  setAnchor(dist: number): void {
    this.anchorDist = dist;
  }

  get anchored(): boolean {
    return this.bossState === 'anchored';
  }

  /** True once it has shelled the coast long enough to be driven off by escort-clear. */
  get canDepart(): boolean {
    return this.bossState === 'anchored' && this.anchorClock >= BOSS_MIN_ANCHOR;
  }

  /** Weigh anchor and steam off the map (escorts cleared, or suppressed by fire). */
  depart(): void {
    if (this.bossState === 'anchored') this.bossState = 'leaving';
  }

  applySlow(factor: number, duration: number, exposeMult = 1): void {
    if (this.isBoss) return; // a warship doesn't get bogged down by an oil slick
    this.slowFactor = Math.min(this.slowFactor, factor);
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.exposedMult = Math.max(this.exposedMult, exposeMult);
    this.bodyMat.color.copy(this.baseColor).lerp(new THREE.Color(0x9bd8ff), 0.45);
  }

  /** Applies armor, then damage. Returns the damage dealt (battleships never die). */
  takeDamage(dmg: number, pierce = 0): { applied: number; killed: boolean } {
    if (!this.alive) return { applied: 0, killed: false };
    const ampDmg = Math.round(dmg * this.exposedMult);
    const armor = Math.max(0, this.armor - pierce);
    const applied = Math.round(Math.max(ampDmg - armor, ampDmg * 0.25));
    this.hp -= applied;
    if (this.isBoss) {
      // Damaged but never sunk: drive its HP to zero to force an early retreat.
      if (this.hp <= 0) { this.hp = 0; this.suppressed = true; }
      this.refreshHpBar();
      return { applied, killed: false };
    }
    this.refreshHpBar();
    if (this.hp <= 0) {
      this.alive = false;
      return { applied, killed: true };
    }
    return { applied, killed: false };
  }

  private refreshHpBar(): void {
    const frac = Math.max(Math.min(this.hp / this.maxHp, 1), 0);
    this.hpFill.scale.x = Math.max(frac, 0.0001);
    this.hpFillMat.color.setHSL(frac * 0.33, 0.9, 0.5); // green -> yellow -> red
  }

  update(dt: number, map: GameMap): void {
    if (!this.alive) return;

    if (this.regenRate > 0 && this.hp < this.maxHp && !this.suppressed) {
      this.hp = Math.min(this.maxHp, this.hp + this.regenRate * dt);
      this.refreshHpBar();
    }

    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) {
        this.slowFactor = 1;
        this.exposedMult = 1;
        this.bodyMat.color.copy(this.baseColor);
      }
    }

    if (this.isBoss) {
      if (this.bossState === 'approach') {
        this.dist += this.spec.speed * this.speedMult * dt;
        if (this.dist >= this.anchorDist) { this.dist = this.anchorDist; this.bossState = 'anchored'; }
      } else if (this.bossState === 'anchored') {
        this.anchorClock += dt;
      } else { // leaving: steam off the map faster, then despawn (never leaks)
        this.dist += this.spec.speed * this.speedMult * 1.5 * dt;
        if (this.dist >= map.totalLength) {
          this.reachedEnd = true;
          this.alive = false;
          return;
        }
      }
    } else {
      this.dist += this.spec.speed * this.speedMult * this.slowFactor * dt;
      if (this.dist >= map.totalLength) {
        this.reachedEnd = true;
        this.alive = false;
        return;
      }
    }

    map.pointAt(this.dist, this.group.position);
    // Face direction of travel (bow forward).
    map.pointAt(Math.min(this.dist + 0.5, map.totalLength), _tmp);
    _tmp.sub(this.group.position);
    if (_tmp.lengthSq() > 1e-6) this.group.rotation.y = Math.atan2(_tmp.x, _tmp.z);
  }

  /** Keep the health bar facing the camera (called every rendered frame). */
  faceCamera(camera: THREE.Camera): void {
    _invParent.copy(this.group.quaternion).invert();
    this.hpBar.quaternion.copy(_invParent).multiply(camera.quaternion);
  }
}
