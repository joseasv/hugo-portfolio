/* Escena de dados d20 con "física de utilería": el resultado ya está decidido por rules.js
 * y la animación hace caer/rebotar los dados hasta asentarlos en la cara correcta. */

import * as THREE from 'three';

const COLS = 5;
const ROWS = 4;
const DIE_RADIUS = 0.62;
const GROUND_Y = 0.495;
const GRAVITY = 22;
const SETTLE_TIME = 0.26;

function buildD20Geometry(radius) {
  const geo = new THREE.IcosahedronGeometry(radius, 0);
  const pos = geo.attributes.position;
  const faces = [];
  for (let f = 0; f < 20; f++) {
    const p0 = new THREE.Vector3().fromBufferAttribute(pos, f * 3);
    const p1 = new THREE.Vector3().fromBufferAttribute(pos, f * 3 + 1);
    const p2 = new THREE.Vector3().fromBufferAttribute(pos, f * 3 + 2);
    const center = p0
      .clone()
      .add(p1)
      .add(p2)
      .multiplyScalar(1 / 3);
    const normal = center.clone().normalize();
    const base = p1.clone().add(p2).multiplyScalar(0.5);
    const up = p0.clone().sub(base).normalize();
    faces.push({ index: f, normal, up, center });
  }

  // Asignación determinista de números a caras.
  const order = [...faces].sort(
    (a, b) =>
      Math.round(b.center.x * 100) - Math.round(a.center.x * 100) ||
      Math.round(b.normal.y * 100) - Math.round(a.normal.y * 100) ||
      Math.round(a.normal.z * 100) - Math.round(b.normal.z * 100),
  );
  const facesByValue = new Array(20);
  const uv = new Float32Array(60 * 2);
  const padU = 0.04;
  const padV = 0.03;

  order.forEach((face, n) => {
    const value = n + 1;
    facesByValue[n] = { normal: face.normal.clone(), up: face.up.clone() };
    const col = n % COLS;
    const row = Math.floor(n / COLS);
    const u0 = (col + padU) / COLS;
    const u1 = (col + 1 - padU) / COLS;
    const v0 = (row + padV) / ROWS;
    const v1 = (row + 1 - padV) / ROWS;
    const top = [(u0 + u1) / 2, v1 - (v1 - v0) * 0.14];
    const bl = [u0 + (u1 - u0) * 0.14, v0 + (v1 - v0) * 0.14];
    const br = [u1 - (u1 - u0) * 0.14, v0 + (v1 - v0) * 0.14];
    const i = face.index * 3;
    uv[i * 2] = top[0];
    uv[i * 2 + 1] = top[1];
    uv[(i + 1) * 2] = bl[0];
    uv[(i + 1) * 2 + 1] = bl[1];
    uv[(i + 2) * 2] = br[0];
    uv[(i + 2) * 2 + 1] = br[1];
  });

  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return { geometry: geo, facesByValue };
}

