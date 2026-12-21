import * as THREE from 'three';
import { DIRS } from './Labyrinth3D.js';

// Rotación en Y para que el frente del modelo (+Z) mire hacia el centro de la celda
const WALL_ROT_Y = [
  0, // 0 = Pared Norte (-Z) -> mira al Sur (+Z)
  -Math.PI / 2, // 1 = Pared Este  (+X) -> mira al Oeste (-X)
  Math.PI, // 2 = Pared Sur   (+Z) -> mira al Norte (-Z)
  Math.PI / 2, // 3 = Pared Oeste (-X) -> mira al Este (+X)
];

/**
 * Coloca un modelo apoyado contra la pared indicada por cell.nodeWallDir.
 *
 * @param {THREE.Object3D} model   Modelo cargado (.glb)
 * @param {object} cell            Celda de Labyrinth3D con x, z y nodeWallDir
 * @param {number} cellSize        Tamaño total de una celda en unidades 3D
 * @param {number} wallThickness   Mitad del grosor de la pared (si la pared tiene espesor)
 * @param {number} gap             Pequeño margen opcional para evitar z-fighting (ej. 0.04)
 */
export function placeAgainstWall(model, cell, cellSize, wallThickness = 0, gap = 0.04) {
  const dirIndex = cell.nodeWallDir;
  const centerX = cell.x * cellSize;
  const centerZ = cell.z * cellSize;

  // Si por algún motivo no hay pared asignada, queda en el centro
  if (dirIndex < 0 || dirIndex > 3) {
    model.position.set(centerX, 0, centerZ);
    return;
  }

  // 1. Rotar primero para que la orientación coincida con la pared
  model.rotation.set(0, WALL_ROT_Y[dirIndex], 0);
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);

  // 2. Medir la profundidad real del modelo a lo largo del eje de la pared
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);

  const dir = DIRS[dirIndex];
  // Si la pared está en N/S (dz != 0) nos importa el tamaño en Z; en E/O (dx != 0), el tamaño en X
  const halfDepth = dir.dz !== 0 ? size.z / 2 : size.x / 2;

  // 3. Calcular cuánto empujarlo desde el centro de la celda hasta tocar la pared
  const offset = cellSize / 2 - wallThickness - halfDepth - gap;

  model.position.set(centerX + dir.dx * offset, 0, centerZ + dir.dz * offset);
}
