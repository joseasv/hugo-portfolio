/* Lógica pura del minijuego del hero. Sin Three.js ni DOM.
 * Todo el estado vive en un objeto plano y las funciones lo mutan y devuelven eventos
 * descriptivos para que la capa 3D solo tenga que animarlos. */

import { DIRS, generateLabyrinth } from '../Labyrinth3D.js';

export const DEFAULT_CONFIG = Object.freeze({
  mazeSize: 6,
  playerHP: 4,
  enemyHP: 2,
  bossHP: 5,
  normalEnemies: 2,
  playerMove: 3,
  diceSides: 20,
  advantageDice: 2,
  potionHeal: 1,
  critEnabled: false,
  critNatural: 20,
  critBonus: 1,
});

export const PROTAGONISTS = ['hero', 'heroine'];
export const MIN_MAZE_SIZE = 4;
export const MAX_MAZE_SIZE = 7;

const keyOf = (x, z) => `${x},${z}`;

export function isInside(maze, x, z) {
  return x >= 0 && z >= 0 && x < maze.size && z < maze.size;
}

export function isWalkable(maze, x, z) {
  return isInside(maze, x, z) && maze.grid[z][x].isWalkable;
}

export function neighborsOf(maze, x, z) {
  const cell = maze.grid[z][x];
  const out = [];
  for (let d = 0; d < 4; d++) {
    if (!(cell.openMask & DIRS[d].bit)) continue;
    const nx = x + DIRS[d].dx;
    const nz = z + DIRS[d].dz;
    if (!isWalkable(maze, nx, nz)) continue;
    out.push({ x: nx, z: nz, dir: d });
  }
  return out;
}

export function areAdjacent(maze, a, b) {
  const dx = Math.abs(a.x - b.x);
  const dz = Math.abs(a.z - b.z);
  if (dx + dz !== 1) return false;
  const from = a.x <= b.x && a.z <= b.z ? a : b;
  const other = from === a ? b : a;
  return neighborsOf(maze, from.x, from.z).some((n) => n.x === other.x && n.z === other.z);
}

export function bfsDistances(maze, startX, startZ) {
  const dist = new Map();
  if (!isWalkable(maze, startX, startZ)) return dist;
  const startKey = keyOf(startX, startZ);
  dist.set(startKey, 0);
  const queue = [{ x: startX, z: startZ }];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d = dist.get(keyOf(cur.x, cur.z));
    for (const n of neighborsOf(maze, cur.x, cur.z)) {
      const k = keyOf(n.x, n.z);
      if (dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push(n);
    }
  }
  return dist;
}

/* Ruta más corta entre dos celdas. `blocked` es un Set de claves ocupadas por otras piezas.
 * La celda destino (goal) nunca se considera bloqueada. Devuelve [from, ..., to] o null. */
