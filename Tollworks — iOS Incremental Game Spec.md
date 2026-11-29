# Tollworks — iOS Incremental Game Spec

Nov 26, 2026 · @Alex M

## 1. Overview

Tollworks is a premium, portrait-only iOS incremental game. You strike a great bell, and its sound waves crack resonant crystals in a vertical cavern. Tiny Mites haul the falling shards away. The run lasts about 6–8 hours to the ending, plus an optional post-game.

**Pitch:** *Every sound is a hammer. Make the cavern sing until the stone gives way.*

### The one rule

**Everything that can be struck can also ring.** Each new system is both a *target* that waves act on and an *emitter* of new waves. This is the single source of interlock. A new mechanic slots in by answering two questions: what happens when a wave hits it, and what wave (if any) does it emit? Coding agents should reject any feature that answers neither question.

### Design pillars

1. **One verb, deepening.** The tap on the bell is never retired. It goes from "cause damage" to "keep time with the Striker" to "set the downbeat of a composed peal."
2. **Upgrades do two jobs.** Most purchases make a number bigger *and* change how two systems touch. The Interlock Matrix (section 6) is the contract.
3. **Readable chaos.** Waves are drawn as clean rings, damage numbers are optional, and the pentatonic audio turns density into music rather than noise.
4. **Physical, not abstract.** Shards are objects with weight that pile up and get in the way. You can watch every resource move.
5. **Respect the player.** Premium, no ads, no energy timers, no FOMO events. Idle-friendly, but active play is always rewarded about 2–3×.

### Reference points

- **The Gnorp Apologue:** a physical resource pile, specialist workers, and structures that each add a mechanic.
- **A Dark Room / Universal Paperclips:** reveal-driven pacing, where the UI itself grows.
- **Rhythm toys (e.g. Patatap, generative ambient apps):** sound as reward.

### Scope (v1.0)

| Item | v1.0 target |
| --- | --- |
| Platform | iPhone, iOS 17+, portrait. iPad runs in a letterboxed portrait layout. |
| Chambers | 6 (5 crystal chambers + the Lid) |
| Structures | 9 |
| Upgrades | \~110 |
| Time to ending | 6–8 h active+idle mixed; \~12 h mostly idle |
| Post-game | Recast prestige with \~20 Timbre perks |
| Business model | Premium, one-time purchase ($4.99 suggested). No IAP, no ads. |
| Localization | English at launch; all strings in a String Catalog from day one |

## 2. World & core loop

The game is one continuous vertical cavern, seen side-on, that grows upward as you break seals. The Great Bell sits at the bottom centre. The Mites have lived in the dark forever and have never heard anything but the bell. The narrative is told only through short discovery captions (one line each, no dialogue). It ends when the final seal breaks and daylight and birdsong pour in: a sound the Mites have never heard.

### Cavern layout (world units)

- The world is **390 units wide** (one iPhone width at 1× zoom). Each chamber is **700 units tall**. The camera shows about 1.2 chambers and pans and zooms vertically (pinch: 0.5×–1.5×).
- **Floor (y = 0):** the Great Bell at x = 195. **Chutes** sit at the far left and right edges (x < 24 and x > 366). A shard that crosses into a chute is banked.
- **Walls:** the left and right walls reflect waves (once Echo is bought). Each wall has **crystal sockets** at fixed positions defined in content JSON, 8–14 per chamber.
- **Seal Geodes:** one large geode spans the ceiling of each chamber. Breaking it opens the next chamber above through a central **aperture** 120 units wide. Waves pass into the next chamber only through the aperture.
- **Ledges:** each chamber above the first has two side ledges. Shards can land on them and stay stranded until Climber Mites fetch them.

### Loops

**Moment to moment (seconds).** Tap the bell, or let the Striker hit it. A ring expands, crystals take strain, some fracture and spray shards, shards fall and pile up, tremor and Mites move the piles to the chutes, and the counters tick up. Tapping on the Striker's beat gives a True Strike.

**Mid loop (minutes).** Spend shards on structures and upgrades. Rearrange Pylons and pick pitches to create interference hotspots on the crystals that matter. Watch the Hum meter build toward a Crescendo.

**Long loop (hours).** Break Seal Geodes to open chambers. Each chamber adds a new shard colour, a new crystal behaviour, and a structure that answers it. Forge secondary bells and compose peals. Break the Lid to reach the ending, then optionally Recast.

### Currencies

| Currency | Source | Spent on |
| --- | --- | --- |
| Quartz (white) | Chamber 1 crystals | Early upgrades, Mites |
| Amber | Chamber 2 crystals | Echo, Tuning, Pylons |
| Cobalt | Chamber 3 crystals | Pylons, Forge |
| Verdigris | Chamber 4 crystals | Forge, Scraper Den |
| Violet | Chamber 5 crystals | Late upgrades, the Lid |
| Lichen | Scraped from Damper Moss | Mite upgrades |
| Alloy | Forge smelting (mixed shards) | Casting bells |
| Timbre | Recast (post-game) | Permanent perks |

Shard colour equals crystal pitch. This is the backbone of the tuning system: each colour has one natural note.

## 3. Wave simulation

Waves are analytic expanding circles, not a grid or fluid simulation. All gameplay is computed in `GameCore` at a fixed 60 Hz tick with seeded RNG, so a headless balance bot can run the whole game faster than real time.

### Wave model

```swift
struct Wave {
  let id: UInt32
  let origin: Vec2          // world units
  let birthTick: UInt64
  let a0: Double            // initial amplitude
  let decay: Double         // lambda, per second
  let speed: Double         // units per second
  let pitch: Pitch          // .quartz ... .violet (0...4)
  let generation: UInt8     // 0 = struck bell, +1 per sympathetic re-emission
  let hops: UInt8           // +1 per Pylon relay
  let sourceKind: SourceKind // bell, secondaryBell, crystal, pylon, hollow, mirror
  let reflectionOrder: UInt8 // 0...2, snapshot of the upgrade at birth
}
```

At age t (seconds), the wave's radius and amplitude are:

```latex
r(t) = s \cdot t \qquad A(t) = A_0 \, e^{-\lambda t}
```

A wave expires when A(t) < 0.5 or r(t) > 2,400 units.

### Hits

- A wave **hits** a crystal (centre p, radius rc) on the tick its front crosses the crystal's centre: r\_prev < |p − origin| ≤ r\_now. Each (wave, image, crystal) triple hits at most once.
- When a wave crosses a seal boundary into a higher chamber, its amplitude is multiplied by the aperture transmission τ (base 0.45 per boundary; upgradable). This is why upper chambers need relays.
- A hit does not apply damage immediately. It is pushed into the crystal's **hit buffer** (next subsection).

### Resonance

Each wave and crystal has a pitch index 0–4. Strain from one hit is A(t) × R(Δ), where Δ = |wave pitch − crystal pitch|.

| Δ | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| R(Δ) | 1.00 | 0.35 | 0.12 | 0.05 | 0.02 |

The Tuning Hall's "Broad Mouth" upgrades raise the Δ = 1 and Δ = 2 values (section 5).

### Interference (the key multiplier)

When a crystal's first buffered hit arrives, a window of W seconds opens (base W = 0.12 s). When the window closes, let k be the number of distinct wave ids (images count separately) that hit inside it. The total strain applied is:

