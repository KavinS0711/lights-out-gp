# Lights Out GP

A 3D Grand Prix racing game that runs in your browser. Ten cars, three circuits, real rain and a wet road that works like a mirror, all in a single HTML file that works offline.

**Play it now:** [kavins0711.github.io/lights-out-gp](https://kavins0711.github.io/lights-out-gp/)

![Racing through the rain at night: tail lights and floodlights reflected in the wet road](docs/night-rain.jpg)

## Highlights

- **Rain that changes the race**: a slippery track, puddles that make the car slide, wet tyres, and spray that hides the cars ahead
- **A road that mirrors the scene**, using screen space reflections
- **Ray traced reflections** of the track and rivals in your car's paint and carbon fibre
- **A car that feels alive**: working suspension, flexing tyres, brakes that glow red and rubber that flies off
- **23,000 trees on every circuit**, with full 3D models up close
- **Volumetric clouds, global illumination, bloom, motion blur and heat haze**
- **Nothing to install**: play from a link, or download one file

| | |
|---|---|
| ![Ardenwood, a forest circuit](docs/forest.jpg) | ![Costa Brisa, a coastal circuit](docs/coast.jpg) |
| ![Brake discs glowing through the front wheel](docs/brakes.jpg) | ![Riding over a kerb](docs/kerb.jpg) |

![Waiting for the lights on a wet grid at Costa Brisa](docs/coast-rain.jpg)

## Features

**Racing**

- Races of 3, 5, 10 or 20 laps against nine rivals, at Rookie, Pro or Ace level
- Time trial against the ghost of your own best lap, saved separately for wet and dry
- Three circuits: Costa Brisa (coastal), Ardenwood (forest) and Al Noor (desert night race)
- Five teams, DRS, ERS boost, slipstreaming, tyre wear, damage and pit stops
- Track limits, with warnings and time penalties
- Driving assists: full (helps with braking, wheelspin and holding a straight line), racing line only, or off
- Four camera views, plus look back
- On-screen timing tower, track map, lap times, rev lights, and a marker that shows which way you are steering
- Keyboard steering that responds to quick taps, plus gamepad support
- Engine, wind, tyre, kerb and rain sounds, all made by code with no audio files

**Rain**

- Less grip and longer braking for you and your rivals
- Wheelspin when you use too much throttle out of slow corners
- Puddles that make the tyres float at speed. The ones you see are the ones that catch you
- Intermediate, wet and slick tyres, each with its own grip
- Flashing tail lights, so you can spot cars through the spray

**Graphics**

- Car modelled in Blender, with physically based paint, carbon fibre and rubber
- Suspension physics: every wheel has its own spring and damper, so the car dips, leans and rides over kerbs
- Tyres that flex: they flatten on the road, bulge under load and lean in corners
- Normal-mapped asphalt, grass, gravel and kerbs
- Ray traced reflections of the track and rivals in your car's paint and carbon fibre
- Screen space reflections, with puddles and raindrop ripples on the road
- Global illumination: sunlight bounces off the ground and the cars
- Ray-marched volumetric clouds
- A GPU particle system for spray, mist, tyre smoke, dust, stones and sparks
- Rubber that tears off hard-working tyres, tumbles through the air and collects off the racing line
- Brake discs that heat up and glow red through the wheels, then cool on the straights
- Heat haze behind the exhausts, and over the road on dry days
- HDR bloom on floodlights, tail lights, sparks and the sun
- Motion blur worked out separately for the track and each car, so your own car stays sharp
- Automatic quality: on slower computers it eases off subtle effects before sharpness, and turns them back up when it can

## Play

Play [in your browser](https://kavins0711.github.io/lights-out-gp/), or download [`Lights Out GP.html`](Lights%20Out%20GP.html) to play offline. You need a computer and a browser with WebGL 2, such as Chrome or Edge.

If your laptop has two graphics chips, set your browser to **High performance** in Windows Settings > System > Display > Graphics.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Steer | `A` `D` or arrow keys | Left stick |
| Throttle / brake | `W` `S` or arrow keys | Right / left trigger |
| Open DRS | `Space` | X |
| ERS boost (hold) | `E` | A |
| Call a pit stop | `P` | B |
| Choose the next tyres | `1` `2` `3` | |
| Change camera | `C` | Y |
| Look back | `B` | Right bumper |
| Put the car back on the track | `R` | Back |
| Pause | `Esc` | Start |
| Mute | `M` | |
| Bounced light / bloom / motion blur on or off | `G` / `L` / `K` | |
| Heat haze / ray tracing on or off | `H` / `T` | |

## Built with

JavaScript, [three.js](https://threejs.org), custom GLSL shaders and [Blender](https://www.blender.org), bundled with [esbuild](https://esbuild.github.io). Developed with Claude Code.

## Run it from source

Requires Node.js 20 or later.

```bash
npm install
npm run dev      # http://localhost:5173, rebuilds on every reload
npm run build    # writes Lights Out GP.html
npm test         # full races on every circuit, wet and dry, plus the checks below
```

The tests also cover wet-road grip, suspension, brake heat, keyboard steering, automatic quality and the ray tracer.

To rebuild the car model, run this with Blender 5.3. It writes `src/assets/car.glb`, which the game uses, and `blender/f1car.blend` to look at:

```bash
blender -b --factory-startup -P blender/build_car.py
```

## Where things are

| File | What it does |
|---|---|
| `src/sim.js`, `src/track.js` | Driving, rivals, tyres, pit stops and race rules |
| `src/input.js` | Keyboard and gamepad |
| `src/main.js`, `src/hud.js`, `src/audio.js` | Game loop, menus, cameras, on-screen displays and sound |
| `src/circuits.js` | Circuits, teams and tyre grip |
| `src/world.js`, `src/ground.js`, `src/trees.js` | Scenery, road surface and trees |
| `src/rain.js`, `src/puddles.js` | Rain, reflections and puddles |
| `src/suspension.js` | Springs, dampers and bumps |
| `src/tyreflex.js` | Tyre shape under load |
| `src/brakes.js` | Brake heat and glow |
| `src/raytrace.js`, `src/bvh.js` | Ray traced reflections |
| `src/quality.js` | Keeps the game smooth on slower computers |
| `src/clouds.js`, `src/gi.js` | Clouds and bounced light |
| `src/particles.js`, `src/effects.js` | Particle system and what sets it off |
| `src/bloom.js`, `src/motion.js`, `src/haze.js` | Bloom, motion blur and heat haze |
| `src/carmodel.js`, `src/surfaces.js` | Car model and its materials |
| `blender/build_car.py` | Builds the car in Blender |
| `test/` | Automatic tests |

To add a circuit, give `src/circuits.js` a list of `[x, z, corner radius, elevation]` points and a colour theme.

---

The teams, drivers, sponsors and circuits are made up. This project is not affiliated with Formula 1.
