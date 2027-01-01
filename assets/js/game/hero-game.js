/* Controlador del minijuego del hero: pinta el laberinto 3D, gestiona selección,
 * caída de piezas, turnos, encuentros con dados, cámara y pantallas de resultado. */

import * as THREE from 'three';
import * as R from './rules.js';
import {
  CELL,
  buildMazeBoard,
  setHighlights,
  clearHighlights,
  createPiece,
  applyPieceLook,
  setPlayerTurnGlow,
  createDustSystem,
  spreadCoord,
  createSkyBackgroundTexture,
  loadTreeTemplate,
  addMazeTrees,
} from './maze3d.js';
import { createDiceTray } from './dice.js';
import { createConcentrationMeter } from './concentration.js';

const root = document.getElementById('hero-game');
if (root) initGame(root);

function initGame(root) {
  const qs = new URLSearchParams(window.location.search);
  const debug = qs.get('debug') === '1';
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const i18n = JSON.parse(root.dataset.i18n || '{}');
  const artBase = root.dataset.artBase || '/images/game/';
  const modelsBaseRaw = root.dataset.modelsBase || '/models/';
  const modelsBase = modelsBaseRaw.endsWith('/') ? modelsBaseRaw : `${modelsBaseRaw}/`;
  const treeUrl = `${modelsBase}tree.glb`;
  const ART = {
    hero: `${artBase}hero.svg`,
    heroine: `${artBase}heroine.svg`,
    enemy: `${artBase}enemy.svg`,
    boss: `${artBase}boss.svg`,
    chest: `${artBase}chest.svg`,
    potion: `${artBase}potion.svg`,
    dice: `${artBase}dice.svg`,
  };

  let size = Number(qs.get('size'));
  if (!Number.isInteger(size) || size < R.MIN_MAZE_SIZE || size > R.MAX_MAZE_SIZE) {
    size = Number(root.dataset.size) || R.DEFAULT_CONFIG.mazeSize;
  }

  const config = { ...R.DEFAULT_CONFIG, mazeSize: size };
  if (debug) {
    const alias = {
      php: 'playerHP',
      ehp: 'enemyHP',
      bhp: 'bossHP',
      heal: 'potionHeal',
      move: 'playerMove',
    };
    for (const [param, key] of Object.entries(alias)) {
      if (!qs.has(param)) continue;
      const value = Number(qs.get(param));
      if (Number.isFinite(value) && value > 0) config[key] = value;
    }
    if (qs.has('crit')) config.critEnabled = qs.get('crit') === '1';
  }

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const stage = $('hg-stage');
  const viewport = $('hg-viewport');
  const hud = $('hg-hud');
  const turnEl = $('hg-turn');
  const hpEl = $('hg-player-hp');
  const advEl = $('hg-advantage');
  const advIcon = $('hg-adv-icon');
  const restartBtn = $('hg-restart');
  const hintEl = $('hg-hint');
  const actionBtn = $('hg-action');
  const attractEl = $('hg-attract');
  const playBtn = $('hg-play');
  const selectEl = $('hg-select');
  const choiceButtons = Array.from(root.querySelectorAll('.hg-choice'));
  const encounterEl = $('hg-encounter');
  const encounterTitle = $('hg-encounter-title');
  const portraitPlayer = $('hg-portrait-player');
  const portraitEnemy = $('hg-portrait-enemy');
  const playerPortrait = $('hg-player-portrait');
  const enemyPortrait = $('hg-enemy-portrait');
  const playerPips = $('hg-player-pips');
  const enemyPips = $('hg-enemy-pips');
  const enemyName = $('hg-enemy-name');
  const rollEl = $('hg-roll');
  const rollPlayer = $('hg-roll-player');
  const rollEnemy = $('hg-roll-enemy');
  const rollModifier = $('hg-roll-modifier');
  const rollExtra = $('hg-roll-extra');
  const rollPlus = $('hg-roll-plus');
  const rollPlayerSide = $('hg-roll-player-side');
  const rollCompare = $('hg-roll-compare');
  const rollNote = $('hg-roll-note');
  const encounterAction = $('hg-encounter-action');
  const resultEl = $('hg-result');
  const resultReveal = $('hg-result-reveal');
  const resultPortrait = $('hg-result-portrait');
  const resultTitle = $('hg-result-title');
  const resultStats = $('hg-result-stats');
  const statTurns = $('hg-stat-turns');
  const statItems = $('hg-stat-items');
  const statMade = $('hg-stat-made');
  const statReceived = $('hg-stat-received');
  const retryBtn = $('hg-retry');
  const toastEl = $('hg-toast');
  const debugEl = $('hg-debug');
  const fallbackEl = $('hg-fallback');
  const fsBtn = $('hg-fs');
  const selectBack = $('hg-select-back');
  const concentrationCanvas = $('hg-concentration');
  const countdownEl = $('hg-countdown');
  const MOBILE_QUERY = '(max-width: 63.99rem)';

  function setFullscreen(on) {
    if (!window.matchMedia(MOBILE_QUERY).matches) on = false;
    root.classList.toggle('is-fullscreen', on);
    fsBtn.textContent = on ? '⤡' : '⤢';
    fsBtn.setAttribute('aria-pressed', String(on));
  }

  // ---------- Tweens propios (sin GSAP) ----------
  const tweens = new Set();
  const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
  const easeInQuad = (k) => k * k;
  const easeOutQuad = (k) => 1 - (1 - k) * (1 - k);
  const easeInOutQuad = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const linear = (k) => k;
  const dur = (seconds) => (REDUCED ? Math.min(seconds, 0.03) : seconds);

  function tween(ms, update, ease = easeOutCubic, delayMs = 0) {
    return new Promise((resolve) => {
      tweens.add({
        t: -dur(delayMs / 1000),
        d: Math.max(0.001, dur(ms / 1000)),
        update,
        ease,
        resolve,
      });
    });
  }

  function updateTweens(dt) {
    for (const tw of [...tweens]) {
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = Math.min(1, tw.t / tw.d);
      tw.update(tw.ease(k));
      if (k >= 1) {
        tweens.delete(tw);
        tw.resolve();
      }
    }
  }

  const pause = (ms) =>
    new Promise((resolve) => setTimeout(resolve, REDUCED ? Math.min(ms, 40) : ms));

  // ---------- Renderer / escenas ----------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    console.warn('WebGL no disponible para el minijuego', err);
    fallbackEl.hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  viewport.appendChild(renderer.domElement);

  // Misma luz y cielo que la escena de la demo 3D.
  const boardScene = new THREE.Scene();
  boardScene.background = createSkyBackgroundTexture();
  boardScene.fog = new THREE.FogExp2(0xdbeafe, 0.011);
  boardScene.add(new THREE.HemisphereLight(0xe0f2fe, 0xd6cbb8, 1.35));
  const sunLight = new THREE.DirectionalLight(0xfff7e6, 1.65);
  sunLight.position.set(10, 18, -12);
  boardScene.add(sunLight);
  const bounceLight = new THREE.DirectionalLight(0xbfdbfe, 0.55);
  bounceLight.position.set(-12, 10, 14);
  boardScene.add(bounceLight);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 140);
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const cameraGoal = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  const tray = createDiceTray();
  const concentration = createConcentrationMeter({
    canvas: concentrationCanvas,
    reduced: REDUCED,
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  // ---------- Estado ----------
  let state = R.createState({ size, config });
  let board = null;
  let dust = null;
  let pieces = new Map();
  let attractMode = true;
  let busy = false;
  let activeScene = 'board'; // 'board' | 'dice'
  let cameraMode = 'overview'; // 'overview' | 'focus' | 'boss'
  let focusEnemyId = null;
  let shake = 0;
  let inView = true;
  let rotationAlign = Promise.resolve();
  let toastTimer = 0;
  let playerGlowOn = false;
  let treeTemplate = null;
  let boardVersion = 0;

  function updatePlayerGlow() {
    const should = state.phase === 'playerTurn';
    if (should === playerGlowOn) return;
    playerGlowOn = should;
    setPlayerTurnGlow(pieces.get('player'), should);
  }

  function pulsePlayerGlow(now) {
    if (!playerGlowOn) return;
    const piece = pieces.get('player');
    if (!piece || !piece.visible) return;
    const data = piece.userData;
    if (REDUCED) {
      data.body.material.emissiveIntensity = 1.05;
      if (data.halo) {
        data.halo.material.opacity = 0.58;
        data.halo.scale.setScalar(2.15);
      }
      return;
    }
    const k = 0.5 + 0.5 * Math.sin(now * 0.006);
    data.body.material.emissiveIntensity = 0.65 + k * 1.0;
    if (data.halo) {
      data.halo.material.opacity = 0.25 + k * 0.5;
      data.halo.scale.setScalar(1.85 + k * 0.55);
    }
  }

  // ---------- Cámara ----------
  function overviewPose() {
    const span = state.size * CELL;
    const radius = span * 0.72;
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfH = halfV * camera.aspect;
    const dist = (radius / Math.min(halfV, halfH)) * 1.04;
    // Cámara orientada desde el sur: la entrada queda abajo y el jefe arriba.
    const dir = new THREE.Vector3(0.35, 1.3, 1.0).normalize();
    return {
      pos: dir.multiplyScalar(dist).add(new THREE.Vector3(0, 0.1, 0)),
      target: new THREE.Vector3(0, 0.15, 0),
    };
  }

  function pairPose(mode, enemyId) {
    const enemy = R.getEnemyById(state, enemyId ?? focusEnemyId);
    if (!enemy) return overviewPose();
    const p = new THREE.Vector3(
      spreadCoord(state.player.x, state.size),
      0.45,
      spreadCoord(state.player.z, state.size),
    );
    const e = new THREE.Vector3(
      spreadCoord(enemy.x, state.size),
      0.55,
      spreadCoord(enemy.z, state.size),
    );
    const mid = p.add(e).multiplyScalar(0.5);
    const dir = new THREE.Vector3(0.45, 1.2, 1.0).normalize();
    const dist = mode === 'boss' ? CELL * 4.0 : CELL * 2.9;
    return { pos: mid.clone().addScaledVector(dir, dist), target: mid };
  }

  function computeCameraGoal() {
    const pose = cameraMode === 'overview' ? overviewPose() : pairPose(cameraMode, focusEnemyId);
    cameraGoal.pos.copy(pose.pos);
    cameraGoal.target.copy(pose.target);
  }

  function setCameraMode(mode, enemyId = null) {
    cameraMode = mode;
    focusEnemyId = enemyId;
    computeCameraGoal();
  }

  function snapCamera() {
    computeCameraGoal();
    camPos.copy(cameraGoal.pos);
    camLook.copy(cameraGoal.target);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  function projectTrayPoint(x, y, z) {
    const p = tray.project(x, y, z);
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    return {
      x: (p.x * 0.5 + 0.5) * w,
      y: (-p.y * 0.5 + 0.5) * h,
    };
  }

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    tray.setAspect(aspect);
    concentration.setSize(w, h);
    if (
      (cameraMode === 'overview' && attractMode) ||
      cameraMode === 'focus' ||
      cameraMode === 'boss'
    ) {
      computeCameraGoal();
    } else if (cameraMode === 'overview') {
      computeCameraGoal();
    }
  }

  // ---------- Construcción / reconstrucción del tablero ----------
  function rebuildBoard() {
    if (dust) {
      dust.clear();
      dust = null;
    }
    if (board) {
      clearHighlights(board);
      boardScene.remove(board.group);
      board.dispose();
    }

    board = buildMazeBoard(state.maze);
    boardScene.add(board.group);
    // El polvo vive en el grupo del tablero para heredar su rotación.
    dust = createDustSystem(board.group);
    playerGlowOn = false;

    // Árboles GLB originales de la demo como decoración en las celdas patio,
    // evitando las celdas ocupadas por fichas o cofres al inicio.
    const mazeForTrees = state.maze;
    const treeOccupied = new Set([`${state.player.x},${state.player.z}`]);
    for (const e of state.enemies) treeOccupied.add(`${e.x},${e.z}`);
    for (const c of state.chests) treeOccupied.add(`${c.x},${c.z}`);
    boardVersion += 1;
    const version = boardVersion;
    if (treeTemplate) {
      addMazeTrees(board, mazeForTrees, treeTemplate, treeOccupied);
    } else {
      loadTreeTemplate(treeUrl).then((template) => {
        if (!template) return;
        treeTemplate = template;
        if (version === boardVersion && board) {
          addMazeTrees(board, mazeForTrees, template, treeOccupied);
        }
      });
    }

    pieces = new Map();
    const addPiece = (key, kind, x, z) => {
      const piece = createPiece(kind);
      piece.position.set(spreadCoord(x, state.size), 0, spreadCoord(z, state.size));
      piece.visible = false;
      board.group.add(piece);
      pieces.set(key, piece);
      return piece;
    };
    addPiece('player', 'player', state.player.x, state.player.z);
    for (const enemy of state.enemies) {
      addPiece(enemy.id, enemy.kind === 'boss' ? 'boss' : 'enemy', enemy.x, enemy.z);
    }
    for (const chest of state.chests) {
      addPiece(chest.id, `chest-${chest.kind}`, chest.x, chest.z);
    }
  }

  // ---------- UI ----------
  function setBusy(value) {
    busy = value;
    restartBtn.disabled = value;
    renderer.domElement.classList.toggle('is-busy', value);
  }

  function renderPips(container, hp, maxHp) {
    container.replaceChildren();
    for (let i = 0; i < maxHp; i++) {
      const pip = document.createElement('span');
      pip.className = i < hp ? 'hg-pip' : 'hg-pip is-empty';
      container.appendChild(pip);
    }
    container.setAttribute('aria-label', `${hp}/${maxHp} HP`);
  }

  function updateHud() {
    turnEl.textContent = String(Math.max(1, state.stats.turns));
    renderPips(hpEl, state.player.hp, state.player.maxHp);
    advEl.hidden = !state.player.advantage;
  }

  function setHint(text) {
    if (!text) {
      hintEl.hidden = true;
      hintEl.textContent = '';
      return;
    }
    hintEl.textContent = text;
    hintEl.hidden = false;
  }

  function hideAction() {
    actionBtn.hidden = true;
    actionBtn.onclick = null;
  }

  function showAction(label, handler) {
    actionBtn.textContent = label;
    actionBtn.onclick = handler;
    actionBtn.hidden = false;
  }

  function showToast(kind, text) {
    const img = document.createElement('img');
    img.src = kind === 'die' ? ART.dice : ART.potion;
    img.alt = '';
    img.width = 30;
    img.height = 30;
    const span = document.createElement('span');
    span.textContent = text;
    toastEl.replaceChildren(img, span);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3400);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
  }

  function updateHighlights() {
    if (!board) return;
    if (state.phase !== 'playerTurn') {
      clearHighlights(board);
      return;
    }
    const reachable = R.getReachableCells(state);
    const attacks = R.getAdjacentEnemies(state);
    setHighlights(board, reachable, attacks);
  }

  function showPlayerTurnUi() {
    const adjacent = R.getAdjacentEnemies(state);
    updateHighlights();
    if (adjacent.length > 0) {
      setHint(i18n.hintAttack);
      showAction(i18n.wait, onWait);
    } else {
      setHint(i18n.hintMove);
      hideAction();
    }
  }

  // ---------- Piezas: animaciones ----------
  function pieceAt(piece, cell) {
    piece.position.set(spreadCoord(cell.x, state.size), 0, spreadCoord(cell.z, state.size));
  }

  async function dropPiece(piece, delayMs) {
    if (!piece) return;
    const { body, shadow, baseY } = piece.userData;
    const fallFrom = 6.2 + Math.random() * 1.2;
    body.position.y = baseY + fallFrom;
    shadow.scale.setScalar(0.01);
    shadow.material.opacity = 0;
    piece.visible = true;

    await tween(
      420,
      (k) => {
        body.position.y = baseY + fallFrom * (1 - k);
        body.rotation.y = (1 - k) * 2.4;
      },
      linear,
      delayMs,
    );

    const wx = piece.position.x;
    const wz = piece.position.z;
    const isBoss = piece.userData.kind === 'boss';
    dust.spawn(wx, wz, isBoss ? 16 : 9, isBoss ? 1.35 : 1);
    shake = Math.max(shake, isBoss ? 0.085 : 0.05);

    await tween(
      170,
      (k) => {
        body.position.y = baseY + Math.sin(k * Math.PI) * 0.26;
      },
      linear,
    );

    body.position.y = baseY;
    body.rotation.y = 0;
    shadow.scale.setScalar(piece.userData.baseShadowScale);
    shadow.material.opacity = piece.userData.baseShadowOpacity;
  }

  async function hopPiece(piece, from, to, ms, arc = 0.5) {
    if (!piece) return;
    const { body, baseY } = piece.userData;
    const fx = spreadCoord(from.x, state.size);
    const fz = spreadCoord(from.z, state.size);
    const tx = spreadCoord(to.x, state.size);
    const tz = spreadCoord(to.z, state.size);
    await tween(
      ms,
      (k) => {
        piece.position.x = fx + (tx - fx) * k;
        piece.position.z = fz + (tz - fz) * k;
        body.position.y = baseY + Math.sin(Math.PI * k) * arc;
      },
      linear,
    );
    piece.position.set(tx, 0, tz);
    body.position.y = baseY;
  }

  function flashPiece(piece) {
    if (!piece || !piece.visible) return;
    const { body, baseEmissiveIntensity } = piece.userData;
    const material = body.material;
    const token = { cancelled: false };
    material.userData.flashToken = token;

    tween(
      560,
      (k) => {
        if (token.cancelled) return;
        const pulse = Math.sin(k * Math.PI);
        material.emissive.setRGB(1, 0.08, 0.08);
        material.emissiveIntensity = baseEmissiveIntensity + pulse * 2.6;
      },
      linear,
    ).then(() => {
      if (material.userData.flashToken === token) applyPieceLook(piece);
    });
  }

  async function removePiece(piece, big = false) {
    if (!piece || !piece.visible) return;
    const { body } = piece.userData;
    const startRot = body.rotation.y;
    dust.spawn(piece.position.x, piece.position.z, big ? 18 : 8, big ? 1.4 : 0.9);
    await tween(
      big ? 620 : 300,
      (k) => {
        piece.scale.setScalar(Math.max(0.001, 1 - k));
        body.rotation.y = startRot + k * (big ? 5 : 2.5);
      },
      easeOutCubic,
    );
    piece.visible = false;
    piece.scale.setScalar(1);
  }

  async function openChest(piece) {
    if (!piece) return;
    dust.spawn(piece.position.x, piece.position.z, 6, 0.75);
    await tween(
      260,
      (k) => {
        piece.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.4);
        piece.userData.body.rotation.y = k * Math.PI;
      },
      linear,
    );
    piece.visible = false;
    piece.scale.setScalar(1);
  }

  // ---------- Flujo: atractivo / selección / caída ----------
  function alignBoardRotation() {
    if (!board) return Promise.resolve();
    const current = board.group.rotation.y;
    const target = Math.round(current / (Math.PI * 2)) * Math.PI * 2;
    const start = current;
    return tween(
      420,
      (k) => {
        board.group.rotation.y = start + (target - start) * k;
      },
      easeOutCubic,
    ).then(() => {
      board.group.rotation.y = 0;
    });
  }

  playBtn.addEventListener('click', () => {
    if (!attractMode) return;
    attractMode = false;
    attractEl.hidden = true;
    selectEl.hidden = false;
    setFullscreen(true);
    rotationAlign = alignBoardRotation();
    const first = choiceButtons[0];
    if (first) first.focus({ preventScroll: true });
  });

  fsBtn.addEventListener('click', () => {
    setFullscreen(!root.classList.contains('is-fullscreen'));
  });

  selectBack.addEventListener('click', () => {
    if (busy || attractMode || state.phase !== 'select') return;
    selectEl.hidden = true;
    attractEl.hidden = false;
    attractMode = true;
    setFullscreen(false);
    playBtn.focus({ preventScroll: true });
  });

  window.addEventListener('resize', () => {
    if (!window.matchMedia(MOBILE_QUERY).matches) setFullscreen(false);
  });

  for (const btn of choiceButtons) {
    btn.addEventListener('click', async () => {
      const choice = btn.dataset.choice;
      if (busy || attractMode || state.phase !== 'select') return;
      if (!R.chooseProtagonist(state, choice)) return;
      await startDrop();
    });
  }

  async function startDrop() {
    setBusy(true);
    selectEl.hidden = true;
    await rotationAlign;

    hud.hidden = false;
    updateHud();
    const order = ['player', ...state.enemies.map((e) => e.id), ...state.chests.map((c) => c.id)];
    await Promise.all(order.map((key, i) => dropPiece(pieces.get(key), 60 + i * 110)));

    R.finishDrop(state);
    updateHud();
    showPlayerTurnUi();
    setBusy(false);
    stage.focus({ preventScroll: true });
  }

  // ---------- Acciones del jugador ----------
  async function onWait() {
    if (busy || state.phase !== 'playerTurn') return;
    setBusy(true);
    hideAction();
    clearHighlights(board);
    setHint('');
    R.endPlayerTurn(state);
    await runEnemyTurn();
  }

  function onCanvasClick(ev) {
    if (activeScene !== 'board' || busy || attractMode || state.phase !== 'playerTurn' || !board) {
      return;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(board.cellMeshes, false);
    if (hits.length === 0) return;
    const { x, z } = hits[0].object.userData.cell;
    handleCellTap(x, z);
  }

  async function handleCellTap(x, z) {
    if (busy || state.phase !== 'playerTurn') return;
    const enemy = state.enemies.find((e) => e.alive && e.x === x && e.z === z);
    if (enemy) {
      if (R.getAdjacentEnemies(state).some((e) => e.id === enemy.id)) {
        await playerAttackFlow(enemy.id);
      }
      return;
    }
    if (R.getReachableCells(state).some((c) => c.x === x && c.z === z)) {
      await playerMoveFlow(x, z);
    }
  }

  async function playerMoveFlow(x, z) {
    setBusy(true);
    hideAction();
    clearHighlights(board);
    setHint('');

    const blocked = new Set(R.getAliveEnemies(state).map((e) => `${e.x},${e.z}`));
    const path = R.shortestPath(state.maze, state.player, { x, z }, blocked) ?? [
      state.player,
      { x, z },
    ];
    const playerPiece = pieces.get('player');
    for (let i = 1; i < path.length; i++) {
      await hopPiece(playerPiece, path[i - 1], path[i], 150, 0.42);
    }

    const res = R.movePlayer(state, x, z);
    if (res.chest) {
      const chest = state.chests.find((c) => c.x === x && c.z === z);
      await openChest(chest ? pieces.get(chest.id) : null);
      if (res.chest.kind === 'die') {
        showToast('die', i18n.chestDie);
      } else {
        showToast('potion', i18n.chestPotion);
      }
    }
    updateHud();

    if (res.adjacentEnemies.length > 0) {
      setHint(i18n.hintAttack);
      updateHighlights();
      showAction(i18n.wait, onWait);
      setBusy(false);
      return;
    }

    await pause(200);
    R.endPlayerTurn(state);
    await runEnemyTurn();
  }

  async function playerAttackFlow(enemyId) {
    setBusy(true);
    hideAction();
    clearHighlights(board);
    setHint('');
    if (!R.attackEnemy(state, enemyId)) {
      setBusy(false);
      return;
    }
    const enemy = R.getEnemyById(state, enemyId);
    if (enemy.kind === 'boss') {
      await runBossEncounter(enemyId);
      return;
    }
    await runNormalEncounter(enemyId);
    if (R.isTerminal(state)) {
      await finishGame();
      return;
    }
    await runEnemyTurn();
  }

  // ---------- Turno enemigo ----------
  async function runEnemyTurn() {
    setBusy(true);
    hideAction();
    clearHighlights(board);
    setHint('');

    while (true) {
      const action = R.takeNextEnemyAction(state);
      if (action.done) break;
      const enemy = action.enemy;
      if (action.adjacent) {
        setCameraMode('focus', enemy.id);
        await pause(520);
        if (!R.startEnemyAttack(state, enemy.id)) continue;
        await runNormalEncounter(enemy.id);
        if (R.isTerminal(state)) {
          await finishGame();
          return;
        }
      } else {
        if (cameraMode !== 'overview') setCameraMode('overview');
        const mv = R.moveEnemyTowardPlayer(state, enemy.id);
        if (mv.moved) {
          await hopPiece(pieces.get(enemy.id), mv.from, mv.to, 290, 0.42);
        }
        await pause(140);
      }
    }

    R.beginPlayerTurn(state);
    setCameraMode('overview');
    updateHud();
    showPlayerTurnUi();
    setBusy(false);
  }

  // ---------- Encuentros ----------
  function resetRollBox() {
    rollEl.hidden = true;
    for (const el of [rollPlayer, rollEnemy, rollModifier, rollExtra, rollCompare, rollNote]) {
      el.hidden = true;
      el.textContent = '';
    }
    rollPlus.hidden = true;
    rollPlus.textContent = '+';
    rollPlayer.classList.remove('is-awaiting', 'is-total');
    rollEnemy.classList.remove('is-awaiting', 'is-total');
    rollPlayerSide.classList.remove('has-extra');
    rollModifier.classList.remove('is-total');
    rollModifier.style.removeProperty('--hg-mod-left');
    rollExtra.style.removeProperty('--hg-extra-right');
    rollPlus.style.removeProperty('--hg-plus-left');
    rollCompare.removeAttribute('data-kind');
    rollNote.dataset.target = '';
    stage.querySelectorAll('.hg-roll-fly, .hg-damage-float').forEach((node) => node.remove());
  }

  function showEncounterUI(enemy, boss) {
    stage.classList.remove('is-dice-rolling');
    encounterTitle.textContent = boss ? i18n.bossEncounter : i18n.encounter;
    const playerArt = state.protagonist === 'heroine' ? ART.heroine : ART.hero;
    playerPortrait.src = playerArt;
    playerPortrait.alt = state.protagonist === 'heroine' ? i18n.heroine : i18n.hero;
    enemyPortrait.src = boss ? ART.boss : ART.enemy;
    enemyPortrait.alt = boss ? i18n.boss : i18n.enemy;
    enemyName.textContent = boss ? i18n.boss : i18n.enemy;
    renderPips(playerPips, state.player.hp, state.player.maxHp);
    renderPips(enemyPips, enemy.hp, enemy.maxHp);
    updateHud();
    resetRollBox();
    portraitPlayer.classList.remove('is-hit');
    portraitEnemy.classList.remove('is-hit');
    encounterAction.hidden = true;
    encounterEl.hidden = false;
  }

  function hideEncounterUI() {
    stage.classList.remove('is-dice-rolling');
    encounterEl.hidden = true;
    encounterAction.hidden = true;
    portraitPlayer.classList.remove('is-hit');
    portraitEnemy.classList.remove('is-hit');
    resetRollBox();
    tray.clear();
  }

  function waitForButton(button) {
    return new Promise((resolve) => {
      const handler = () => {
        button.removeEventListener('click', handler);
        resolve();
      };
      button.addEventListener('click', handler);
    });
  }

  function triggerPortraitHit(target) {
    const el = target === 'player' ? portraitPlayer : portraitEnemy;
    el.classList.remove('is-hit');
    void el.offsetWidth;
    el.classList.add('is-hit');
    setTimeout(() => el.classList.remove('is-hit'), 720);
  }

  let concentrationUiKey = '';

  function hideConcentrationUi() {
    if (concentrationUiKey === 'off') return;
    concentrationUiKey = 'off';
    countdownEl.hidden = true;
    countdownEl.textContent = '';
  }

  function updateConcentrationUi() {
    const status = concentration.getStatus();
    if (!status.active) {
      hideConcentrationUi();
      return;
    }
    const counting = status.phase === 'countdown';
    const key = `${status.phase}:${counting ? status.countdown : status.countdown}`;
    if (key === concentrationUiKey) return;
    concentrationUiKey = key;

    countdownEl.hidden = !counting;
    countdownEl.textContent = counting ? String(status.countdown) : '';
  }

  function ndcToStagePoint(anchor) {
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    return {
      x: (anchor.x * 0.5 + 0.5) * w,
      y: (-anchor.y * 0.5 + 0.5) * h,
    };
  }

  function stageCenterOf(el) {
    const sr = stage.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left - sr.left - (stage.clientLeft || 0) + rect.width / 2,
      y: rect.top - sr.top - (stage.clientTop || 0) + rect.height / 2,
    };
  }

  function pickDiceAnchors(result) {
    const anchors = typeof tray.getAnchors === 'function' ? tray.getAnchors() : [];
    const greens = anchors.filter((a) => a.color === 'green');
    const reds = anchors.filter((a) => a.color === 'red');
    const maxIdx = result.playerDice.indexOf(result.playerBaseValue);
    const green = greens[maxIdx >= 0 ? maxIdx : 0] || null;
    const red = reds[0] || null;
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    return {
      player: green ? ndcToStagePoint(green) : { x: w * 0.28, y: h * 0.36 },
      enemy: red ? ndcToStagePoint(red) : { x: w * 0.72, y: h * 0.36 },
    };
  }

  function flyRollNumber({ text, side, from, to }) {
    return new Promise((resolve) => {
      if (REDUCED || typeof document.createElement('span').animate !== 'function') {
        resolve();
        return;
      }
      const el = document.createElement('span');
      el.className = `hg-roll-fly hg-roll-fly--${side}`;
      el.textContent = text;
      el.setAttribute('aria-hidden', 'true');
      el.style.opacity = '0';
      el.style.transform = `translate(${from.x}px, ${from.y}px) translate(-50%, -50%) scale(0.78)`;
      stage.appendChild(el);

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      // Arco hacia arriba (curva tipo circular) desde el dado hasta el recuadro.
      const sign = from.x <= to.x ? -1 : 1;
      const bulge = Math.min(len * 0.34, 95) * sign;
      const cx = (from.x + to.x) / 2 + nx * bulge;
      const cy = (from.y + to.y) / 2 + ny * bulge;

      const steps = 20;
      const frames = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const inv = 1 - t;
        const x = inv * inv * from.x + 2 * inv * t * cx + t * t * to.x;
        const y = inv * inv * from.y + 2 * inv * t * cy + t * t * to.y;
        const scale = 0.78 + 0.34 * Math.sin(Math.PI * t);
        frames.push({
          transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`,
          opacity: Math.min(1, 0.35 + t * 1.4),
          offset: t,
        });
      }

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        el.remove();
        resolve();
      };
      const anim = el.animate(frames, {
        duration: 560,
        easing: 'linear',
        fill: 'forwards',
      });
      anim.onfinish = finish;
      anim.oncancel = finish;
    });
  }

  function flyDamageLabel({ text, target }) {
    const source = target === 'player' ? portraitPlayer : portraitEnemy;
    const sourceCenter = stageCenterOf(source);
    const playerCenter = stageCenterOf(portraitPlayer);
    const enemyCenter = stageCenterOf(portraitEnemy);
    const end = {
      x: (playerCenter.x + enemyCenter.x) / 2,
      y: (playerCenter.y + enemyCenter.y) / 2,
    };
    const from = { x: sourceCenter.x, y: sourceCenter.y };

    const el = document.createElement('span');
    el.className = `hg-damage-float hg-damage-float--${target}`;
    el.textContent = text;
    el.setAttribute('aria-hidden', 'true');
    el.style.transform = `translate(${from.x}px, ${from.y}px) translate(-50%, -50%)`;
    stage.appendChild(el);

    if (typeof el.animate !== 'function') {
      el.remove();
      return;
    }

    const dx = end.x - from.x;
    const dy = end.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // Arco hacia abajo (dentro de la pantalla) en dirección al centro de ambos retratos.
    const sign = from.x <= end.x ? 1 : -1;
    const bulge = -Math.min(len * 0.42, 72) * sign;
    const cx = (from.x + end.x) / 2 + nx * bulge;
    const cy = (from.y + end.y) / 2 + ny * bulge;

    const steps = 20;
    const frames = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const x = inv * inv * from.x + 2 * inv * t * cx + t * t * end.x;
      const y = inv * inv * from.y + 2 * inv * t * cy + t * t * end.y;
      const scale = 0.85 + 0.4 * Math.sin(Math.PI * t);
      frames.push({
        transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`,
        opacity: t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28),
        offset: t,
      });
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.remove();
    };
    const anim = el.animate(frames, {
      duration: REDUCED ? 120 : 850,
      easing: 'linear',
      fill: 'forwards',
    });
    anim.onfinish = finish;
    anim.oncancel = finish;
  }

  function animateCompareNumbers(result) {
    if (REDUCED || typeof rollPlayer.animate !== 'function') return;
    const playerWins = result.playerValue > result.enemyValue;
    const winner = playerWins ? rollPlayer : rollEnemy;
    const loser = playerWins ? rollEnemy : rollPlayer;
    const timing = { duration: 300, easing: 'ease-out' };
    // El mayor crece y el menor se encoge brevemente; ambos vuelven a su tamaño.
    winner.animate(
      [
        { transform: 'scale(1)', offset: 0 },
        { transform: 'scale(1.24)', offset: 0.45 },
        { transform: 'scale(1)', offset: 1 },
      ],
      timing,
    );
    loser.animate(
      [
        { transform: 'scale(1)', offset: 0 },
        { transform: 'scale(0.8)', offset: 0.45 },
        { transform: 'scale(1)', offset: 1 },
      ],
      timing,
    );
  }

  function layoutRollTokens() {
    const mainWidth = rollPlayer.offsetWidth;
    if (!mainWidth) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const gap = rem * 0.32;
    const mainLeft = rollPlayer.offsetLeft;
    const mainRight = mainLeft + mainWidth;

    if (rollPlayerSide.classList.contains('has-extra')) {
      // Medidas de layout (no de getBoundingClientRect) para ignorar las
      // animaciones de escala de los propios números.
      const plusWidth = rollPlus.offsetWidth;
      const plusCenter = mainLeft - gap - plusWidth / 2;
      const extraRight = plusCenter - plusWidth / 2 - gap;
      rollPlus.style.setProperty('--hg-plus-left', `${plusCenter}px`);
      rollExtra.style.setProperty('--hg-extra-right', `${extraRight}px`);
    }

    // El modificador de Concentración va siempre a la derecha del número verde,
    // en dirección al signo de comparación.
    rollModifier.style.setProperty('--hg-mod-left', `${mainRight + gap}px`);
  }

  async function presentRollResult(result) {
    resetRollBox();
    rollEl.hidden = false;
    // Recuadro blanco vacío en el centro.
    await pause(180);

    // Los indicadores de Concentración (y dado extra) aparecen inmediatamente
    // en el recuadro, antes de que los números salgan de los dados.
    rollPlayer.textContent = String(result.playerBaseValue);
    rollEnemy.textContent = String(result.enemyValue);
    rollPlayer.classList.add('is-awaiting');
    rollEnemy.classList.add('is-awaiting');
    rollPlayer.hidden = false;
    rollEnemy.hidden = false;
    if (result.usedAdvantage && result.playerDice.length > 1) {
      const mainIdx = result.playerDice.indexOf(result.playerBaseValue);
      let extraValue = result.playerDice[0];
      for (let i = 0; i < result.playerDice.length; i++) {
        if (i !== mainIdx) {
          extraValue = result.playerDice[i];
          break;
        }
      }
      rollPlayerSide.classList.add('has-extra');
      rollExtra.textContent = String(extraValue);
      rollExtra.hidden = false;
      rollPlus.hidden = false;
    }
    rollModifier.textContent = `+${result.playerBonus}`;
    rollModifier.hidden = false;
    layoutRollTokens();
    await pause(280);

    // Los números destino se preparan invisibles para medir su posición final.
    const anchors = pickDiceAnchors(result);
    const playerTarget = stageCenterOf(rollPlayer);
    const enemyTarget = stageCenterOf(rollEnemy);

    // Salen de los dados y recorren un arco hasta el recuadro.
    await Promise.all([
      flyRollNumber({
        text: String(result.playerBaseValue),
        side: 'player',
        from: anchors.player,
        to: playerTarget,
      }),
      flyRollNumber({
        text: String(result.enemyValue),
        side: 'enemy',
        from: anchors.enemy,
        to: enemyTarget,
      }),
    ]);
    rollPlayer.classList.remove('is-awaiting');
    rollEnemy.classList.remove('is-awaiting');
    await pause(420);

    // La expresión se reduce al total del jugador en la misma posición,
    // sin signo de igual y sin mover el número ya colocado.
    rollExtra.hidden = true;
    rollPlus.hidden = true;
    rollPlayerSide.classList.remove('has-extra');
    rollPlayer.classList.remove('is-total');
    void rollPlayer.offsetWidth;
    rollPlayer.textContent = String(result.playerValue);
    rollPlayer.classList.add('is-total');
    layoutRollTokens();
    await pause(650);

    // Signo de comparación entre el total del jugador y el dado enemigo.
    // En empate no se muestra signo: solo el aviso de relanzamiento.
    if (!result.tie) {
      if (result.playerValue > result.enemyValue) {
        rollCompare.textContent = '>';
        rollCompare.dataset.kind = 'player';
      } else {
        rollCompare.textContent = '<';
        rollCompare.dataset.kind = 'enemy';
      }
      rollCompare.hidden = false;
      await pause(650);
    } else {
      await pause(260);
      rollNote.textContent = i18n.tie;
      rollNote.dataset.target = '';
      rollNote.hidden = false;
      await pause(900);
      rollEl.hidden = true;
      return;
    }

    triggerPortraitHit(result.target);
    renderPips(playerPips, result.playerHP, result.playerMaxHP);
    renderPips(enemyPips, result.enemyHP, result.enemyMaxHP);
    // El HP del HUD del laberinto se actualiza en el mismo instante que el del retrato.
    updateHud();
    flyDamageLabel({
      text: `${result.crit ? `${i18n.crit} ` : ''}−${result.damage} HP`,
      target: result.target,
    });
    // La animación de comparación ocurre a la vez que sale el daño del retrato.
    animateCompareNumbers(result);
    await pause(900);
    rollEl.hidden = true;
  }

  async function rollOnceAnimated({ skipCountdown = false } = {}) {
    if (!state.encounter) return null;
    const mode = state.encounter.attacker === 'player' ? 'player' : 'enemy';
    const angle = Math.random() * Math.PI * 2;
    activeScene = 'dice';
    // Ningún dado ni resultado de una tirada anterior debe quedar visible.
    tray.clear();
    resetRollBox();
    const outcome = await concentration.start({
      mode,
      angle,
      project: projectTrayPoint,
      skipCountdown,
    });
    if (outcome.cancelled) {
      activeScene = 'board';
      return null;
    }
    const result = R.rollEncounter(state, undefined, { bonus: outcome.bonus });
    if (!result) {
      activeScene = 'board';
      return null;
    }
    hideConcentrationUi();
    resetRollBox();
    // Mientras ruedan los dados no se muestra ninguna UI.
    stage.classList.add('is-dice-rolling');
    const specs = [
      ...result.playerDice.map((value) => ({ color: 'green', value })),
      ...result.enemyDice.map((value) => ({ color: 'red', value })),
    ];
    // El dado verde sale desde el trapecio (mismo ángulo orbital) hacia el centro.
    const rolling = tray.roll(specs, { angle: outcome.angle });
    // Red de seguridad adicional: si la animación no resolviera (pestaña oculta,
    // física atascada...), continuamos igualmente con el resultado ya decidido.
    await Promise.race([rolling, pause(4200)]);
    await pause(120);
    stage.classList.remove('is-dice-rolling');
    await presentRollResult(result);
    if (result.tie) {
      return result;
    }
    activeScene = 'board';
    return result;
  }

  async function playDiceRounds() {
    let first = true;
    let result = await rollOnceAnimated();
    while (result && result.tie && !R.isTerminal(state)) {
      await pause(260);
      first = false;
      result = await rollOnceAnimated({ skipCountdown: !first });
    }
    return result;
  }

  async function runNormalEncounter(enemyId) {
    const enemy = R.getEnemyById(state, enemyId);
    if (!enemy) return null;
    showEncounterUI(enemy, false);
    if (cameraMode !== 'focus' || focusEnemyId !== enemyId) {
      setCameraMode('focus', enemyId);
    }
    await pause(540);

    const result = await playDiceRounds();
    activeScene = 'board';
    hideEncounterUI();

    if (result.target === 'player') {
      flashPiece(pieces.get('player'));
    } else if (result.target === 'enemy' && result.enemyDefeated) {
      await removePiece(pieces.get(enemyId));
    } else if (result.target === 'enemy') {
      flashPiece(pieces.get(enemyId));
    }

    R.closeNormalEncounter(state);
    updateHud();
    await pause(180);
    return result;
  }

  async function runBossEncounter(enemyId) {
    const boss = R.getEnemyById(state, enemyId);
    showEncounterUI(boss, true);
    setCameraMode('boss', enemyId);
    await pause(640);

    while (true) {
      const attacker = state.encounter.attacker;
      encounterTitle.textContent = `${i18n.bossEncounter} · ${
        attacker === 'player' ? i18n.yourTurn : i18n.enemyTurn
      }`;
      if (attacker === 'player') {
        encounterAction.textContent = i18n.attack;
        encounterAction.hidden = false;
        await waitForButton(encounterAction);
        encounterAction.hidden = true;
      } else {
        encounterAction.hidden = true;
        await pause(460);
      }

      const result = await playDiceRounds();
      activeScene = 'board';
      updateHud();

      if (result.target === 'player') {
        flashPiece(pieces.get('player'));
      } else if (result.target === 'enemy' && !result.enemyDefeated) {
        flashPiece(pieces.get(enemyId));
      }

      if (R.isTerminal(state)) break;
      await pause(240);
    }

    hideEncounterUI();
    if (state.phase === 'victory') {
      await removePiece(pieces.get(enemyId), true);
    }
    await finishGame();
  }

  // ---------- Resultado ----------
  function showResult() {
    const win = state.phase === 'victory';
    resultEl.hidden = false;
    resultEl.classList.toggle('is-victory', win);
    resultEl.classList.toggle('is-defeat', !win);
    resultReveal.hidden = false;
    resultStats.hidden = true;

    const art = state.protagonist === 'heroine' ? ART.heroine : ART.hero;
    resultPortrait.src = art;
    resultPortrait.alt = state.protagonist === 'heroine' ? i18n.heroine : i18n.hero;
    resultTitle.textContent = win ? i18n.victoryTitle : i18n.defeatTitle;

    statTurns.textContent = String(state.stats.turns);
    statItems.textContent = String(state.stats.items);
    statMade.textContent = String(state.stats.attacksMade);
    statReceived.textContent = String(state.stats.attacksReceived);
  }

  async function finishGame() {
    setBusy(true);
    hideAction();
    clearHighlights(board);
    setHint('');
    hideToast();
    stage.classList.remove('is-dice-rolling');
    concentration.cancel();
    hideConcentrationUi();
    activeScene = 'board';
    updateHud();
    showResult();
  }

  resultReveal.addEventListener('click', () => {
    if (resultEl.hidden || resultReveal.hidden) return;
    resultReveal.hidden = true;
    resultStats.hidden = false;
    retryBtn.focus({ preventScroll: true });
  });

  // ---------- Nuevo juego (reiniciar / volver a intentar) ----------
  async function startNewGame() {
    busy = true;
    hideToast();
    resultEl.hidden = true;
    hideEncounterUI();
    hideAction();
    setHint('');
    stage.classList.remove('is-dice-rolling');
    concentration.cancel();
    hideConcentrationUi();
    tray.clear();
    activeScene = 'board';
    shake = 0;

    state = R.createState({ size, config });
    rebuildBoard();
    attractMode = false;
    attractEl.hidden = true;
    selectEl.hidden = false;
    if (window.matchMedia(MOBILE_QUERY).matches) setFullscreen(true);
    hud.hidden = true;
    if (board) board.group.rotation.y = 0;

    cameraMode = 'overview';
    focusEnemyId = null;
    snapCamera();
    updateHud();
    setBusy(false);
    const first = choiceButtons[0];
    if (first) first.focus({ preventScroll: true });
  }

  restartBtn.addEventListener('click', () => {
    if (busy || attractMode || state.phase === 'select' || state.phase === 'dropping') return;
    startNewGame();
  });

  retryBtn.addEventListener('click', () => {
    if (resultEl.hidden) return;
    startNewGame();
  });

  // ---------- Bucle principal ----------
  let lastTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (!inView || document.hidden) return;

    updateTweens(dt);

    if (attractMode && board && !REDUCED) {
      board.group.rotation.y += dt * 0.24;
    }

    if (activeScene === 'dice') {
      concentration.update(dt);
      updateConcentrationUi();
      tray.update(dt);
      renderer.render(tray.scene, tray.camera);
      concentration.draw();
      return;
    }

    updatePlayerGlow();
    pulsePlayerGlow(now);
    if (dust) dust.update(dt);

    const k = 1 - Math.exp(-7 * dt);
    camPos.lerp(cameraGoal.pos, k);
    camLook.lerp(cameraGoal.target, k);
    camera.position.copy(camPos);
    if (shake > 0.0006) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.position.z += (Math.random() - 0.5) * shake;
      shake *= Math.exp(-11 * dt);
    }
    camera.lookAt(camLook);
    renderer.render(boardScene, camera);
  }

  // ---------- Arranque ----------
  rebuildBoard();
  advIcon.src = ART.dice;
  snapCamera();
  resize();
  new ResizeObserver(resize).observe(stage);

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
      },
      { threshold: 0.05 },
    );
    io.observe(stage);
  }

  renderer.domElement.addEventListener('click', onCanvasClick);

  // Concentración: un toque/click en la bandeja (o Espacio/Enter/E) fija el bonus.
  const onConcentrationTap = (ev) => {
    if (!concentration.isActive()) return;
    const status = concentration.getStatus();
    if (status.phase !== 'fill') return;
    ev.preventDefault();
    concentration.lock();
  };
  renderer.domElement.addEventListener('pointerdown', onConcentrationTap);
  window.addEventListener('keydown', (ev) => {
    if (!concentration.isActive()) return;
    if (ev.key === ' ' || ev.key === 'Enter' || ev.key === 'e' || ev.key === 'E') {
      if (concentration.lock()) ev.preventDefault();
    }
  });

  // Alternativa de teclado: flechas/WASD mueven un paso; Enter o E ataca al enemigo adyacente.
  stage.tabIndex = 0;
  const KEY_DIRS = {
    ArrowUp: { dx: 0, dz: -1 },
    w: { dx: 0, dz: -1 },
    W: { dx: 0, dz: -1 },
    ArrowDown: { dx: 0, dz: 1 },
    s: { dx: 0, dz: 1 },
    S: { dx: 0, dz: 1 },
    ArrowLeft: { dx: -1, dz: 0 },
    a: { dx: -1, dz: 0 },
    A: { dx: -1, dz: 0 },
    ArrowRight: { dx: 1, dz: 0 },
    d: { dx: 1, dz: 0 },
    D: { dx: 1, dz: 0 },
  };
  stage.addEventListener('keydown', (ev) => {
    if (busy || attractMode || state.phase !== 'playerTurn') return;
    const dir = KEY_DIRS[ev.key];
    if (dir) {
      ev.preventDefault();
      const target = R.getReachableCells(state).find(
        (c) => c.x === state.player.x + dir.dx && c.z === state.player.z + dir.dz,
      );
      if (target) handleCellTap(target.x, target.z);
      return;
    }
    if (ev.key === 'Enter' || ev.key === 'e' || ev.key === 'E') {
      const adjacent = R.getAdjacentEnemies(state);
      if (adjacent.length > 0) {
        ev.preventDefault();
        playerAttackFlow(adjacent[0].id);
      }
    }
  });
  requestAnimationFrame((t) => {
    lastTime = t;
    frame(t);
  });

  // Precarga de retratos después del primer frame para no retrasar el laberinto.
  requestAnimationFrame(() => {
    for (const src of new Set(Object.values(ART))) {
      const img = new Image();
      img.src = src;
    }
  });

  // Debug opcional: ?debug=1&size=6&crit=1
  if (debug) {
    debugEl.hidden = false;
    const makeLink = (label, mutate) => {
      const url = new URL(window.location.href);
      mutate(url);
      url.hash = 'inicio';
      const a = document.createElement('a');
      a.href = url.toString();
      a.textContent = label;
      if (url.toString() === window.location.href) a.classList.add('is-current');
      return a;
    };
    for (let n = R.MIN_MAZE_SIZE; n <= R.MAX_MAZE_SIZE; n++) {
      debugEl.appendChild(
        makeLink(`${n}×${n}`, (url) => {
          url.searchParams.set('size', String(n));
          url.searchParams.set('debug', '1');
        }),
      );
    }
    debugEl.appendChild(
      makeLink(config.critEnabled ? 'crítico: sí' : 'crítico: no', (url) => {
        url.searchParams.set('debug', '1');
        url.searchParams.set('crit', config.critEnabled ? '0' : '1');
        url.searchParams.set('size', String(size));
      }),
    );
    const info = document.createElement('span');
    info.textContent = `HP ${config.playerHP}/${config.enemyHP}/${config.bossHP}`;
    debugEl.appendChild(info);
  }
}