```latex
S = \Big( \sum_{i=1}^{k} A_i R_i \Big) \cdot k^{\gamma - 1} \cdot M_{global}
```

The interference exponent starts at γ = 1.3 and upgrades to 2.0. A single hit (k = 1) is unaffected, while three overlapping hits at γ = 2 deal 3× their summed amplitude. M\_global is the product of Hum, Crescendo and Timbre multipliers. The game shows k ≥ 2 as a floating "×k" glyph and a brighter flash, so players learn the mechanic visually.

### Reflection (method of images)

The side walls sit at x = 0 and x = 390. A reflected wave is modelled as an image wave mirrored across the wall. It has the same birth time, the amplitude multiplied by the wall reflectivity ρ, and only its in-cavern arc is drawn.

- **Order 1** (unlocked by Echo): image origins at (−x, y) and (780 − x, y), amplitude ×ρ.
- **Order 2** (upgrade): images at (x − 780, y) and (x + 780, y), amplitude ×ρ².
- The floor and ceilings do not reflect. Damper Moss lowers ρ locally: a hit is attenuated if its image path crosses a mossy wall segment.
- Images are computed on the fly from each wave, so they are not separate `Wave` objects and do not count toward the wave cap.

### Re-emission

- **Sympathy:** when a crystal fractures, it emits a wave of its own pitch with a0 = S × σ, where σ is the sympathy ratio (base 0.20). It also gets generation + 1. No emission happens if generation would exceed G\_max (base 2, upgrades to 6).
- **Pylons, Mirrors and Hollows** follow the same pattern but count hops or have their own rules (section 4).

### Pushing shards

When a wave front crosses a loose shard, the shard gets an impulse Δv = κ · A(t) away from the origin. Shards resting on the floor take only the horizontal part. κ = 0 until Floor Tremor is bought. Because the bell is centred and the chutes are at the edges, bell waves naturally sweep floor piles outward into the chutes.

### Hard limits (performance and safety)

| Limit | Value | When exceeded |
| --- | --- | --- |
| Active waves (sim) | 96 | Cull the wave with the lowest current A(t) |
| Waves drawn | 64 | Draw the 64 with highest A(t) |
| Per-wave a0 | 4 × current Great Bell a0 | Clamp |
| Generation | G\_max (2–6) | No sympathetic emission |
| Pylon hops | H\_max (1–5) | Pylon absorbs without re-emitting |
| Hit checks | waves × images × crystals in the same or adjacent chamber | Bucket crystals by chamber |

Gain loops (two Pylons with gain > 1 facing each other) must stay bounded by the hop limit, the amplitude clamp and each Pylon's 0.25 s refractory period. Unit tests must prove that 10 minutes of the worst-case Pylon layout never goes past 96 waves or NaN.

## 4. Crystals, shards & chambers

Each chamber adds one pitch, one new crystal behaviour, and one problem that the next structure solves. All crystal stats live in `content/crystals.json`. The numbers below are the starting values.

### Chambers

| # | Chamber | Pitch (note) | New behaviour | Seal Geode | Unlocks on entry |
| --- | --- | --- | --- | --- | --- |
| 1 | The Hollow | Quartz (C) | Plain crystals | 2,000 HP, any hit | Great Bell, Mite Burrow, Striker Arm, Polishing Rig |
| 2 | Amber Gallery | Amber (D) | Ledges, aperture loss | 4×10⁴ HP, needs k ≥ 2 | Tuning Hall, Listening Post |
| 3 | Cobalt Nave | Cobalt (E) | Mirror crystals | 1×10⁶ HP, k ≥ 2 | Pylon Workshop |
| 4 | Verdigris Warren | Verdigris (G) | Hollow crystals, Damper Moss | 3×10⁷ HP, k ≥ 2 | Scraper Den, Forge |
| 5 | Violet Spire | Violet (A) | Armored crystals | 1×10⁹ HP, k ≥ 3 | Peal Loom (Forge upgrade) |
| 6 | The Lid | All five | Five pitch bands | 2×10¹⁰ HP per band | Ending |

**Seal Geodes** crack in 5 visible stages. Each stage drops a burst of the chamber's shards worth 4% of the seal's HP in that colour. A seal ignores any hit window whose k is below its requirement, and shows a dull "tink" plus a "needs ×2" hint. This hint is how the game teaches interference without a tutorial screen.

**The Lid** is the finale. It has five bands, and each band only takes strain from its own pitch. All five must break within a single Crescendo (section 5, Listening Post). Otherwise the broken bands regrow at 10% per second once the Crescendo ends. To solve it, the player needs secondary bells of every pitch, composed into a peal that lands k ≥ 4 on each band.

### Crystal types

| Type | Where | Struck by a wave | Emits |
| --- | --- | --- | --- |
| Plain | All chambers | Takes strain; fractures at HP | Sympathy wave of its pitch (if unlocked) |
| Mirror | Chamber 3+ | Takes 50% strain, and only from a Cobalt wave | Immediately re-emits the incoming wave at 0.8× amplitude, keeping the incoming pitch, hops + 1 |
| Hollow | Chamber 4+ | Takes no strain; stores A × R as charge (capacity 6× its HP) | When full, bursts one Verdigris wave with a0 = 1.5× the stored charge, then splits open for shards |
| Armored | Chamber 5+ | Ignores windows with k < 3 | Sympathy wave as Plain |
| Seal / Lid | Chamber ceilings | See above | Nothing |

Plain crystal HP by chamber: 30, 270, 2,400, 22,000 and 200,000. Shard yield by chamber: 3, 4, 5, 6 and 8, before multipliers. Empty sockets regrow a crystal after 8 s (upgradable down to 1.5 s).

### Damper Moss (hazard)

Moss grows from 3 seed points in chamber 4 along 40-unit wall segments. Every 45 s it spreads to one adjacent segment, and it can creep into the chambers above and below. A mossy segment has ρ = 0, and a socket under moss stops regrowing. Scraper Mites clear moss and bank **Lichen**. The hazard creates a maintenance job that feeds the Mite tree, so it pays the player back instead of only punishing them.

### Shards

- **Particles, not rigid bodies.** Shards are point particles in `GameCore` with gravity 900 u/s², restitution 0.3, linear drag 0.4/s and wall and ledge collision. Shards do not collide with each other.
- **Bundling.** At most 400 shards are airborne at once. Above that, newly spawned particles carry a `value` greater than 1, drawn slightly larger and brighter.
- **Settling.** A shard settles when its speed is under 20 u/s and it is touching the floor. It then joins the **floor heightmap**: 4-unit bins, each holding a count per colour and a height of 1.2 units per shard-value up to 40 units, after which it spills sideways. An angle-of-repose pass moves value to a neighbour when two neighbouring bins differ by more than 2 units.
- **Banking.** Any value in a bin at x < 24 or x > 366 is banked at once.
- **Pile dampening (interlock).** The Great Bell's effective amplitude is a0 × 1 / (1 + P/K), where P is the pile value within 80 units of the bell and K = 40 at base. Ignored piles muffle the bell, so collection directly drives damage.
- **Ledges.** Shards that settle on a ledge stay there until Climber Mites fetch them. Floor Tremor does not reach ledges.

