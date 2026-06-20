# Hormuz Defense

A browser-based 3D coastal-defense game built with **Vite + TypeScript + Three.js**
(with bloom post-processing). Hold the **Strait of Hormuz** — blockade the convoys,
sink the tankers, and weather the US Navy — forever, or until your blockade breaks.

You command the desert gun batteries on the Hormuz shore. Ships depart an **oil
port** and try to run the strait out to open ocean; every one that escapes chips
your **blockade**. Sink them with coastal guns, railguns, howitzers and missile
batteries before they slip past.

**Endless mode:** each level is 10 waves on the fixed Strait-of-Hormuz map. Clear a
level and the convoys grow heavier: your batteries are salvaged for 60% of their
invested oil, the blockade is shored up a little, and the climb continues until the
blockade falls. **US Navy battleships** arrive on waves 5 and 10 of every level.
Waves can roll random modifiers (CONVOY, FLANK SPEED, IRONCLAD, DAMAGE CONTROL, FLAGSHIP).

## Run it

```bash
npm install
npm run dev
```

Open the printed URL (default `http://localhost:5173`).

Production build: `npm run build`, then `npm run preview`.

## Tests

Unit tests (Vitest) cover the pure game logic — balance math, the seeded RNG,
wave generation, mutators and leaderboard rules:

```bash
npm test          # run once
npm run test:watch
```

`npm run build` runs **type-check → tests → bundle** (`tsc && vitest run &&
vite build`), so a failing test blocks the production build/deploy.

## How to play

1. Click a battery card (or keys **1–6**), then click the desert shore to emplace.
   Esc cancels.
2. Press **Start Game** (or **Space**) for wave 1. After that, waves auto-start
   on a 5-second countdown (12s between levels) — click the button to start early.
3. Click a built battery to **upgrade** it (Lv.1 → Lv.5) or sell it. **Upgrade All**
   upgrades cheapest-first.
4. Your blockade has an integrity bar; ships that escape to open ocean reduce it
   (the fort flashes and shakes). At zero, the run ends.
5. Sinking ships grants **turban wraps**; they also regenerate during waves. Spend
   them on fire support:
   - **✈ Air Strike (Q)** — click the strait, big area damage.
   - **✚ Reinforce (W)** — shore up the blockade (+integrity).
   - **⚡ Battle Stations (E)** — all batteries fire 80% faster for 8s.
6. Watch the **NEXT** intel panel and pre-build counters before a wave lands.
7. **Right-drag** rotates the camera, **wheel** zooms, **middle-drag** pans.
8. Batteries can only be built on the desert land, not on the water lane.
9. Sound effects are synthesized in-browser (no assets) — toggle with the
   **🔊 button** or **M**. The setting persists between sessions.
10. Game speed cycles **1× → 2× → 3×**.
11. When the blockade falls, a top-10 **arcade leaderboard** appears — enter your
    three initials. Scores persist in your browser.

## US Navy battleships (bosses)

Battleships are **offshore bombarders**, not racers. A warship sails in, anchors
mid-strait, and **shells your batteries** — a shell destroys the battery it lands
on. It **cannot be sunk**:

- Sink its **escort ships** and it weighs anchor and leaves.
- Or **burst its hull to zero** with concentrated fire to force an early retreat.
- Either way it never reaches your blockade — it costs you *batteries*, not lives.

Every warship you drive off raises a **score multiplier** that boosts each later one.

## Batteries

| Battery         | Cost | Role |
| --------------- | ---- | ---- |
| Deck Gun        | 250  | Balanced damage/range/rate |
| CIWS            | 400  | Very fast fire — bounces off armor |
| Railgun         | 650  | Huge range, hypersonic slug — punches through armor |
| Oil Slick       | 500  | Floods the lane — slows ships to half speed |
| Howitzer        | 850  | Splash shells — answer to skiff swarms/convoys |
| Missile Battery | 1100 | Homing missile barrage: 1 missile, +1 per level (up to 5) |

## Ships

Patrol Boats, fast Speedboats, tiny Drone Skiffs in packs, massive Oil Tankers,
**Container Ships** (stacked containers blunt small hits — burst damage beats them),
self-patching **Repair Tenders** (burst them down), and the unsinkable **US Navy
battleships**.

## Project structure

```
index.html          HUD markup + canvas mount point
src/main.ts         entry point
src/config.ts       balance data: batteries, upgrades, ships, fire support, levels
src/rng.ts          seedable RNG helpers
src/waves.ts        procedural wave generation, modifiers, endless scaling
src/map.ts          fixed Strait-of-Hormuz layout, oil port, coastal fort, dressing
src/enemy.ts        ship movement, armor/regen, health bars, battleship bombardment
src/tower.ts        battery visuals, levels, targeting, firing
src/projectile.ts   homing projectiles
src/effects.ts      beams (incl. missile salvos), explosions, damage numbers, air strikes
src/audio.ts        Web Audio synthesized SFX + mute persistence
src/leaderboard.ts  localStorage / serverless top-10 high score table
src/ui.ts           DOM HUD: stats, palette, fire support, buttons, overlays
src/game.ts         orchestrator: scene, bloom, input, levels, countdown, loop
src/styles.css      HUD styling
```