export function shortestPath(maze, from, to, blocked = null) {
  const fromKey = keyOf(from.x, from.z);
  const toKey = keyOf(to.x, to.z);
  if (fromKey === toKey) return [{ x: from.x, z: from.z }];
  if (!isWalkable(maze, from.x, from.z) || !isWalkable(maze, to.x, to.z)) return null;
  const prev = new Map([[fromKey, null]]);
  const queue = [{ x: from.x, z: from.z }];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const n of neighborsOf(maze, cur.x, cur.z)) {
      const k = keyOf(n.x, n.z);
      if (prev.has(k)) continue;
      if (blocked && blocked.has(k) && k !== toKey) continue;
      prev.set(k, cur);
      if (k === toKey) {
        const path = [];
        let node = { x: n.x, z: n.z };
        while (node) {
          path.push(node);
          node = prev.get(keyOf(node.x, node.z));
        }
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

function walkableCells(maze) {
  const cells = [];
  for (let z = 0; z < maze.size; z++) {
    for (let x = 0; x < maze.size; x++) {
      if (maze.grid[z][x].isWalkable) cells.push(maze.grid[z][x]);
    }
  }
  return cells;
}

function shuffleInPlace(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/* Coloca al jugador en la entrada sur (maze.start), al jefe en la celda más lejana
 * desde esa entrada, enemigos normales sobre el camino y los dos cofres fuera del
 * camino directo, siempre alcanzables sin atravesar la celda del jefe. */
export function placeEntities(maze, config = DEFAULT_CONFIG, rng = Math.random) {
  const cells = walkableCells(maze);
  const player = { x: maze.start.x, z: maze.start.z };
  const distPlayer = bfsDistances(maze, player.x, player.z);

  // Jefe: celda transitable más lejana desde la entrada del jugador.
  let maxDist = -1;
  let farthest = [];
  for (const c of cells) {
    if (c.hasTree) continue;
    if (c.x === player.x && c.z === player.z) continue;
    const d = distPlayer.get(keyOf(c.x, c.z)) ?? -1;
    if (d > maxDist) {
      maxDist = d;
      farthest = [c];
    } else if (d === maxDist) {
      farthest.push(c);
    }
  }
  // Si hay varias celdas a la misma distancia máxima, preferimos un callejón sin salida.
  const farthestDeadEnds = farthest.filter((c) => c.degree === 1);
  const bossPool = farthestDeadEnds.length > 0 ? farthestDeadEnds : farthest;
  const bossCell = shuffleInPlace(bossPool, rng)[0] ?? { x: player.x, z: player.z };
  const boss = { x: bossCell.x, z: bossCell.z };
  const total = maxDist;

  const distBoss = bfsDistances(maze, boss.x, boss.z);
  const path = shortestPath(maze, player, boss) ?? [player, boss];
  const pathLen = path.length - 1;

  const used = new Set([keyOf(player.x, player.z), keyOf(boss.x, boss.z)]);
  const solidUsed = new Set([keyOf(player.x, player.z), keyOf(boss.x, boss.z)]);
  // Los árboles son decoración fija: se evitan salvo como último recurso para
  // colocar a algún enemigo (el render oculta el árbol en celdas ocupadas).
  for (const c of cells) {
    if (c.hasTree) used.add(keyOf(c.x, c.z));
  }
  const enemies = [];
  const fractions = config.normalEnemies >= 2 ? [0.45, 0.7] : [0.55];

  for (let i = 0; i < config.normalEnemies; i++) {
    const frac = fractions[Math.min(i, fractions.length - 1)];
    let idx = pathLen >= 2 ? Math.round(frac * pathLen) : pathLen;
    idx = Math.max(1, Math.min(path.length - 1, idx));

    let chosen = null;
    for (let offset = 0; offset < path.length && !chosen; offset++) {
      for (const sign of [-1, 1]) {
        const candIdx = idx + sign * offset;
        if (candIdx < 2 || candIdx >= path.length) continue;
        const cand = path[candIdx];
        if (cand && !used.has(keyOf(cand.x, cand.z))) {
          chosen = cand;
          break;
        }
      }
    }

    if (!chosen) {
      // Si los puntos exactos del camino están ocupados, cualquier celda que
      // pertenezca a un camino mínimo jugador→jefe sirve como alternativa.
      const onAnyShortest = (c) => {
        const k = keyOf(c.x, c.z);
        return (distPlayer.get(k) ?? Infinity) + (distBoss.get(k) ?? Infinity) === total;
      };
      const fallbackAll = cells
        .filter((c) => !solidUsed.has(keyOf(c.x, c.z)))
        .filter((c) => (distPlayer.get(keyOf(c.x, c.z)) ?? 0) >= 2)
        .filter(onAnyShortest);
      const fallbackNoTree = fallbackAll.filter((c) => !c.hasTree);
      const fallback =
        fallbackNoTree.length > 0 || fallbackAll.length === 0 ? fallbackNoTree : fallbackAll;
      fallback.sort((a, b) => {
        const da = Math.abs((distPlayer.get(keyOf(a.x, a.z)) ?? 0) - frac * total);
        const db = Math.abs((distPlayer.get(keyOf(b.x, b.z)) ?? 0) - frac * total);
        return da - db;
      });
      chosen = fallback[0];
    }
    if (!chosen) break;
    used.add(keyOf(chosen.x, chosen.z));
    solidUsed.add(keyOf(chosen.x, chosen.z));
    enemies.push({ x: chosen.x, z: chosen.z });
  }

  // Celdas alcanzables desde el jugador sin pasar por la celda del jefe (para que el jefe
  // nunca deje un cofre inaccesible).
  const bossKey = keyOf(boss.x, boss.z);
  const reachable = new Set([keyOf(player.x, player.z)]);
  const queue = [{ x: player.x, z: player.z }];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const n of neighborsOf(maze, cur.x, cur.z)) {
      const k = keyOf(n.x, n.z);
      if (k === bossKey || reachable.has(k)) continue;
      reachable.add(k);
      queue.push(n);
    }
  }

  // Cofres: callejones sin salida y, si faltan, celdas con mayor desvío respecto al camino.
  const chestCandidates = cells
    .filter((c) => !used.has(keyOf(c.x, c.z)) && !solidUsed.has(keyOf(c.x, c.z)))
    .filter((c) => reachable.has(keyOf(c.x, c.z)))
    .map((c) => {
      const k = keyOf(c.x, c.z);
      const detour = (distBoss.get(k) ?? 0) + (distPlayer.get(k) ?? 0) - total;
      const deadEnd = c.degree === 1 ? 1 : 0;
      return { cell: c, score: deadEnd * 1000 + detour * 10 + rng() };
    })
    .sort((a, b) => b.score - a.score);

  const picked = chestCandidates.slice(0, 2).map((c) => c.cell);
  const chestKinds = shuffleInPlace(['die', 'potion'], rng);
  const chests = picked.map((c, i) => ({
    x: c.x,
    z: c.z,
    kind: chestKinds[i % chestKinds.length],
  }));

  return { player, boss, enemies, chests };
}

export function rollDie(sides = 20, rng = Math.random) {
  const value = Math.floor(rng() * sides) + 1;
  return Math.max(1, Math.min(sides, value));
}

export function createState({
  size = DEFAULT_CONFIG.mazeSize,
  config = {},
  rng = Math.random,
} = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config, mazeSize: size };
  const maze = generateLabyrinth([], size);
  const placement = placeEntities(maze, cfg, rng);

  const enemies = placement.enemies.map((e, i) => ({
    id: `enemy-${i}`,
    kind: 'normal',
    x: e.x,
    z: e.z,
    hp: cfg.enemyHP,
    maxHp: cfg.enemyHP,
    alive: true,
  }));
  enemies.push({
    id: 'boss',
    kind: 'boss',
    x: placement.boss.x,
    z: placement.boss.z,
    hp: cfg.bossHP,
    maxHp: cfg.bossHP,
    alive: true,
  });

  const chests = placement.chests.map((c, i) => ({
    id: `chest-${i}`,
    kind: c.kind,
    x: c.x,
    z: c.z,
    opened: false,
  }));

  return {
    config: cfg,
    rng,
    size,
    maze,
    phase: 'select',
    protagonist: null,
    player: {
      x: placement.player.x,
      z: placement.player.z,
      hp: cfg.playerHP,
      maxHp: cfg.playerHP,
      advantage: false,
    },
    enemies,
    chests,
    turn: 0,
    stats: { turns: 0, items: 0, attacksMade: 0, attacksReceived: 0 },
    encounter: null,
    enemyActed: [],
  };
}