## 5. Structures & upgrades

There are nine structures, each a visible building in the cavern. Tapping a structure opens its panel. Costs follow base × growthⁿ, where n is the current level. Currency codes: Q quartz, Am amber, Co cobalt, Vg verdigris, Vi violet, Li lichen, Al alloy. The "Touches" column names the system each upgrade crosses into. Every structure must have at least three cross-links.

### 5.1 Great Bell (start)

Tapping the bell anywhere on its sprite (hit area at least 120 × 120 pt) strikes it. Base values: a0 10, λ 0.6/s, speed 300 u/s, pitch Quartz.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Heavier Clapper | a0 ×1.25 | 30 | 10 Q × 1.55ⁿ | Damage, Mite stun |
| Bronze Lip | λ −7% (floor 0.15) | 12 | 60 Q × 1.9ⁿ | Reach into upper chambers, Hum |
| Bell Stand | Pile constant K +40% | 10 | 150 Q × 2.0ⁿ | Piles |
| Floor Tremor | Unlocks κ, then κ +25% | 11 | 200 Q, then × 1.8ⁿ | Shards to chutes |
| Sympathetic Stone | Unlocks sympathy σ = 0.20, then +0.05 (max 0.60) | 9 | 400 Q × 2.2ⁿ | Chain reactions |
| Long Memory | G\_max +1 (2 → 6) | 4 | 3k Am × 6ⁿ | Chain reactions |
| Resounding Rim | True Strike multiplier 3×, +0.5 per level | 6 | 2k Am × 2.4ⁿ | Striker, Hum |
| Twin Strike | A True Strike also emits an echo wave 0.06 s later (self-interference k = 2) | 1 | 50k Vg | Interference, seals |

### 5.2 Mite Burrow (start)

Mites are the collectors. Each walks along the floor to the richest nearby pile bin, scoops up to its carry value, walks to the nearest chute and drops it. Roles are assigned with sliders (Carrier, Climber, Scraper) once those roles unlock. A Mite caught by a wave front with A(t) > 25 × 2^Earmuffs stumbles for 0.6 s. This creates a deliberate tension: bigger bells briefly stun your workers.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Hatch Mite | +1 Mite | 60 | 5 Q × 1.18ⁿ | Piles |
| Quick Feet | Speed +12% (base 40 u/s) | 20 | 25 Q × 1.7ⁿ | Piles |
| Deep Pockets | Carry +1 (base 1) | 15 | 80 Q × 2.1ⁿ | Piles |
| Earmuffs | Stun threshold ×2 | 6 | 300 Q × 3ⁿ | Great Bell |
| Humming Mites | Each carrying Mite adds Hum +0.002/s | 5 | 1k Am × 2.5ⁿ | Hum |
| Climbing Claws | Unlocks the Climber role (fetches ledge shards) | 1 | 500 Am | Ledges |
| Shard Toss | Mites throw their load into a chute from 60 u away | 1 | 5k Co | Piles |
| Lichen Diet | Speed +5% and carry +1 | 10 | 20 Li × 1.8ⁿ | Damper Moss |

### 5.3 Striker Arm (unlocks at 40 lifetime Q)

The Striker automates the bell and sets the **beat**. A ring pulse on the bell and a light haptic tick mark each beat. A player tap within ±80 ms of a beat is a **True Strike**: it replaces that beat's strike with a0 × the Rim multiplier and adds Hum +0.05.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Build Striker | Strikes every 2.0 s | 1 | 40 Q | Great Bell |
| Tempo | Interval ×0.9 (floor 0.4 s) | 15 | 50 Q × 1.8ⁿ | Hum, Mite stun |
| Steady Hand | True Strike window +15 ms | 4 | 300 Q × 3ⁿ | Active play |
| Tireless | After 60 s without a touch, tempo +30% | 1 | 1k Q | Idle |
| Off-beat | Adds a second strike per cycle at a player-set offset (0.1–0.9) | 1 | 20k Co | Interference, Peal Loom |

### 5.4 Polishing Rig (unlocks on the first Seal 1 crack stage)

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Polish Walls | Unlocks order-1 reflection at ρ = 0.30, then +0.07 (max 0.86) | 9 | 120 Q × 2.0ⁿ | Interference |
| Second Echo | Unlocks order-2 reflection | 1 | 2k Am | Interference |
| Prism Wall | Toggle per wall: reflections from it shift pitch +1 | 2 | 3k Co, then 30k Co | Tuning |
| Moss-proof Lacquer | Moss spreads onto polished segments 50% slower | 3 | 2k Vg × 3ⁿ | Damper Moss |

### 5.5 Tuning Hall (chamber 2)

Lets you retune the Great Bell to any unlocked pitch for free (it rings dull for 3 s while it settles). Higher pitches travel faster, at speed = 300 × (1 + 0.08 × pitch index). Two pitches from one spot therefore arrive at different times, which shifts where they interfere.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Broad Mouth | R(1) +0.08, R(2) +0.04 | 5 | 400 Am × 2.5ⁿ | Resonance |
| Wide Window | Interference window W +0.015 s (max 0.21) | 6 | 1k Am × 2.6ⁿ | Interference |
| Phase Lock | Exponent γ +0.1 (1.3 → 2.0) | 7 | 2k Am × 3ⁿ, Co from level 4 | Interference |

### 5.6 Listening Post (chamber 2)

This structure tracks the **Hum**. Each tick, E is the sum of A(t) over all active waves (images excluded), and the threshold is E\_th = 3 × the Great Bell's current a0. The Hum level H (0–1) rises by 0.15/s × clamp((E − E\_th) / E\_th, 0, 1) and falls by 0.08/s while E < E\_th. Shard yield is multiplied by 1 + H × h\_max, with base h\_max = 1.

Holding H = 1 for 3 s triggers a **Crescendo** lasting 10 s. During it, every new wave has a0 ×2 and λ ×0.5, and γ gets +0.3. A 90 s cooldown follows.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Deeper Hum | h\_max +0.5 | 6 | 800 Am × 2.5ⁿ | Economy |
| Sustain | Crescendo +2 s | 5 | 5k Co × 3ⁿ | The Lid |
| Short Rest | Cooldown −10 s | 5 | 5k Co × 3ⁿ | The Lid |
| Encore | Each True Strike during a Crescendo extends it by 0.25 s | 1 | 100k Vg | Striker, active play |

### 5.7 Pylon Workshop (chamber 3)

Pylons are relays the player drags anywhere outside walls and crystals. A Pylon absorbs each wave front that reaches it, at most once per 0.25 s refractory period. After a delay d it re-emits the wave at gain g with hops + 1. Base values are d = 0.3 s and g = 0.6, and it keeps the incoming pitch. A Pylon placed in an aperture re-emits on both sides without paying τ.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Build Pylon | +1 Pylon (max 8) | 8 | 500 Co × 3ⁿ | Upper chambers |
| Gain Coil | g +0.08 (max 1.24) | 8 | 800 Co × 2.4ⁿ | Damage |
| Delay Dial | Player-set d per Pylon (0.05–0.6 s) | 1 | 2k Co | Interference timing |
| Relay Depth | H\_max +1 (1 → 5) | 4 | 3k Co × 5ⁿ | Chains |
| Transposer | Per-Pylon fixed output pitch | 1 | 4k Co | Tuning, Mirrors |

