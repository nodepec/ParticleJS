// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const PJS = require('../particle.js');

const { ParticleSystem, Particle, Emitter, Presets, Behaviors, Color } = PJS;
const near = (actual, expected, slack) =>
  assert.ok(Math.abs(actual - expected) <= slack, `${actual} is not within ${slack} of ${expected}`);

// Enough of a canvas for everything except drawing.
const makeSystem = (options) => new ParticleSystem({ width: 800, height: 600, getContext: () => ({}) }, options);
const still = { life: 100, drag: 1 };

test('all eight presets emit particles', () => {
  const names = ['fire', 'sparkle', 'smoke', 'snow', 'galaxy', 'confetti', 'explosion', 'bubbles'];
  assert.deepEqual(Object.keys(Presets).sort(), [...names].sort());
  for (const name of names) {
    const system = makeSystem().usePreset(name, 400, 300).advance(0.5);
    assert.ok(system.particles.length > 0, name);
    for (const p of system.particles) assert.ok(Number.isFinite(p.x + p.y + p.vx + p.vy + p.currentSize), name);
  }
});

test('an unknown preset is refused', () => {
  assert.throws(() => makeSystem().usePreset('toString', 0, 0), /Unknown preset/);
});

test('preset options replace the defaults', () => {
  const system = makeSystem().usePreset('fire', 0, 0, { rate: 5, gravity: 7, additive: false });
  const [emitter] = system.emitters;
  assert.equal(emitter.rate, 5);
  assert.equal(emitter.forces[0].gy, 7);
  assert.equal(emitter.template.blendMode, 'source-over');
  assert.equal(emitter.template.life, Presets.fire.defaults.life);
});

test("one preset's forces and edges do not touch another's particles", () => {
  const system = makeSystem();
  for (let i = 0; i < 5; i++) system.usePreset('confetti', 400, 300);
  assert.equal(system.forces.length, 0);
  assert.equal(system.behaviors.length, 0);
  system.advance(0.1);
  const p = new Particle({ ...still, x: -50, y: 10 });
  system.particles.push(p);
  system.advance(0.5);
  assert.deepEqual([p.x, p.y, p.vy], [-50, 10, 0]);
});

test('attract pulls in, repel pushes out, vortex turns, and none reach past their radius', () => {
  const pushed = (force, x = 50) => {
    const p = new Particle({ ...still, x, y: 0 });
    force.apply(p);
    return [Math.sign(p.ax), Math.sign(p.ay)];
  };
  assert.deepEqual(pushed(new PJS.AttractorForce(0, 0, 60, 180)), [-1, 0]);
  assert.deepEqual(pushed(new PJS.RepellerForce(0, 0, 60, 180)), [1, 0]);
  assert.deepEqual(pushed(new PJS.VortexForce(0, 0, 60, 180)).map(Math.abs), [0, 1]);
  assert.deepEqual(pushed(new PJS.AttractorForce(0, 0, 60, 180), 181), [0, 0]);
  assert.deepEqual(pushed(new PJS.AttractorForce(0, 0, 60, 180), 0), [0, 0]);
});

test('motion is the same at 30, 60 and 144 frames a second', () => {
  const run = (fps) => {
    const system = makeSystem(), p = new Particle({ life: 10, vx: 5, vy: -5, drag: 0.98 });
    system.addForce(new PJS.GravityForce(0, 8));
    system.particles.push(p);
    for (let i = 0; i < fps; i++) system._update(1 / fps);
    return p;
  };
  const at60 = run(60);
  for (const fps of [30, 144]) {
    near(run(fps).x, at60.x, Math.abs(at60.x) * 0.02);
    near(run(fps).vy, at60.vy, Math.abs(at60.vy) * 0.03);
  }
});

test('trails cover the same distance at 60 and 144 frames a second', () => {
  const length = (fps) => {
    const system = makeSystem(), p = new Particle({ ...still, vx: 4, trail: true, trailLength: 8 });
    system.particles.push(p);
    for (let i = 0; i < fps; i++) system._update(1 / fps);
    return p.x - Math.min(...Array.from(p.trailPoints).filter((_, i) => i % 2 === 0));
  };
  near(length(144), length(60), 8);
});

