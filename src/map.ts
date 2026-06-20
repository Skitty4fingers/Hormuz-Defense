import * as THREE from 'three';
import { chance, pick, randInt, randRange } from './rng';
import type { RNG } from './rng';
import { oceanTexture, rockTexture, sandTextures, streamTexture } from './textures';

export const COLS = 16;
export const ROWS = 12;
export const CELL = 2;

/**
 * The Strait of Hormuz. Unlike the old procedural island, the coastline is a
 * FIXED authored layout shaped to evoke the strait — Iran's coast to the north,
 * the Musandam peninsula to the south, a desert headland by the ocean exit, and
 * open sea around the margins. Only the difficulty (and a little desert dressing)
 * changes from level to level.
 *
 *   '#' = desert land (buildable shore)   '.' = water (open sea + shipping lane)
 *
 * The shipping lane is carved by WAYPOINTS_GRID: ships leave the oil port in the
 * west, snake through the strait, and sail out into the Gulf of Oman in the SE.
 */
const LAYOUT = [
  '################',
  '################',
  '........########',
  '........########',
  '######..########',
  '######..########',
  '######.......###',
  '######.......###',
  '###########..###',
  '###########.....',
  '##########......',
  '#######.........',
];

// A double-wide shipping lane; the waypoints run down its centreline (fractional
// grid coords so ships sail the middle of the 2-cell channel).
const WAYPOINTS_GRID: [number, number][] = [
  [-1, 2.5], [6.5, 2.5], [6.5, 6.5], [11.5, 6.5], [11.5, 9.5], [16, 9.5],
];

/** Sea surface height; desert tiles rise just above it. */
const WATER_Y = -0.12;

export class GameMap {
  readonly waypoints: THREE.Vector3[] = [];
  readonly totalLength: number;
  readonly spawnPosition: THREE.Vector3;
  readonly basePosition: THREE.Vector3;
  /** Where the coastal fort (the thing whose blockade you defend) stands. */
  readonly fortPosition: THREE.Vector3;

  private root = new THREE.Group();
  private scene: THREE.Scene;
  private segLengths: number[] = [];
  private pathCells = new Set<string>();
  private blockedCells = new Set<string>();
  private occupiedCells = new Set<string>();

  // Coastal fort (formerly the crystal): the blockade strongpoint at the exit.
  private fort!: THREE.Group;
  private fortMat!: THREE.MeshStandardMaterial;
  private fortLight!: THREE.PointLight;
  private fortBase = new THREE.Vector3();
  private flag!: THREE.Mesh;
  private flashTime = 0;
  private fortDead = false;
  private explodeTime = 0;
  private fortDebris: {
    mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; mat: THREE.MeshStandardMaterial;
  }[] = [];