### 5.8 Scraper Den (chamber 4)

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Scraper Training | Unlocks the Scraper role (3 s to clear a segment, +1 Li) | 1 | 1k Vg | Damper Moss |
| Sharp Tools | Scrape time −15% | 8 | 15 Li × 1.9ⁿ | Damper Moss |
| Moss Ward | Spread interval +15 s | 5 | 40 Li × 2.2ⁿ | Reflection |
| Verdant Scrapings | Each scraped segment also banks Vg worth 5% of a plain crystal's yield | 1 | 200 Li | Economy |

### 5.9 Forge (chamber 4) and Peal Loom (chamber 5)

The Forge **smelts** shards into Alloy: 100 of any two colours makes 1 Al, at a base rate of 1 Al per 4 s, queued. It also **casts secondary bells** for 4 fixed sockets: floor x = 100, floor x = 290, chamber 2 left ledge and chamber 3 right ledge. Casting costs 10, 40, 160 and 640 Al. A secondary bell has a0 = 0.5 × the Great Bell's a0, its own pitch, and its own pile dampening.

The **Peal Loom** is an 8-step sequencer, one row per bell including the Great Bell. Each step lasts the Striker interval / 4, so a pattern spans two beats. A filled cell strikes that bell on that step. Five preset patterns are included, and the player can save 3 custom slots. True Strike timing still applies to the Great Bell row.

| Upgrade | Effect per level | Max | Cost | Touches |
| --- | --- | --- | --- | --- |
| Bellows | Smelt rate ×1.3 | 10 | 5k Vg × 2ⁿ | Economy |
| Bright Bronze | Secondary bell a0 ×1.2 | 15 | 5 Al × 1.6ⁿ | Damage |
| Cast Socket N | Cast a secondary bell into socket N | 4 | 10 / 40 / 160 / 640 Al | Interference, Lid |
| Peal Loom | Unlocks the sequencer | 1 | 100 Al + 1k Vi | Striker, Hum, Lid |
| Accent | Per-cell accent (1.5× a0, costs 1 Hum tick) | 1 | 300 Al | Hum |

## 6. Interlock matrix

Every system appears both as something waves act on and as something that changes waves, Hum or shards. This table is the design contract. A pull request that adds a system without filling in a row should be rejected.

| System | When a wave hits it | What it emits or changes | Feeds | Is fed by |
| --- | --- | --- | --- | --- |
| Great Bell | (struck by tap, Striker or Loom) | Bell waves | Everything | Piles (dampening), Striker, Hum |
| Plain crystal | Takes strain, fractures | Sympathy wave, shards | Chains, economy | Resonance, interference |
| Seal Geode | Strain only if k meets its requirement | Shard bursts, new chamber | Progression | Echo, Pylons, Twin Strike |
| Walls | Reflect (image waves) | Order-1 and order-2 echoes, Prism pitch shift | Interference | Polish, Moss (−), Scrapers |
| Shards and piles | Pushed by wave fronts | Muffle the bell (dampening) | Economy, bell power | Tremor, Mites |
| Mites | Stunned by strong fronts | Carry shards, Hum (humming), Lichen | Piles, Hum | Earmuffs, Lichen Diet |
| Striker | — | The beat, True Strike windows | Bell, Hum, Loom | Tempo, Off-beat |
| Hum and Crescendo | — | Yield multiplier; a0 ×2, λ ×0.5, γ +0.3 | Damage, economy, Lid | Wave density, True Strikes, Mites |
| Pylons | Absorb and re-emit after d | Relayed waves (gain, optional pitch) | Upper chambers, interference | Gain Coil, Delay, Transposer |
| Mirror crystal | Re-emits immediately at 0.8× | Extra wavefronts in its pitch | Interference density | Cobalt tuning |
| Hollow crystal | Charges up | Big Verdigris burst | Chains, Hum spikes | Any wave (pitch-weighted) |
| Armored crystal | Ignores k < 3 | Sympathy wave | Late economy | Interference build |
| Damper Moss | Absorbs (ρ = 0 on its segment) | Lichen when scraped | Mite tree | Spreads over time |
| Secondary bells and Loom | (struck by the sequence) | Patterned waves in many pitches | Lid, interference, Hum | Alloy, Forge |

### Worked cascade (what a player sees in chamber 3)

1. The player lands a True Strike on a Quartz bell wave (a0 30).
2. A wall echo and the direct front meet on a Plain Quartz crystal inside 0.12 s, so k = 2, and the crystal fractures.
3. Its sympathy wave at generation 1 travels up to a Pylon, which is transposed to Cobalt. The Pylon re-emits 0.3 s later.
4. That Cobalt front hits a Mirror, which re-emits at once. The two Cobalt fronts plus a wall echo overlap on a Cobalt crystal, so k = 3.
5. Shards rain down. Tremor sweeps them toward the chutes while Mites mop up the middle.
6. All of that wave energy keeps the Hum rising, the next Crescendo arrives sooner, and the cycle compounds.

### Checklist for adding any new feature

- [ ] What does a wave do to it?
- [ ] What does it emit, or which wave or shard property does it change?
- [ ] Which two or more existing systems does it read from or write to?
- [ ] Does it make an older upgrade *more* valuable, rather than obsolete?
- [ ] Can the player see it working without reading text?

## 7. Progression & pacing

The target is the ending at 6–8 hours for a player who checks in actively, with a new mechanic arriving about every 10–20 minutes. The headless balance bot (section 14) must land each milestone within ±25% of these times.

### Phases

1. **0–15 min, The Hollow.** The first crack comes within 5 taps. A Mite becomes affordable at 5 Q and the Striker at about 3 min. Polishing Rig unlocks at Seal 1's first crack stage (about 8 min), and Sympathetic Stone at about 10 min. Seal 1 breaks at about 15 min.
2. **15–60 min, Amber Gallery.** Second pitch, Tuning Hall, Listening Post, ledges and Climbers. The first Crescendo lands at about 40 min, and Seal 2 (needs k ≥ 2) breaks at about 60 min.
3. **1–2.5 h, Cobalt Nave.** Pylons arrive because waves are now too weak this high up. Mirrors, then the Off-beat Striker.
4. **2.5–4.5 h, Verdigris Warren.** Moss pressure, Scrapers and Lichen, Hollows, then the Forge and the first secondary bell at about 3.5 h.
5. **4.5–6.5 h, Violet Spire.** Armored crystals force a k ≥ 3 build. The Peal Loom and all four sockets.
6. **6.5–8 h, The Lid.** The player composes a peal that breaks all five bands inside one Crescendo.

### Discoveries

Each new mechanic arrives as a **Discovery**: the camera pans to it, a one-line caption fades in, and a single sound sting plays. No modal dialogs or tutorial popups.

