# ParticleJS

A canvas particle engine with eight presets, plus attract, repel and vortex modes to push them around. One file, no dependencies, no build step.

**Demo:** https://nodepec.github.io/ParticleJS/

## Run it

Open `index.html` in a browser. The demo page gets its styles and font from [l33t-ui](https://github.com/nodepec/l33t-ui), so it needs a connection to look right. The engine itself does not.

To run the tests, with Node 20 or later:

```
node --test
```

## Use the engine

Copy `particle.js` into your project.

```html
<div style="height: 400px"><canvas id="stage"></canvas></div>
<script src="particle.js"></script>
<script>
  const system = new ParticleJS.ParticleSystem('#stage', {
    autoResize: true,        // fill the parent element, and stay sharp on high-density screens
    background: '#04060b',
    backgroundAlpha: 0.18,   // below 1, moving particles leave a streak
  });
  system.usePreset('fire', 200, 300);
  system.start();
</script>
```

### Presets

`fire`, `sparkle`, `smoke`, `snow`, `galaxy`, `confetti`, `explosion` and `bubbles`.

`system.usePreset(name, x, y, options)` takes any of these options. Each preset's own values are in `ParticleJS.Presets[name].defaults`.

| Option | What it sets |
| --- | --- |
| `rate` | Particles a second |
| `count` | Particles in one burst |
| `life` | Seconds a particle lasts |
| `size` | Size in pixels |
| `gravity`, `wind` | Pull down, and to the right |
| `turbulence` | How much particles wander |
| `glow` | Glow size in pixels |
| `trail`, `additive` | `true` or `false` |

### Forces

A force added to the system acts on every particle until you remove it.

```js
const pull = system.addForce(new ParticleJS.AttractorForce(x, y, 60, 180)); // strength, radius
system.removeForce(pull);
```

There are `GravityForce`, `WindForce`, `BuoyancyForce`, `AttractorForce`, `RepellerForce` and `VortexForce`. To write your own, extend `Force` and change `p.ax` and `p.ay` in `apply(p, system)`.

### Your own emitters

```js
system.createEmitter('circle', {   // or 'point', 'line', 'rect'
  x: 200, y: 200, radius: 30,
  rate: 50,
  template: { life: 2, startSize: 12, endSize: 0, shape: 'star', glowSize: 8, colorStops: ['#ffffff', 'rgba(76, 155, 255, 0)'] },
  randomizers: { vx: () => Math.random() * 2 - 1, vy: () => -Math.random() * 3 },
  forces: [new ParticleJS.GravityForce(0, 4)],   // act on this emitter's particles only
});
```

Shapes are `circle`, `ring`, `square`, `triangle`, `star`, `spark` and `soft`. For anything else, give the template an `image`, or a `customDraw(ctx, particle, size, color)` function.

Speeds are in pixels per frame at 60 frames a second, and stay the same on faster and slower screens.
