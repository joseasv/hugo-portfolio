import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  bfsDistances,
  areAdjacent,
  isWalkable,
  neighborsOf,
  createState,
  chooseProtagonist,
  finishDrop,
  getReachableCells,
  movePlayer,
  attackEnemy,
  endPlayerTurn,
  takeNextEnemyAction,
  moveEnemyTowardPlayer,
  startEnemyAttack,
  rollEncounter,
  concentrationBonus,
  closeNormalEncounter,
  beginPlayerTurn,
  getEnemyById,
  getAdjacentEnemies,
  placeEntities,
  shortestPath,
  isTerminal,
} from '../assets/js/game/rules.js';

const K = (x, z) => `${x},${z}`;

function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Laberinto abierto de 5x5 para probar reglas sin depender del generador.
function openMaze(size = 5) {
  const grid = [];
  for (let z = 0; z < size; z++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      let mask = 0;
      if (z > 0) mask |= 1;
      if (x < size - 1) mask |= 2;
      if (z < size - 1) mask |= 4;
      if (x > 0) mask |= 8;
      row.push({ x, z, isWalkable: true, openMask: mask, degree: 4 });
    }
    grid.push(row);
  }
  return { size, grid, start: { x: 2, z: 4 }, walkableCells: grid.flat() };
}

function fakeState({ size = 5, ...config } = {}) {
  const maze = openMaze(size);
  return {
    config: { ...DEFAULT_CONFIG, ...config },
    rng: seededRng(123),
    size,
    maze,
    phase: 'playerTurn',
    protagonist: 'hero',
    player: { x: 0, z: 0, hp: 4, maxHp: 4, advantage: false },
    enemies: [
      { id: 'enemy-0', kind: 'normal', x: 2, z: 0, hp: 2, maxHp: 2, alive: true },
      { id: 'boss', kind: 'boss', x: 4, z: 4, hp: 5, maxHp: 5, alive: true },
    ],
    chests: [],
    turn: 1,
    stats: { turns: 1, items: 0, attacksMade: 0, attacksReceived: 0 },
    encounter: null,
    enemyActed: [],
  };
}

test('colocación: invariantes para tamaños 4..7 en muchos laberintos', () => {
  for (let size = 4; size <= 7; size++) {
    let offPathChests = 0;
    let totalChests = 0;
    for (let i = 0; i < 120; i++) {
      const rng = seededRng(size * 1000 + i);
      const state = createState({ size, rng });
      const { maze, player, enemies, chests } = state;
      const boss = enemies.find((e) => e.kind === 'boss');
      const normals = enemies.filter((e) => e.kind === 'normal');

      assert.equal(player.x, maze.start.x, 'jugador en la entrada sur');
      assert.equal(player.z, maze.start.z);
      assert.equal(normals.length, 2, 'dos enemigos normales');

      const distBoss = bfsDistances(maze, boss.x, boss.z);
      const distPlayer = bfsDistances(maze, player.x, player.z);
      const allCells = maze.walkableCells;
      const maxDist = Math.max(
        ...allCells
          .filter((c) => !c.hasTree && !(c.x === player.x && c.z === player.z))
          .map((c) => distPlayer.get(K(c.x, c.z))),
      );
      assert.equal(distPlayer.get(K(boss.x, boss.z)), maxDist, 'jefe en la celda más lejana');
      const treeKeys = new Set(allCells.filter((c) => c.hasTree).map((c) => K(c.x, c.z)));
      assert.ok(!treeKeys.has(K(boss.x, boss.z)), 'jefe fuera de una celda con árbol');
      assert.ok(!treeKeys.has(K(player.x, player.z)), 'jugador fuera de una celda con árbol');
      assert.ok(isWalkable(maze, player.x, player.z));

      const total = distPlayer.get(K(boss.x, boss.z));
      assert.ok(total >= 4, 'camino jugador→jefe con espacio suficiente');

      const occupied = new Set([K(player.x, player.z), K(boss.x, boss.z)]);
      for (const e of normals) {
        assert.ok(isWalkable(maze, e.x, e.z));
        assert.ok(!occupied.has(K(e.x, e.z)), 'piezas en celdas distintas');
        occupied.add(K(e.x, e.z));
        const onPath = distPlayer.get(K(e.x, e.z)) + distBoss.get(K(e.x, e.z)) === total;
        assert.ok(onPath, 'enemigo normal sobre un camino más corto');
        assert.ok(distPlayer.get(K(e.x, e.z)) >= 2, 'enemigo con margen para moverse');
        assert.ok(distBoss.get(K(e.x, e.z)) >= 1, 'enemigo fuera de la celda del jefe');
      }
      assert.notEqual(K(normals[0].x, normals[0].z), K(normals[1].x, normals[1].z));

      assert.equal(chests.length, 2, 'dos cofres');
      assert.deepEqual(
        chests.map((c) => c.kind).sort(),
        ['die', 'potion'],
        'un cofre de dado y otro de poción',
      );
      for (const c of chests) {
        assert.ok(isWalkable(maze, c.x, c.z));
        assert.ok(!occupied.has(K(c.x, c.z)), 'cofres en celdas libres');
        assert.ok(!treeKeys.has(K(c.x, c.z)), 'cofre fuera de una celda con árbol');
        occupied.add(K(c.x, c.z));
        const detour = distPlayer.get(K(c.x, c.z)) + distBoss.get(K(c.x, c.z)) - total;
        assert.ok(detour >= 0);
        assert.ok(
          shortestPath(maze, player, c, new Set([K(boss.x, boss.z)])),
          'el cofre es alcanzable sin atravesar la celda del jefe',
        );
        totalChests += 1;
        if (detour > 0) offPathChests += 1;
      }
    }
    if (size >= 5) {
      assert.ok(
        offPathChests / totalChests > 0.9,
        `la mayoría de cofres quedan fuera del camino (size ${size}: ${offPathChests}/${totalChests})`,
      );
    }
  }
});