| Trigger | Caption (draft) | Unlocks |
| --- | --- | --- |
| First strike | *The stone listens.* | Shard counter |
| 5 Q banked | *Something small stirs in the burrow.* | Mite Burrow |
| 40 lifetime Q | *The bell wants a rhythm.* | Striker Arm |
| Seal 1, stage 1 | *The walls remember the sound.* | Polishing Rig |
| First fracture with k ≥ 2 | *Two voices are louder than one.* | ×k glyph, Wide Window teaser |
| Seal 1 broken | *Above, a warmer colour.* | Chamber 2, Tuning Hall, Listening Post |
| First Crescendo | *The whole cavern is singing.* | Crescendo upgrades |
| Seal 2 broken | *The sound grows thin up here.* | Chamber 3, Pylon Workshop |
| First moss spread | *Something here drinks sound.* | Scraper Den |
| First Forge smelt | *Shards remember being stone.* | Bell casting |
| Seal 5 broken | *There is a lid on the world.* | The Lid |
| Lid broken | *Light. And a sound no one has made.* | Ending |

### Ending

When the Lid breaks, the camera rises out of the aperture into daylight. Birdsong plays, the first non-pentatonic sound in the game, and the credits roll over the player's own Loom pattern played on all bells. The save then shows the **Font** (the Recast structure) at the bottom of the cavern.

### Post-game: Recast

- **Timbre earned** = floor(√(lifetime Q-equivalent / 10⁶)). Colour weights are Q 1, Am 10, Co 100, Vg 10³ and Vi 10⁴.
- **Recasting resets** the cavern, structures and currencies. It keeps Timbre perks, Loom patterns, Pylon layouts, statistics and cosmetics.
- **Each Recast** multiplies seal and Lid HP by 8 and adds one variant rule, chosen from a set: inverted gravity for shards, a wandering moss, mirrored walls only.
- **About 20 perks**, for example: start with the Striker built; +10% a0 per level; Mites start at 5; keep the first secondary bell; and **Sky pitch**, a sixth pitch available only after the first Recast that resonates with every colour at R = 0.5.

## 8. Audio, haptics & visual direction

Sound is the reward loop, so audio is a first-class system with its own milestone, not polish at the end. Every gameplay sound is quantized to the C-major pentatonic scale (C D E G A), one note per pitch, so a dense cascade always resolves into consonant generative music.

### Audio

- **Engine:** `AVAudioEngine` with a pool of `AVAudioPlayerNode` voices feeding a reverb send (large hall, about 3.5 s tail). Use the `.ambient` session category so the game respects the silent switch and mixes with other apps. On first launch, a hint says the game is best with sound.
- **Bell timbre:** a modal bell built from partials at ratios 0.5, 1, 1.2, 1.5, 2, 2.5 and 3 with an exponential decay per partial. Pre-render the samples with an offline script in `tools/` (5 pitches × 3 registers), so no synthesis runs at runtime.
- **Registers:** the Great Bell plays in octave 2, secondary bells in octave 3, crystal fractures as short glassy pings in octave 5, and Seal stages as a low gong plus a chord cluster.
- **Voice management:** at most 24 voices; when full, steal the quietest. Fracture sounds are rate-limited to 12 per second. Above that, crossfade into a looping "shimmer" bed whose gain follows the fracture rate.
- **Hum drone:** a sustained pad built from the unlocked pitches, with gain = H and a low-pass cutoff rising with H. A Crescendo adds a choir-like layer and a sub swell, and returns to normal after it ends.
- **Wave amplitude maps to loudness** on a log scale: gain = clamp(0.25 + 0.15 × log₁₀(A/10), 0.1, 1).

### Haptics (Core Haptics)

| Event | Pattern |
| --- | --- |
| Player strike | Transient, intensity 0.5–1.0 by log a0, sharpness 0.6 |
| True Strike | Strike pattern plus a second tick 40 ms later, intensity 1.0 |
| Striker beat (if enabled) | Transient, intensity 0.15, sharpness 0.9 |
| Fracture, k ≥ 3 | Transient, intensity 0.6, sharpness 0.3 |
| Seal stage | Continuous, 250 ms, intensity 0.9, sharpness 0.1 |
| Crescendo | Continuous rumble across its length, intensity ramping 0.2 → 0.5 |

Throttle haptics to 30 events per second. A setting disables them, and the game checks hardware support before playing any.

### Visual direction

