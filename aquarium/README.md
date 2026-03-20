# Task: Create an Interactive 3D Aquarium Scene

You are an expert frontend and 3D graphics developer.

Your task is to generate a COMPLETE working web page that renders an interactive 3D aquarium scene which the user can rotate and explore.

---

## Main Goal

Create a **3D scene of an aquarium with animated fish**.

The final result must:

- render in a browser
- be interactive
- allow camera rotation
- contain animated fish swimming inside the aquarium

---
## Examples
|                             |                             |
|-----------------------------|-----------------------------|
| ![fishes1](img/fishes1.jpg) | ![fishes2](img/fishes2.jpg) |
| ![fishes3](img/fishes3.jpg) | ![fishes4](img/fishes4.jpg) |
| ![fishes5](img/fishes5.jpg) | ![fishes6](img/fishes6.jpg) |
| ![fishes5](img/fishes7.jpg) |

---

## Technical Requirements

- You need to use Three.js
- Install the main packages using `npm install electron@latest three@latest`
- Do NOT use heavy frameworks unless necessary.
- Use `"type": "module"` in `package.json`
- Use  `nodeIntegration: true` and `contextIsolation: false` in `main.js` to avoid any `IPC`
- `main.js` must load `index.html`
- `index.html` must load `ESM` app code just using `require('./app.js')`, it's not a mistake, this is a special hybrid `ESM` + `CJS` loader from `node` instead of `chromium`, that allow to avoid any `importmap` to use `node_modules`, just write imports inside app code and have fun,
  renderer process have full access to `node` and `node_modules` without any boilerplate!
- All scripts must be `ESM`, it's ok that `require` in `index.html` will load `ESM` script, this is a special `Electron` feature.
- Separated `style.css`
- Separated `app.js`

---

## Scene Requirements

### Aquarium

- Transparent glass aquarium
- Rectangular tank with dark frame bars and a stand under it
- Visible water volume
- Animated rippling water surface
- Transparency effect **without `transmission` materials** (simple transparency + clearcoat — `transmission` is too expensive and slows startup)
- Subtle lighting and reflections
- Animated caustic light pattern on the sand (small canvas, additive blending, low opacity, redrawn every 2nd frame, positioned above the sand relief)

### Fish

- Exactly **22 fish of 9 species**: clownfish, blue tang, fantail goldfish, guppy, angelfish, royal gramma (lengthwise gradient), neon tetra (**schooling**), butterflyfish, betta (large flowing fins)
- Very beautiful amazing and detailed fishes
- Detailed procedural skin textures: back→belly gradient, soft-edged stripes, dots, lengthwise gradients, overlapping scale arcs, noise
- Fins (dorsal, anal, pectorals, caudal) with a semi-transparent membrane texture: a fan of rays from the base, alpha falloff at edges
- Eyes (glossy dark sphere + pupil) and **gills on the sides** of every fish
- The fish bodies must be as realistic and detailed as possible. Even when swimming, they should properly deform and bend — use a segmented body approach (a tube of cross-sections displaced by a travelling wave) to achieve natural fish-like undulation and curvature during movement
- **The wave phase must be accumulated (`phase += freq * dt`), never computed as `time * freq`** — otherwise speed changes cause phase jumps and the fish twitches like crazy
- Beat frequency must be realistic (~0.4–2 Hz, clamped) and driven by a smoothed speed; amplitude ≈ 10–15% of body length, growing toward the tail, head nearly rigid
- **The tail fin must be a seamless continuation of the body**: its vertices use the same wave extrapolated past the tail so there is no visible gap or detachment while the body bends
- Dorsal and anal fins bend together with the body
- Fish must:
  - swim continuously
  - change direction smoothly
  - rotate naturally while moving — **turns must bend the body into a C-shape, with banking (roll) into the turn**, no rigid snapping rotations; heading must be exponentially smoothed
  - stay inside aquarium bounds (soft wall repulsion + hard clamp)
  - **never overlap each other** (pairwise separation force, min distance depends on fish sizes)
  - never get stuck (if nearly motionless for >1s, turn around and push off)
  - have a hard speed cap with easing toward a cruise speed
- Movement must be procedural (not static animation), randomized paths
- Neon tetras school: they follow a wandering school point with individual offsets

### Environment (inside the tank)

- Soft underwater lighting
- Subtle bluish tint, exponential fog
- Bubbles from several emitters
- Seaweed (twisted tapering ribbon blades with vertex-color gradient and sway)
- Pebbles
- Sand with relief and procedural texture
- Shell
- Rocks, branching corals, starfish, sea urchins with spikes
- All 3D objects is very detailed

### Shadows (mandatory)

- Shadow maps enabled (PCFSoft), two shadow-casting lights: a spotlight "lamp" above the tank and a directional "sun"; after changing the directional shadow camera frustum, call `updateProjectionMatrix()`
- Fish bodies and tails, seaweed, pebbles, rocks, corals, starfish, shells and urchins cast shadows; sand and room floor receive them — **never disable these shadows**
- Fill lights must stay moderate so shadows are not washed out; caustics must not wash them out either

### Room around the aquarium (background must not be empty)

- A large dome with a procedural **marine-themed pattern**: teal gradient, lamp glow, low-opacity silhouettes of fish, bubble chains, waves, starfish
- Hanging aquarium lamp suspended on two cables directly above the tank (glowing bar) with a shadow-casting spotlight aimed down into the water and a visible additive light cone
- A **procedural wooden plank floor**: boards with grain streaks, knots and seams, subtle sheen, receiving all shadows
- Floating dust particles in the air
- Colored accent rim lights behind the tank
- Room floor that receives shadows

---

## Interaction

User must be able to:

- rotate camera (mouse drag)
- zoom in/out (scroll wheel)
- orbit around aquarium

Use orbit controls or equivalent (with damping, min/max distance and polar angle limits).

---

## Animation

- Continuous animation loop with clamped `dt`
- Smooth FPS
- Fish movement must feel alive (randomized paths)

---

## Performance Requirements

- Do NOT use `transmission` materials
- Cap `pixelRatio` at ~1.5
- Shadow maps ~1024
- Throttle CPU work: caustics redraw every 2nd frame, seaweed normals every 2nd frame, fish tail normals every 3rd frame (fish body normals every frame)

---

## Code Quality

- Clean readable code in a clear OOP style, one class per responsibility (util/color helpers, texture factory, caustics, app/root, aquarium, seabed, seaweed, bubbles, room, fish builder, fish, school)
- Comments explaining important parts — every class and method commented
- Defensive defaults: species configs merge with defaults, color helpers tolerate `undefined` — nothing may crash on a missing field
- No placeholders
- Fully runnable immediately after copy-paste
- The result must work immediately when opened in a browser
