// Run mutators: the data behind both the arcade draft (net-neutral buff+nerf
// pairs taken one per level from level 3) and the rotating daily challenges
// (thematic constraints). Every effect is expressed as a delta on the shared
// RunModifiers aggregate so the game reads one object and the balance sim can
// score each mutator's net impact deterministically.

/** Aggregated, game-wide modifiers produced by the active mutator set. */
export interface RunModifiers {
  // Tower combat (multipliers).
  towerDamageMult: number;
  towerRangeMult: number;
  fireRateMult: number;
  splashRadiusMult: number;
  /** Flat enemy armor ignored per hit. */
  armorPierce: number;

  // Economy.
  towerCostMult: number;
  sellRefundMult: number;
  killGoldMult: number;
  /** Multiplier on starting gold (percentage-based so it scales with balance). */
  startGoldMult: number;
  startLivesDelta: number;
  manaRegenMult: number;
  manaMaxMult: number;

  // Scoring.
  bossMultGainMult: number;

  // Challenge constraints (daily only).
  /** When set, only these tower ids may be built. */
  allowedTowers: string[] | null;
  /** When set, the most towers that may exist at once. */
  towerCap: number | null;
  /** Special abilities are unavailable. */
  abilitiesDisabled: boolean;
  /** Every wave spawns a boss. */
  bossEveryWave: boolean;
  /** Extra enemy HP multiplier (challenge difficulty). */
  enemyHpMult: number;
}

export function defaultModifiers(): RunModifiers {
  return {
    towerDamageMult: 1,
    towerRangeMult: 1,
    fireRateMult: 1,
    splashRadiusMult: 1,
    armorPierce: 0,
    towerCostMult: 1,
    sellRefundMult: 1,
    killGoldMult: 1,
    startGoldMult: 1,
    startLivesDelta: 0,
    manaRegenMult: 1,
    manaMaxMult: 1,
    bossMultGainMult: 1,
    allowedTowers: null,
    towerCap: null,
    abilitiesDisabled: false,
    bossEveryWave: false,
    enemyHpMult: 1,
  };
}

export interface Mutator {
  id: string;
  name: string;
  icon: string;
  category: 'draft' | 'challenge';
  /** One-line buff summary (draft) or the challenge rule (challenge). */
  buff: string;
  /** One-line nerf summary; empty for pure-constraint challenges. */
  nerf: string;
  apply(m: RunModifiers): void;
}

// ---------------------------------------------------------------- arcade draft
// Each entry pairs exactly one buff with one nerf so the net power stays flat
// and the global leaderboard stays fair regardless of which path a player took.

export const DRAFT_POOL: Mutator[] = [
  {
    id: 'glass-cannon', name: 'Glass Cannon', icon: '💥', category: 'draft',
    buff: '+100% battery damage', nerf: '−5 max blockade',
    apply: (m) => { m.towerDamageMult *= 2.0; m.startLivesDelta -= 5; },
  },
  {
    id: 'overclock', name: 'Overclock', icon: '⚙', category: 'draft',
    buff: '+50% fire rate', nerf: '−20% range',
    apply: (m) => { m.fireRateMult *= 1.5; m.towerRangeMult *= 0.8; },
  },
  {
    id: 'war-economy', name: 'War Economy', icon: '💰', category: 'draft',
    buff: '+40% kill oil', nerf: '−50% sell refund',
    apply: (m) => { m.killGoldMult *= 1.4; m.sellRefundMult *= 0.5; },
  },
  {
    id: 'long-barrels', name: 'Long Barrels', icon: '🎯', category: 'draft',
    buff: '+40% range', nerf: '−20% fire rate',
    apply: (m) => { m.towerRangeMult *= 1.4; m.fireRateMult *= 0.8; },
  },
  {
    id: 'bulwark', name: 'Bulwark', icon: '🛡', category: 'draft',
    buff: '+6 max blockade', nerf: '−20% kill oil',
    apply: (m) => { m.startLivesDelta += 6; m.killGoldMult *= 0.8; },
  },
  {
    id: 'frenzied-core', name: 'Frenzied Core', icon: '🔵', category: 'draft',
    buff: '+60% wrap regen', nerf: '−30% max wraps',
    apply: (m) => { m.manaRegenMult *= 1.6; m.manaMaxMult *= 0.7; },
  },
  {
    id: 'bargain-towers', name: 'Bargain Batteries', icon: '🏷', category: 'draft',
    buff: '−30% battery cost', nerf: '−15% battery damage',
    apply: (m) => { m.towerCostMult *= 0.7; m.towerDamageMult *= 0.85; },
  },
  {
    id: 'overcharge', name: 'Overcharge', icon: '🌀', category: 'draft',
    buff: '+60% splash radius', nerf: '−15% fire rate',
    apply: (m) => { m.splashRadiusMult *= 1.6; m.fireRateMult *= 0.85; },
  },
  {
    id: 'adrenaline', name: 'Adrenaline', icon: '🔥', category: 'draft',
    buff: '+100% warship score gain', nerf: '−25% starting oil',
    apply: (m) => { m.bossMultGainMult *= 2.0; m.startGoldMult *= 0.75; },
  },
  {
    id: 'hardened-rounds', name: 'Hardened Rounds', icon: '🪓', category: 'draft',
    buff: '+30 armor pierce', nerf: '−15% fire rate',
    apply: (m) => { m.armorPierce += 30; m.fireRateMult *= 0.85; },
  },
  {
    id: 'treasury', name: 'Treasury', icon: '🏦', category: 'draft',
    buff: '+50% starting oil', nerf: '−25% kill oil',
    apply: (m) => { m.startGoldMult *= 1.5; m.killGoldMult *= 0.75; },
  },
];

