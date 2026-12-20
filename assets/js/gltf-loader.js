import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

const classicFillMat = new THREE.MeshBasicMaterial({
  color: 0x000000,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});

const classicLineMat = new THREE.LineBasicMaterial({
  color: 0xffffff,
});

function buildClassicMirror(node) {
  const clone = node.isMesh ? new THREE.Group() : node.clone(false);
  if (node.isMesh) {
    clone.position.copy(node.position);
    clone.rotation.copy(node.rotation);
    clone.scale.copy(node.scale);
    clone.name = node.name;
    const occluder = new THREE.Mesh(node.geometry, classicFillMat);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(node.geometry, 24), classicLineMat);
    clone.add(occluder, edges);
  }
  for (const child of node.children) {
    clone.add(buildClassicMirror(child));
  }
  return clone;
}

export async function loadDualModel(url) {
  if (!cache.has(url)) {
    const gltf = await loader.loadAsync(url);
    cache.set(url, gltf.scene);
  }

  const template = cache.get(url);
  const daylightGroup = template.clone(true);
  const classicGroup = buildClassicMirror(daylightGroup);
  classicGroup.visible = false;

  const wrapper = new THREE.Group();
  wrapper.add(daylightGroup);
  wrapper.add(classicGroup);

  const findLid = (root) => {
    let found = null;
    root.traverse((o) => {
      if (!found && /lid/i.test(o.name)) found = o;
    });
    return found;
  };

  return {
    root: wrapper,
    daylightGroup,
    classicGroup,
    lidDaylight: findLid(daylightGroup),
    lidClassic: findLid(classicGroup),
    setClassic(isClassic) {
      daylightGroup.visible = !isClassic;
      classicGroup.visible = isClassic;
    },
  };
}
