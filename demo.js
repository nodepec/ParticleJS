(() => {
  'use strict';

  const { clamp } = ParticleJS.MathUtils;
  const { ParticleSystem, Presets, Behaviors, AttractorForce, RepellerForce, VortexForce } = ParticleJS;
  const $ = (id) => document.getElementById(id);
  const canvas = $('canvas'), cursor = $('cursor'), form = $('controls'), fields = form.elements;
  const names = [...fields.preset].map(input => input.value);

  const FADE = 0.18;
  const REACH = 180;
  const MODES = {
    place: {},
    attract: { hint: 'Hold to pull particles in.', force: (x, y) => new AttractorForce(x, y, 60, REACH) },
    repel: { hint: 'Hold to push particles away.', force: (x, y) => new RepellerForce(x, y, 90, REACH) },
    vortex: { hint: 'Hold to spin particles round.', force: (x, y) => new VortexForce(x, y, 40, REACH) },
  };

  const system = new ParticleSystem(canvas, { maxParticles: 12000, background: '#04060b', autoResize: true });
  system.addBehavior(Behaviors.killEdges(120));

  let emitter = null;                 // where the current preset comes from
  let spot = { x: 0.5, y: 0.52 };     // and its place on the stage, as a share of its size
  let point = { x: 0.5, y: 0.5 };     // the cursor, likewise
  let push = null;                    // the attract, repel or vortex force being held

  const preset = () => fields.preset.value;
  const defaults = () => Presets[preset()].defaults;
  const isBurst = () => defaults().rate === 0;

  // ---- Controls ----

  function options() {
    return {
      [isBurst() ? 'count' : 'rate']: +fields.amount.value,
      life: +fields.life.value,
      size: +fields.size.value,
      gravity: +fields.gravity.value,
      wind: +fields.wind.value,
      turbulence: +fields.turbulence.value,
      trail: fields.trail.checked,
      glow: fields.glow.checked ? defaults().glow || 12 : 0,
      additive: fields.additive.checked,
      width: system.width,
      radius: Math.min(defaults().radius ?? 0, 0.42 * system.width, 0.42 * system.height),
    };
  }

  function showDefaults() {
    const d = defaults();
    fields.amount.value = d.rate || d.count;
    for (const key of ['life', 'size', 'gravity', 'wind', 'turbulence']) fields[key].value = d[key];
    fields.trail.checked = d.trail;
    fields.glow.checked = d.glow > 0;
    fields.additive.checked = d.additive;
    // Light leaves a streak; snow and smoke would only smear.
    fields.fade.checked = d.additive;
    system.backgroundAlpha = d.additive ? FADE : 1;
    $('amount-label').textContent = isBurst() ? 'Count' : 'Rate';
    showValues();
  }

  function showValues() {
    for (const input of form.querySelectorAll('[type=range]')) {
      const text = input.value + (input.dataset.unit ?? (input.name === 'amount' && !isBurst() ? '/s' : ''));
      input.nextElementSibling.value = text;
    }
  }

  function showHint() {
    $('name').textContent = preset();
    $('play').hidden = system.running;
    $('hint').textContent = !system.running ? 'Paused.' : MODES[fields.mode.value].hint ??
      (preset() === 'snow' ? 'Falls across the whole stage.'
        : isBurst() ? 'Press to set it off.'
        : 'Press to place it. Drag to move it.');
  }

  // Updates what is already on the stage as well as what comes next.
  function applyControls() {
    showValues();
    system.backgroundAlpha = fields.fade.checked ? FADE : 1;
    if (!emitter) return;
    const { emitter: { config }, forces } = Presets[preset()](emitter.x, emitter.y, options());
    emitter.rate = config.rate;
    Object.assign(emitter.template, config.template);
    forces.forEach((force, i) => Object.assign(emitter.forces[i], force));
    const { trail, glowSize, blendMode } = config.template;
    for (const p of system.particles) {
      if (p.forces === emitter.forces) Object.assign(p, { trail, glowSize, blendMode });
    }
    if (!system.running) drawStill();
  }

  // ---- Stage ----

  function place(x, y) {
    if (!isBurst()) system.clearEmitters();
    system.usePreset(preset(), x, y, options());
    emitter = system.emitters.at(-1);
    spot = { x: x / system.width, y: y / system.height };
  }

  const placeAtSpot = () => place(spot.x * system.width, spot.y * system.height);

  function moveCursor(x, y) {
    point = { x: x / system.width, y: y / system.height };
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  }

  function press(x, y) {
    moveCursor(x, y);
    const { force } = MODES[fields.mode.value];
    if (!system.running) play();
    if (!force) { place(x, y); return; }
    release();
    push = system.addForce(force(x, y));
    cursor.classList.add('holding');
  }

  function drag(x, y) {
    moveCursor(x, y);
    if (push) { push.x = x; push.y = y; }
    else if (fields.mode.value === 'place' && !isBurst() && preset() !== 'snow') {
      emitter?.moveTo(x, y);
      spot = { ...point };
    }
  }

  function release() {
    if (push) system.removeForce(push);
    push = null;
    cursor.classList.remove('holding');
  }

  function bigBang() {
    const x = system.width / 2, y = system.height / 2;
    if (!system.running) play();
    system.usePreset('explosion', x, y, { count: 160 });
    system.usePreset('confetti', x, y - 60, { count: 100 });
  }

  function clear() {
    system.clear();
    emitter = null;
    if (!system.running) system.draw();
  }

  // ---- Playing and pausing ----

  function play() {
    system.start();
    $('pause-label').textContent = 'pause';
    showHint();
  }

  function pause() {
    system.stop();
    release();
    $('pause-label').textContent = 'play';
    $('fps').textContent = 0;
    showHint();
  }

  // While paused, shows the preset as it looks a moment in.
  function drawStill() {
    system.clear();
    placeAtSpot();
    system.advance(isBurst() ? 0.2 : Math.min(+fields.life.value, 4));
    for (let i = 0; i < 20; i++) system.advance(1 / 60).draw();
    $('particles').textContent = system.stats.particles.toLocaleString('en');
  }

  let shown = 0, size = '';
  system.onUpdate = () => {
    if (size !== `${system.width}x${system.height}`) {
      // The stage has changed size: keep the preset in the same part of it.
      if (size && emitter?.active) {
        if (preset() === 'snow') emitter.x2 = system.width;
        else emitter.moveTo(spot.x * system.width, spot.y * system.height);
      }
      size = `${system.width}x${system.height}`;
      moveCursor(point.x * system.width, point.y * system.height);
    }
    if (system.time - shown < 250) return;
    shown = system.time;
    $('fps').textContent = system.stats.fps;
    $('particles').textContent = system.stats.particles.toLocaleString('en');
  };

  // ---- Input ----

  function choosePreset(name) {
    fields.preset.value = name;
    showDefaults();
    showHint();
    system.clearEmitters();
    if (system.running) placeAtSpot(); else drawStill();
  }

  form.addEventListener('input', ({ target }) => {
    if (target.name === 'preset') choosePreset(target.value);
    else if (target.name === 'mode') showHint();
    else applyControls();
  });
  form.addEventListener('submit', e => e.preventDefault());

  $('bang').addEventListener('click', bigBang);
  $('clear').addEventListener('click', clear);
  $('reset').addEventListener('click', () => { showDefaults(); applyControls(); });
  $('pause').addEventListener('click', () => system.running ? pause() : play());
  $('play').addEventListener('click', () => { play(); canvas.focus({ focusVisible: false }); });

  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    press(e.offsetX, e.offsetY);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.isPrimary && canvas.hasPointerCapture(e.pointerId)) drag(e.offsetX, e.offsetY);
  });
  canvas.addEventListener('lostpointercapture', release);

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'c') clear();
    else if (key === 'p' && !e.repeat) $('pause').click();
    else if (key >= '1' && key <= '8' && key.length === 1) choosePreset(names[key - 1]);
    else if (e.target === canvas || e.target === document.body) {
      const x = point.x * system.width, y = point.y * system.height;
      if (key === ' ') {
        e.preventDefault();
        if (!e.repeat) press(x, y);
      } else if (ARROWS[e.key]) {
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        (push ? drag : moveCursor)(clamp(x + dx * 16, 0, system.width), clamp(y + dy * 16, 0, system.height));
      }
    }
  });
  document.addEventListener('keyup', (e) => { if (e.key === ' ') release(); });
  window.addEventListener('blur', release);

  // ---- Start ----

  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
  lessMotion.addEventListener('change', () => { if (lessMotion.matches) pause(); });

  showDefaults();
  showHint();
  moveCursor(point.x * system.width, point.y * system.height);
  cursor.style.setProperty('--reach', REACH);
  if (lessMotion.matches) { pause(); drawStill(); } else { placeAtSpot(); play(); }
})();
