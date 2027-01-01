/* Escena 3D ligera del tablero: misma arquitectura de piedra de la demo 3D
 * (texturas procedurales, arcos, columnas, cornisa) pero con geometría directa
 * de Three.js, sin GLB ni postprocessing. */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DIRS } from '../Labyrinth3D.js';
import { createStoneTexture } from '../stone-textures.js';

export const CELL = 2;
export const WALL_HEIGHT = 1.15;
export const WALL_THICKNESS = 0.17;
const ARCH_TOP_H = WALL_HEIGHT * 0.21;
const ARCH_SIDE_W = CELL * 0.17;
const PARAPET_H = WALL_HEIGHT * 0.14;

export const PALETTE = {
  highlightMove: 0x2563eb,
  highlightAttack: 0xdc2626,
  dust: 0xe6d9bf,
  piece: {
    player: { color: 0x0ea5e9, emissive: 0x0369a1 },
    enemy: { color: 0xf43f5e, emissive: 0x881337 },
    boss: { color: 0x991b1b, emissive: 0xdc2626 },
    'chest-die': { color: 0x3b82f6, emissive: 0x1d4ed8 },
    'chest-potion': { color: 0x22c55e, emissive: 0x15803d },
  },
};

export function spreadCoord(index, size) {
  return (index - (size - 1) / 2) * CELL;
}

export function pieceBaseY(kind) {
  if (kind === 'player') return 0.66;
  if (kind === 'enemy') return 0.5;
  if (kind === 'boss') return 0.78;
  return 0.38;
}

let softCircleTexture = null;
function getSoftCircleTexture() {
  if (softCircleTexture) return softCircleTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  softCircleTexture = new THREE.CanvasTexture(canvas);
  softCircleTexture.colorSpace = THREE.SRGBColorSpace;
  return softCircleTexture;
}

/* Fondo de cielo degradado, como el domo de la demo 3D. */
export function createSkyBackgroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#1d6ce0');
  grad.addColorStop(0.42, '#60a5fa');
  grad.addColorStop(0.68, '#bae6fd');
  grad.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let treeTemplatePromise = null;

/* Carga (una sola vez) el árbol GLB original de la demo 3D. */
export function loadTreeTemplate(url) {
  if (!treeTemplatePromise) {
    treeTemplatePromise = new GLTFLoader()
      .loadAsync(url)
      .then((gltf) => gltf.scene)
      .catch((err) => {
        console.warn('No se pudo cargar el árbol de la demo', err);
        treeTemplatePromise = null;
        return null;
      });
  }
  return treeTemplatePromise;
}

/* Coloca los árboles de la demo en las celdas patio (hasTree), arrimados a la
 * esquina y escalados para quedar dentro de la altura de los muros. */
export function addMazeTrees(board, maze, template, occupied = new Set()) {
  if (!board || !template) return;
  const { size } = maze;
  const offset = CELL * 0.2125;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const cell = maze.grid[z][x];
      if (!cell.isWalkable || !cell.hasTree) continue;
      if (occupied.has(`${x},${z}`)) continue;
      const tree = template.clone(true);
      tree.traverse((obj) => {
        if (obj.isMesh) obj.userData.sharedAsset = true;
      });
      // Misma esquina y proporción que en la demo, a escala del tablero del juego.
      tree.position.set(spreadCoord(x, size) + offset, 0, spreadCoord(z, size) - offset);
      tree.scale.setScalar(0.38);
      tree.rotation.y = x * 1.7 + z * 0.9;
      board.group.add(tree);
    }
  }
}