test('ruta más corta y vecinos respetan las paredes del laberinto', () => {
  const state = createState({ size: 6, rng: seededRng(7) });
  const { maze, player } = state;
  const boss = state.enemies.find((e) => e.kind === 'boss');
  const path = shortestPath(maze, player, boss);
  assert.ok(path && path.length >= 2);
  for (let i = 1; i < path.length; i++) {
    assert.ok(areAdjacent(maze, path[i - 1], path[i]), 'pasos contiguos por paredes abiertas');
  }
  for (const c of maze.walkableCells) {
    for (const n of neighborsOf(maze, c.x, c.z)) {
      assert.ok(areAdjacent(maze, c, n));
    }
  }
});

test('movimiento del jugador: rango limitado y sin atravesar enemigos', () => {
  const state = fakeState({ playerMove: 3 });
  state.enemies[0].x = 2;
  state.enemies[0].z = 0;
  const reachable = getReachableCells(state);
  assert.ok(reachable.length > 0);
  for (const c of reachable) {
    assert.ok(c.dist <= 3);
    assert.ok(!(c.x === 2 && c.z === 0), 'la celda del enemigo no es alcanzable');
  }
  assert.equal(movePlayer(state, 4, 4).ok, false, 'fuera de rango');
  assert.equal(movePlayer(state, 2, 0).ok, false, 'celda ocupada');
  const res = movePlayer(state, 1, 0);
  assert.equal(res.ok, true);
  assert.deepEqual({ x: state.player.x, z: state.player.z }, { x: 1, z: 0 });
  assert.deepEqual(res.adjacentEnemies, ['enemy-0']);
});

test('cofres: dado de ventaja de un uso y poción que cura sin pasar del máximo', () => {
  const state = fakeState();
  state.player.x = 1;
  state.player.z = 1;
  state.player.hp = 2;
  state.chests = [
    { id: 'c0', kind: 'die', x: 2, z: 1, opened: false },
    { id: 'c1', kind: 'potion', x: 1, z: 2, opened: false },
  ];
  const diePick = movePlayer(state, 2, 1);
  assert.equal(diePick.chest.kind, 'die');
  assert.equal(state.player.advantage, true);
  assert.equal(state.stats.items, 1);

  const potionPick = movePlayer(state, 1, 2);
  assert.equal(potionPick.chest.kind, 'potion');
  assert.equal(state.player.hp, 3);
  assert.equal(state.stats.items, 2);
  assert.equal(movePlayer(state, 2, 2).ok, true);
  // El cofre ya abierto no vuelve a aplicarse.
  state.player.hp = 4;
  state.phase = 'playerTurn';
  state.player.x = 1;
  state.player.z = 1;
  const again = movePlayer(state, 1, 2);
  assert.equal(again.chest, null);
  assert.equal(state.player.hp, 4);
});