export function chooseProtagonist(state, choice) {
  if (state.phase !== 'select' || !PROTAGONISTS.includes(choice)) return false;
  state.protagonist = choice;
  state.phase = 'dropping';
  return true;
}

export function finishDrop(state) {
  if (state.phase !== 'dropping') return false;
  state.phase = 'playerTurn';
  state.turn = 1;
  state.stats.turns = 1;
  state.enemyActed = [];
  return true;
}

export function getEnemyById(state, enemyId) {
  return state.enemies.find((e) => e.id === enemyId) ?? null;
}

export function getChestAt(state, x, z) {
  return state.chests.find((c) => c.x === x && c.z === z) ?? null;
}

export function getAliveEnemies(state) {
  return state.enemies.filter((e) => e.alive);
}

export function getAdjacentEnemies(state) {
  const p = state.player;
  return state.enemies.filter((e) => e.alive && areAdjacent(state.maze, p, e));
}

/* Celdas alcanzables este turno: BFS limitado por playerMove sin atravesar enemigos vivos. */
export function getReachableCells(state) {
  if (state.phase !== 'playerTurn') return [];
  const { maze, player, config } = state;
  const blocked = new Set(getAliveEnemies(state).map((e) => keyOf(e.x, e.z)));
  const startKey = keyOf(player.x, player.z);
  const dist = new Map([[startKey, 0]]);
  const queue = [{ x: player.x, z: player.z }];
  const result = [];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d = dist.get(keyOf(cur.x, cur.z));
    if (d >= config.playerMove) continue;
    for (const n of neighborsOf(maze, cur.x, cur.z)) {
      const k = keyOf(n.x, n.z);
      if (dist.has(k) || blocked.has(k)) continue;
      dist.set(k, d + 1);
      queue.push(n);
      result.push({ x: n.x, z: n.z, dist: d + 1 });
    }
  }
  return result;
}