/* Construye el tablero (suelo, paredes/arcos, columnas, resaltados) centrado en el origen. */
export function buildMazeBoard(maze) {
  const { size } = maze;
  const span = size * CELL;
  const group = new THREE.Group();
  group.name = 'maze-board';

  const wallTex = createStoneTexture({ base: '#efeae0', mortar: '#d5cdbc', tileGrid: false });
  wallTex.repeat.set(1.5, 1.25);
  wallTex.anisotropy = 4;
  const floorTex = createStoneTexture({ base: '#e9e2d2', mortar: '#cdc3b0', tileGrid: true });
  floorTex.anisotropy = 4;
  const courtyardTex = createStoneTexture({ base: '#f3efe6', mortar: '#d8d0be', tileGrid: true });
  courtyardTex.anisotropy = 4;

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xd9d0be,
    roughness: 0.82,
    flatShading: true,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.9,
    flatShading: true,
  });
  const courtyardMat = new THREE.MeshStandardMaterial({
    map: courtyardTex,
    roughness: 0.86,
    flatShading: true,
  });
  const floorGeo = new THREE.PlaneGeometry(CELL, CELL);
  floorGeo.rotateX(-Math.PI / 2);
  const wallGeo = new THREE.BoxGeometry(CELL, WALL_HEIGHT, WALL_THICKNESS);
  const pillarGeo = new THREE.BoxGeometry(0.26, WALL_HEIGHT, 0.26);
  const archTopGeo = new THREE.BoxGeometry(CELL, ARCH_TOP_H, WALL_THICKNESS);
  const archSideGeo = new THREE.BoxGeometry(ARCH_SIDE_W, WALL_HEIGHT - ARCH_TOP_H, WALL_THICKNESS);
  const parapetGeo = new THREE.BoxGeometry(
    CELL - ARCH_SIDE_W * 2,
    PARAPET_H,
    WALL_THICKNESS * 0.84,
  );

  const highlightGeo = new THREE.PlaneGeometry(CELL * 0.82, CELL * 0.82);
  highlightGeo.rotateX(-Math.PI / 2);
  const moveMat = new THREE.MeshBasicMaterial({
    color: PALETTE.highlightMove,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const attackMat = new THREE.MeshBasicMaterial({
    color: PALETTE.highlightAttack,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const cellMeshes = [];
  const highlights = new Map();
  const idxOf = (x, z) => z * size + x;
  const addMesh = (geo, mat, x, y, z, rotY = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
    return mesh;
  };

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const cell = maze.grid[z][x];
      if (!cell.isWalkable) continue;
      const wx = spreadCoord(x, size);
      const wz = spreadCoord(z, size);

      const floor = new THREE.Mesh(floorGeo, cell.courtyard ? courtyardMat : floorMat);
      floor.position.set(wx, 0, wz);
      floor.userData.cell = { x, z };
      group.add(floor);
      cellMeshes.push(floor);

      const highlight = new THREE.Mesh(highlightGeo, moveMat);
      highlight.position.set(wx, 0.045, wz);
      highlight.visible = false;
      highlight.renderOrder = 2;
      group.add(highlight);
      highlights.set(`${x},${z}`, highlight);

      // Columnas de esquina en el borde interior norte, como en la demo.
      const colOff = CELL / 2 - WALL_THICKNESS / 2;
      for (const ox of [-colOff, colOff]) {
        addMesh(pillarGeo, trimMat, wx + ox, WALL_HEIGHT / 2, wz - colOff);
      }

      for (let d = 0; d < 4; d++) {
        if (cell.openMask & DIRS[d].bit) continue;
        const dir = DIRS[d];
        const nx = x + dir.dx;
        const nz = z + dir.dz;
        const neighbor = nx >= 0 && nz >= 0 && nx < size && nz < size ? maze.grid[nz][nx] : null;
        const neighborWalkable = Boolean(neighbor && neighbor.isWalkable);

        // Las paredes interiores compartidas solo se generan una vez.
        if (neighborWalkable && idxOf(x, z) > idxOf(nx, nz)) continue;

        const wallX = wx + dir.dx * (CELL / 2);
        const wallZ = wz + dir.dz * (CELL / 2);
        const rotY = d === 1 || d === 3 ? Math.PI / 2 : 0;
        const bordersVoid = !neighborWalkable;
        const isArchWindow = bordersVoid && ((x + z + d) % 2 === 0 || cell.courtyard);

        if (isArchWindow) {
          addMesh(archTopGeo, trimMat, wallX, WALL_HEIGHT - ARCH_TOP_H / 2, wallZ, rotY);
          const sideOffset = (CELL - ARCH_SIDE_W) / 2;
          const sx = d === 0 || d === 2 ? sideOffset : 0;
          const sz = d === 1 || d === 3 ? sideOffset : 0;
          const pierY = (WALL_HEIGHT - ARCH_TOP_H) / 2;
          addMesh(archSideGeo, wallMat, wallX - sx, pierY, wallZ - sz, rotY);
          addMesh(archSideGeo, wallMat, wallX + sx, pierY, wallZ + sz, rotY);
          addMesh(parapetGeo, trimMat, wallX, PARAPET_H / 2, wallZ, rotY);
        } else {
          addMesh(wallGeo, wallMat, wallX, WALL_HEIGHT / 2, wallZ, rotY);
        }
      }
    }
  }

  // Motas de polvo flotando en la luz, como en la demo.
  const moteCount = 70;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.random() - 0.5) * span;
    motePos[i * 3 + 1] = 0.3 + Math.random() * (WALL_HEIGHT * 1.5);
    motePos[i * 3 + 2] = (Math.random() - 0.5) * span;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      color: 0xfffbeb,
      size: 0.1,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  group.add(motes);

  const textures = [wallTex, floorTex, courtyardTex];

  return {
    group,
    cellMeshes,
    highlights,
    moveMat,
    attackMat,
    size,
    span,
    dispose() {
      disposeObject(group);
      for (const tex of textures) tex.dispose();
    },
  };
}

export function setHighlights(board, reachable, attackCells) {
  for (const mesh of board.highlights.values()) mesh.visible = false;
  for (const c of attackCells) {
    const mesh = board.highlights.get(`${c.x},${c.z}`);
    if (mesh) {
      mesh.material = board.attackMat;
      mesh.visible = true;
    }
  }
  for (const c of reachable) {
    const mesh = board.highlights.get(`${c.x},${c.z}`);
    if (mesh) {
      mesh.material = board.moveMat;
      mesh.visible = true;
    }
  }
}

