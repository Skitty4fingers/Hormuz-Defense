// Central game balance data: coastal batteries, upgrades, ships, abilities, economy.
// (Internal ids stay stable — basic/rapid/sniper/frost/cannon/lightning for
// batteries, grunt/runner/swarm/tank/armored/regen/boss for ships — so only the
// display names changed in the Strait of Hormuz re-theme.)

export interface TowerSpec {
  id: string;
  name: string;
  cost: number;
  range: number;
  damage: number;
  /** Shots per second. */
  fireRate: number;
  /** World units per second. 0 means an instant hitscan beam. */
  projectileSpeed: number;
  color: number;
  /** Area damage radius on impact (cannon, frost). */
  splashRadius?: number;
  /** Multiplier applied to enemy speed while slowed (frost). */
  slowFactor?: number;
  slowDuration?: number;
  /** Missile battery: missiles fired per salvo at Lv.1 (+1 per level). */
  missiles?: number;
  /** Frost: damage multiplier applied to enemies while they are slowed/exposed. */
  exposesMult?: number;
  /** Short tagline shown in the instructions panel. */
  role?: string;
  weakness?: string;
  description: string;
}

export const TOWER_TYPES: TowerSpec[] = [
  {
    id: 'basic', name: 'Deck Gun', cost: 250, range: 6, damage: 140, fireRate: 1.2,
    projectileSpeed: 18, color: 0x4aa3ff,
    role: 'Reliable all-rounder', weakness: 'Master of none',
    description: 'A dependable naval deck gun — balanced range, damage and fire rate.',
  },
  {
    id: 'rapid', name: 'CIWS', cost: 400, range: 4.5, damage: 50, fireRate: 5,
    projectileSpeed: 24, color: 0x2dd4bf,
    role: 'Shreds fast small craft', weakness: 'Rounds bounce off hull armor',
    description: 'Phalanx close-in gatling. Tears through speedboats; useless against armor.',
  },
  {
    id: 'sniper', name: 'Railgun', cost: 650, range: 13, damage: 600, fireRate: 0.45,
    projectileSpeed: 0, color: 0xa78bfa,
    role: 'Long-range hull-piercer', weakness: 'Slow, single-target',
    description: 'Coastal railgun: huge range, hypersonic slug. Punches clean through armor.',
  },
  {
    id: 'frost', name: 'Oil Slick', cost: 500, range: 5.5, damage: 60, fireRate: 1.4,
    projectileSpeed: 16, color: 0x7dd3fc,
    splashRadius: 2.6, slowFactor: 0.5, slowDuration: 2.5, exposesMult: 1.3,
    role: 'AOE slow + expose support', weakness: 'Low direct damage',
    description: 'Floods the lane with oil: slows a cluster to 50% speed and marks them (+30% damage taken).',
  },
  {
    id: 'cannon', name: 'Howitzer', cost: 850, range: 5.5, damage: 380, fireRate: 0.65,
    projectileSpeed: 14, color: 0xf59e0b, splashRadius: 2.8,
    role: 'Splash vs convoys', weakness: 'Short range, slow reload',
    description: 'Shore howitzer lobbing splash shells. Great against skiff swarms and hordes.',
  },
  {
    id: 'lightning', name: 'Missile Battery', cost: 1100, range: 7, damage: 240, fireRate: 0.8,
    projectileSpeed: 22, color: 0xffe14d, missiles: 1,
    role: 'Fires a homing missile barrage', weakness: 'Pricey; spreads its damage',
    description: 'Launches a barrage of guided missiles — 1 at Lv.1, +1 per level (up to 5).',
  },
];

// ---------------------------------------------------------------- upgrades

export const MAX_LEVEL = 5;

export function upgradeCost(spec: TowerSpec, currentLevel: number): number {
  return Math.round(spec.cost * 1.0 * currentLevel);
}

export function levelDamage(spec: TowerSpec, level: number): number {
  return Math.round(spec.damage * Math.pow(1.32, level - 1));
}

export function levelRange(spec: TowerSpec, level: number): number {
  return spec.range + 0.6 * (level - 1);
}

