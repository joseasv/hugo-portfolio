import * as THREE from 'three';
import { DIRS } from './Labyrinth3D.js';
import { loadDualModel } from './gltf-loader.js';

export const CELL_SIZE = 4.0;
export const WALL_HEIGHT = 3.5;

function createStoneTexture({ base = '#ebe6da', mortar = '#d4ccb8', tileGrid = false }) {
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

function createSkyDome() {
  const geo = new THREE.SphereGeometry(90, 24, 16);
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#1d6ce0'); // bright deep sky zenith
  grad.addColorStop(0.45, '#60a5fa');
  grad.addColorStop(0.65, '#bae6fd'); // bright morning horizon
  grad.addColorStop(1.0, '#e0f2fe');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
  const dome = new THREE.Mesh(geo, mat);

  // Subtle sun disc
  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(4.2, 24),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false }),
  );
  sun.position.set(24, 34, -36);
  sun.lookAt(0, 0, 0);

  const group = new THREE.Group();
  group.add(dome);
  group.add(sun);
  return group;
}

function createSunbeamTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(255, 250, 224, 0.34)');
  grad.addColorStop(0.65, 'rgba(255, 248, 214, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 248, 214, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const classicWallFill = new THREE.MeshBasicMaterial({
  color: 0x000000,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});
const classicFloorFill = new THREE.MeshBasicMaterial({
  color: 0x000000,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: 2,
  polygonOffsetUnits: 2,
});
const classicLineMat = new THREE.LineBasicMaterial({ color: 0xffffff });
const classicGridMat = new THREE.LineBasicMaterial({ color: 0x555555 });

function makeDualMesh(geometry, daylightMat, isFloor = false) {
  const group = new THREE.Group();
  const day = new THREE.Mesh(geometry, daylightMat);
  const classic = new THREE.Group();
  const fill = new THREE.Mesh(geometry, isFloor ? classicFloorFill : classicWallFill);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 25),
    isFloor ? classicGridMat : classicLineMat,
  );
  classic.add(fill, edges);
  classic.visible = false;
  group.add(day, classic);
  return { group, day, classic };
}