function makeAtlasTexture({ background, cell, ink, border }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 1024);

  const cellW = canvas.width / COLS;
  const cellH = canvas.height / ROWS;

  for (let n = 0; n < 20; n++) {
    const col = n % COLS;
    const row = Math.floor(n / COLS);
    const x = col * cellW;
    // La fila 0 del atlas UV corresponde a la franja inferior del canvas.
    const y = canvas.height - (row + 1) * cellH;

    const grad = ctx.createLinearGradient(x, y, x, y + cellH);
    grad.addColorStop(0, cell);
    grad.addColorStop(1, background);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, cellW, cellH);

    ctx.strokeStyle = border;
    ctx.lineWidth = 6;
    ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);

    ctx.fillStyle = ink;
    ctx.font = `800 ${Math.round(cellW * 0.56)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n + 1), x + cellW / 2, y + cellH * 0.5);
    if (n + 1 === 6 || n + 1 === 9) {
      ctx.fillRect(x + cellW / 2 - 18, y + cellH * 0.5 + cellW * 0.3, 36, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSoftShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function easeOutCubic(k) {
  return 1 - Math.pow(1 - k, 3);
}

export function createDiceTray() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe4dbc9);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
  const baseCam = new THREE.Vector3(0, 7.1, 9.3);
  const lookAt = new THREE.Vector3(0, 0.3, 0.05);
  let aspect = 1;

  function applyCamera() {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const neededHalfWidth = 4.15;
    const baseDist = Math.hypot(baseCam.y, baseCam.z) * 0.98;
    const k = Math.max(1, neededHalfWidth / (baseDist * halfH * aspect));
    camera.position.copy(baseCam).multiplyScalar(k);
    camera.lookAt(lookAt);
  }
  applyCamera();

  scene.add(new THREE.HemisphereLight(0xfff8ea, 0x8b7a62, 1.45));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(4, 10, 7);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xffe7c2, 0.75);
  rimLight.position.set(-6, 5, -5);
  scene.add(rimLight);

  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0xcdbfa6, roughness: 1, metalness: 0 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.01;
  scene.add(table);

  const trayRing = new THREE.Mesh(
    new THREE.RingGeometry(3.45, 3.58, 72),
    new THREE.MeshBasicMaterial({
      color: 0xb3a184,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    }),
  );
  trayRing.rotation.x = -Math.PI / 2;
  trayRing.position.y = 0.004;
  scene.add(trayRing);

  const { geometry, facesByValue } = buildD20Geometry(DIE_RADIUS);
  const textures = {
    green: makeAtlasTexture({
      background: '#15803d',
      cell: '#22c55e',
      ink: '#f0fdf4',
      border: '#14532d',
    }),
    red: makeAtlasTexture({
      background: '#b91c1c',
      cell: '#ef4444',
      ink: '#fff7ed',
      border: '#7f1d1d',
    }),
  };
  const materials = {
    green: new THREE.MeshStandardMaterial({
      map: textures.green,
      roughness: 0.42,
      metalness: 0.05,
      flatShading: true,
    }),
    red: new THREE.MeshStandardMaterial({
      map: textures.red,
      roughness: 0.42,
      metalness: 0.05,
      flatShading: true,
    }),
  };

  const shadowTex = makeSoftShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
  const UP = new THREE.Vector3(0, 1, 0);
  const ROT_AXIS = new THREE.Vector3();

  function targetQuaternionFor(value, yaw = 0) {
    const face = facesByValue[value - 1];
    const z = face.normal.clone().normalize();
    const y = face.up.clone();
    y.sub(z.clone().multiplyScalar(y.dot(z))).normalize();
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    const localBasis = new THREE.Matrix4().makeBasis(x, y, z);

    const worldUp = UP.clone();
    const worldDir = new THREE.Vector3(0, 0, -1);
    const worldX = new THREE.Vector3().crossVectors(worldDir, worldUp).normalize();
    const worldBasis = new THREE.Matrix4().makeBasis(worldX, worldDir, worldUp);

    const rotation = worldBasis.multiply(localBasis.clone().transpose());
    const quat = new THREE.Quaternion().setFromRotationMatrix(rotation);
    if (yaw) {
      quat.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    }
    return quat;
  }

  let dice = [];
  let resolveRoll = null;
  let rollTimer = 0;

  function removeDice() {
    clearTimeout(rollTimer);
    rollTimer = 0;
    for (const die of dice) {
      scene.remove(die.mesh);
      scene.remove(die.shadow);
      die.shadow.material.dispose();
    }
    dice = [];
    if (resolveRoll) {
      const done = resolveRoll;
      resolveRoll = null;
      done();
    }
  }

  /* Fuerza el asentamiento y resuelve la tirada aunque la física no termine. */
  function forceFinishRoll() {
    for (const die of dice) {
      if (die.state === 'rest') continue;
      die.state = 'rest';
      die.mesh.position.copy(die.restPos);
      die.mesh.quaternion.copy(die.targetQuat);
      die.shadow.position.set(die.mesh.position.x, 0.012, die.mesh.position.z);
      die.shadow.material.opacity = 0.36;
    }
    clearTimeout(rollTimer);
    rollTimer = 0;
    if (resolveRoll) {
      const done = resolveRoll;
      resolveRoll = null;
      done();
    }
  }

  function restPositions(specs, launchAngle = null) {
    const greens = specs.filter((s) => s.color === 'green').length;
    const reds = specs.filter((s) => s.color === 'red').length;
    const out = [];

    // Con dirección de lanzamiento: los dados verdes descansan sobre el eje radial
    // que marca el trapecio de concentración; los rojos, en el lado opuesto.
    if (Number.isFinite(launchAngle)) {
      let gi = 0;
      let ri = 0;
      for (const s of specs) {
        if (s.color === 'green') {
          let fan = 0;
          let radius = 1.55;
          if (greens > 1) {
            fan = gi === 0 ? -0.14 : 0.14;
            radius = gi === 0 ? 1.2 : 2.45;
          }
          const a = launchAngle + fan;
          out.push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius, fan });
          gi += 1;
        } else {
          let fan = 0;
          const radius = 1.45;
          if (reds > 1) fan = (ri - (reds - 1) / 2) * 0.55;
          const a = launchAngle + Math.PI + fan;
          out.push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius, fan });
          ri += 1;
        }
      }
      return out;
    }

    let greenXs;
    let redXs;
    if (greens <= 1) greenXs = [-1.35];
    else if (greens === 2) greenXs = [-2.2, -0.85];
    else greenXs = [-2.4, -1.3, -0.2];
    if (reds <= 1) redXs = [greens >= 2 ? 2.05 : 1.35];
    else redXs = [1.0, 2.3];

    for (const s of specs) {
      let rx;
      if (s.color === 'green') rx = greenXs.shift() ?? 0;
      else rx = redXs.shift() ?? 0;
      out.push({ x: rx + (Math.random() - 0.5) * 0.35, z: 0.1 + (Math.random() - 0.5) * 0.8 });
    }
    return out;
  }

  function roll(specs, options = {}) {
    removeDice();
    const launchAngle = Number.isFinite(options.angle) ? options.angle : null;
    const rests = restPositions(specs, launchAngle);
    const count = specs.length;
    let greenIndex = 0;
    return new Promise((resolve) => {
      resolveRoll = resolve;
      specs.forEach((spec, i) => {
        const mesh = new THREE.Mesh(geometry, materials[spec.color]);
        const rest = rests[i];
        let velocity;
        let spinAxis;
        let spinSpeed;

        if (spec.color === 'green' && launchAngle !== null) {
          // Lanzamiento forzado desde fuera del trapecio hacia el centro de la mesa.
          const a = launchAngle + (Number.isFinite(rest.fan) ? rest.fan : 0);
          const ux = Math.cos(a);
          const uz = Math.sin(a);
          const startRadius = 3.95;
          const startY = 1.5 + greenIndex * 0.28;
          mesh.position.set(ux * startRadius, startY, uz * startRadius);
          const restRadius = Math.hypot(rest.x, rest.z);
          const distance = Math.max(1.2, startRadius - restRadius);
          const speed = distance * 1.35 + 0.3;
          velocity = new THREE.Vector3(-ux * speed, -1.4, -uz * speed);
          spinAxis = new THREE.Vector3(-uz, 0, ux).normalize();
          spinSpeed = 12 + Math.random() * 5;
          greenIndex += 1;
        } else {
          mesh.position.set(
            rest.x + (Math.random() - 0.5) * 1.5,
            4.6 + i * 0.5 + Math.random() * 0.5,
            rest.z - 1.2 - Math.random() * 0.7,
          );
          velocity = new THREE.Vector3(
            (rest.x - mesh.position.x) * 0.85 + (Math.random() - 0.5) * 1.2,
            -3,
            (rest.z - mesh.position.z) * 0.85 + (Math.random() - 0.5) * 0.8,
          );
          spinAxis = new THREE.Vector3(
            Math.random() * 2 - 1,
            Math.random() * 2 - 1,
            Math.random() * 2 - 1,
          ).normalize();
          spinSpeed = 9 + Math.random() * 6;
        }

        mesh.quaternion.setFromEuler(
          new THREE.Euler(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28),
        );
        scene.add(mesh);

        const shadow = new THREE.Mesh(
          shadowGeo,
          new THREE.MeshBasicMaterial({
            map: shadowTex,
            color: 0x2a1f14,
            transparent: true,
            opacity: 0.36,
            depthWrite: false,
          }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.set(mesh.position.x, 0.012, mesh.position.z);
        scene.add(shadow);

        dice.push({
          mesh,
          shadow,
          color: spec.color,
          value: spec.value,
          state: 'fall',
          age: 0,
          bounces: 0,
          vel: velocity,
          spinAxis,
          spinSpeed,
          restPos: new THREE.Vector3(rest.x, GROUND_Y, rest.z),
          targetQuat: targetQuaternionFor(spec.value, (Math.random() - 0.5) * 0.5),
          settleT: 0,
          fromPos: new THREE.Vector3(),
          fromQuat: new THREE.Quaternion(),
        });
      });
      // Red de seguridad: ninguna tirada debe dejar el encuentro colgado.
      clearTimeout(rollTimer);
      rollTimer = setTimeout(forceFinishRoll, 3200);
    });
  }

  function beginSettle(die) {
    if (die.state !== 'fall') return;
    die.state = 'settle';
    die.settleT = 0;
    die.fromPos.copy(die.mesh.position);
    die.fromQuat.copy(die.mesh.quaternion);
  }

  function stepPhysics(h) {
    const count = dice.length;
    for (const die of dice) {
      if (die.state === 'rest') continue;
      if (die.state === 'settle') {
        die.settleT += h / SETTLE_TIME;
        const k = easeOutCubic(Math.min(1, die.settleT));
        die.mesh.position.lerpVectors(die.fromPos, die.restPos, k);
        die.mesh.quaternion.slerpQuaternions(die.fromQuat, die.targetQuat, k);
        if (die.settleT >= 1) {
          die.state = 'rest';
          die.mesh.position.copy(die.restPos);
          die.mesh.quaternion.copy(die.targetQuat);
        }
        continue;
      }

      die.age += h;
      die.vel.y -= GRAVITY * h;
      die.mesh.position.addScaledVector(die.vel, h);

      ROT_AXIS.copy(die.spinAxis);
      const dq = new THREE.Quaternion().setFromAxisAngle(ROT_AXIS, die.spinSpeed * h);
      die.mesh.quaternion.premultiply(dq).normalize();

      if (die.mesh.position.y <= GROUND_Y) {
        die.mesh.position.y = GROUND_Y;
        if (die.vel.y < 0) {
          const impact = -die.vel.y;
          if (impact > 1.1) {
            die.bounces += 1;
            die.vel.y = impact * 0.38;
            die.vel.x *= 0.7;
            die.vel.z *= 0.7;
            die.spinSpeed *= 0.6;
            die.spinAxis
              .set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
              .normalize();
          } else {
            die.vel.y = 0;
            die.vel.x *= 0.6;
            die.vel.z *= 0.6;
          }
        }
        const horizontalSpeed = Math.hypot(die.vel.x, die.vel.z);
        if (die.age > 0.5 && die.bounces >= 2 && horizontalSpeed < 1.4) {
          die.vel.x = 0;
          die.vel.z = 0;
          die.mesh.position.x = THREE.MathUtils.lerp(die.mesh.position.x, die.restPos.x, 0.35);
          die.mesh.position.z = THREE.MathUtils.lerp(die.mesh.position.z, die.restPos.z, 0.35);
          die.restPos.x = die.mesh.position.x;
          die.restPos.z = die.mesh.position.z;
          beginSettle(die);
        }
      }
      if (die.age > 2.1 && die.state === 'fall') {
        die.restPos.x = die.mesh.position.x;
        die.restPos.z = die.mesh.position.z;
        beginSettle(die);
      }
    }

    // Colisión aproximada entre dados (esferas en el plano XZ).
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const a = dice[i];
        const b = dice[j];
        if (a.state === 'rest' && b.state === 'rest') continue;
        const dx = b.mesh.position.x - a.mesh.position.x;
        const dz = b.mesh.position.z - a.mesh.position.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 1.2;
        if (
          dist > 0.0001 &&
          dist < minDist &&
          Math.abs(a.mesh.position.y - b.mesh.position.y) < 1.1
        ) {
          const nx = dx / dist;
          const nz = dz / dist;
          const push = (minDist - dist) * 0.5;
          if (a.state === 'fall') {
            a.mesh.position.x -= nx * push;
            a.mesh.position.z -= nz * push;
            a.vel.x -= nx * 1.6;
            a.vel.z -= nz * 1.6;
            a.spinSpeed *= 0.85;
          }
          if (b.state === 'fall') {
            b.mesh.position.x += nx * push;
            b.mesh.position.z += nz * push;
            b.vel.x += nx * 1.6;
            b.vel.z += nz * 1.6;
            b.spinSpeed *= 0.85;
          }
        }
      }
    }
  }

  function update(dt) {
    if (dice.length === 0) return;
    let remaining = Math.min(dt, 0.05);
    const maxStep = 1 / 120;
    while (remaining > 0) {
      const h = Math.min(maxStep, remaining);
      stepPhysics(h);
      remaining -= h;
    }
    for (const die of dice) {
      const height = Math.max(0, die.mesh.position.y - GROUND_Y);
      die.shadow.position.set(die.mesh.position.x, 0.012, die.mesh.position.z);
      const scale = 1 + height * 0.16;
      die.shadow.scale.setScalar(scale);
      die.shadow.material.opacity = 0.36 * Math.max(0.25, 1 - height * 0.22);
    }
    if (dice.every((d) => d.state === 'rest') && resolveRoll) {
      clearTimeout(rollTimer);
      rollTimer = 0;
      const done = resolveRoll;
      resolveRoll = null;
      done();
    }
  }

  function setAspect(value) {
    if (!Number.isFinite(value) || value <= 0) return;
    aspect = value;
    camera.aspect = value;
    camera.updateProjectionMatrix();
    applyCamera();
  }

  const projected = new THREE.Vector3();

  function project(x, y, z) {
    camera.updateMatrixWorld(true);
    projected.set(x, y, z).project(camera);
    return { x: projected.x, y: projected.y, z: projected.z };
  }

  // Posición en pantalla (NDC) de cada dado actualmente sobre la mesa.
  function getAnchors() {
    return dice.map((die) => {
      const p = project(die.mesh.position.x, die.mesh.position.y, die.mesh.position.z);
      return { color: die.color, x: p.x, y: p.y };
    });
  }

  return {
    scene,
    camera,
    roll,
    update,
    setAspect,
    project,
    getAnchors,
    clear: removeDice,
  };
}