export function levelFireRate(spec: TowerSpec, level: number): number {
  return spec.fireRate * Math.pow(1.14, level - 1);
}

// ---------------------------------------------------------------- enemies

export interface EnemySpec {
  id: string;
  name: string;
  hp: number;
  speed: number;
  reward: number;
  livesCost: number;
  color: number;
  size: number;
  shape: 'box' | 'cone' | 'sphere' | 'swarm' | 'armored' | 'regen' | 'boss';
  /** Flat damage reduction per hit (min 25% of the hit still lands). */
  armor?: number;
  /** HP regenerated per second. */
  regen?: number;
  /** Fractional damage reduction from missile-salvo hits, 0-1. */
  lightningResist?: number;
  /** Instructions-panel copy. */
  trait?: string;
  counter?: string;
}

export const ENEMY_TYPES: Record<string, EnemySpec> = {
  grunt:   { id: 'grunt',   name: 'Patrol Boat', hp: 600, speed: 2.2, reward: 30, livesCost: 1, color: 0x5a6b7a, size: 0.8,  shape: 'box',
             trait: 'Standard transit craft', counter: 'Any battery handles them' },
  runner:  { id: 'runner',  name: 'Speedboat',   hp: 340, speed: 4.2, reward: 30, livesCost: 1, color: 0xe67e22, size: 0.7,  shape: 'cone',
             trait: 'Very fast, lightly built', counter: 'Oil Slick + CIWS' },
  swarm:   { id: 'swarm',   name: 'Drone Skiff', hp: 180, speed: 3.4, reward: 10, livesCost: 1, color: 0xf1c40f, size: 0.45, shape: 'swarm',
             trait: 'Tiny, runs in packs', counter: 'Howitzer / Missile splash' },
  tank:    { id: 'tank',    name: 'Oil Tanker',  hp: 3000, speed: 1.3, reward: 90, livesCost: 2, color: 0xb5651d, size: 1.15, shape: 'sphere',
             trait: 'Massive hull, slow, costs 2 blockade', counter: 'Railgun + sustained fire' },
  armored: { id: 'armored', name: 'Container Ship', hp: 1700, speed: 1.8, reward: 80, livesCost: 1, color: 0x8492a8, size: 0.9, shape: 'armored', armor: 50,
             trait: 'Stacked containers blunt small hits', counter: 'Railgun / high per-hit damage' },
  regen:   { id: 'regen',   name: 'Repair Tender', hp: 2100, speed: 1.9, reward: 80, livesCost: 1, color: 0x27ae60, size: 0.95, shape: 'regen', regen: 70, lightningResist: 0.5,
             trait: 'Patches its own hull; shrugs off 50% missile damage', counter: 'Burst it down with guns, not missiles' },
  boss:    { id: 'boss',    name: 'WARSHIP', hp: 14000, speed: 1.05, reward: 900, livesCost: 0, color: 0x4a5562, size: 1.7, shape: 'boss', armor: 30, regen: 80,
             trait: 'US Navy destroyer — anchors offshore & shells your batteries; cannot be sunk', counter: 'Sink its escorts to drive it off; burst it to force an early retreat' },
};

// ---------------------------------------------------------------- abilities

export interface AbilitySpec {
  id: string;
  name: string;
  manaCost: number;
  cooldown: number;
  /** Gold cost to unlock the ability (it starts locked). */
  unlockCost: number;
  color: string;
  key: string;
  icon: string;
  description: string;
}

export const ABILITIES: AbilitySpec[] = [
  {
    id: 'meteor', name: 'Air Strike', manaCost: 100, cooldown: 45, unlockCost: 100,
    color: '#ff7a3c', key: 'Q', icon: '✈',
    description: 'Click the strait to call in a jet air strike for heavy area damage. Upgrades grow the blast.',
  },
  {
    id: 'heal', name: 'Reinforce', manaCost: 70, cooldown: 45, unlockCost: 100,
    color: '#3ecf6e', key: 'W', icon: '✚',
    description: 'Shore up the blockade, restoring integrity. Upgrades repair more.',
  },
  {
    id: 'frenzy', name: 'Battle Stations', manaCost: 110, cooldown: 45, unlockCost: 100,
    color: '#62a0ff', key: 'E', icon: '⚡',
    description: 'All batteries fire much faster for a few seconds. Upgrades boost rate and duration.',
  },
];