  // Oil port (formerly the portal): where the ships depart.
  private flareMat!: THREE.MeshBasicMaterial;
  private flareLight!: THREE.PointLight;
  private splashes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number }[] = [];
  private buoys: { mesh: THREE.Object3D; phase: number }[] = [];
  private clock = 0;

  constructor(scene: THREE.Scene, rng: RNG) {
    this.scene = scene;
    scene.add(this.root);

    for (const [c, r] of WAYPOINTS_GRID) this.waypoints.push(this.gridToWorld(c, r));
    let total = 0;
    for (let i = 0; i < this.waypoints.length - 1; i++) {
      const len = this.waypoints[i].distanceTo(this.waypoints[i + 1]);
      this.segLengths.push(len);
      total += len;
    }
    this.totalLength = total;
    this.spawnPosition = this.waypoints[0].clone();
    this.basePosition = this.waypoints[this.waypoints.length - 1].clone();
    this.fortPosition = this.gridToWorld(13.4, 8).setY(0);

    this.computePathCells();
    this.buildWater();
    this.buildGround(rng);
    this.buildPort();
    this.buildFort();
    this.buildBoom();
    this.buildDecorations(rng);
  }

  /** Remove every map object from the scene (used on restart/level-up). */
  dispose(): void {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.dispose();
      }
    });
  }

  gridToWorld(col: number, row: number): THREE.Vector3 {
    return new THREE.Vector3((col - (COLS - 1) / 2) * CELL, 0, (row - (ROWS - 1) / 2) * CELL);
  }

  worldToGrid(x: number, z: number): { col: number; row: number } {
    return {
      col: Math.round(x / CELL + (COLS - 1) / 2),
      row: Math.round(z / CELL + (ROWS - 1) / 2),
    };
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && col < COLS && row >= 0 && row < ROWS;
  }

  /** True where the authored layout marks desert land. */
  private isLand(col: number, row: number): boolean {
    return this.inBounds(col, row) && LAYOUT[row][col] === '#';
  }

  isPath(col: number, row: number): boolean {
    return this.pathCells.has(`${col},${row}`);
  }

  canBuild(col: number, row: number): boolean {
    const key = `${col},${row}`;
    return (
      this.isLand(col, row) &&
      !this.pathCells.has(key) &&
      !this.blockedCells.has(key) &&
      !this.occupiedCells.has(key)
    );
  }

  occupy(col: number, row: number): void {
    this.occupiedCells.add(`${col},${row}`);
  }

  free(col: number, row: number): void {
    this.occupiedCells.delete(`${col},${row}`);
  }

  /** Position along the lane at the given travelled distance. */
  pointAt(dist: number, out: THREE.Vector3): THREE.Vector3 {
    let d = Math.max(0, Math.min(dist, this.totalLength));
    for (let i = 0; i < this.segLengths.length; i++) {
      if (d <= this.segLengths[i] || i === this.segLengths.length - 1) {
        const t = this.segLengths[i] === 0 ? 0 : Math.min(d / this.segLengths[i], 1);
        return out.copy(this.waypoints[i]).lerp(this.waypoints[i + 1], t);
      }
      d -= this.segLengths[i];
    }
    return out.copy(this.waypoints[this.waypoints.length - 1]);
  }

  /** A good offshore anchor (along the strait) for the i-th battleship of a wave. */
  bossAnchorDist(index: number): number {
    return this.totalLength * (0.42 + index * 0.07);
  }

  /** Trigger the fort's "taking damage" animation (red flash + shake). */
  flashFort(): void {
    this.flashTime = 0.5;
  }

  /** A ship just departed the oil port: kick a little wake splash + flare flash. */
  portBurst(): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xbfe6ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.5, 20).rotateX(-Math.PI / 2), mat);
    ring.position.copy(this.spawnPosition).setY(WATER_Y + 0.04);
    this.root.add(ring);
    this.splashes.push({ mesh: ring, mat, t: 0 });
  }

  /** Dramatic finale when the fort falls: it crumbles into debris + an oil fire. */
  explodeFort(): void {
    if (this.fortDead) return;
    this.fortDead = true;
    this.explodeTime = 1.2;
    this.fort.visible = false;
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xc9a063, emissive: 0xff5a1e, emissiveIntensity: 2.4,
        roughness: 0.8, metalness: 0.1,
      });
      const shard = new THREE.Mesh(
        new THREE.BoxGeometry(0.2 + Math.random() * 0.3, 0.2 + Math.random() * 0.3, 0.2 + Math.random() * 0.3),
        mat,
      );
      shard.position.copy(this.fortBase);
      this.root.add(shard);
      const a = Math.random() * Math.PI * 2;
      const outv = 3 + Math.random() * 5;
      this.fortDebris.push({
        mesh: shard,
        vel: new THREE.Vector3(Math.cos(a) * outv, 4 + Math.random() * 8, Math.sin(a) * outv),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9,
        ),
        mat,
      });
    }
  }

  /** Idle animation: flowing water, the flare flame, bobbing buoys, the fort. */
  update(dt: number): void {
    this.clock += dt;

    if (this.fortDead) {
      this.explodeTime = Math.max(0, this.explodeTime - dt);
      this.fortLight.color.setHex(0xff8a3c);
      this.fortLight.intensity = 22 + this.explodeTime * 220;
      for (const d of this.fortDebris) {
        d.vel.y -= 16 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.spin.x * dt;
        d.mesh.rotation.y += d.spin.y * dt;
        d.mesh.rotation.z += d.spin.z * dt;
        d.mat.emissiveIntensity = Math.max(0, d.mat.emissiveIntensity - dt * 1.4);
        if (d.mesh.position.y < 0.2) {
          d.mesh.position.y = 0.2;
          d.vel.y = Math.abs(d.vel.y) * 0.35;
          d.vel.x *= 0.6;
          d.vel.z *= 0.6;
        }
      }
    } else {
      // Flag waves; fort holds.
      this.flag.rotation.z = Math.sin(this.clock * 3) * 0.18;
      this.flag.scale.x = 1 + Math.sin(this.clock * 6) * 0.06;
    }

    // Flowing sea: scroll the shared water textures.
    streamTexture().offset.y -= dt * 0.05;
    oceanTexture().offset.x += dt * 0.006;
    oceanTexture().offset.y += dt * 0.004;

    // Oil-port flare flame flicker.
    const flick = 0.7 + Math.random() * 0.3;
    this.flareMat.opacity = 0.65 + flick * 0.35;
    this.flareLight.intensity = 8 + flick * 6;

    // Buoys bob on the swell.
    for (const b of this.buoys) {
      b.mesh.position.y = WATER_Y + 0.18 + Math.sin(this.clock * 2 + b.phase) * 0.08;
      b.mesh.rotation.z = Math.sin(this.clock * 1.6 + b.phase) * 0.12;
    }

    // Expanding port wake rings.
    for (const s of this.splashes) {
      s.t += dt / 0.6;
      const sc = 0.4 + s.t * 2.4;
      s.mesh.scale.set(sc, 1, sc);
      s.mat.opacity = Math.max(0, 0.6 * (1 - s.t));
    }
    this.splashes = this.splashes.filter((s) => {
      if (s.t >= 1) { this.root.remove(s.mesh); s.mesh.geometry.dispose(); s.mat.dispose(); return false; }
      return true;
    });

    if (!this.fortDead) {
      if (this.flashTime > 0) {
        this.flashTime = Math.max(0, this.flashTime - dt);
        const k = this.flashTime / 0.5;
        this.fortMat.emissive.setHex(0x221204).lerp(new THREE.Color(0xff2030), k);
        this.fortMat.emissiveIntensity = 0.3 + k * 2.0;
        this.fort.position.x = this.fortBase.x + (Math.random() - 0.5) * 0.3 * k;
        this.fort.position.z = this.fortBase.z + (Math.random() - 0.5) * 0.3 * k;
      } else {
        this.fortMat.emissive.setHex(0x221204);
        this.fortMat.emissiveIntensity = 0.18;
        this.fort.position.x = this.fortBase.x;
        this.fort.position.z = this.fortBase.z;
      }
    }
  }

  private computePathCells(): void {
    for (let i = 0; i < WAYPOINTS_GRID.length - 1; i++) {
      const [c0, r0] = WAYPOINTS_GRID[i];
      const [c1, r1] = WAYPOINTS_GRID[i + 1];
      const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0));
      for (let s = 0; s <= steps; s++) {
        const c = c0 + Math.sign(c1 - c0) * s;
        const r = r0 + Math.sign(r1 - r0) * s;
        if (this.inBounds(c, r)) this.pathCells.add(`${c},${r}`);
      }
    }
  }

  // ------------------------------------------------------------ terrain

  private buildGround(rng: RNG): void {
    const tileGeo = new THREE.BoxGeometry(CELL, 0.5, CELL);
    const sand = sandTextures();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!this.isLand(c, r)) continue; // water cells show the ocean plane below
        // Smooth, even sand — a touch paler right at the waterline (a beach),
        // no checkerboard, just gentle per-tile variation over the texture.
        const coast = this.touchesWater(c, r);
        const tint = coast ? 0xf2e6c6 : 0xffffff;
        const mat = new THREE.MeshStandardMaterial({
          color: tint, map: pick(rng, sand), roughness: 1,
        });
        mat.color.offsetHSL(0, 0, (rng() - 0.5) * 0.02);
        const tile = new THREE.Mesh(tileGeo, mat);
        tile.position.copy(this.gridToWorld(c, r));
        tile.position.y = -0.25; // top sits at y = 0 (where batteries stand)
        tile.receiveShadow = true;
        this.root.add(tile);
      }
    }
  }

  /** True if any 4-neighbour of a land cell is water (a coastline tile). */
  private touchesWater(c: number, r: number): boolean {
    return !this.isLand(c - 1, r) || !this.isLand(c + 1, r) ||
      !this.isLand(c, r - 1) || !this.isLand(c, r + 1);
  }

  private buildWater(): void {
    // One big sea: the shipping lane and open ocean are simply the water that
    // shows between the raised desert tiles, out to the horizon.
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 360).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x2f6f8f, map: oceanTexture(), roughness: 0.45, metalness: 0.2,
        emissive: 0x07283a, emissiveIntensity: 0.5,
      }),
    );
    water.position.y = WATER_Y;
    water.receiveShadow = true;
    this.root.add(water);
  }

  // ------------------------------------------------------------ oil port (spawn)

  private buildPort(): void {
    const group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x8c9097, roughness: 0.7, metalness: 0.4 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xcdb486, roughness: 0.85 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x6e5636, roughness: 0.9 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x55606b, roughness: 0.6, metalness: 0.5 });

    // Storage-tank farm on the headland behind the lane mouth.
    for (const [tx, tz, tr] of [[-1.0, -1.6, 0.8], [0.7, -1.9, 0.95], [-0.4, -3.0, 0.7]]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr, tr * 1.4, 20), tankMat);
      tank.position.set(tx, tr * 0.7, tz);
      tank.castShadow = true;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr * 0.96, 0.12, 20), steel);
      lid.position.set(tx, tr * 1.4, tz);
      group.add(tank, lid);
    }

    // A flare stack with a flickering flame (lit at the start of the run).
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.6, 12), pipeMat);
    stack.position.set(1.9, 1.3, -2.4);
    stack.castShadow = true;
    group.add(stack);
    this.flareMat = new THREE.MeshBasicMaterial({ color: 0xff7a1e, transparent: true, opacity: 0.9 });
    this.flareMat.color.multiplyScalar(2);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 10), this.flareMat);
    flame.position.set(1.9, 3.0, -2.4);
    group.add(flame);
    this.flareLight = new THREE.PointLight(0xff7a2a, 10, 9);
    this.flareLight.position.set(1.9, 3.1, -2.4);
    group.add(this.flareLight);

    // A jetty/dock reaching out to the lane, with a loading gantry over the water.
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 1.2), deckMat);
    deck.position.set(0.3, 0.02, 0.4);
    group.add(deck);
    for (const gx of [-0.5, 0.8]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6), pipeMat);
      leg.position.set(gx, -0.2, 0.7);
      group.add(leg);
    }
    const gantry = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), steel);
    gantry.position.set(0.9, 0.6, 0.5);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.4), steel);
    arm.position.set(0.9, 1.05, 0.0);
    group.add(gantry, arm);

    group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    group.position.copy(this.gridToWorld(1, 1));
    this.root.add(group);
  }

  // ------------------------------------------------------------ coastal fort (base)

  private buildFort(): void {
    const stoneA = new THREE.MeshStandardMaterial({ color: 0xc9a86d, roughness: 0.95 });
    const stoneB = new THREE.MeshStandardMaterial({ color: 0xb8945a, roughness: 0.95 });
    const group = new THREE.Group();

    // A low sand-stone bastion: a stepped base + a round keep with battlements.
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 2.6), stoneB);
    base.position.y = 0.35;
    group.add(base);
    this.fortMat = new THREE.MeshStandardMaterial({
      color: 0xceb072, emissive: 0x221204, emissiveIntensity: 0.18, roughness: 0.95,
    });
    const keep = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.15, 1.7, 16), this.fortMat);
    keep.position.y = 1.5;
    group.add(keep);
    // Crenellations around the parapet.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.3), stoneA);
      merlon.position.set(Math.cos(a) * 1.0, 2.45, Math.sin(a) * 1.0);
      group.add(merlon);
    }
    // Flagpole + banner on top.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), stoneA);
    pole.position.set(0, 3.1, 0);
    group.add(pole);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0x2e9e6b, emissive: 0x16613f, emissiveIntensity: 0.4, side: THREE.DoubleSide,
    });
    this.flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), flagMat);
    this.flag.position.set(0.37, 3.55, 0);
    group.add(this.flag);

    group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    this.fortBase.copy(this.fortPosition).setY(0);
    group.position.copy(this.fortBase);
    this.fort = group;
    this.root.add(group);

    this.fortLight = new THREE.PointLight(0xffcaa0, 16, 12);
    this.fortLight.position.copy(this.fortBase).setY(3.0);
    this.root.add(this.fortLight);
  }

  /** Buoy boom strung across the lane mouth at the ocean exit. */
  private buildBoom(): void {
    const buoyMat = new THREE.MeshStandardMaterial({
      color: 0xff5a3c, emissive: 0xff3a1e, emissiveIntensity: 0.8, roughness: 0.5,
    });
    const exit = this.basePosition;
    for (let i = -2; i <= 2; i++) {
      const buoy = new THREE.Group();
      const float = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), buoyMat);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), buoyMat);
      top.position.y = 0.28;
      buoy.add(float, top);
      // Strung perpendicular to the lane's final (eastward) heading.
      buoy.position.set(exit.x - 1.6 + Math.abs(i) * 0.2, WATER_Y + 0.18, exit.z + i * 0.9);
      this.root.add(buoy);
      this.buoys.push({ mesh: buoy, phase: i * 1.3 });
    }
  }

  // ------------------------------------------------------------ desert dressing

  /** Palms, oil derricks, rock outcrops + small dressing on the desert shore. */
  private buildDecorations(rng: RNG): void {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 1 });
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x5a8a3a, roughness: 1 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa6905f, roughness: 1 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x6a7079, roughness: 0.6, metalness: 0.5 });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x3c4a3a, roughness: 0.7 });

    let placed = 0;
    let guard = 0;
    while (placed < 14 && guard++ < 400) {
      const c = Math.floor(rng() * COLS);
      const r = Math.floor(rng() * ROWS);
      if (!this.canBuild(c, r)) continue;
      if (this.gridToWorld(c, r).distanceTo(this.fortPosition) < 3.5) continue;

      this.blockedCells.add(`${c},${r}`);
      const group = new THREE.Group();
      const kind = rng();

      if (kind < 0.4) {
        // Date palm: leaning trunk + a crown of fronds.
        const h = randRange(rng, 1.4, 2.1);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, h, 8), trunkMat);
        trunk.position.y = h / 2;
        trunk.rotation.z = randRange(rng, -0.18, 0.18);
        group.add(trunk);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.0, 5), frondMat);
          frond.position.set(Math.cos(a) * 0.45, h, Math.sin(a) * 0.45);
          frond.rotation.z = Math.cos(a) * 1.1;
          frond.rotation.x = -Math.sin(a) * 1.1;
          group.add(frond);
        }
      } else if (kind < 0.7) {
        // Oil derrick: a tapering steel lattice tower.
        const legH = 2.4;
        for (const [lx, lz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, legH, 5), steelMat);
          leg.position.set(lx * 0.7, legH / 2, lz * 0.7);
          leg.rotation.x = lz * 0.18;
          leg.rotation.z = -lx * 0.18;
          group.add(leg);
        }
        for (const by of [0.6, 1.3, 2.0]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.26 - by * 0.05, 0.03, 6, 4), steelMat);
          band.rotation.x = Math.PI / 2;
          band.position.y = by;
          group.add(band);
        }
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 4), steelMat);
        cap.position.y = legH + 0.15;
        group.add(cap);
      } else if (kind < 0.85) {
        // Stacked oil barrels.
        for (let i = 0; i < 3; i++) {
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.6, 12), barrelMat);
          barrel.position.set((i - 1) * 0.5, 0.3, (rng() - 0.5) * 0.3);
          group.add(barrel);
        }
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.6, 12), barrelMat);
        top.position.set(-0.25, 0.9, 0);
        group.add(top);
      } else {
        // Rock outcrop.
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), rockMat);
        rock.position.y = 0.34;
        rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        const pebble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 0), rockMat);
        pebble.position.set(0.55, 0.16, 0.3);
        group.add(rock, pebble);
      }

      group.position.copy(this.gridToWorld(c, r));
      group.traverse((o) => (o.castShadow = true));
      this.root.add(group);
      placed++;
    }

    // Non-blocking dressing: dry scrub tufts + small stones scattered on the sand.
    const scrubMat = new THREE.MeshStandardMaterial({ color: 0x9a8a4a, roughness: 1 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb09467, roughness: 1 });
    for (let i = 0; i < 26; i++) {
      const c = Math.floor(rng() * COLS);
      const r = Math.floor(rng() * ROWS);
      if (!this.isLand(c, r) || this.pathCells.has(`${c},${r}`)) continue;
      const pos = this.gridToWorld(c, r);
      pos.x += (rng() - 0.5) * 1.4;
      pos.z += (rng() - 0.5) * 1.4;
      if (chance(rng, 0.5)) {
        for (let j = 0; j < randInt(rng, 2, 4); j++) {
          const blade = new THREE.Mesh(new THREE.ConeGeometry(0.03, randRange(rng, 0.2, 0.4), 4), scrubMat);
          blade.position.set(pos.x + (rng() - 0.5) * 0.3, 0.16, pos.z + (rng() - 0.5) * 0.3);
          this.root.add(blade);
        }
      } else {
        const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(randRange(rng, 0.1, 0.18), 0), stoneMat);
        stone.position.set(pos.x, 0.08, pos.z);
        this.root.add(stone);
      }
    }
  }
}