export function movePlayer(state, x, z) {
  if (state.phase !== 'playerTurn') return { ok: false };
  const target = getReachableCells(state).find((c) => c.x === x && c.z === z);
  if (!target) return { ok: false };
  const { player, config } = state;
  player.x = x;
  player.z = z;

  let chest = null;
  const worldChest = getChestAt(state, x, z);
  if (worldChest && !worldChest.opened) {
    worldChest.opened = true;
    chest = { ...worldChest };
    state.stats.items += 1;
    if (worldChest.kind === 'die') {
      player.advantage = true;
    } else if (worldChest.kind === 'potion') {
      player.hp = Math.min(player.maxHp, player.hp + config.potionHeal);
    }
  }

  return {
    ok: true,
    chest,
    adjacentEnemies: getAdjacentEnemies(state).map((e) => e.id),
  };
}

export function attackEnemy(state, enemyId) {
  if (state.phase !== 'playerTurn') return false;
  const enemy = getEnemyById(state, enemyId);
  if (!enemy || !enemy.alive) return false;
  if (!areAdjacent(state.maze, state.player, enemy)) return false;
  const boss = enemy.kind === 'boss';
  state.encounter = { enemyId, attacker: 'player', boss, round: 0 };
  state.phase = boss ? 'boss' : 'encounter';
  return true;
}

export function endPlayerTurn(state) {
  if (state.phase !== 'playerTurn') return false;
  state.phase = 'enemyTurn';
  state.enemyActed = [];
  return true;
}

/* Devuelve la siguiente acción enemiga del turno: primero los adyacentes (atacan) y
 * después los que deben moverse. Marca al enemigo como actuado. */
export function takeNextEnemyAction(state) {
  if (state.phase !== 'enemyTurn') return { done: true };
  const normals = state.enemies.filter(
    (e) => e.kind === 'normal' && e.alive && !state.enemyActed.includes(e.id),
  );

  for (const enemy of normals) {
    if (areAdjacent(state.maze, state.player, enemy)) {
      state.enemyActed.push(enemy.id);
      return { done: false, enemy, adjacent: true };
    }
  }
  const mover = normals.find((e) => !state.enemyActed.includes(e.id));
  if (mover) {
    state.enemyActed.push(mover.id);
    return { done: false, enemy: mover, adjacent: false };
  }
  return { done: true };
}

export function moveEnemyTowardPlayer(state, enemyId) {
  if (state.phase !== 'enemyTurn') return { moved: false };
  const enemy = getEnemyById(state, enemyId);
  if (!enemy || !enemy.alive || enemy.kind !== 'normal') return { moved: false };
  if (areAdjacent(state.maze, state.player, enemy)) return { moved: false };

  const blocked = new Set();
  for (const other of getAliveEnemies(state)) {
    if (other.id === enemy.id) continue;
    blocked.add(keyOf(other.x, other.z));
  }
  const path = shortestPath(state.maze, enemy, state.player, blocked);
  if (!path || path.length < 2) return { moved: false };
  // Si el único paso posible es la celda del jugador (adyacente), no se mueve encima.
  const next = path[1];
  if (next.x === state.player.x && next.z === state.player.z) return { moved: false };
  const from = { x: enemy.x, z: enemy.z };
  enemy.x = next.x;
  enemy.z = next.z;
  return { moved: true, from, to: { x: next.x, z: next.z } };
}

export function startEnemyAttack(state, enemyId) {
  if (state.phase !== 'enemyTurn') return false;
  const enemy = getEnemyById(state, enemyId);
  if (!enemy || !enemy.alive || enemy.kind === 'boss') return false;
  if (!areAdjacent(state.maze, state.player, enemy)) return false;
  state.encounter = { enemyId, attacker: 'enemy', boss: false, round: 0 };
  state.phase = 'encounter';
  return true;
}

/* Resuelve una tirada del encuentro actual. No anima nada: devuelve el descriptor. */
/* Bonificación de concentración según el grado de llenado del trapecio (0..1):
 * base→mitad +0, mitad→3/4 +1, 3/4→punta +2. */