export async function buildDungeonScene(scene, maze, modelsBaseUrl) {
  const daylightOnly = new THREE.Group();
  const classicItems = [];
  const interactives = []; // { cell, kind, modelCtrl, hitMesh, floatObj, baseY }
  const daySkyFog = new THREE.FogExp2(0xdbeafe, 0.022);

  scene.background = new THREE.Color(0x93c5fd);
  scene.fog = daySkyFog;

  // Lighting for luminous daytime labyrinth
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0xd6cbb8, 1.35);
  const sunLight = new THREE.DirectionalLight(0xfff7e6, 1.65);
  sunLight.position.set(16, 28, -18);
  const bounceLight = new THREE.DirectionalLight(0xbfdbfe, 0.55);
  bounceLight.position.set(-12, 10, 14);
  daylightOnly.add(hemiLight, sunLight, bounceLight);

  const skyDome = createSkyDome();
  daylightOnly.add(skyDome);

  // Materials
  const wallTex = createStoneTexture({ base: '#efeae0', mortar: '#d5cdbc', tileGrid: false });
  wallTex.repeat.set(1.5, 1.25);
  const floorTex = createStoneTexture({ base: '#e9e2d2', mortar: '#cdc3b0', tileGrid: true });
  const courtyardFloorTex = createStoneTexture({
    base: '#f3efe6',
    mortar: '#d8d0be',
    tileGrid: true,
  });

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
    map: courtyardFloorTex,
    roughness: 0.86,
    flatShading: true,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd0,
    roughness: 0.92,
    flatShading: true,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    map: createSunbeamTexture(),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  // Shared geometries
  const floorGeo = new THREE.PlaneGeometry(CELL_SIZE, CELL_SIZE);
  floorGeo.rotateX(-Math.PI / 2);

  const wallGeo = new THREE.BoxGeometry(CELL_SIZE, WALL_HEIGHT, 0.34);
  const pillarGeo = new THREE.BoxGeometry(0.46, WALL_HEIGHT, 0.46);
  const archTopGeo = new THREE.BoxGeometry(CELL_SIZE, 0.72, 0.34);
  const archSideGeo = new THREE.BoxGeometry(0.68, WALL_HEIGHT - 0.72, 0.34);
  const lowParapetGeo = new THREE.BoxGeometry(CELL_SIZE - 1.36, 0.48, 0.28);
  const beamGeo = new THREE.PlaneGeometry(2.6, 4.6);

  const registerDual = (dual, pos, rotY = 0) => {
    dual.group.position.copy(pos);
    dual.group.rotation.y = rotY;
    scene.add(dual.group);
    classicItems.push(dual);
  };

  // Build maze architecture
  for (let z = 0; z < maze.size; z++) {
    for (let x = 0; x < maze.size; x++) {
      const cell = maze.grid[z][x];
      if (!cell.isWalkable) continue;

      const cx = x * CELL_SIZE;
      const cz = z * CELL_SIZE;

      // Floor
      const floorDual = makeDualMesh(floorGeo, cell.courtyard ? courtyardMat : floorMat, true);
      registerDual(floorDual, new THREE.Vector3(cx, 0, cz));

      // Ceiling or open skylight courtyard + diagonal sunbeam
      if (!cell.courtyard) {
        const ceilDual = makeDualMesh(floorGeo, ceilingMat, true);
        ceilDual.group.rotation.x = Math.PI;
        registerDual(ceilDual, new THREE.Vector3(cx, WALL_HEIGHT, cz));
      } else {
        // Architectural skylight frame
        const rimN = makeDualMesh(new THREE.BoxGeometry(CELL_SIZE, 0.24, 0.26), trimMat);
        registerDual(rimN, new THREE.Vector3(cx, WALL_HEIGHT - 0.12, cz - CELL_SIZE / 2 + 0.13));
        const rimS = makeDualMesh(new THREE.BoxGeometry(CELL_SIZE, 0.24, 0.26), trimMat);
        registerDual(rimS, new THREE.Vector3(cx, WALL_HEIGHT - 0.12, cz + CELL_SIZE / 2 - 0.13));

        // Diagonal sunbeam streaming from the sky
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.set(cx + 0.25, WALL_HEIGHT * 0.52, cz);
        beam.rotation.z = -0.34;
        beam.rotation.y = 0.5;
        daylightOnly.add(beam);
      }

      // Corner columns inside open intersections for clean labyrinth colonnade silhouette
      const cornerOffsets = [
        [-CELL_SIZE / 2 + 0.17, -CELL_SIZE / 2 + 0.17],
        [CELL_SIZE / 2 - 0.17, -CELL_SIZE / 2 + 0.17],
      ];
      for (const [ox, oz] of cornerOffsets) {
        const col = makeDualMesh(pillarGeo, trimMat);
        registerDual(col, new THREE.Vector3(cx + ox, WALL_HEIGHT / 2, cz + oz));
      }

      // Walls around non-open edges
      for (let d = 0; d < 4; d++) {
        if (cell.openMask & DIRS[d].bit) continue;

        const nx = x + DIRS[d].dx;
        const nz = z + DIRS[d].dz;
        const wallPos = new THREE.Vector3(
          cx + DIRS[d].dx * (CELL_SIZE / 2),
          WALL_HEIGHT / 2,
          cz + DIRS[d].dz * (CELL_SIZE / 2),
        );
        const rotY = d === 1 || d === 3 ? Math.PI / 2 : 0;

        // If the wall borders the outside of the maze (not adjacent to another walkable room),
        // render an open arched colonnade window looking out onto the blue sky!
        const bordersVoid =
          nx < 0 || nx >= maze.size || nz < 0 || nz >= maze.size || !maze.grid[nz][nx].isWalkable;
        const isArchWindow = bordersVoid && ((x + z + d) % 2 === 0 || cell.courtyard);

        if (isArchWindow) {
          const topBeam = makeDualMesh(archTopGeo, trimMat);
          registerDual(topBeam, new THREE.Vector3(wallPos.x, WALL_HEIGHT - 0.36, wallPos.z), rotY);

          const sideOffset = (CELL_SIZE - 0.68) / 2;
          const sx = d === 0 || d === 2 ? sideOffset : 0;
          const sz = d === 1 || d === 3 ? sideOffset : 0;

          const leftPier = makeDualMesh(archSideGeo, wallMat);
          registerDual(
            leftPier,
            new THREE.Vector3(wallPos.x - sx, (WALL_HEIGHT - 0.72) / 2, wallPos.z - sz),
            rotY,
          );

          const rightPier = makeDualMesh(archSideGeo, wallMat);
          registerDual(
            rightPier,
            new THREE.Vector3(wallPos.x + sx, (WALL_HEIGHT - 0.72) / 2, wallPos.z + sz),
            rotY,
          );

          const parapet = makeDualMesh(lowParapetGeo, trimMat);
          registerDual(parapet, new THREE.Vector3(wallPos.x, 0.24, wallPos.z), rotY);

          // Diagonal sunbeam through the window arch
          const winBeam = new THREE.Mesh(beamGeo, beamMat);
          winBeam.position.set(
            cx + DIRS[d].dx * (CELL_SIZE * 0.16),
            WALL_HEIGHT * 0.45,
            cz + DIRS[d].dz * (CELL_SIZE * 0.16),
          );
          winBeam.rotation.y = rotY + 0.35;
          winBeam.rotation.z = -0.45;
          daylightOnly.add(winBeam);
        } else {
          const wall = makeDualMesh(wallGeo, wallMat);
          registerDual(wall, wallPos, rotY);
        }
      }

      // Place special GLB models (chests, academic lecterns, CV pedestal, courtyard trees)
      if (cell.hasTree) {
        const treeModel = await loadDualModel(`${modelsBaseUrl}tree.glb`);
        treeModel.root.position.set(cx + 0.85, 0, cz - 0.85);
        treeModel.root.scale.setScalar(1.05);
        scene.add(treeModel.root);
        classicItems.push(treeModel);
      }

      if (cell.node) {
        const node = cell.node;
        const localPos = new THREE.Vector3(cx, 0, cz);
        const nodeGroup = new THREE.Group();
        nodeGroup.name = `node_${node.id}`;
        const modelCtrl = { floatObj: null, baseY: 0 };
        const nodeClassicItems = [];

        if (node.kind === 'cv' || node.kind === 'academic' || node.kind === 'professional') {
          const ped = await loadDualModel(`${modelsBaseUrl}pedestal.glb`);
          ped.root.position.copy(localPos);
          ped.root.scale.setScalar(1.0);
          nodeGroup.add(ped.root);
          nodeClassicItems.push(ped);
          classicItems.push(ped);

          // Cristal amarillo para CV general; cristales azules para Académico y Profesional
          const isYellow = node.kind === 'cv';
          const sealGeo = new THREE.OctahedronGeometry(0.28, 0);
          const sealMat = new THREE.MeshStandardMaterial({
            color: isYellow ? 0xf59e0b : 0x2563eb,
            emissive: isYellow ? 0xd97706 : 0x1d4ed8,
            emissiveIntensity: 0.48,
            roughness: 0.25,
            metalness: 0.65,
            flatShading: true,
          });
          const sealDual = makeDualMesh(sealGeo, sealMat);
          sealDual.group.position.set(cx, 1.58, cz);
          nodeGroup.add(sealDual.group);
          nodeClassicItems.push(sealDual);
          classicItems.push(sealDual);
          modelCtrl.floatObj = sealDual.group;
          modelCtrl.baseY = 1.58;
        } else {
          // Proyectos: mesa/atril con libro flotante (lectern.glb)
          const lectern = await loadDualModel(`${modelsBaseUrl}lectern.glb`);
          lectern.root.position.copy(localPos);
          const openDir = [0, 1, 2, 3].find((dir) => cell.openMask & DIRS[dir].bit) ?? 2;
          lectern.root.rotation.y = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][openDir];
          nodeGroup.add(lectern.root);
          nodeClassicItems.push(lectern);
          classicItems.push(lectern);
          const book = lectern.root.getObjectByName('lectern_book');
          if (book) {
            modelCtrl.floatObj = book;
            modelCtrl.baseY = book.position.y;
          }
        }

        // Solo el cristal amarillo (CV) es visible al iniciar; los otros 3 se revelan luego
        const startsVisible = node.kind === 'cv';
        nodeGroup.visible = startsVisible;
        scene.add(nodeGroup);

        // Invisible clickable bounding target for mouse/tap raycasting
        const hitMesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 2.0, 1.4),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitMesh.position.set(cx, 1.0, cz);
        hitMesh.userData.cell = cell;
        hitMesh.visible = startsVisible;
        scene.add(hitMesh);

        interactives.push({
          cell,
          modelCtrl,
          hitMesh,
          nodeGroup,
          revealed: startsVisible,
        });
      }
    }
  }

  // Gentle floating dust motes inside the sunlit halls
  const moteCount = 90;
  const motePos = new Float32Array(moteCount * 3);
  const spread = maze.size * CELL_SIZE;
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = Math.random() * spread;
    motePos[i * 3 + 1] = 0.4 + Math.random() * (WALL_HEIGHT - 0.8);
    motePos[i * 3 + 2] = Math.random() * spread;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      color: 0xfffbeb,
      size: 0.08,
      transparent: true,
      opacity: 0.75,
    }),
  );
  daylightOnly.add(motes);
  scene.add(daylightOnly);

  return {
    interactives,
    motes,
    revealAll() {
      for (const item of interactives) {
        item.revealed = true;
        if (item.nodeGroup) item.nodeGroup.visible = true;
        if (item.hitMesh) item.hitMesh.visible = true;
      }
    },
    setClassicMode(isClassic) {
      daylightOnly.visible = !isClassic;
      scene.background = new THREE.Color(isClassic ? 0x000000 : 0x93c5fd);
      scene.fog = isClassic ? null : daySkyFog;
      for (const item of classicItems) {
        if (typeof item.setClassic === 'function') {
          item.setClassic(isClassic);
        } else {
          item.day.visible = !isClassic;
          item.classic.visible = isClassic;
        }
      }
    },
  };
}