- **Look:** flat 2D vector shapes with soft additive glow on a near-black blue-grey stone background (#0E1116 to #1A2029). No 3D, no gradients on UI chrome.
- **Pitch colours:** Quartz #EDEFF5, Amber #F2A93B, Cobalt #3E6BF2, Verdigris #3FBF9A and Violet #A46BF2. Each pitch also has a **unique crystal silhouette** (hexagon, triangle, diamond, round cluster, star), so colour is never the only cue.
- **Waves:** thin luminous rings tinted by pitch. Width is 1.5–5 px by A(t), and alpha is A(t) / a0 × 0.8. Image (reflected) rings draw at 60% alpha. Use one full-screen fragment shader with a uniform array of up to 64 rings (centre, radius, amplitude, colour), not per-wave sprites.
- **Interference feedback:** a bloom flash on the crystal scaled by k, plus a "×k" glyph for k ≥ 2 in the pitch colour. Glyphs for k ≥ 4 get a short screen-space ripple, which is skipped under Reduce Motion.
- **Mites:** 8 pt round bodies with two-frame walk cycles, tiny antennae, and a held shard tinted by its colour. Stunned Mites wobble.
- **Readability rule:** at most 3 visual layers above the background (rings, crystals and shards, UI). Particles never cover the bell's tap area.

## 9. UI/UX

The cavern fills the screen. UI chrome starts nearly empty and grows only as Discoveries unlock it, so the first minute shows just the bell and one counter.

### Screen layout (portrait)

- **Top bar (safe area):** currency chips, showing only unlocked currencies, compact notation (section 11), with a per-second rate under each on long-press. The Hum meter is a thin arc along the top edge that glows during a Crescendo, with a countdown.
- **Scene:** the full-bleed SpriteKit view. Vertical pan with one finger, pinch zoom 0.5×–1.5×, and double-tap empty space to snap back to the bell.
- **Structure dock (bottom):** a horizontal row of icons, one per unlocked structure, each with a badge when something is affordable. Tapping an icon, or the structure in the world, opens its panel.
- **Panels:** a SwiftUI bottom sheet with medium and large detents. The scene stays visible and keeps running behind the medium detent.

### Upgrade cards

Each card shows the name, level / max, the current → next value, the cost, and a row of small **Touches** chips (for example "Interference" or "Piles"). Tapping a chip briefly highlights that system in the scene, which teaches the interlocks. Purchase buttons support a ×1 / ×10 / Max toggle and hold-to-repeat at 8 per second. Locked future upgrades show as silhouettes with a one-word hint.

### Placement and composition

- **Pylons:** long-press a Pylon to lift it, then drag it. Invalid spots show red. A ghost ring preview shows where its re-emission will reach during the drag. Delay and pitch use a small inline popover.
- **Peal Loom:** a full-height sheet with one row per bell and 8 columns, plus a play-head synced to the Striker. A mini cavern preview at the top shows the pattern's rings live. Includes presets and 3 save slots.
- **Listening Post stats:** shards per second by colour, a histogram of k values over the last 60 s, and the top 3 crystals by damage. This lets curious players debug their own builds.

### Accessibility

- **Motor:** a "Hold to ring" option. Holding anywhere in the lower 25% of the screen counts as a True Strike on every beat, so precise timing is never required to finish the game.
- **Visual:** distinct crystal silhouettes are always on; there are high-contrast rings, optional damage numbers, and Dynamic Type in all panels.
- **Reduce Motion:** disables screen ripples and camera pans, and shows Discoveries as a static caption.
- **VoiceOver:** all panels are fully labelled. The scene exposes one summary element (for example "Hum 60 percent, 9 crystals standing, Seal 2 at stage 3") that refreshes every 5 s.
- **Left-handed mode:** mirrors the dock order and sheet controls.

### Dynamic Island (cosmetic only)

The island gets two purely visual treatments that never affect gameplay. Outside the app, a Live Activity keeps the cavern "ringing" while the player is away. Inside the app, the island looks like the top of the cavern, catching the sound.

**A. "Still ringing" Live Activity (app in background)**

- **Lifecycle:** request the activity on `scenePhase` becoming `.inactive` (ActivityKit requires the app to be in the foreground to start one). End it with `.immediate` dismissal the moment the app returns to the foreground, right before the offline card plays. The system ends an activity after 8 hours and can keep its Lock Screen card for 4 more, so set the dismissal date to start + 12 h, which matches the 12 h offline cap.
- **No updates after start:** no push server and no background work. All motion comes from `Text(timerInterval:)` and `ProgressView(timerInterval:)`, which tick by themselves. `ContentState` holds only the start date, the bell's pitch, the current chamber, and a pre-formatted idle-rate string (well under the 4 KB limit).
- **Compact:** on the leading side, a small bell glyph in the Great Bell's pitch colour. On the trailing side, a count-up timer of time away.
- **Minimal:** the bell glyph inside a circular `ProgressView(timerInterval:)` ring that fills over 12 h, a "sound ring" that shows how full the offline cap is.
- **Expanded:** the bell and chamber name on the leading side; one coloured dot per unlocked pitch on the trailing side; the caption *The cavern is still ringing.* in the centre; at the bottom, a linear cap-fill bar plus the static line "≈ 1.2M Am per hour" (from the idle rate × offline efficiency).
- **Lock Screen:** a static cavern silhouette with concentric rings in the unlocked pitch colours, plus the timer and cap bar.
- **Tap:** opens `tollworks://bell` and centres the camera on the bell.
- **Opt-in:** offered once as a Discovery after Seal 1 (*Keep listening from above?*), with a toggle in Settings. Respects `ActivityAuthorizationInfo().areActivitiesEnabled`.

**B. Island ripples (app in foreground)**

The system shows no Live Activity for the app the player is in, so this is drawn by the app around the camera cutout. It is a SwiftUI `Canvas` overlay above the SpriteKit view that ignores the safe area and lets touches pass through.

| Trigger | Effect around the island |
| --- | --- |
| True Strike | A thin glow traces the island's outline once (about 300 ms), in the bell's pitch colour |
| Wave reaching the top of the screen with A(t) above 25% of its a0 | A brief highlight runs along the island's lower edge from the side the wave arrived |
| Crescendo starts | Three pill-shaped ripples expand downward from the island over the scene, in the Hum colours |
| Seal stage or Discovery | One slow, wide pill ripple plus a soft glow that fades over 1.5 s |

- **Geometry:** there is no public API for the island's frame. Keep a small table in `content/island.json` keyed by screen size (roughly a 126 × 37 pt pill, 11 pt from the top edge, centred). Unknown devices and notch devices skip part B entirely.
- **Limits:** under Reduce Motion, use a static glow instead of ripples. Never cover HUD elements. At most one ripple set on screen at a time. A Settings toggle ("Island effects") turns it off.

## 10. Technical architecture

The stack is Swift 6 with SwiftUI for UI chrome, SpriteKit for the scene and no third-party runtime dependencies. All rules live in a pure-Swift `GameCore` package that never imports UIKit or SpriteKit. That keeps the simulation testable, deterministic, and runnable headless by the balance bot.

&#91;embedded content: module architecture · GameCore at the centre\]

Modules communicate only through `PlayerCommand` (in) and `GameEvent` (out), plus a read-only state snapshot. This lets separate coding agents own separate modules.

### Modules

| Module | Owns | Must not |
| --- | --- | --- |
| `GameCore` (SwiftPM) | Waves, crystals, shard particles and heightmap, Mite agents, economy, Hum, stat sheet, RNG, `step()` | Import UI frameworks, read the wall clock |
| `Content` | JSON definitions, a schema validator and loader that produce typed defs | Contain logic beyond parsing and validation |
| `Scene` | `CavernScene`, the ring shader, sprite pools, camera, touch-to-command mapping | Mutate `GameState` directly |
| `UI` | HUD, dock, panels, Loom, settings, an `@Observable` view model updated at 10 Hz | Run game rules |
| `Audio` / `Haptics` | Event-to-sound and event-to-pattern mapping, voice limits, throttles | Block the main thread |
| `Persistence` | Save, load, migration, iCloud sync | Know about rendering |
| `tools/balancebot` | A CLI running `GameCore` with scripted player policies, writing milestone CSV | Ship in the app |

### Core interfaces

```swift
enum PlayerCommand: Codable {
  case strike(bellID: BellID)
  case buy(upgradeID: String, count: BuyCount)   // .one, .ten, .max
  case retune(bellID: BellID, pitch: Pitch)
  case placePylon(id: Int, at: Vec2)
  case configurePylon(id: Int, delay: Double?, pitch: Pitch?)
  case setRoles(carrier: Int, climber: Int, scraper: Int)
  case setPeal(pattern: PealPattern)
  case setStrikerOffset(Double)
}

enum GameEvent {
  case waveSpawned(Wave)
  case crystalHit(crystalID: Int, k: Int, strain: Double)
  case crystalFractured(crystalID: Int, pitch: Pitch, yield: Double, k: Int)
  case sealStage(chamber: Int, stage: Int)
  case trueStrike, beat
  case shardsBanked(pitch: Pitch, amount: Double)
  case humChanged(Double), crescendoStarted, crescendoEnded
  case mitesStunned(count: Int), mossSpread(segment: Int)
  case discovery(id: String)
}

final class Simulation {
  init(content: ContentDB, state: GameState)
  func step(_ commands: [PlayerCommand]) -> [GameEvent]   // advances exactly 1/60 s
  var snapshot: GameState { get }                         // value type, Codable
}
```

### Data-driven upgrades

Upgrades are declared in `upgrades.json` as effect operations on named stats, never hand-coded:

```json
{ "id": "bell.heavier_clapper", "structure": "great_bell", "max": 30,
  "cost": { "currency": "quartz", "base": 10, "growth": 1.55 },
  "effects": [ { "stat": "bell.great.a0", "op": "mul", "value": 1.25 } ],
  "touches": ["damage", "mite_stun"], "unlock": "discovery.first_strike" }
```

A `StatSheet` recomputes derived stats from base values plus all upgrade levels whenever a purchase happens. Allowed ops are `add`, `mul`, `set` and `unlock`, applied in that order. Upgrade logic is therefore only content, and balance changes need no code.

### Loop and threading

- `CavernScene.update(_:)` accumulates real time and calls `step()` at a fixed 1/60 s, with at most 5 steps per frame. Rendering interpolates positions for 120 Hz ProMotion screens.
- Events are fanned out after each frame. Audio scheduling runs on its own serial queue.
- The app pauses when backgrounded and runs offline catch-up on return (section 11).

### Performance budget

| Metric | Budget (iPhone 12) |
| --- | --- |
| `step()` at worst-case load (96 waves, 2nd-order images, 80 crystals, 400 shards, 60 Mites) | ≤ 2.0 ms |
| Frame rate | 60 fps sustained; 120 fps on ProMotion when below 50% of the budget |
| Memory | ≤ 300 MB |
| Battery saver setting | Caps rendering at 30 fps; the simulation stays at 60 Hz |
| Cold launch to interactive | ≤ 2 s |

## 11. Persistence, offline progress & numbers

Saves are small, versioned, compressed JSON. Offline time earns currency but never advances seals, so no Discovery is ever skipped while the app is closed.

### Saving

- **Format:** the `GameState` snapshot is encoded with `JSONEncoder`, compressed with LZFSE (Apple Compression framework), and written atomically to `Application Support/save.tollsave`, keeping 3 rotating backups. The expected size is under 60 KB.
- **What is saved:** all currencies, upgrade levels, crystal HP and socket timers, seal stages, floor-heightmap bins, ledge contents, Mite count and roles, Pylon layout, Loom patterns, Hum level, RNG state, statistics and settings.
- **What is not saved:** in-flight waves and the interference buffer. On load, airborne shards drop straight down into the nearest bin.
- **When:** every 30 s, on every Discovery, on `scenePhase` becoming inactive, and before a Recast.
- **Schema:** an integer `schemaVersion` with chained migrations (`v1→v2→…`). Every migration gets a fixture save and a test.
- **iCloud:** mirror the compressed blob to `NSUbiquitousKeyValueStore`. On a conflict, keep the save with the higher progress score (seals × 10⁹ + lifetime Q-equivalent). If both diverged by more than 10 minutes of play, ask the player which to keep.
- **Support:** Settings has export and import of the save as a base64 string.

### Offline progress

- During play, track an **idle rate** per currency: a 5-minute rolling average of banked shards per second, sampled only when the player has not touched the screen for 60 s. Until a sample exists, use 40% of the overall rate.
- On return: elapsed = clamp(now − lastSaveWallClock, 0, 12 h), and earnings = idle rate × elapsed × 0.5 efficiency (a Timbre perk raises it to 1.0).
- Seals, crystals, moss and Hum do not change offline. Moss growth pausing offline is deliberate, so idle players are never punished.
- Show a "While the cavern rang…" card with the totals and a soft chord. Dismissing it banks the earnings.
- Negative or absurd elapsed times (clock tampering) are clamped silently. This is a single-player game, so there is no anti-cheat.

### Numbers

- Use `Double` everywhere in `GameCore`, never `Float`. v1 values peak around 10¹⁵, and Recast loops stay far below 10³⁰⁰, so no big-number library is needed.
- Debug builds assert on NaN and infinity. Release builds clamp to the last finite value and log the event.
- **Display format:** below 10,000, show grouped integers (`9,412`). From 10⁴ to 10¹⁸, show 3 significant figures with suffixes K, M, B, T, Qa, Qi (`12.4M`). Above that, use scientific notation (`4.21e21`). A setting forces scientific notation everywhere.
- Affordability compares `cost <= balance * (1 + 1e-9)` to avoid float-edge "can't afford" bugs.

## 12. Balance tables

All constants below live in `content/constants.json` and are starting points for the balance bot to tune, not final numbers. Per-upgrade costs are in section 5.

### Global constants

| Constant | Symbol | Start value | Range after upgrades |
| --- | --- | --- | --- |
| Great Bell amplitude | a0 | 10 | 10 → \~10⁷ |
| Wave decay | λ | 0.6 /s | 0.6 → 0.15 |
| Base wave speed | s | 300 u/s | +8% per pitch index |
| Interference window | W | 0.12 s | 0.12 → 0.21 |
| Interference exponent | γ | 1.3 | 1.3 → 2.0 (+0.3 in Crescendo) |
| Wall reflectivity | ρ | 0 (locked) | 0.30 → 0.86 |
| Aperture transmission | τ | 0.45 per seal | No upgrade; Pylons bypass it |
| Sympathy ratio | σ | 0 (locked) | 0.20 → 0.60 |
| Max generation | G\_max | 2 | 2 → 6 |
| Pile constant | K | 40 | 40 → \~1,100 |
| Socket regrow time | — | 8 s | 8 → 1.5 s |
| Striker interval | — | 2.0 s | 2.0 → 0.4 s |
| True Strike window | — | ±80 ms | ±80 → ±140 ms |
| Hum rise / fall | — | 0.15 / 0.08 per s | — |
| Crescendo length / cooldown | — | 10 s / 90 s | 20 s / 40 s |
| Offline cap / efficiency | — | 12 h / 0.5 | 12 h / 1.0 |

### Pacing guardrails (checked by the balance bot)

| Window | Time between affordable purchases (median) | Time between Discoveries |
| --- | --- | --- |
| 0–15 min | ≤ 20 s | ≤ 4 min |
| 15 min–2.5 h | ≤ 60 s | ≤ 15 min |
| 2.5–6.5 h | ≤ 3 min | ≤ 25 min |
| The Lid | ≤ 5 min | One final goal |

### Tuning rules

- Cost growth of 1.5–2.0 is for "stat" upgrades and 2.5–6 for "structural" upgrades that change rules (exponents, generations, hops).
- Each new chamber's first upgrades must be affordable within 2 minutes of entering it, using that chamber's own shards.
- An active player (True Strikes, Pylon tuning) should progress 2–3× faster than the Striker alone, never more than 4×.
- No single upgrade may raise steady-state income by more than 3×, as measured by the bot with A/B runs.

## 13. Milestones & agent work packages

Build in 7 milestones. Each ends in a playable build and a go/no-go check. M1 is the critical gate: if striking the bell is not satisfying with placeholder art, fix that before building anything else.

### Milestones

1. **M0 Foundations:** Xcode project, `GameCore` SwiftPM package, content loader with schema validation, CI (build, tests, SwiftLint), and the balance bot skeleton.
2. **M1 Core toy (go/no-go):** bell, waves, Quartz crystals, shards, heightmap piles, chutes, Mites, Striker, prototype audio and haptics. Gate: 5 internal testers keep tapping for more than 5 minutes without being asked.
3. **M2 First interlocks:** Echo, Sympathy, Tremor, interference with ×k feedback, Seal 1, Discoveries, upgrade panels, save and load. This completes the 15-minute vertical slice.
4. **M3 Chambers 2–3:** camera, apertures, Tuning Hall, Listening Post (Hum and Crescendo), ledges and Climbers, Pylons and Mirrors.
5. **M4 Chambers 4–5:** Damper Moss, Scrapers and Lichen, Hollows, Forge, secondary bells, Peal Loom, Armored crystals.
6. **M5 Ending:** the Lid, ending sequence, Font and Recast, Timbre perks, offline progress.
7. **M6 Ship:** final art and audio mix, accessibility pass, performance pass, String Catalog, TestFlight with 20+ external players, then App Store submission.

### Work packages

Each package is sized for one coding agent and touches one module. Agents may read other modules but change only their own, except for interface changes agreed in `Docs/Interfaces.md`.

| ID | Package | Module | Depends on | Deliverable and acceptance |
| --- | --- | --- | --- | --- |
| WP1 | Simulation skeleton | GameCore | — | `Simulation.step`, `GameState`, SplitMix64 RNG, event queue. Determinism test passes. |
| WP2 | Content and StatSheet | Content, GameCore | WP1 | JSON schemas, loader, effect ops. Invalid content fails CI with a readable error. |
| WP3 | Wave system | GameCore | WP1 | Wave model, hits, resonance, interference buffer, images, caps (section 3). Property tests pass. |
| WP4 | Crystals and seals | GameCore | WP3 | All crystal types and seal stages; the Lid. Unit tests for each type. |
| WP5 | Shards and heightmap | GameCore | WP1 | Particles, bundling, settling, repose, chutes, ledges, wave push, pile dampening. |
| WP6 | Mites | GameCore | WP5 | Role FSMs (Carrier, Climber, Scraper), stun, pathing along the floor and walls. |
| WP7 | Economy, Hum, offline | GameCore | WP2–WP6 | Currencies, purchases, Hum and Crescendo, idle rate, offline payout. |
| WP8 | Scene renderer | Scene | WP1 | Ring shader, sprite pools, camera, interpolation, touch → commands. 60 fps at worst-case load. |
| WP9 | UI shell | UI | WP2 | HUD, dock, upgrade sheet, Touches chips, settings, Discovery captions. |
| WP10 | Placement and Loom editors | UI, Scene | WP8, WP9 | Pylon drag with ghost preview, Loom sequencer with presets. |
| WP11 | Audio | Audio | WP1 events | Sample render script, voice pool, pentatonic mapping, Hum pad, shimmer bed. |
| WP12 | Haptics | Haptics | WP1 events | Pattern table (section 8) and throttling. |
| WP13 | Persistence | Persistence | WP1 | Save, backups, migrations, iCloud, export and import. |
| WP14 | Balance bot | tools | WP7 | CLI with 3 policies (idle, casual, active), a milestone CSV and CI thresholds (section 14). |
| WP15 | Accessibility | UI, Scene | WP9 | Hold to ring, Reduce Motion, VoiceOver summary, Dynamic Type. |
| WP16 | Dynamic Island | Widget extension, UI | WP7, WP9 | Live Activity (compact, minimal, expanded, Lock Screen) and the in-app ripple overlay (section 9). The activity starts on background and ends on foreground. Ripples line up within 2 pt of the cutout on every device in island.json. |

### Rules for agents

- Every PR includes tests for new `GameCore` behaviour and updates the relevant content JSON instead of hard-coding numbers.
- No force-unwraps or `try!` in shipping code. No third-party runtime dependencies without approval.
- Each PR description says which section of this spec it implements and lists any deviations.
- If a spec rule is ambiguous, choose the simplest reading, record it in `Docs/Decisions.md`, and continue.

## 14. Testing & acceptance

CI blocks a merge on any failing unit, determinism, property or balance check. Manual playtests gate each milestone.

### Automated

- **Determinism:** the same seed and the same recorded command log run for 100,000 ticks must produce an identical `GameState` hash, both twice in one run and across debug and release builds on the same device.
- **Unit tests:** resonance table, interference maths (k = 1 does nothing; k = 3 at γ = 2 gives 3×), image-wave hit positions against hand-computed values, sympathy generation cutoff, Pylon refractory period and hop limit, Hollow charge and burst, Armored k threshold, the pile dampening formula, the offline payout clamp, and number formatting edges (9,999 / 10,000 / 10¹⁸).
- **Property tests:** random Pylon layouts at maximum gain for 10 simulated minutes never exceed 96 waves or produce NaN or infinity. Currencies never go negative. Save → load → save is byte-identical apart from timestamps.
- **Migration tests:** every historical fixture save loads into the current schema.
- **Balance bot:** three policies (idle with Striker only; casual with check-ins every 15 min and greedy purchases; active with True Strikes and Pylon heuristics) must hit each Phase milestone (section 7) within ±25%, and respect the section 12 guardrails. CI posts the milestone CSV on every PR that changes content.
- **Performance:** `XCTMetric` tests on the worst-case scenario fixture assert `step()` ≤ 2 ms and frame time ≤ 16.6 ms on the CI device.
- **UI snapshots:** upgrade cards, the dock and the Loom in light and dark Dynamic Type sizes.

### Acceptance criteria per milestone

| Milestone | Must be true to close |
| --- | --- |
| M1 | A strike produces sound and haptics within 1 frame of the tap. A Quartz crystal cracks within 5 taps. Mites visibly clear the piles. The go/no-go playtest passes. |
| M2 | A fresh player reaches Seal 1 in 10–20 min without written instructions. 4 of 5 testers can explain what "×2" means afterward. |
| M3 | Seal 2 needs interference and testers discover it from the "needs ×2" hint alone. A Crescendo happens within 45 min. |
| M4 | Moss never stalls progress for more than 5 min when the player has Scrapers. The Loom has at least 2 presets that break Armored crystals. |
| M5 | The Lid is solvable by the active bot policy and by 3 of 3 internal testers within 90 min of reaching it. Recast works end to end. |
| M6 | No crashes in 20+ TestFlight players over 2 weeks; median session above 12 min; accessibility checklist (section 9) complete; all performance budgets met on iPhone 12. |

### Manual playtest checklist

- [ ] Is the first minute understandable with no text other than captions?
- [ ] Does each new structure feel like it changes how you play, not only how fast?
- [ ] Does the cavern sound pleasant at peak density for 10 minutes?
- [ ] Can a player finish using "Hold to ring" with no precise timing?
- [ ] Are there any upgrades that testers called pointless? Cut or rework them.

## 15. Open questions & alternate concepts

### Open questions

- [ ] Is premium at $4.99 the right model, or free with a single unlock after chamber 2?
- [ ] Should the Peal Loom arrive earlier (chamber 4) so composing becomes a bigger share of play?
- [ ] Should there be an iPad landscape layout, which would show the whole cavern at once, in v1.0 or v1.1?
- [ ] Should the bell samples be recorded from real bells (more character, licensing work) or pre-rendered synthesis (cheaper, fully ours)?
- [ ] Should there be Game Center achievements and a leaderboard for fastest Lid break, or keep the game fully offline?

### Alternate concepts (not chosen)

| Concept | Core mechanic | Why not chosen |
| --- | --- | --- |
| Undertow | Drag a moon to raise tides; sediment erodes, flows through carved channels, and grows reefs that redirect the tide | Fluid and erosion simulation is costly and harder to make deterministic |
| Orrery | Flick comets through placed gravity wells; slingshots mint stardust; orbits capture and moons form | Hard to read on a phone screen; orbits get chaotic |
| Mycel | Pulse nutrients through a growing fungal graph; fruiting where pulses meet; beetles graze spores | Similar to Tollworks' convergence idea but less tactile and less audible |

Ideas from these that could still fit in Tollworks: tides as a slow global amplitude cycle, from Undertow, and orbiting "moon" crystals that move through interference zones, from Orrery.
