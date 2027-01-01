/* Medidor 2D de concentración: un trapecio orbital alrededor de la bandeja de dados.
 * El llenado va de la base exterior a la interior y determina el bonus (+0/+1/+2).
 * Es una capa 2D independiente del plano 3D; la orientación se calcula proyectando
 * un radio real de la mesa para que coincida con la dirección de lanzamiento. */

import { concentrationBonus, CONCENTRATION_THRESHOLDS } from './rules.js';

// Geometría ortográfica en pantalla: fracciones del lado menor del lienzo.
const R_OUT = 3.78; // radio real usado solo para obtener la dirección orbital
const ORBIT_FRAC = 0.35; // centro de la base exterior respecto al centro de la mesa
const LEN_FRAC = 0.24; // longitud base exterior → base interior
const HALF_W_OUT_FRAC = 0.15;
const HALF_W_IN_FRAC = 0.09;

const ZONE_EDGES = [0, CONCENTRATION_THRESHOLDS.mid, CONCENTRATION_THRESHOLDS.high, 1];
const DIM_COLORS = ['rgba(100, 116, 139, 0.38)', 'rgba(180, 83, 9, 0.42)', 'rgba(21, 128, 61, 0.46)'];
const FILL_COLORS = ['rgba(241, 245, 249, 0.96)', '#fbbf24', '#22c55e'];
const LABELS = ['+0', '+1', '+2'];