test('encuentro normal: tirada, daño, ventaja de un uso, empate y estadísticas', () => {
  const state = fakeState();
  state.player.x = 1;
  state.player.z = 0;
  state.player.advantage = true;

  assert.equal(attackEnemy(state, 'enemy-0'), true);
  assert.equal(state.phase, 'encounter');
  assert.equal(state.encounter.attacker, 'player');

  // jugador: [20, 5] → 20 (ventaja), enemigo: 12 → gana jugador
  const seq = [0.99, 0.2, 0.55];
  let i = 0;
  const rng = () => seq[i++];
  const res = rollEncounter(state, rng);
  assert.equal(res.tie, false);
  assert.deepEqual(res.playerDice, [20, 5]);
  assert.equal(res.playerValue, 20);
  assert.equal(res.enemyValue, 12);
  assert.equal(res.target, 'enemy');
  assert.equal(res.damage, 1, 'sin crítico por defecto');
  assert.equal(getEnemyById(state, 'enemy-0').hp, 1);
  assert.equal(state.player.advantage, false, 'la ventaja se consume');
  assert.equal(state.stats.attacksMade, 1);
  assert.equal(res.outcome, 'ongoing');

  assert.equal(closeNormalEncounter(state), 'enemyTurn');

  // Enemigo ataca de vuelta (adyacente): secuencia 10 vs 15 → gana enemigo
  assert.equal(startEnemyAttack(state, 'enemy-0'), true);
  assert.equal(state.encounter.attacker, 'enemy');
  const seq2 = [0.45, 0.7];
  let j = 0;
  const res2 = rollEncounter(state, () => seq2[j++]);
  assert.equal(res2.playerValue, 10);
  assert.equal(res2.enemyValue, 15);
  assert.equal(res2.target, 'player');
  assert.equal(state.player.hp, 3);
  assert.equal(state.stats.attacksReceived, 1);
  closeNormalEncounter(state);

  // Empate: no hay daño ni cambio de atacante
  state.phase = 'playerTurn';
  state.encounter = null;
  attackEnemy(state, 'enemy-0');
  const seq3 = [0.3, 0.3];
  let k = 0;
  const tie = rollEncounter(state, () => seq3[k++]);
  assert.equal(tie.tie, true);
  assert.equal(tie.damage, 0);
  assert.equal(state.encounter.attacker, 'player');
});

test('crítico es configurable', () => {
  const state = fakeState({ critEnabled: true });
  state.player.x = 1;
  state.player.z = 0;
  attackEnemy(state, 'enemy-0');
  // jugador 20, enemigo 3 → 2 de daño con crítico
  const seq = [0.99, 0.1];
  let i = 0;
  const res = rollEncounter(state, () => seq[i++]);
  assert.equal(res.crit, true);
  assert.equal(res.damage, 2);
  assert.equal(getEnemyById(state, 'enemy-0').hp, 0);
  assert.equal(res.enemyDefeated, true);
});

test('turno enemigo: adyacentes atacan primero y el resto avanza un paso', () => {
  const state = fakeState();
  state.player.x = 0;
  state.player.z = 0;
  state.enemies[0].x = 3;
  state.enemies[0].z = 0;
  state.enemies.push({ id: 'enemy-1', kind: 'normal', x: 0, z: 1, hp: 2, maxHp: 2, alive: true });

  endPlayerTurn(state);
  assert.equal(state.phase, 'enemyTurn');

  const first = takeNextEnemyAction(state);
  assert.equal(first.done, false);
  assert.equal(first.enemy.id, 'enemy-1', 'primero el adyacente');
  assert.equal(first.adjacent, true);
  assert.equal(startEnemyAttack(state, 'enemy-1'), true);
  state.encounter = null;
  state.phase = 'enemyTurn';

  const second = takeNextEnemyAction(state);
  assert.equal(second.enemy.id, 'enemy-0');
  assert.equal(second.adjacent, false);
  const move = moveEnemyTowardPlayer(state, 'enemy-0');
  assert.equal(move.moved, true);
  assert.deepEqual({ x: state.enemies[0].x, z: state.enemies[0].z }, { x: 2, z: 0 });

  assert.equal(takeNextEnemyAction(state).done, true);
  assert.equal(beginPlayerTurn(state), true);
  assert.equal(state.stats.turns, 2);
  assert.equal(state.phase, 'playerTurn');
});

