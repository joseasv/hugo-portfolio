import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Minimal FileReader polyfill so GLTFExporter can output binary .glb in Node
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        if (this.onloadend) this.onloadend();
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        const b64 = Buffer.from(buf).toString('base64');
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
        if (this.onloadend) this.onloadend();
      });
    }
  };
}

const OUT_DIR = path.resolve('static/models');
fs.mkdirSync(OUT_DIR, { recursive: true });

function flatMat(hex, roughness = 0.72, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0) {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    flatShading: true,
    emissive,
    emissiveIntensity,
  });
}

function buildChest() {
  const root = new THREE.Group();
  root.name = 'chest_root';

  const woodMat = flatMat(0x7c4a27, 0.78, 0.05);
  const goldMat = flatMat(0xd99b26, 0.34, 0.72);
  const darkInnerMat = flatMat(0x2a1a12, 0.9, 0.0);
  const gemMat = flatMat(0x38bdf8, 0.25, 0.15, 0x0ea5e9, 0.65);

  const base = new THREE.Group();
  base.name = 'chest_base';

  // Chest body walls (hollow look via recessed top rim)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.48, 0.62), woodMat);
  body.position.y = 0.26;
  base.add(body);

  const interior = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.08, 0.48), darkInnerMat);
  interior.position.y = 0.48;
  base.add(interior);

  // Inner glowing treasure crystal (revealed when lid opens)
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), gemMat);
  gem.name = 'chest_treasure';
  gem.position.set(0, 0.54, 0);
  base.add(gem);

  // Corner metal bands + front lock plate
  for (const x of [-0.39, 0.39]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.65), goldMat);
    band.position.set(x, 0.26, 0);
    base.add(band);
  }
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.06), goldMat);
  lock.position.set(0, 0.38, 0.32);
  base.add(lock);

  // Hinged lid pivoted at the back edge (y=0.50, z=-0.31)
  const lid = new THREE.Group();
  lid.name = 'chest_lid';
  lid.position.set(0, 0.5, -0.31);

  const lidTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.31, 0.92, 8, 1, false, 0, Math.PI),
    woodMat
  );
  lidTop.rotation.z = Math.PI / 2;
  lidTop.position.set(0, 0.0, 0.31);
  lid.add(lidTop);

  for (const x of [-0.39, 0.39]) {
    const lidBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.325, 0.325, 0.08, 8, 1, false, 0, Math.PI),
      goldMat
    );
    lidBand.rotation.z = Math.PI / 2;
    lidBand.position.set(x, 0.0, 0.31);
    lid.add(lidBand);
  }

  root.add(base);
  root.add(lid);
  return root;
}

function buildPedestal() {
  const root = new THREE.Group();
  root.name = 'pedestal_root';

  const stoneLight = flatMat(0xe5dfd3, 0.85, 0.04);
  const stoneTrim = flatMat(0xcac2b2, 0.82, 0.06);
  const goldMat = flatMat(0xd49b35, 0.38, 0.65);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.18), stoneTrim);
  plinth.position.y = 0.08;
  root.add(plinth);

  const step = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.12, 0.96), stoneLight);
  step.position.y = 0.22;
  root.add(step);

  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.56, 8), stoneLight);
  column.position.y = 0.56;
  root.add(column);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.92), goldMat);
  collar.position.y = 0.86;
  root.add(collar);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.12, 1.08), stoneTrim);
  cap.position.y = 0.95;
  root.add(cap);

  return root;
}

function buildLectern() {
  const root = new THREE.Group();
  root.name = 'lectern_root';

  const stoneMat = flatMat(0xe2dbd0, 0.82, 0.05);
  const woodMat = flatMat(0x6e472b, 0.75, 0.05);
  const pageMat = flatMat(0xfdfbf7, 0.9, 0.0);
  const accentMat = flatMat(0x2563eb, 0.35, 0.2, 0x1d4ed8, 0.35);

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.95), stoneMat);
  base.position.y = 0.07;
  root.add(base);

  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.92, 8), stoneMat);
  pillar.position.y = 0.6;
  root.add(pillar);

  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.62), woodMat);
  desk.position.set(0, 1.08, 0);
  desk.rotation.x = 0.38;
  root.add(desk);

  const book = new THREE.Group();
  book.name = 'lectern_book';
  book.position.set(0, 1.38, 0.02);

  const leftPage = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.42), pageMat);
  leftPage.position.x = -0.17;
  leftPage.rotation.z = 0.18;
  book.add(leftPage);

  const rightPage = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.42), pageMat);
  rightPage.position.x = 0.17;
  rightPage.rotation.z = -0.18;
  book.add(rightPage);

  const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), accentMat);
  emblem.position.set(0, 0.24, 0);
  book.add(emblem);

  root.add(book);
  return root;
}

function buildTree() {
  const root = new THREE.Group();
  root.name = 'tree_root';

  const barkMat = flatMat(0x7b5234, 0.88, 0.02);
  const leafA = flatMat(0x3f8f4d, 0.8, 0.02);
  const leafB = flatMat(0x52a85f, 0.78, 0.02);
  const planterMat = flatMat(0xd8d0c3, 0.86, 0.04);

  // Stone courtyard planter ring
  const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.94, 0.28, 8), planterMat);
  planter.position.y = 0.14;
  root.add(planter);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.25, 6), barkMat);
  trunk.position.y = 0.82;
  root.add(trunk);

  const canopy1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), leafA);
  canopy1.position.set(0, 1.75, 0);
  root.add(canopy1);

  const canopy2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), leafB);
  canopy2.position.set(0.32, 2.05, 0.18);
  root.add(canopy2);

  const canopy3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), leafB);
  canopy3.position.set(-0.28, 1.95, -0.2);
  root.add(canopy3);

  return root;
}

async function exportGlb(object, filename) {
  const exporter = new GLTFExporter();
  const glbBuffer = await exporter.parseAsync(object, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, Buffer.from(glbBuffer));
  console.log(`Generated ${outPath} (${Buffer.byteLength(glbBuffer)} bytes)`);
}

await exportGlb(buildChest(), 'chest.glb');
await exportGlb(buildPedestal(), 'pedestal.glb');
await exportGlb(buildLectern(), 'lectern.glb');
await exportGlb(buildTree(), 'tree.glb');