test('particles die on time and are removed in order', () => {
  const system = makeSystem();
  const [a, b, c] = [1, 0.2, 1].map(life => new Particle({ life }));
  system.particles.push(a, b, c);
  system.advance(0.5);
  assert.deepEqual(system.particles, [a, c]);
  assert.equal(system.stats.particles, 2);
});

test('nothing goes over maxParticles, and nothing is saved up while full', () => {
  const system = makeSystem({ maxParticles: 50 });
  system.usePreset('confetti', 0, 0, { count: 500 });
  const emitter = system.addEmitter(new Emitter({ rate: 1000, template: still }));
  system.advance(1);
  assert.equal(system.particles.length, 50);
  system.clearParticles();
  system._update(1 / 60);
  assert.ok(system.particles.length <= 18, String(system.particles.length));
  assert.ok(emitter.active);
});

test('a burst emitter fires once and is then dropped', () => {
  const system = makeSystem().usePreset('explosion', 0, 0, { count: 10, life: 50 }).advance(0.5);
  assert.equal(system.particles.length, 10);
  assert.equal(system.emitters.length, 0);
});

test('moving an emitter takes its centred forces along', () => {
  const system = makeSystem().usePreset('galaxy', 100, 100);
  const [emitter] = system.emitters;
  emitter.moveTo(300, 50);
  const centred = emitter.forces.filter(f => 'radius' in f);
  assert.equal(centred.length, 2);
  for (const f of centred) assert.deepEqual([f.x, f.y], [300, 50]);
});

test('edges bounce, wrap and kill', () => {
  const system = { width: 100, height: 100 };
  const at = (x, vx = 0) => new Particle({ x, y: 50, vx, startSize: 10, endSize: 10, bounce: 0.5 });
  const bounced = at(98, 4);
  Behaviors.bounceEdges()(bounced, system);
  assert.deepEqual([bounced.x, bounced.vx], [95, -2]);
  const wrapped = at(101);
  Behaviors.wrapEdges()(wrapped, system);
  near(wrapped.x, 0, 0);
  const inside = at(120), outside = at(151);
  Behaviors.killEdges(50)(inside, system);
  Behaviors.killEdges(50)(outside, system);
  assert.deepEqual([inside.alive, outside.alive], [true, false]);
});

test('colours blend through their stops', () => {
  const p = new Particle({ life: 1, startSize: 10, colorStops: ['#000', [100, 200, 50, 0.5], 'rgb(200, 0, 0)'] });
  assert.deepEqual(p.currentColor, { r: 0, g: 0, b: 0, a: 1 });
  p.life = 0.5;
  assert.deepEqual(p.currentColor, { r: 100, g: 200, b: 50, a: 0.5 });
  assert.equal(p.currentSize, 5);
  p.life = 0.25;
  near(p.ramp.alphaAt(p.progress), 0.75, 1e-9);
});

test('colours are read from hex, rgb, arrays and objects', () => {
  assert.deepEqual(Color.parse('#ff8000'), { r: 255, g: 128, b: 0, a: 1 });
  assert.deepEqual(Color.parse('#f80'), { r: 255, g: 136, b: 0, a: 1 });
  near(Color.parse('#ff800080').a, 0.5, 0.01);
  assert.deepEqual(Color.parse('rgba(1, 2, 3, 0.4)'), { r: 1, g: 2, b: 3, a: 0.4 });
  assert.deepEqual(Color.parse([1, 2, 3]), { r: 1, g: 2, b: 3, a: 1 });
  assert.deepEqual(Color.hsl2rgb(0, 100, 50), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(Color.hsl2rgb(240, 100, 50), { r: 0, g: 0, b: 255, a: 1 });
});

test('particles in the same colours share one ramp', () => {
  const stops = () => [{ r: 10, g: 20, b: 30, a: 1 }, { r: 10, g: 20, b: 30, a: 0 }];
  assert.equal(new Particle({ colorStops: stops() }).ramp, new Particle({ colorStops: stops() }).ramp);
  assert.equal(new Particle({ colorStops: stops() }).ramp.steps, 1);
});