export const ABILITY_MAX_LEVEL = 5;

const round100 = (x: number): number => Math.round(x / 100) * 100;

/**
 * Gold to upgrade an ability from `level` to `level+1`. Geometric and wide:
 * with a 100g unlock, the level-4→5 upgrade costs ~100,000g (rounded to 100).
 * 100 (unlock) → 600 → 3,200 → 17,800 → 100,000.
 */
export function abilityUpgradeCost(spec: AbilitySpec, level: number): number {
  return round100(spec.unlockCost * Math.pow(10, 0.75 * level));
}

/** Cooldown shrinks from 45s at Lv.1 to 25s at Lv.5 as the ability is upgraded. */
export function abilityCooldown(level: number): number {
  return Math.max(25, 45 - 5 * (level - 1)); // 45 -> 25
}

// Level-scaled ability magnitudes (level is 1..5).
export const METEOR_RADIUS = 3; // base radius, kept for callers that need a constant
export function meteorDamage(level: number): number {
  return Math.round(1000 * Math.pow(10, (level - 1) * 0.5)); // 1,000 -> 100,000
}
export function meteorRadius(level: number): number {
  return 3 + 0.35 * (level - 1); // 3 -> 4.4
}
export function healAmount(level: number): number {
  // +2 at Lv.1 scaling to a full blockade (START_LIVES) at max level.
  return Math.round(2 + (START_LIVES - 2) * (level - 1) / (ABILITY_MAX_LEVEL - 1)); // 2 -> 15
}
export function frenzyMult(level: number): number {
  return 1.2 + 0.4 * (level - 1); // 1.2 -> 2.8
}
export function frenzyDuration(level: number): number {
  return 8 + 1.5 * (level - 1); // 8 -> 14
}

// ---------------------------------------------------------------- economy & scaling

export const START_GOLD = 1200;
export const START_LIVES = 15;
export const START_MANA = 60;
export const MANA_MAX = 300;
export const MANA_REGEN = 4;       // per second while a wave is active
export const MANA_PER_KILL = 1;
export const SELL_REFUND = 0.65;

// ---------------------------------------------------------------- endless levels

export const WAVES_PER_LEVEL = 10;
/** Fraction of invested tower gold returned when a level ends and the map regenerates. */
export const LEVEL_SALVAGE = 0.6;
/** Blockade integrity restored on level completion. */
export const LEVEL_HEAL = 5;
/** Seconds before the next wave auto-starts. */
export const WAVE_COUNTDOWN = 5;
/** Build-time between levels before wave 1 auto-starts. */
export const LEVEL_COUNTDOWN = 12;

/** All scaling uses the global wave index: (level-1)*10 + wave. */
export function waveHpMult(globalWave: number): number {
  // Gentle early game, steep late game.
  const w = globalWave - 1;
  return 1 + w * 0.22 + w * w * 0.013;
}

export function waveSpeedMult(globalWave: number): number {
  return Math.min(1 + (globalWave - 1) * 0.025, 1.6);
}

export function waveBonus(globalWave: number): number {
  // A gentle super-linear term lets skilled players keep funding towers deeper
  // into a run (pushing the eventual wall out) without removing it. Rounded so
  // gold never carries a fractional part.
  return Math.round(150 + globalWave * 40 + globalWave * globalWave * 0.8);
}

/** Kill rewards grow with level so rebuilding stays possible (but never keeps pace with HP). */
export function levelRewardMult(level: number): number {
  return 1 + 0.4 * (level - 1);
}

// ---------------------------------------------------------------- boss scoring

/** Boss-kill score multiplier: each boss slain in a run escalates it. */
export const BOSS_MULT_BASE = 1;
export const BOSS_MULT_STEP = 0.5;
export const BOSS_MULT_MAX = 8;
