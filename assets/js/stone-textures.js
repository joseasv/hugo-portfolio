import * as THREE from 'three';

/* Textura procedural de piedra usada por la demo 3D y por el minijuego del hero. */
export function createStoneTexture({
  base = '#ebe6da',
  mortar = '#d4ccb8',
  tileGrid = false,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle architectural stone variation
  for (let i = 0; i < 160; i++) {
    const x = (i * 37) % 128;
    const y = (i * 61) % 128;
    const w = 6 + (i % 10);
    const h = 4 + (i % 6);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(110,98,78,0.06)';
    ctx.fillRect(x, y, w, h);
  }

  ctx.strokeStyle = mortar;
  ctx.lineWidth = 2;

  if (tileGrid) {
    ctx.strokeRect(1, 1, 126, 126);
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 128);
    ctx.moveTo(0, 64);
    ctx.lineTo(128, 64);
    ctx.stroke();
  } else {
    // Ashlar stone courses
    for (const y of [32, 64, 96]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y);
      ctx.stroke();
    }
    const offsets = [
      [0, 32, 64],
      [32, 64, 32],
      [32, 64, 96],
      [64, 96, 64],
      [96, 128, 32],
    ];
    for (const [y0, y1, x] of offsets) {
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