export function clearHighlights(board) {
  for (const mesh of board.highlights.values()) mesh.visible = false;
}

/* Aplica el brillo base de una ficha (o el halo blanco del turno del jugador). */
export function applyPieceLook(piece) {
  if (!piece) return;
  const data = piece.userData;
  const material = data.body.material;
  if (data.kind === 'player' && data.turnGlow) {
    material.emissive.setRGB(1, 1, 1);
    material.emissiveIntensity = 1.05;
    if (data.halo) data.halo.visible = true;
  } else {
    material.emissive.copy(data.baseEmissive);
    material.emissiveIntensity = data.baseEmissiveIntensity;
    if (data.halo) data.halo.visible = false;
  }
}

export function setPlayerTurnGlow(piece, on) {
  if (!piece) return;
  piece.userData.turnGlow = on;
  applyPieceLook(piece);
}

/* Crea una ficha (grupo con cuerpo + sombra de contacto). */
export function createPiece(kind) {
  const group = new THREE.Group();
  const palette = PALETTE.piece[kind];

  let geometry;
  if (kind === 'player') geometry = new THREE.OctahedronGeometry(0.5, 0);
  else if (kind === 'enemy') geometry = new THREE.TetrahedronGeometry(0.52, 0);
  else if (kind === 'boss') geometry = new THREE.IcosahedronGeometry(0.66, 0);
  else geometry = new THREE.DodecahedronGeometry(0.34, 0);

  const material = new THREE.MeshStandardMaterial({
    color: palette.color,
    emissive: palette.emissive,
    emissiveIntensity: 0.35,
    roughness: 0.45,
    metalness: 0.1,
    flatShading: true,
  });
  const body = new THREE.Mesh(geometry, material);
  const baseY = pieceBaseY(kind);
  body.position.y = baseY;
  if (kind === 'player') body.scale.set(0.9, 1.28, 0.9);
  if (kind === 'enemy') body.rotation.y = 0.55;
  if (kind === 'boss') body.rotation.y = 0.3;
  group.add(body);

  let halo = null;
  if (kind === 'player') {
    halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getSoftCircleTexture(),
        color: 0xffffff,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    halo.position.y = baseY;
    halo.scale.setScalar(2.15);
    halo.visible = false;
    group.add(halo);
  }

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 1.05),
    new THREE.MeshBasicMaterial({
      map: getSoftCircleTexture(),
      color: 0x1c1917,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.065;
  shadow.renderOrder = 1;
  group.add(shadow);

  const shadowScale =
    kind === 'boss' ? 1.35 : kind === 'chest-die' || kind === 'chest-potion' ? 0.6 : 1;
  shadow.scale.setScalar(shadowScale);

  group.userData = {
    kind,
    body,
    halo,
    turnGlow: false,
    shadow,
    baseY,
    baseShadowScale: shadowScale,
    baseShadowOpacity: 0.34,
    baseEmissive: new THREE.Color(palette.emissive),
    baseEmissiveIntensity: 0.35,
  };
  return group;
}

export function disposeObject(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse((obj) => {
    if (!(obj.isMesh || obj.isPoints || obj.isSprite)) return;
    if (obj.userData.sharedAsset) return;
    if (obj.geometry) geometries.add(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat) materials.add(mat);
    }
  });
  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
}

/* Puffs de polvo al caer las piezas. */
export function createDustSystem(parent) {
  const map = getSoftCircleTexture();
  const particles = [];

  function spawn(x, z, amount = 9, strength = 1) {
    for (let i = 0; i < amount; i++) {
      const material = new THREE.SpriteMaterial({
        map,
        color: PALETTE.dust,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      const angle = (Math.PI * 2 * i) / amount + Math.random() * 0.7;
      const radius = 0.18 + Math.random() * 0.2;
      sprite.position.set(
        x + Math.cos(angle) * radius,
        0.12 + Math.random() * 0.1,
        z + Math.sin(angle) * radius,
      );
      const size = 0.22 + Math.random() * 0.2;
      sprite.scale.setScalar(size);
      parent.add(sprite);
      const speed = (0.7 + Math.random() * 0.8) * strength;
      particles.push({
        sprite,
        vx: Math.cos(angle) * speed,
        vy: 0.35 + Math.random() * 0.55,
        vz: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size,
      });
    }
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        parent.remove(p.sprite);
        p.sprite.material.dispose();
        particles.splice(i, 1);
        continue;
      }
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.vy -= 0.9 * dt;
      p.vx *= 1 - 2.4 * dt;
      p.vz *= 1 - 2.4 * dt;
      const k = 1 - p.life / p.maxLife;
      p.sprite.scale.setScalar(p.size * (1 + k * 2.1));
      p.sprite.material.opacity = 0.55 * (1 - k);
    }
  }

  function clear() {
    for (const p of particles) {
      parent.remove(p.sprite);
      p.sprite.material.dispose();
    }
    particles.length = 0;
  }

  return { spawn, update, clear };
}
