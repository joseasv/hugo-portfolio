import { GrafoMallaLaberinto } from './grafoMallaLaberinto.js';

// Direcciones: 0 = Norte (-Z), 1 = Este (+X), 2 = Sur (+Z), 3 = Oeste (-X)
export const DIRS = [
  { dx: 0, dz: -1, bit: 1, opp: 4 }, // N
  { dx: 1, dz: 0, bit: 2, opp: 8 }, // E
  { dx: 0, dz: 1, bit: 4, opp: 1 }, // S
  { dx: -1, dz: 0, bit: 8, opp: 2 }, // W
];

export class LabyrinthCell {
  constructor(x, z, vertexIndex) {
    this.x = x;
    this.z = z;
    this.vertexIndex = vertexIndex;
    this.isWalkable = true;
    this.courtyard = false;
    this.openMask = 0; // bitmask de pasos abiertos N=1, E=2, S=4, W=8
    this.visited = false;
    this.node = null;
    this.opened = false;
    this.dist = Infinity;
    this.degree = 0;
    this.hasTree = false;
  }
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function computeBfsDistances(grid, size, startCell) {
  const queue = [startCell];
  startCell.dist = 0;

  while (queue.length > 0) {
    const curr = queue.shift();
    for (let d = 0; d < 4; d++) {
      if (!(curr.openMask & DIRS[d].bit)) continue;
      const nx = curr.x + DIRS[d].dx;
      const nz = curr.z + DIRS[d].dz;
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const next = grid[nz][nx];
      if (!next.isWalkable || next.dist !== Infinity) continue;
      next.dist = curr.dist + 1;
      queue.push(next);
    }
  }
}

export function generateLabyrinth(nodes = []) {
  const grafo = new GrafoMallaLaberinto();
  const size = grafo.tam;

  // Traducir los vértices de GrafoMallaLaberinto a objetos LabyrinthCell
  const grid = Array.from({ length: size }, (_, z) =>
    Array.from({ length: size }, (_, x) => new LabyrinthCell(x, z, z * size + x)),
  );

  const walkableCells = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const cell = grid[z][x];
      const v = cell.vertexIndex;

      cell.isWalkable = grafo.visitados ? grafo.visitados[v] : true;
      if (!cell.isWalkable) continue;

      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS[d].dx;
        const nz = z + DIRS[d].dz;
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const w = nz * size + nx;
        if (grafo.ady[v][w] === 1 && (!grafo.visitados || grafo.visitados[w])) {
          cell.openMask |= DIRS[d].bit;
          cell.degree++;
        }
      }

      walkableCells.push(cell);
    }
  }

  // Inicio en el borde sur central (o la celda transitable más cercana si esa es un hueco)
  const prefX = Math.floor(size / 2);
  const prefZ = size - 1;
  const startCell = grid[prefZ][prefX].isWalkable
    ? grid[prefZ][prefX]
    : [...walkableCells].sort(
        (a, b) =>
          Math.abs(a.x - prefX) +
          Math.abs(a.z - prefZ) -
          (Math.abs(b.x - prefX) + Math.abs(b.z - prefZ)),
      )[0];
  const startX = startCell.x;
  const startZ = startCell.z;
  const initialOpenDir = [0, 1, 3, 2].find((d) => startCell.openMask & DIRS[d].bit) ?? 0;
  const start = { x: startX, z: startZ, dir: initialOpenDir };

  // Calcular distancias mínimas desde el inicio mediante BFS
  computeBfsDistances(grid, size, startCell);

  // Marcar patios luminosos abiertos al cielo (salas de grado >= 3)
  const roomCells = walkableCells.filter((c) => c !== startCell && c.degree >= 3);
  shuffle(roomCells);
  for (const c of roomCells.slice(0, 4)) {
    c.courtyard = true;
  }

  // Si no hubo suficientes celdas de grado >= 3, abrir al menos una cerca del inicio
  if (walkableCells.filter((c) => c.courtyard).length < 2) {
    const fallback = walkableCells
      .filter((c) => c !== startCell && c.dist >= 1 && !c.courtyard)
      .sort((a, b) => a.dist - b.dist);
    for (const c of fallback.slice(0, 2)) {
      c.courtyard = true;
    }
  }

  // Asignar nodos de Hugo (CV, Academia/Charlas, Cofres de Juegos)
  const available = walkableCells.filter((c) => c !== startCell);
  const assignedCells = new Set();

  const cvNode = nodes.find((n) => n.kind === 'cv');
  const academicNodes = nodes.filter((n) => n.kind === 'academic' || n.kind === 'talk');
  const gameNodes = nodes.filter(
    (n) => n.kind !== 'cv' && n.kind !== 'academic' && n.kind !== 'talk',
  );

  // 1. CV Shrine cerca de la entrada (menor distancia BFS)
  if (cvNode) {
    const byNear = [...available].sort((a, b) => a.dist - b.dist);
    if (byNear.length > 0) {
      byNear[0].node = cvNode;
      assignedCells.add(byNear[0]);
    }
  }

  // 2. Academia y charlas 2026 preferiblemente en salas abiertas / patios
  const academicSpots = available
    .filter((c) => !assignedCells.has(c))
    .sort((a, b) => {
      if (a.courtyard !== b.courtyard) return a.courtyard ? -1 : 1;
      return b.degree - a.degree || a.dist - b.dist;
    });

  academicNodes.forEach((node, idx) => {
    if (idx < academicSpots.length) {
      academicSpots[idx].node = node;
      assignedCells.add(academicSpots[idx]);
    }
  });

  // 3. Cofres de juegos preferiblemente en callejones sin salida (grado 1) y alas lejanas
  const chestSpots = available
    .filter((c) => !assignedCells.has(c))
    .sort((a, b) => {
      if (a.degree !== b.degree) return a.degree - b.degree;
      return b.dist - a.dist;
    });

  gameNodes.forEach((node, idx) => {
    if (idx < chestSpots.length) {
      chestSpots[idx].node = node;
      assignedCells.add(chestSpots[idx]);
    }
  });

  // Colocar hasta 2 árboles decorativos en patios libres
  const treeSpots = walkableCells.filter((c) => c.courtyard && !c.node && c !== startCell);
  for (const c of treeSpots.slice(0, 2)) {
    c.hasTree = true;
  }

  startCell.visited = true;

  return {
    grafo,
    size,
    grid,
    start,
    walkableCells,
  };
}