// ---------------------------------------------------------------- daily pool
// Ten thematic challenges. The calendar day picks one (dayIndex % 10) and also
// seeds the run, so everyone faces the same map + waves + rule that day.

export const DAILY_CHALLENGES: Mutator[] = [
  {
    id: 'lightning-only', name: 'Missile Crisis', icon: '🚀', category: 'challenge',
    buff: 'Only Missile Batteries may be built', nerf: '',
    apply: (m) => { m.allowedTowers = ['lightning']; },
  },
  {
    id: 'tower-cap', name: 'Minimalist', icon: '🔢', category: 'challenge',
    buff: 'Build at most 8 batteries', nerf: '',
    apply: (m) => { m.towerCap = 8; },
  },
  {
    id: 'pacifist', name: 'No Heroics', icon: '🚫', category: 'challenge',
    buff: 'Fire support is disabled', nerf: '',
    apply: (m) => { m.abilitiesDisabled = true; },
  },
  {
    id: 'featherweight', name: 'Featherweight', icon: '🪶', category: 'challenge',
    buff: 'The blockade has a single life', nerf: '',
    apply: (m) => { m.startLivesDelta -= 14; }, // START_LIVES 15 -> 1
  },
  {
    id: 'boss-rush', name: 'Armada', icon: '☠', category: 'challenge',
    buff: 'A warship joins every wave', nerf: '',
    apply: (m) => { m.bossEveryWave = true; },
  },
  {
    id: 'sniper-elite', name: 'Railgun Elite', icon: '🎯', category: 'challenge',
    buff: 'Only Railguns may be built', nerf: '',
    apply: (m) => { m.allowedTowers = ['sniper']; },
  },
  {
    id: 'frost-bite', name: 'Oil & Steel', icon: '🛢', category: 'challenge',
    buff: 'Only Oil Slick & Railgun batteries', nerf: '',
    apply: (m) => { m.allowedTowers = ['frost', 'sniper']; },
  },
  {
    id: 'poverty', name: 'Poverty Run', icon: '🪙', category: 'challenge',
    buff: 'Half starting oil, −30% kill oil', nerf: '',
    apply: (m) => { m.startGoldMult *= 0.5; m.killGoldMult *= 0.7; },
  },
  {
    id: 'glass-world', name: 'Glass World', icon: '💎', category: 'challenge',
    buff: '+150% battery damage, but 3 blockade', nerf: '',
    apply: (m) => { m.towerDamageMult *= 2.5; m.startLivesDelta -= 12; }, // 15 -> 3
  },
  {
    id: 'hardcore', name: 'Hardcore', icon: '🔺', category: 'challenge',
    buff: 'Ships have +30% HP', nerf: '',
    apply: (m) => { m.enemyHpMult *= 1.3; },
  },
];

/** Fold an active mutator list into a single modifiers aggregate. */
export function computeModifiers(active: Mutator[]): RunModifiers {
  const m = defaultModifiers();
  for (const mut of active) mut.apply(m);
  return m;
}