export const CONCENTRATION_THRESHOLDS = Object.freeze({ mid: 0.5, high: 0.75 });

export function concentrationBonus(fill) {
  const p = Math.min(1, Math.max(0, Number(fill) || 0));
  if (p >= CONCENTRATION_THRESHOLDS.high) return 2;
  if (p >= CONCENTRATION_THRESHOLDS.mid) return 1;
  return 0;
}

export function rollEncounter(state, rng = state.rng, { bonus = 0 } = {}) {
  const enc = state.encounter;
  if (!enc) return null;
  const enemy = getEnemyById(state, enc.enemyId);
  if (!enemy || !enemy.alive) return null;
  const { config, player } = state;

  const advantage = player.advantage;
  const playerDice = [];
  const playerCount = advantage ? config.advantageDice : 1;
  for (let i = 0; i < playerCount; i++) playerDice.push(rollDie(config.diceSides, rng));
  if (advantage) player.advantage = false;

  const enemyDice = [rollDie(config.diceSides, rng)];
  const playerBaseValue = Math.max(...playerDice);
  const playerBonus = Math.max(0, Math.min(config.diceSides, Math.floor(Number(bonus) || 0)));
  const playerValue = Math.min(config.diceSides, playerBaseValue + playerBonus);
  const enemyValue = Math.max(...enemyDice);

  if (enc.attacker === 'player') state.stats.attacksMade += 1;
  else state.stats.attacksReceived += 1;

  const critActive = (value) => config.critEnabled && value >= config.critNatural;
  const result = {
    attacker: enc.attacker,
    boss: enc.boss,
    enemyId: enemy.id,
    playerDice,
    playerBaseValue,
    playerBonus,
    playerValue,
    enemyDice,
    enemyValue,
    usedAdvantage: advantage,
    tie: false,
    winner: null,
    target: null,
    damage: 0,
    playerHP: player.hp,
    enemyHP: enemy.hp,
    enemyMaxHP: enemy.maxHp,
    playerMaxHP: player.maxHp,
    crit: false,
    enemyDefeated: false,
    outcome: 'ongoing',
    nextAttacker: enc.attacker,
  };

  enc.round += 1;
  if (playerValue === enemyValue) {
    result.tie = true;
    return result;
  }

  if (playerValue > enemyValue) {
    result.winner = 'player';
    result.target = 'enemy';
    result.crit = critActive(playerValue);
    result.damage = 1 + (result.crit ? config.critBonus : 0);
    enemy.hp = Math.max(0, enemy.hp - result.damage);
    result.enemyHP = enemy.hp;
    if (enemy.hp <= 0) {
      enemy.alive = false;
      result.enemyDefeated = true;
    }
  } else {
    result.winner = 'enemy';
    result.target = 'player';
    result.crit = critActive(enemyValue);
    result.damage = 1 + (result.crit ? config.critBonus : 0);
    player.hp = Math.max(0, player.hp - result.damage);
    result.playerHP = player.hp;
  }

  if (player.hp <= 0) result.outcome = 'defeat';
  else if (enemy.hp <= 0 && enemy.kind === 'boss') result.outcome = 'victory';

  if (result.outcome === 'victory' || result.outcome === 'defeat') {
    state.phase = result.outcome;
  } else if (enc.boss) {
    enc.attacker = enc.attacker === 'player' ? 'enemy' : 'player';
  }
  result.nextAttacker = enc.attacker;

  return result;
}

/* Cierra un encuentro normal (no jefe) tras mostrar su tirada. */
export function closeNormalEncounter(state) {
  const enc = state.encounter;
  if (!enc || enc.boss) return state.phase;
  const attacker = enc.attacker;
  state.encounter = null;
  if (state.phase === 'victory' || state.phase === 'defeat') return state.phase;
  state.phase = 'enemyTurn';
  if (attacker === 'player') state.enemyActed = [];
  return state.phase;
}

export function beginPlayerTurn(state) {
  if (state.phase === 'victory' || state.phase === 'defeat') return false;
  state.phase = 'playerTurn';
  state.encounter = null;
  state.enemyActed = [];
  state.turn = state.stats.turns + 1;
  state.stats.turns += 1;
  return true;
}

export function isTerminal(state) {
  return state.phase === 'victory' || state.phase === 'defeat';
}