test('el jefe no se mueve ni entra en el turno enemigo', () => {
  const state = fakeState();
  state.player.x = 1;
  state.player.z = 4;
  state.enemies = [{ id: 'boss', kind: 'boss', x: 4, z: 4, hp: 5, maxHp: 5, alive: true }];
  endPlayerTurn(state);
  assert.equal(takeNextEnemyAction(state).done, true);
});

test('duelo de jefe: alternancia de atacantes y final por victoria o derrota', () => {
  const state = fakeState({ critEnabled: false });
  state.player.x = 3;
  state.player.z = 4;
  const boss = getEnemyById(state, 'boss');
  boss.x = 4;
  boss.z = 4;
  boss.hp = 2;
  assert.equal(attackEnemy(state, 'boss'), true);
  assert.equal(state.phase, 'boss');
  assert.equal(state.encounter.boss, true);

  let rng = seededRng(55);
  let res = rollEncounter(state, rng);
  // forzamos escenario controlado con tiradas explícitas
  state.phase = 'boss';
  boss.alive = true;
  boss.hp = 2;
  state.player.hp = 4;
  state.encounter.attacker = 'player';

  const seq = [
    0.99,
    0.1, // jugador 20 vs enemigo 3 → jefe a 1
    0.1,
    0.99, // jefe ataca: jugador 3 vs enemigo 20 → jugador a 3
    0.95,
    0.1, // jugador 20 vs 3 → jefe muere → victoria
  ];
  let i = 0;
  const scripted = () => seq[i++];
  res = rollEncounter(state, scripted);
  assert.equal(res.outcome, 'ongoing');
  assert.equal(state.encounter.attacker, 'enemy');
  res = rollEncounter(state, scripted);
  assert.equal(res.outcome, 'ongoing');
  assert.equal(state.player.hp, 3);
  assert.equal(state.encounter.attacker, 'player');
  res = rollEncounter(state, scripted);
  assert.equal(res.outcome, 'victory');
  assert.equal(state.phase, 'victory');
  assert.equal(boss.alive, false);

  // Derrota
  const lose = fakeState();
  lose.player.x = 3;
  lose.player.z = 4;
  const boss2 = getEnemyById(lose, 'boss');
  boss2.x = 4;
  boss2.z = 4;
  lose.player.hp = 1;
  attackEnemy(lose, 'boss');
  const seq2 = [0.1, 0.99]; // 3 vs 20
  let j = 0;
  const res2 = rollEncounter(lose, () => seq2[j++]);
  assert.equal(res2.outcome, 'defeat');
  assert.equal(lose.phase, 'defeat');
  assert.equal(lose.player.hp, 0);
});

test('derrota contra un enemigo normal es terminal y no pasa a turno enemigo', () => {
  const state = fakeState();
  state.player.x = 1;
  state.player.z = 0;
  state.player.hp = 1;
  assert.equal(attackEnemy(state, 'enemy-0'), true);
  const seq = [0.05, 0.99]; // jugador 2 vs enemigo 20
  let i = 0;
  const res = rollEncounter(state, () => seq[i++]);
  assert.equal(res.outcome, 'defeat');
  assert.equal(state.phase, 'defeat');
  assert.equal(closeNormalEncounter(state), 'defeat');
  assert.equal(isTerminal(state), true);
});

test('flujo de selección y caída', () => {
  const state = createState({ size: 6, rng: seededRng(11) });
  assert.equal(state.phase, 'select');
  assert.equal(chooseProtagonist(state, 'villain'), false);
  assert.equal(chooseProtagonist(state, 'heroine'), true);
  assert.equal(state.protagonist, 'heroine');
  assert.equal(state.phase, 'dropping');
  assert.equal(finishDrop(state), true);
  assert.equal(state.phase, 'playerTurn');
  assert.equal(state.stats.turns, 1);
  assert.equal(getAdjacentEnemies(state).length, 0);
});

