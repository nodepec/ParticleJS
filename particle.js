(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.ParticleJS = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // Velocities are in pixels per frame at 60 frames a second, whatever the real frame rate is.
  const FRAME = 1 / 60;
  const TAU = Math.PI * 2;

  const MathUtils = {
    lerp: (a, b, t) => a + (b - a) * t,
    clamp: (v, min, max) => Math.min(Math.max(v, min), max),
    rand: (min, max) => min + Math.random() * (max - min),
    randItem: (arr) => arr[Math.floor(Math.random() * arr.length)],
    // 2D gradient noise, roughly -1 to 1.
    noise: (() => {
      const perm = Uint8Array.from({ length: 256 }, (_, i) => i);
      for (let i = 255; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      const p = Uint8Array.from({ length: 512 }, (_, i) => perm[i & 255]);
      const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
      const grad = (hash, x, y) => ((hash & 1) ? -x : x) + ((hash & 2) ? -y : y);
      return (x, y) => {
        const fx = Math.floor(x), fy = Math.floor(y);
        const X = fx & 255, Y = fy & 255;
        x -= fx; y -= fy;
        const u = fade(x), a = p[X] + Y, b = p[X + 1] + Y;
        return MathUtils.lerp(
          MathUtils.lerp(grad(p[a], x, y), grad(p[b], x - 1, y), u),
          MathUtils.lerp(grad(p[a + 1], x, y - 1), grad(p[b + 1], x - 1, y - 1), u),
          fade(y)
        );
      };
    })()
  };

  const parsedColors = new Map();

  const Color = {
    // Accepts { r, g, b, a }, [r, g, b, a] or any CSS colour string.
    parse: (color) => {
      if (Array.isArray(color)) return { r: color[0], g: color[1], b: color[2], a: color[3] ?? 1 };
      if (typeof color === 'object' && color !== null) return { r: color.r, g: color.g, b: color.b, a: color.a ?? 1 };
      if (!parsedColors.has(color)) parsedColors.set(color, Color._parseCss(color));
      return { ...parsedColors.get(color) };
    },
    _parseCss: (css) => {
      const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(css);
      if (hex) {
        const long = hex[1].length > 4 ? hex[1] : hex[1].replace(/./g, '$&$&');
        const [r, g, b, a = 255] = long.match(/../g).map(v => parseInt(v, 16));
        return { r, g, b, a: a / 255 };
      }
      if (!/^rgba?\([\d., ]+\)$/i.test(css)) {
        // Names, hsl() and the rest: the browser already knows how to read them.
        const el = document.createElement('div');
        el.style.color = css;
        document.body.appendChild(el);
        css = getComputedStyle(el).color;
        el.remove();
      }
      const [r = 255, g = 255, b = 255, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
      return { r, g, b, a };
    },
    lerp: (a, b, t) => ({
      r: MathUtils.lerp(a.r, b.r, t),
      g: MathUtils.lerp(a.g, b.g, t),
      b: MathUtils.lerp(a.b, b.b, t),
      a: MathUtils.lerp(a.a, b.a, t),
    }),
    toRgba: (c, alpha = c.a) =>
      `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${alpha.toFixed(3)})`,
    hsl2rgb: (h, s, l) => {
      s /= 100; l /= 100;
      const channel = (n) => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
      };
      return { r: channel(0), g: channel(8), b: channel(4), a: 1 };
    },
  };

  const polygon = (points) => (ctx) => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.fill();
  };
  const around = (count, radius) => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * TAU - Math.PI / 2;
    return { x: Math.cos(angle) * radius(i), y: Math.sin(angle) * radius(i) };
  });
  const SPOKES = around(8, () => 0.5);

  // Shapes that turn are drawn one unit wide, with the canvas scaled, turned and moved to suit.
  // Round ones look the same at any angle, so they go straight where they belong, which is quicker.
  // `area` is how much of the circle around it a shape fills, which sets how strongly it glows.
  const Shapes = {
    // No edge at all: the same blurred disc that glows are made of.
    soft: { area: 0.5 },
    circle: { area: 1, round: true, draw(ctx, x, y, size) { ctx.beginPath(); ctx.arc(x, y, size / 2, 0, TAU); ctx.fill(); } },
    ring: {
      area: 0.6, round: true,
      draw(ctx, x, y, size) { ctx.beginPath(); ctx.arc(x, y, size / 2, 0, TAU); ctx.lineWidth = size * 0.15; ctx.stroke(); },
    },
    square: { area: 1.27, draw(ctx) { ctx.fillRect(-0.5, -0.5, 1, 1); } },
    triangle: { area: 0.55, draw: polygon(around(3, () => 0.577)) },
    star: { area: 0.42, draw: polygon(around(10, i => i % 2 ? 0.225 : 0.5)) },
    spark: {
      area: 0.46,
      draw(ctx) {
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          ctx.moveTo(SPOKES[i].x, SPOKES[i].y);
          ctx.lineTo(SPOKES[i + 4].x, SPOKES[i + 4].y);
        }
        ctx.lineWidth = 0.1;
        ctx.stroke();
      },
    },
  };

  const RAMP_STEPS = 32;
  const MAX_RAMPS = 256;
  const GLOW_CELL = 64;

  // The colours a particle passes through in its life, ready to hand to the canvas.
  // Building these for every particle in every frame, and blurring each glow, is what used to be slow.
  class Ramp {
    constructor(stops) {
      this.stops = stops;
      const [first] = stops;
      this.steps = stops.every(c => c.r === first.r && c.g === first.g && c.b === first.b) ? 1 : RAMP_STEPS;
      this.solid = Array.from({ length: this.steps }, (_, i) => Color.toRgba(this.colorAt(i / Math.max(this.steps - 1, 1)), 1));
      this._glows = null;
    }

    colorAt(t) {
      const at = t * (this.stops.length - 1), i = Math.floor(at);
      return Color.lerp(this.stops[i], this.stops[Math.min(i + 1, this.stops.length - 1)], at - i);
    }

    alphaAt(t) {
      const at = t * (this.stops.length - 1), i = Math.floor(at), a = this.stops[i].a;
      return i + 1 < this.stops.length ? a + (this.stops[i + 1].a - a) * (at - i) : a;
    }

    stepAt(t) { return Math.round(t * (this.steps - 1)); }

    // A soft disc in each colour, side by side on one canvas. (Filling with a gradient each time is
    // about as quick, but browsers dither gradients, and enough of them on one spot show a mesh.)
    get glows() {
      if (!this._glows) {
        const canvas = this._glows = document.createElement('canvas');
        canvas.width = GLOW_CELL * this.steps;
        canvas.height = GLOW_CELL;
        const ctx = canvas.getContext('2d'), cell = ctx.createImageData(GLOW_CELL, GLOW_CELL), { data } = cell;
        for (let i = 0; i < GLOW_CELL * GLOW_CELL; i++) {
          const x = (i % GLOW_CELL + 0.5) / GLOW_CELL * 2 - 1, y = (Math.floor(i / GLOW_CELL) + 0.5) / GLOW_CELL * 2 - 1;
          // A Gaussian, cut off at three standard deviations.
          data[i * 4 + 3] = 255 * Math.max(0, Math.exp(-4.5 * (x * x + y * y)) - 0.011);
        }
        for (let step = 0; step < this.steps; step++) {
          const { r, g, b } = this.colorAt(step / Math.max(this.steps - 1, 1));
          for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; }
          ctx.putImageData(cell, step * GLOW_CELL, 0);
        }
      }
      return this._glows;
    }

    drawSoft(ctx, t, x, y, radius) {
      ctx.drawImage(this.glows, this.stepAt(t) * GLOW_CELL, 0, GLOW_CELL, GLOW_CELL, x - radius, y - radius, radius * 2, radius * 2);
    }
  }

  const WHITE = [{ r: 255, g: 255, b: 255, a: 1 }];
  const rampsByArray = new WeakMap();
  const rampsByColor = new Map();

  // Particles with the same colours share a ramp. Colours too close to tell apart count as the same,
  // so giving every particle its own random colour does not build a new ramp for each.
  function rampFor(colorStops) {
    const source = colorStops && colorStops.length ? colorStops : WHITE;
    let ramp = rampsByArray.get(source);
    if (!ramp) {
      const stops = source.map(Color.parse);
      const key = stops.map(c => `${c.r >> 3},${c.g >> 3},${c.b >> 3},${c.a.toFixed(2)}`).join(';');
      ramp = rampsByColor.get(key);
      if (!ramp) {
        if (rampsByColor.size >= MAX_RAMPS) rampsByColor.clear();
        rampsByColor.set(key, ramp = new Ramp(stops));
      }
      rampsByArray.set(source, ramp);
    }
    return ramp;
  }

  const NONE = [];

  class Particle {
    constructor(config = {}) {
      this.reset(config);
    }

    reset(config) {
      this.x = config.x ?? 0;
      this.y = config.y ?? 0;
      this.vx = config.vx ?? 0;
      this.vy = config.vy ?? 0;
      this.ax = 0;
      this.ay = 0;
      this.life = config.life ?? 1;
      this.maxLife = this.life;
      this.alive = true;
      this.startSize = config.startSize ?? config.size ?? 4;
      this.endSize = config.endSize ?? 0;
      this.rotation = config.rotation ?? 0;
      this.rotationSpeed = config.rotationSpeed ?? 0;
      this.mass = config.mass ?? 1;
      this.drag = config.drag ?? 0.99;
      this.bounce = config.bounce ?? 0;
      this.ramp = rampFor(config.colorStops);
      this.shape = Object.hasOwn(Shapes, config.shape ?? '') ? config.shape : 'circle';
      this.customDraw = config.customDraw ?? null;
      this.image = config.image ?? null;
      this.blendMode = config.blendMode ?? 'source-over';
      this.glowSize = config.glowSize ?? 0;
      this.glowRamp = config.glowColor ? rampFor([config.glowColor]) : null;
      this.trail = config.trail ?? false;
      this.trailLength = config.trailLength ?? 10;
      this.trailPoints = null;
      this.trailHead = 0;
      this.trailCount = 0;
      this.turbulence = config.turbulence ?? 0;
      this.turbulenceScale = config.turbulenceScale ?? 0.005;
      this.noiseOffset = Math.random() * 1000;
      this.forces = config.forces ?? NONE;
      this.behaviors = config.behaviors ?? NONE;
      this.data = config.data ?? null;
    }

    get progress() { return 1 - this.life / this.maxLife; }
    get currentColor() { return this.ramp.colorAt(this.progress); }
    get currentSize() { return this.startSize + (this.endSize - this.startSize) * this.progress; }

    update(dt, forces, system) {
      if (!this.alive) return;
      this.life -= dt;
      if (this.life <= 0) { this.alive = false; return; }

      this.ax = 0; this.ay = 0;
      for (let i = 0; i < forces.length; i++) forces[i].apply(this, system);
      for (let i = 0; i < this.forces.length; i++) this.forces[i].apply(this, system);

      if (this.turbulence > 0) {
        const t = system.time * 0.001;
        this.ax += MathUtils.noise(this.x * this.turbulenceScale + this.noiseOffset, t) * this.turbulence;
        this.ay += MathUtils.noise(this.y * this.turbulenceScale + this.noiseOffset + 100, t) * this.turbulence;
      }

      const drag = Math.pow(this.drag, dt * 60);
      this.vx = (this.vx + this.ax * dt) * drag;
      this.vy = (this.vy + this.ay * dt) * drag;
      this.x += this.vx * dt * 60;
      this.y += this.vy * dt * 60;
      this.rotation += this.rotationSpeed * dt;
    }

    // Remembers where the particle is, overwriting the oldest point once the trail is full.
    recordTrail() {
      const length = this.trailLength;
      if (this.trailPoints?.length !== length * 2) {
        this.trailPoints = new Float32Array(length * 2);
        this.trailHead = this.trailCount = 0;
      }
      this.trailHead = (this.trailHead + length - 1) % length;
      this.trailPoints[this.trailHead * 2] = this.x;
      this.trailPoints[this.trailHead * 2 + 1] = this.y;
      if (this.trailCount < length) this.trailCount++;
    }

    // The three parts of a particle. `opacity` scales the particle's own.
    drawTrail(ctx, opacity) {
      if (!this.trail || this.trailCount < 2) return;
      const { ramp, progress, trailPoints: points } = this;
      ctx.globalCompositeOperation = this.blendMode;
      ctx.globalAlpha = ramp.alphaAt(progress) * opacity * 0.3;
      ctx.strokeStyle = ramp.solid[ramp.stepAt(progress)];
      ctx.lineWidth = this.currentSize * 0.5;
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      for (let i = 0; i < this.trailCount; i++) {
        const at = ((this.trailHead + i) % this.trailLength) * 2;
        ctx.lineTo(points[at], points[at + 1]);
      }
      ctx.stroke();
    }

    // Stands in for canvas `shadowBlur`, which is far slower. Blurring a disc gives very nearly
    // a Gaussian, wider and fainter than the disc by an amount that can be worked out.
    drawGlow(ctx, opacity) {
      if (this.glowSize <= 0) return;
      const { progress, currentSize: size } = this, ramp = this.glowRamp ?? this.ramp;
      const r2 = size * size / 4, variance = this.glowSize * this.glowSize / 4 + r2 / 4;
      const strength = Math.min(1, Shapes[this.shape].area * r2 / (2 * variance));
      const reach = 3 * Math.sqrt(variance);
      ctx.globalCompositeOperation = this.blendMode;
      ctx.globalAlpha = this.ramp.alphaAt(progress) * ramp.alphaAt(progress) * strength * opacity;
      ramp.drawSoft(ctx, progress, this.x, this.y, reach);
    }

    // `scale` is canvas pixels per CSS pixel. The canvas is expected, and left, scaled by it.
    drawBody(ctx, opacity, scale) {
      const { x, y, ramp, progress, currentSize: size } = this;
      if (size <= 0) return;
      const shape = Shapes[this.shape], custom = this.image || this.customDraw;
      ctx.globalCompositeOperation = this.blendMode;
      ctx.globalAlpha = ramp.alphaAt(progress) * opacity;
      if (shape === Shapes.soft && !custom) { ramp.drawSoft(ctx, progress, x, y, size); return; }
      ctx.fillStyle = ctx.strokeStyle = ramp.solid[ramp.stepAt(progress)];
      if (shape.round && !custom) { shape.draw(ctx, x, y, size); return; }

      const unit = custom ? scale : scale * size;
      const cos = Math.cos(this.rotation) * unit, sin = Math.sin(this.rotation) * unit;
      ctx.setTransform(cos, sin, -sin, cos, x * scale, y * scale);
      if (this.image) {
        ctx.drawImage(this.image, -size / 2, -size / 2, size, size);
      } else if (this.customDraw) {
        ctx.save();
        this.customDraw(ctx, this, size, this.currentColor);
        ctx.restore();
      } else {
        shape.draw(ctx);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
  }

  class Force {
    apply(particle, system) {}
  }

  class GravityForce extends Force {
    constructor(gx = 0, gy = 9.8) { super(); this.gx = gx; this.gy = gy; }
    apply(p) { p.ax += this.gx / p.mass; p.ay += this.gy / p.mass; }
  }

  class WindForce extends Force {
    constructor(strength = 1, angle = 0) { super(); this.strength = strength; this.angle = angle; }
    apply(p) {
      p.ax += Math.cos(this.angle) * this.strength / p.mass;
      p.ay += Math.sin(this.angle) * this.strength / p.mass;
    }
  }

  class BuoyancyForce extends Force {
    constructor(density = 0.5, gy = 9.8) { super(); this.density = density; this.gy = gy; }
    apply(p) { p.ay -= this.gy * this.density; }
  }

  // Forces with a centre, which fade out towards their radius.
  class PointForce extends Force {
    constructor(x, y, strength, radius, falloff = 'linear') {
      super(); this.x = x; this.y = y; this.strength = strength; this.radius = radius; this.falloff = falloff;
    }
    apply(p) {
      const dx = this.x - p.x, dy = this.y - p.y, d2 = dx * dx + dy * dy;
      if (d2 === 0 || d2 > this.radius * this.radius) return;
      const d = Math.sqrt(d2), near = 1 - d / this.radius;
      const fade = this.falloff === 'linear' ? near : this.falloff === 'quadratic' ? near * near : 1;
      const pull = this.strength * fade / p.mass;
      this.push(p, (dx / d) * pull, (dy / d) * pull);
    }
    push(p, towardX, towardY) {}
  }

  class AttractorForce extends PointForce {
    constructor(x, y, strength = 100, radius = 200, falloff) { super(x, y, strength, radius, falloff); }
    push(p, x, y) { p.ax += x; p.ay += y; }
  }

  class RepellerForce extends PointForce {
    constructor(x, y, strength = 100, radius = 200, falloff) { super(x, y, strength, radius, falloff); }
    push(p, x, y) { p.ax -= x; p.ay -= y; }
  }

  class VortexForce extends PointForce {
    constructor(x, y, strength = 50, radius = 200, falloff) { super(x, y, strength, radius, falloff); }
    push(p, x, y) { p.ax -= y; p.ay += x; }
  }

  class Emitter {
    constructor(config = {}) {
      this.x = config.x ?? 0;
      this.y = config.y ?? 0;
      this.active = config.active ?? true;
      this.rate = config.rate ?? 30;
      this.burst = config.burst ?? 0;
      this.duration = config.duration ?? Infinity;
      this.spread = config.spread ?? 0;
      this.template = config.template ?? {};
      this.randomizers = config.randomizers ?? {};
      // These act only on this emitter's own particles.
      this.forces = config.forces ?? [];
      this.behaviors = config.behaviors ?? [];
      this.elapsed = 0;
      this._owed = 0;
    }

    // Moves the emitter, along with any of its forces that have a centre.
    moveTo(x, y) {
      for (const force of this.forces) {
        if (force instanceof PointForce) { force.x += x - this.x; force.y += y - this.y; }
      }
      this.x = x;
      this.y = y;
    }

    _spawnPosition() { return randomInDisc(this.x, this.y, this.spread); }

    _spawn() {
      const config = Object.assign({}, this.template, this._spawnPosition());
      for (const key in this.randomizers) config[key] = this.randomizers[key](config[key]);
      config.forces = this.forces;
      config.behaviors = this.behaviors;
      return new Particle(config);
    }

    update(dt, particles, max = Infinity) {
      if (!this.active) return;
      this.elapsed += dt;
      if (this.elapsed > this.duration) { this.active = false; return; }

      const onlyBurst = this.burst > 0 && this.rate <= 0;
      this._owed += this.burst + dt * this.rate;
      this.burst = 0;
      for (; this._owed >= 1; this._owed--) {
        if (particles.length >= max) { this._owed = 0; break; }
        particles.push(this._spawn());
      }
      if (onlyBurst) this.active = false;
    }
  }

  function randomInDisc(x, y, radius) {
    const angle = Math.random() * TAU, r = Math.random() * radius;
    return { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r };
  }

  class LineEmitter extends Emitter {
    constructor(config = {}) {
      super(config);
      this.x2 = config.x2 ?? this.x;
      this.y2 = config.y2 ?? this.y;
    }
    moveTo(x, y) {
      this.x2 += x - this.x;
      this.y2 += y - this.y;
      super.moveTo(x, y);
    }
    _spawnPosition() {
      const t = Math.random();
      return { x: MathUtils.lerp(this.x, this.x2, t), y: MathUtils.lerp(this.y, this.y2, t) };
    }
  }

  class RectEmitter extends Emitter {
    constructor(config = {}) {
      super(config);
      this.width = config.width ?? 100;
      this.height = config.height ?? 100;
    }
    _spawnPosition() {
      return {
        x: this.x + (Math.random() - 0.5) * this.width,
        y: this.y + (Math.random() - 0.5) * this.height
      };
    }
  }

  class CircleEmitter extends Emitter {
    constructor(config = {}) {
      super(config);
      this.radius = config.radius ?? 50;
      this.onEdge = config.onEdge ?? false;
    }
    _spawnPosition() {
      if (!this.onEdge) return randomInDisc(this.x, this.y, this.radius);
      const angle = Math.random() * TAU;
      return { x: this.x + Math.cos(angle) * this.radius, y: this.y + Math.sin(angle) * this.radius };
    }
  }

  const EMITTERS = { point: Emitter, line: LineEmitter, rect: RectEmitter, circle: CircleEmitter };

  const Behaviors = {
    bounceEdges: (padding = 0) => (p, system) => {
      const inset = padding + p.currentSize / 2;
      if (p.x < inset) { p.x = inset; p.vx = Math.abs(p.vx) * p.bounce; }
      else if (p.x > system.width - inset) { p.x = system.width - inset; p.vx = -Math.abs(p.vx) * p.bounce; }
      if (p.y < inset) { p.y = inset; p.vy = Math.abs(p.vy) * p.bounce; }
      else if (p.y > system.height - inset) { p.y = system.height - inset; p.vy = -Math.abs(p.vy) * p.bounce; }
    },
    wrapEdges: (padding = 0) => (p, system) => {
      if (p.x < -padding) p.x = system.width + padding;
      else if (p.x > system.width + padding) p.x = -padding;
      if (p.y < -padding) p.y = system.height + padding;
      else if (p.y > system.height + padding) p.y = -padding;
    },
    killEdges: (padding = 50) => (p, system) => {
      if (p.x < -padding || p.x > system.width + padding ||
          p.y < -padding || p.y > system.height + padding) p.alive = false;
    },
  };

  const { rand, randItem } = MathUtils;
  const vary = (min, max) => (v) => v * rand(min, max);
  const between = (min, max) => () => rand(min, max);
  const anyAngle = between(0, TAU);
  const rgb = (r, g, b, ...alphas) => alphas.map(a => ({ r, g, b, a }));

  // Shared arrays, not a new one per particle, so each set of colours is prepared once.
  const CONFETTI = [[255, 80, 80], [255, 200, 50], [80, 200, 120], [100, 150, 255], [220, 100, 255]]
    .map(([r, g, b]) => rgb(r, g, b, 1, 0));
  const GALAXY = Array.from({ length: 12 }, (_, i) => {
    const { r, g, b } = Color.hsl2rgb(200 + i * 10, 80, 70);
    return [...rgb(r, g, b, 0, 0.9), ...rgb(255, 255, 255, 0.2), ...rgb(r, g, b, 0)];
  });

  // Every preset takes the same options, and lists its own values for them in `defaults`.
  function preset(defaults, build) {
    const create = (x, y, options = {}) => {
      const o = { ...defaults, ...options };
      const def = build(x, y, o);
      return {
        emitter: {
          type: def.type ?? 'circle',
          config: {
            x, y, rate: o.rate, burst: o.count, radius: o.radius,
            ...def.config,
            template: {
              life: o.life, startSize: o.size, endSize: 0,
              turbulence: o.turbulence, glowSize: o.glow, trail: o.trail,
              blendMode: o.additive ? 'lighter' : 'source-over',
              ...def.template,
            },
            randomizers: def.randomizers,
          },
        },
        forces: [new GravityForce(0, o.gravity), new WindForce(o.wind), ...(def.forces ?? [])],
        behaviors: def.behaviors ?? [],
      };
    };
    create.defaults = defaults;
    return create;
  }

  const BASE = { rate: 0, count: 0, gravity: 0, wind: 0, turbulence: 0, glow: 0, trail: false, additive: false };

  const Presets = {
    fire: preset({ ...BASE, rate: 120, life: 1.4, size: 34, radius: 26, gravity: -4, wind: 0.1, turbulence: 6, additive: true }, () => ({
      template: {
        drag: 0.97,
        shape: 'soft',
        turbulenceScale: 0.008,
        colorStops: [...rgb(255, 200, 90, 0), ...rgb(255, 150, 40, 0.28), ...rgb(255, 80, 15, 0.26), ...rgb(130, 25, 10, 0)],
      },
      randomizers: { vx: between(-0.6, 0.6), vy: between(-3, -1.5), life: vary(0.6, 1.4), startSize: vary(0.5, 1.5) },
    })),

    sparkle: preset({ ...BASE, rate: 70, life: 1.5, size: 9, radius: 60, gravity: 0.3, glow: 8, trail: true, additive: true }, () => ({
      template: {
        drag: 0.985,
        shape: 'star',
        trailLength: 5,
        colorStops: [...rgb(255, 220, 100, 0), ...rgb(255, 255, 200, 1), ...rgb(200, 160, 255, 0)],
      },
      randomizers: {
        vx: between(-2, 2), vy: between(-2, 2), life: vary(0.5, 1.5), startSize: vary(0.4, 1.8),
        rotation: anyAngle, rotationSpeed: between(-5, 5),
      },
    })),

    smoke: preset({ ...BASE, rate: 24, life: 5, size: 24, radius: 12, gravity: -0.6, wind: 0.3, turbulence: 2 }, (x, y, o) => ({
      template: {
        endSize: o.size * 4,
        drag: 0.99,
        shape: 'soft',
        turbulenceScale: 0.004,
        colorStops: [...rgb(90, 96, 108, 0), ...rgb(120, 126, 138, 0.3), ...rgb(150, 156, 168, 0.14), ...rgb(170, 176, 188, 0)],
      },
      randomizers: { vx: between(-0.3, 0.3), vy: between(-1.5, -0.5), life: vary(0.8, 1.2) },
    })),

    // Falls from a line above the canvas, `width` pixels long.
    snow: preset({ ...BASE, rate: 50, life: 10, size: 5, width: 800, gravity: 0.3, wind: 0.1, turbulence: 1 }, (x, y, o) => ({
      type: 'line',
      config: { x: 0, y: -10, x2: o.width, y2: -10 },
      template: {
        endSize: o.size,
        drag: 0.998,
        turbulenceScale: 0.003,
        colorStops: [...rgb(220, 235, 255, 0.8), ...rgb(255, 255, 255, 0.9), ...rgb(200, 220, 255, 0)],
      },
      randomizers: {
        vx: between(-0.3, 0.3), vy: between(0.5, 1.5), life: vary(0.8, 1.2),
        startSize: vary(0.4, 1.8), endSize: vary(0.4, 1.8),
      },
    })),

    // The forces reach well past `radius`. They are zero at their own edge, where nothing would move.
    galaxy: preset({ ...BASE, rate: 90, life: 6, size: 4, radius: 200, spin: 9, attraction: 3, glow: 8, trail: true, additive: true }, (x, y, o) => ({
      template: { drag: 0.97, trailLength: 12 },
      randomizers: { life: vary(0.5, 1.5), startSize: vary(0.5, 2), colorStops: () => randItem(GALAXY) },
      forces: [
        new VortexForce(x, y, o.spin, o.radius * 1.5),
        new AttractorForce(x, y, o.attraction, o.radius * 1.5, 'none'),
      ],
    })),

    confetti: preset({ ...BASE, count: 120, life: 3, size: 10, gravity: 8, wind: 0.1 }, () => ({
      type: 'point',
      template: { endSize: 8, drag: 0.985, bounce: 0.4, shape: 'square' },
      randomizers: {
        vx: between(-8, 8), vy: between(-15, -5), life: vary(0.7, 1.3), startSize: vary(0.5, 1.5),
        rotation: anyAngle, rotationSpeed: between(-8, 8), colorStops: () => randItem(CONFETTI),
      },
      behaviors: [Behaviors.bounceEdges(0)],
    })),

    explosion: preset({ ...BASE, count: 80, life: 1.2, size: 8, radius: 5, gravity: 2, glow: 12, trail: true, additive: true }, () => ({
      template: {
        drag: 0.97,
        trailLength: 6,
        colorStops: [...rgb(255, 240, 80, 1), ...rgb(255, 100, 20, 0.8), ...rgb(150, 50, 10, 0)],
      },
      randomizers: {
        vx: between(-12, 12), vy: between(-12, 12), life: vary(0.5, 1.5), startSize: vary(0.3, 2),
        shape: () => randItem(['circle', 'star', 'spark']), rotationSpeed: between(-10, 10),
      },
    })),

    bubbles: preset({ ...BASE, rate: 15, life: 4, size: 20, radius: 40, gravity: -4, turbulence: 0.1 }, (x, y, o) => ({
      template: {
        endSize: o.size,
        drag: 0.992,
        shape: 'ring',
        colorStops: [...rgb(120, 200, 255, 0), ...rgb(180, 230, 255, 0.6), ...rgb(255, 255, 255, 0)],
      },
      randomizers: {
        vx: between(-0.3, 0.3), vy: between(-1.5, -0.5), life: vary(0.7, 1.3),
        startSize: vary(0.5, 2), endSize: vary(0.5, 2),
      },
    })),
  };

  // A step longer than this (a slow frame, or coming back to the tab) slows time down instead of jumping.
  const MAX_STEP = 0.05;
  // Fading more often than this, in seconds, would round away to nothing in 8-bit colour.
  const MIN_FADE_TIME = 0.012;

  class ParticleSystem {
    constructor(canvas, options = {}) {
      this.canvas = typeof canvas === 'string' ? document.querySelector(canvas) : canvas;
      if (!this.canvas) throw new Error('ParticleJS: Canvas not found');
      this.ctx = this.canvas.getContext('2d');
      this.width = this.canvas.width;
      this.height = this.canvas.height;
      this.pixelRatio = 1;
      this.maxPixelRatio = options.maxPixelRatio ?? 2;
      this.particles = [];
      this.emitters = [];
      // These act on every particle.
      this.forces = [];
      this.behaviors = [];
      this.maxParticles = options.maxParticles ?? 10000;
      this.background = options.background ?? null;
      this.backgroundAlpha = options.backgroundAlpha ?? 1;
      this.onUpdate = options.onUpdate ?? null;
      this.onBeforeDraw = options.onBeforeDraw ?? null;
      this.onAfterDraw = options.onAfterDraw ?? null;
      this.time = 0;
      this.running = false;
      this.stats = { fps: 0, particles: 0, emitters: 0 };
      this._frameTime = 0;
      this._raf = null;
      this._lastTime = null;
      this._sinceTrail = 0;
      this._sinceFade = 0;
      this._loop = this._loop.bind(this);
      if (options.autoResize) this._setupResize();
    }

    start() {
      if (this.running) return this;
      this.running = true;
      this._lastTime = null;
      this._raf = requestAnimationFrame(this._loop);
      return this;
    }

    stop() {
      this.running = false;
      cancelAnimationFrame(this._raf);
      return this;
    }

    // Runs the simulation forward without drawing it.
    advance(seconds) {
      for (let left = seconds; left > 1e-6; left -= FRAME) this._update(Math.min(left, FRAME));
      return this;
    }

    clear() { return this.clearParticles().clearEmitters(); }
    clearParticles() { this.particles = []; this.stats.particles = 0; return this; }
    clearEmitters() { this.emitters = []; this.stats.emitters = 0; return this; }
    clearForces() { this.forces = []; return this; }

    destroy() {
      this.stop();
      this._removeResize?.();
      this.clear().clearForces();
    }

    addEmitter(emitter) { this.emitters.push(emitter); return emitter; }
    removeEmitter(emitter) { this.emitters = this.emitters.filter(e => e !== emitter); return this; }
    createEmitter(type = 'point', config = {}) { return this.addEmitter(new (EMITTERS[type] ?? Emitter)(config)); }

    addForce(force) { this.forces.push(force); return force; }
    removeForce(force) { this.forces = this.forces.filter(f => f !== force); return this; }
    addBehavior(fn) { this.behaviors.push(fn); return this; }

    usePreset(name, x, y, options = {}) {
      if (!Object.hasOwn(Presets, name)) throw new Error(`ParticleJS: Unknown preset "${name}"`);
      const { emitter, forces, behaviors } = Presets[name](x, y, options);
      this.createEmitter(emitter.type, { ...emitter.config, forces, behaviors });
      return this;
    }

    burst(x, y, config = {}) {
      const { count = 30, spread = TAU, angle = 0, minSpeed = 1, maxSpeed = 8, minLife = 0.5, maxLife = 2, minSize = 3, maxSize = 10, ...look } = config;
      const colorStops = look.colorStops ?? rgb(255, 255, 255, 1, 0);
      for (let i = 0; i < count && this.particles.length < this.maxParticles; i++) {
        const a = angle + rand(-0.5, 0.5) * spread, speed = rand(minSpeed, maxSpeed);
        this.particles.push(new Particle({
          drag: 0.97, trailLength: 5, ...look, colorStops, x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rand(minLife, maxLife),
          startSize: rand(minSize, maxSize),
        }));
      }
      return this;
    }

    _loop(now) {
      if (!this.running) return;
      this._raf = requestAnimationFrame(this._loop);
      const elapsed = this._lastTime === null ? 0 : (now - this._lastTime) / 1000;
      this._lastTime = now;
      if (elapsed <= 0) return;

      // A gap this long is a hidden tab, not a slow frame.
      if (elapsed < 1) {
        this._frameTime = this._frameTime ? MathUtils.lerp(this._frameTime, elapsed, 0.05) : elapsed;
        this.stats.fps = Math.round(1 / this._frameTime);
      }

      const dt = Math.min(elapsed, MAX_STEP);
      this._update(dt);
      this.draw(dt);
      if (this.onUpdate) this.onUpdate(dt, this);
    }

    _update(dt) {
      this.time += dt * 1000;
      for (const emitter of this.emitters) emitter.update(dt, this.particles, this.maxParticles);
      if (this.emitters.some(e => !e.active)) this.emitters = this.emitters.filter(e => e.active);

      // Trails keep one point per 60th of a second, so they are the same length on a faster screen.
      this._sinceTrail += dt;
      const recordTrails = this._sinceTrail > FRAME * 0.75;
      if (recordTrails) this._sinceTrail = 0;

      const { particles, forces, behaviors } = this;
      let kept = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.update(dt, forces, this);
        for (let j = 0; j < behaviors.length; j++) behaviors[j](p, this);
        for (let j = 0; j < p.behaviors.length; j++) p.behaviors[j](p, this);
        if (!p.alive) continue;
        if (recordTrails && p.trail) p.recordTrail();
        particles[kept++] = p;
      }
      particles.length = kept;
      this.stats.particles = kept;
      this.stats.emitters = this.emitters.length;
    }

    // `dt` is how long the frame lasts, for fading.
    draw(dt = FRAME) {
      const { ctx, width, height, pixelRatio } = this;
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      let opacity = 1;
      if (this.onBeforeDraw) {
        this.onBeforeDraw(ctx, this);
      } else if (this.background) {
        // A see-through background leaves the last few frames showing. Both the fade and what is drawn
        // over it are scaled by time, or a faster screen would show brighter, shorter streaks.
        if (this.backgroundAlpha < 1) opacity = Math.min(1, dt / FRAME);
        this._sinceFade += dt;
        if (this.backgroundAlpha >= 1 || this._sinceFade >= MIN_FADE_TIME) {
          ctx.globalAlpha = 1 - Math.pow(1 - this.backgroundAlpha, this._sinceFade / FRAME);
          ctx.fillStyle = this.background;
          ctx.fillRect(0, 0, width, height);
          this._sinceFade = 0;
        }
      } else {
        ctx.clearRect(0, 0, width, height);
      }
      // One kind at a time: like after like is about a quarter faster than a mixture.
      const { particles } = this;
      for (let i = 0; i < particles.length; i++) particles[i].drawTrail(ctx, opacity);
      for (let i = 0; i < particles.length; i++) particles[i].drawGlow(ctx, opacity);
      for (let i = 0; i < particles.length; i++) particles[i].drawBody(ctx, opacity, pixelRatio);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (this.onAfterDraw) this.onAfterDraw(ctx, this);
      return this;
    }

    // Sizes are in CSS pixels. `pixelRatio` is how many canvas pixels to use for each.
    resize(width, height, pixelRatio = this.pixelRatio) {
      this.width = width;
      this.height = height;
      this.pixelRatio = pixelRatio;
      this.canvas.width = Math.round(width * pixelRatio);
      this.canvas.height = Math.round(height * pixelRatio);
      if (this.particles.length) this.draw();
      return this;
    }

    // Keeps the canvas the size of its parent, and sharp on high-density screens.
    _setupResize() {
      const parent = this.canvas.parentElement;
      const fit = () => {
        const { clientWidth: w, clientHeight: h } = parent;
        const ratio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
        if (w === this.width && h === this.height && ratio === this.pixelRatio) return;
        this.canvas.style.width = w + 'px';
        this.canvas.style.height = h + 'px';
        this.resize(w, h, ratio);
      };
      const observer = new ResizeObserver(fit);
      observer.observe(parent);
      window.addEventListener('resize', fit);
      fit();
      this._removeResize = () => { observer.disconnect(); window.removeEventListener('resize', fit); };
    }
  }

  return {
    ParticleSystem,
    Particle,
    Emitter, LineEmitter, RectEmitter, CircleEmitter,
    Force, GravityForce, WindForce, AttractorForce, RepellerForce, VortexForce, BuoyancyForce,
    Behaviors,
    Presets,
    Color,
    MathUtils,
  };
});