export function createConcentrationMeter({ canvas, reduced = false }) {
  const ctx = canvas.getContext('2d');
  const PLAYER_HALF = reduced ? 1.55 : 1.15; // segundos de 0→1 (y luego 1→0)
  const SWEEP_HALF = reduced ? 1.15 : 0.78; // ataque enemigo: un solo barrido
  const COUNT_STEP = reduced ? 0.9 : 0.72;

  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let session = null;
  let dirty = false;

  function clearRaw() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    dirty = false;
  }

  function setSize(width, height) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    cssW = width;
    cssH = height;
    dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
  }

  function finish(bonus, fill) {
    if (!session) return;
    const s = session;
    const result = { bonus, fill, angle: s.angle, mode: s.mode, cancelled: false };
    session = null;
    clearRaw();
    s.resolve(result);
  }

  function start({ mode = 'player', angle = 0, project, skipCountdown = false }) {
    if (session) cancel();
    return new Promise((resolve) => {
      const needsCountdown = mode === 'enemy' && !skipCountdown;
      session = {
        mode,
        angle,
        project,
        resolve,
        phase: needsCountdown ? 'countdown' : 'fill',
        time: 0,
        fill: 0,
        countdown: needsCountdown ? 3 : 0,
      };
    });
  }

  function update(dt) {
    if (!session) return;
    const s = session;
    s.time += dt;

    if (s.phase === 'countdown') {
      if (s.time >= COUNT_STEP * 3) {
        s.phase = 'fill';
        s.time = 0;
        s.fill = 0;
        s.countdown = 0;
      } else {
        s.countdown = Math.max(1, 3 - Math.floor(s.time / COUNT_STEP));
      }
      return;
    }

    if (s.phase !== 'fill') return;

    if (s.mode === 'player') {
      const m = (s.time / PLAYER_HALF) % 2;
      s.fill = m <= 1 ? m : 2 - m;
    } else {
      const total = SWEEP_HALF * 2;
      if (s.time >= total) {
        finish(0, 0);
        return;
      }
      const m = s.time / SWEEP_HALF;
      s.fill = m <= 1 ? m : 2 - m;
    }
  }

  function lock() {
    if (!session || session.phase !== 'fill') return false;
    const fill = Math.min(1, Math.max(0, session.fill));
    finish(concentrationBonus(fill), fill);
    return true;
  }

  function cancel() {
    if (!session) return;
    const s = session;
    session = null;
    clearRaw();
    s.resolve({ bonus: 0, fill: 0, angle: s.angle, mode: s.mode, cancelled: true });
  }

  function isActive() {
    return Boolean(session);
  }

  function getStatus() {
    if (!session) {
      return { active: false, mode: null, phase: 'idle', fill: 0, bonus: 0, countdown: 0 };
    }
    const s = session;
    return {
      active: true,
      mode: s.mode,
      phase: s.phase,
      fill: s.fill,
      bonus: s.phase === 'fill' ? concentrationBonus(s.fill) : 0,
      countdown: s.phase === 'countdown' ? s.countdown : 0,
    };
  }

  function draw() {
    if (!session) {
      if (dirty) clearRaw();
      return;
    }
    if (cssW <= 0 || cssH <= 0) return;
    dirty = true;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const s = session;
    const project = s.project;
    if (typeof project !== 'function') return;

    const side = Math.min(cssW, cssH);
    const center = project(0, 0.02, 0);
    const probe = project(Math.cos(s.angle) * R_OUT, 0.02, Math.sin(s.angle) * R_OUT);

    // Dirección radial en pantalla, sin proyección de perspectiva: el trapecio
    // conserva siempre la misma forma y tamaño y solo gira alrededor de la mesa.
    let ox = probe.x - center.x;
    let oy = probe.y - center.y;
    const probeLen = Math.hypot(ox, oy);
    if (probeLen < 1) {
      ox = Math.cos(s.angle);
      oy = Math.sin(s.angle);
    } else {
      ox /= probeLen;
      oy /= probeLen;
    }

    const orbit = side * ORBIT_FRAC;
    const outer = { x: center.x + ox * orbit, y: center.y + oy * orbit };
    const vx = -ox;
    const vy = -oy;
    const nx = -vy;
    const ny = vx;
    const len = side * LEN_FRAC;
    const wOut = side * HALF_W_OUT_FRAC;
    const wIn = side * HALF_W_IN_FRAC;
    const inner = { x: outer.x + vx * len, y: outer.y + vy * len };

    const pointAt = (t, side) => {
      const cx = outer.x + (inner.x - outer.x) * t;
      const cy = outer.y + (inner.y - outer.y) * t;
      const w = wOut + (wIn - wOut) * t;
      return { x: cx + nx * w * side, y: cy + ny * w * side };
    };

    const trace = (t0, t1) => {
      const a = pointAt(t0, -1);
      const b = pointAt(t0, 1);
      const c = pointAt(t1, 1);
      const d = pointAt(t1, -1);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
    };

    // Estado vacío del trapecio: tres zonas tenues.
    for (let z = 0; z < 3; z++) {
      trace(ZONE_EDGES[z], ZONE_EDGES[z + 1]);
      ctx.fillStyle = DIM_COLORS[z];
      ctx.fill();
    }

    // Parte llenada de afuera hacia dentro.
    const fill = s.phase === 'fill' ? s.fill : 0;
    if (fill > 0) {
      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, 0.45)';
      ctx.shadowBlur = 10;
      for (let z = 0; z < 3; z++) {
        const a = ZONE_EDGES[z];
        const b = Math.min(ZONE_EDGES[z + 1], fill);
        if (b <= a) continue;
        trace(a, b);
        ctx.fillStyle = FILL_COLORS[z];
        ctx.fill();
      }
      ctx.restore();
    }

    // Frente de llenado.
    if (s.phase === 'fill' && fill > 0.001 && fill < 0.999) {
      const a = pointAt(fill, -1);
      const b = pointAt(fill, 1);
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // Separadores de zona y contorno.
    ctx.save();
    ctx.strokeStyle = 'rgba(28, 25, 23, 0.5)';
    ctx.lineWidth = 1;
    for (const t of [CONCENTRATION_THRESHOLDS.mid, CONCENTRATION_THRESHOLDS.high]) {
      const a = pointAt(t, -1);
      const b = pointAt(t, 1);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    trace(0, 1);
    ctx.strokeStyle = 'rgba(28, 25, 23, 0.85)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // Etiquetas de zona, siempre legibles (sin rotarlas).
    const fontSize = Math.max(11, Math.min(18, side * 0.04));
    ctx.save();
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (let z = 0; z < 3; z++) {
      const t = (ZONE_EDGES[z] + ZONE_EDGES[z + 1]) / 2;
      const cx = outer.x + (inner.x - outer.x) * t;
      const cy = outer.y + (inner.y - outer.y) * t;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 3;
      ctx.strokeText(LABELS[z], cx, cy);
      ctx.fillStyle = '#1c1917';
      ctx.fillText(LABELS[z], cx, cy);
    }
    ctx.restore();
  }

  return { setSize, start, update, lock, cancel, isActive, getStatus, draw };
}