test('concentración: zonas de bonificación por llenado', () => {
  assert.equal(concentrationBonus(0), 0);
  assert.equal(concentrationBonus(0.499), 0);
  assert.equal(concentrationBonus(0.5), 1);
  assert.equal(concentrationBonus(0.749), 1);
  assert.equal(concentrationBonus(0.75), 2);
  assert.equal(concentrationBonus(1), 2);
  assert.equal(concentrationBonus(-0.5), 0, 'valores fuera de rango se recortan');
  assert.equal(concentrationBonus(2), 2);
  assert.equal(concentrationBonus(Number.NaN), 0);
});

test('concentración: el bono se suma al dado del jugador con tope 20', () => {
  const state = fakeState({ critEnabled: false });
  state.player.x = 1;
  state.player.z = 0;
  attackEnemy(state, 'enemy-0');
  // jugador 19 (0.9), enemigo 10 (0.45) → 19 + 2 = 20 (tope), gana
  let seq = [0.9, 0.45];
  let i = 0;
  const res = rollEncounter(state, () => seq[i++], { bonus: 2 });
  assert.equal(res.playerBaseValue, 19);
  assert.equal(res.playerBonus, 2);
  assert.equal(res.playerValue, 20);
  assert.equal(res.enemyValue, 10);
  assert.equal(res.target, 'enemy');
  assert.equal(getEnemyById(state, 'enemy-0').hp, 1);

  // El bono también puede convertir una derrota en empate o victoria.
  const tieState = fakeState({ critEnabled: false });
  tieState.player.x = 1;
  tieState.player.z = 0;
  attackEnemy(tieState, 'enemy-0');
  // jugador 10 (0.45), enemigo 11 (0.5) → +1 = 11 empate
  seq = [0.45, 0.5];
  i = 0;
  const tie = rollEncounter(tieState, () => seq[i++], { bonus: 1 });
  assert.equal(tie.playerBaseValue, 10);
  assert.equal(tie.playerValue, 11);
  assert.equal(tie.enemyValue, 11);
  assert.equal(tie.tie, true);
  assert.equal(tie.damage, 0);

  // +2 sobre el mismo 10 supera al 11.
  seq = [0.45, 0.5];
  i = 0;
  const win = rollEncounter(tieState, () => seq[i++], { bonus: 2 });
  assert.equal(win.playerValue, 12);
  assert.equal(win.target, 'enemy');
  assert.equal(win.tie, false);

  // El bono no se aplica al enemigo cuando ataca.
  const enemyState = fakeState({ critEnabled: false });
  enemyState.player.x = 1;
  enemyState.player.z = 0;
  enemyState.phase = 'enemyTurn';
  assert.equal(startEnemyAttack(enemyState, 'enemy-0'), true);
  seq = [0.45, 0.5]; // jugador 10, enemigo 11
  i = 0;
  const enemyRes = rollEncounter(enemyState, () => seq[i++], { bonus: 2 });
  assert.equal(enemyRes.playerValue, 12);
  assert.equal(enemyRes.enemyValue, 11);
  assert.equal(enemyRes.target, 'enemy');
});

test('concentración: ventaja 2d20 suma el bono una sola vez al mayor', () => {
  const state = fakeState({ critEnabled: false });
  state.player.x = 1;
  state.player.z = 0;
  state.player.advantage = true;
  attackEnemy(state, 'enemy-0');
  // jugador [5, 9] (0.2, 0.4), enemigo 12 (0.55) → 9 + 2 = 11, pierde
  const seq = [0.2, 0.4, 0.55];
  let i = 0;
  const res = rollEncounter(state, () => seq[i++], { bonus: 2 });
  assert.deepEqual(res.playerDice, [5, 9]);
  assert.equal(res.playerBaseValue, 9);
  assert.equal(res.playerBonus, 2);
  assert.equal(res.playerValue, 11);
  assert.equal(res.usedAdvantage, true);
  assert.equal(res.target, 'player');
  assert.equal(state.player.hp, 3);
});

