import * as THREE from 'three';
import gsap from 'gsap';
import { DIRS } from './Labyrinth3D.js';
import { CELL_SIZE, WALL_HEIGHT } from './scene-builder.js';

export const VIS_COLORS = {
  bg: 0x93c5fd, // azul celeste consistente con la presentación
  edge: 0x0f766e, // verde azulado nítido sobre cielo claro
  vertex: 0xf8fafc, // blanco brillante
  current: 0xf59e0b, // ámbar
  danger: 0xe11d48, // coral / rojo
  hole: 0x475569, // gris apagado
  floor: 0x1e293b,
  wall: 0x334155,
  wallEdge: 0x94a3b8,
};

const STEP_RANGES = {
  1: [0, 0.25],
  2: [0.25, 0.5],
  3: [0.5, 0.75],
  4: [0.75, 1.0],
};

const STEP_DURATION = 6.5; // segundos por paso (duración uniforme)

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export class GraphMazeVisualizer {
  constructor(scene, camera, maze, onStepChange, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.maze = maze;
    this.onStepChange = onStepChange || (() => {});
    this.onProgress = options.onProgress || (() => {});
    this.onFinishToHero = options.onFinishToHero || (() => {});
    this.targetRotY = options.targetRotY ?? 0;
    this.cameraAngleY = options.cameraAngleY ?? 0;
    this.targetSpinY = options.targetSpinY ?? 0;
    this.targetRotX = options.targetRotX ?? Math.PI / 2;
    this.defaultFov = options.defaultFov ?? 62;
    this.dollyFov = options.dollyFov ?? 20;

    const size = maze.size;
    this.center = ((size - 1) * CELL_SIZE) / 2;

    this.initialCameraPos = camera.position.clone();
    this.initialCameraQuat = camera.quaternion.clone();
    this.initialLookTarget = this._computeInitialLookTarget();
    this.lookTarget = this.initialLookTarget.clone();

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'graph_visualizer_root';
    this.rootGroup.rotation.order = 'YXZ';
    this.rootGroup.position.set(this.center, 0, this.center);

    this.spinGroup = new THREE.Group();
    this.rootGroup.add(this.spinGroup);

    this.content = new THREE.Group();
    this.content.position.set(-this.center, 0, -this.center);
    this.spinGroup.add(this.content);

    this.vertexMeshes = [];
    this.edgeMeshes = new Map();
    this.edgeProgressMeshes = new Map();
    this.edgeLen = CELL_SIZE - 0.5;
    this.edgeOffset = (CELL_SIZE - this.edgeLen) / 2;
    this.edgeWallMeshes = new Map();
    this.outerWallMeshes = [];
    this.floorMeshes = [];
    this.wallMeshes = [];
    this.orbitAngle = 0.65;
    this.orbitActive = false;
    this.currentStep = 1;
    this.isPlaying = false;
    this.autoAdvance = Boolean(options.autoAdvance);
    this.dotPause = options.dotPause ?? 0.8; // segundos detenido sobre el punto antes de animar
    this.stepDuration = options.stepDuration ?? STEP_DURATION;
    this.timeline = null;
    this.disposed = false;
    this.initialized = false;

    this._buildReusableObjects();
    scene.add(this.rootGroup);
    const shouldAutoSetCamera = !options.preserveCamera;
    if (this.autoAdvance) {
      this.goToStep1(shouldAutoSetCamera, true);
    } else {
      this.goToStep1(shouldAutoSetCamera, false);
    }
    this.initialized = true;
  }

  _computeInitialLookTarget() {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const dHoriz = Math.hypot(
      this.center - this.camera.position.x,
      this.center - this.camera.position.z,
    );
    const dirHoriz = Math.hypot(dir.x, dir.z);
    if (dirHoriz > 1e-4) {
      const y = this.camera.position.y + dir.y * (dHoriz / dirHoriz);
      return new THREE.Vector3(this.center, y, this.center);
    }
    return new THREE.Vector3(this.center, 0, this.center);
  }

  _buildReusableObjects() {
    const { size, grafo, grid } = this.maze;

    // Shared geometries
    const vertexGeo = new THREE.SphereGeometry(0.42, 16, 12);
    const edgeLen = this.edgeLen;
    const edgeGeo = new THREE.BoxGeometry(edgeLen, 0.14, 0.14);
    edgeGeo.translate(edgeLen / 2, 0, 0); // pivote en el vértice origen
    const edgeProgressGeo = new THREE.BoxGeometry(edgeLen, 0.18, 0.18);
    edgeProgressGeo.translate(edgeLen / 2, 0, 0); // pivote en el vértice origen (sin z-fighting)
    const floorGeo = new THREE.BoxGeometry(CELL_SIZE - 0.08, 0.12, CELL_SIZE - 0.08);
    const wallGeo = new THREE.BoxGeometry(CELL_SIZE, WALL_HEIGHT * 0.72, 0.28);
    wallGeo.translate(0, (WALL_HEIGHT * 0.72) / 2, 0); // pivot at bottom so scale.y grows from floor

    // 1. Vertices (one per grid cell)
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const v = z * size + x;
        const mat = new THREE.MeshStandardMaterial({
          color: VIS_COLORS.vertex,
          emissive: VIS_COLORS.vertex,
          emissiveIntensity: 0.22,
          roughness: 0.4,
          metalness: 0.1,
          transparent: true,
          opacity: 1,
        });
        const mesh = new THREE.Mesh(vertexGeo, mat);
        mesh.position.set(x * CELL_SIZE, 0.18, z * CELL_SIZE);
        mesh.userData.v = v;
        this.content.add(mesh);
        this.vertexMeshes.push(mesh);
      }
    }

    // 2. Edges (all initial grid edges)
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const v = z * size + x;
        const pairs = [];
        const edgeOffset = (CELL_SIZE - edgeLen) / 2;
        if (x + 1 < size) {
          pairs.push([
            x * CELL_SIZE + CELL_SIZE / 2,
            z * CELL_SIZE,
            x * CELL_SIZE + edgeOffset,
            z * CELL_SIZE,
            0,
            v + 1,
          ]);
        }
        if (z + 1 < size) {
          pairs.push([
            x * CELL_SIZE,
            z * CELL_SIZE + CELL_SIZE / 2,
            x * CELL_SIZE,
            z * CELL_SIZE + edgeOffset,
            -Math.PI / 2, // local +X apunta hacia +Z (abajo)
            v + size,
          ]);
        }

        for (const [ex, ez, vx, vz, rotY, w] of pairs) {
          const mat = new THREE.MeshStandardMaterial({
            color: VIS_COLORS.edge,
            emissive: VIS_COLORS.edge,
            emissiveIntensity: 0.35,
            roughness: 0.35,
            transparent: true,
            opacity: 1,
          });
          const mesh = new THREE.Mesh(edgeGeo, mat);
          mesh.position.set(vx, 0.12, vz);
          mesh.rotation.y = rotY;
          this.content.add(mesh);
          this.edgeMeshes.set(edgeKey(v, w), mesh);

          // Superposición de progreso para el recorrido en profundidad (DFS)
          const pMat = new THREE.MeshStandardMaterial({
            color: VIS_COLORS.current,
            emissive: VIS_COLORS.current,
            emissiveIntensity: 0.9,
            roughness: 0.3,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          });
          const pMesh = new THREE.Mesh(edgeProgressGeo, pMat);
          pMesh.position.set(vx, 0.12, vz);
          pMesh.rotation.y = rotY;
          pMesh.scale.set(0.001, 1, 1);
          pMesh.visible = false;
          pMesh.renderOrder = 1;
          this.content.add(pMesh);
          this.edgeProgressMeshes.set(edgeKey(v, w), pMesh);

          // Internal wall corresponding to this edge (hidden initially; grows when DFS removes the edge)
          const wMat = new THREE.MeshStandardMaterial({
            color: VIS_COLORS.wall,
            emissive: 0x0f172a,
            roughness: 0.78,
            metalness: 0.1,
            transparent: true,
            opacity: 0.92,
          });
          const eWall = new THREE.Mesh(wallGeo, wMat);
          eWall.position.set(ex, 0, ez);
          eWall.rotation.y = rotY === 0 ? Math.PI / 2 : 0;
          eWall.scale.set(1, 0, 1);
          const eEdges = new THREE.LineSegments(
            new THREE.EdgesGeometry(wallGeo, 25),
            new THREE.LineBasicMaterial({
              color: VIS_COLORS.wallEdge,
              transparent: true,
              opacity: 0.5,
            }),
          );
          eWall.add(eEdges);
          this.content.add(eWall);
          this.edgeWallMeshes.set(edgeKey(v, w), eWall);
        }
      }
    }

    // 2b. External perimeter walls (visible right from Step 1)
    const makeOuterWall = (wx, wz, rotY) => {
      const wMat = new THREE.MeshStandardMaterial({
        color: VIS_COLORS.wall,
        emissive: 0x0f172a,
        roughness: 0.78,
        metalness: 0.1,
        transparent: true,
        opacity: 0.92,
      });
      const wall = new THREE.Mesh(wallGeo, wMat);
      wall.position.set(wx, 0, wz);
      wall.rotation.y = rotY;
      wall.scale.set(1, 1, 1);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(wallGeo, 25),
        new THREE.LineBasicMaterial({
          color: VIS_COLORS.wallEdge,
          transparent: true,
          opacity: 0.55,
        }),
      );
      wall.add(edges);
      this.content.add(wall);
      this.outerWallMeshes.push(wall);
    };
    for (let i = 0; i < size; i++) {
      makeOuterWall(i * CELL_SIZE, -CELL_SIZE / 2, 0); // North
      makeOuterWall(i * CELL_SIZE, (size - 1) * CELL_SIZE + CELL_SIZE / 2, 0); // South
      makeOuterWall(-CELL_SIZE / 2, i * CELL_SIZE, Math.PI / 2); // West
      makeOuterWall((size - 1) * CELL_SIZE + CELL_SIZE / 2, i * CELL_SIZE, Math.PI / 2); // East
    }

    // 3. Floors (only on active/walkable vertices with degree > 0 or walkable)
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const cell = grid[z][x];
        if (!cell.isWalkable) continue;
        const mat = new THREE.MeshStandardMaterial({
          color: cell.courtyard ? 0x1e3a5f : VIS_COLORS.floor,
          roughness: 0.85,
          transparent: true,
          opacity: 0,
        });
        const floor = new THREE.Mesh(floorGeo, mat);
        floor.position.set(x * CELL_SIZE, -0.06, z * CELL_SIZE);
        floor.scale.set(0.01, 1, 0.01);
        this.content.add(floor);
        this.floorMeshes.push(floor);

        // 4. Walls (where there is NO edge)
        for (let d = 0; d < 4; d++) {
          if (cell.openMask & DIRS[d].bit) continue;
          const wallMat = new THREE.MeshStandardMaterial({
            color: VIS_COLORS.wall,
            emissive: 0x0f172a,
            roughness: 0.78,
            metalness: 0.1,
            transparent: true,
            opacity: 0.92,
          });
          const wall = new THREE.Mesh(wallGeo, wallMat);
          wall.position.set(
            x * CELL_SIZE + DIRS[d].dx * (CELL_SIZE / 2),
            0,
            z * CELL_SIZE + DIRS[d].dz * (CELL_SIZE / 2),
          );
          wall.rotation.y = d === 1 || d === 3 ? Math.PI / 2 : 0;
          wall.scale.set(1, 0, 1);

          // Crisp architectural outline on each wall
          const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(wallGeo, 25),
            new THREE.LineBasicMaterial({
              color: VIS_COLORS.wallEdge,
              transparent: true,
              opacity: 0.45,
            }),
          );
          wall.add(edges);

          this.content.add(wall);
          this.wallMeshes.push(wall);
        }
      }
    }

    // Subtle dark-mode lighting for the visualizer
    this.visLight = new THREE.Group();
    this.visLight.add(new THREE.AmbientLight(0xcbd5e1, 0.95));
    const key = new THREE.DirectionalLight(0xe0f2fe, 1.35);
    key.position.set(12, 26, 14);
    this.visLight.add(key);
    this.scene.add(this.visLight);

    // Keep reference for final state checks
    this.finalAdy = grafo.ady;
  }

  _killTimeline() {
    if (this.timeline) {
      this.timeline.kill();
      this.timeline = null;
    }
    if (this.orbitTween) {
      this.orbitTween.kill();
      this.orbitTween = null;
    }
    gsap.killTweensOf(this.camera.position);
    gsap.killTweensOf(this.camera, 'fov');
    gsap.killTweensOf(this.lookTarget);
    gsap.killTweensOf(this.rootGroup.rotation);
    gsap.killTweensOf(this.spinGroup.rotation);
    this.orbitActive = false;
  }

  _shortestAngleTarget(fromAngle, toAngle) {
    const twoPi = Math.PI * 2;
    const delta = ((((toAngle - fromAngle) % twoPi) + twoPi * 1.5) % twoPi) - Math.PI;
    return fromAngle + delta;
  }

  _getDollyCameraPos(targetFov = this.dollyFov) {
    const target = this.initialLookTarget.clone();
    const dir = this.initialCameraPos.clone().sub(target);
    const dist0 = dir.length();
    if (dist0 < 0.001) return this.initialCameraPos.clone();
    dir.normalize();
    const visibleHeight =
      2 * dist0 * Math.tan(THREE.MathUtils.degToRad(this.defaultFov / 2));
    const dist =
      visibleHeight / (2 * Math.tan(THREE.MathUtils.degToRad(targetFov / 2)));
    return target.addScaledVector(dir, dist);
  }

  _needsTopDownRestore() {
    const dollyPos = this._getDollyCameraPos(this.dollyFov);
    const rootYDiff = Math.abs(
      this._shortestAngleTarget(this.rootGroup.rotation.y, this.cameraAngleY) -
        this.rootGroup.rotation.y,
    );
    const spinYDiff = Math.abs(
      this._shortestAngleTarget(this.spinGroup.rotation.y, this.targetSpinY) -
        this.spinGroup.rotation.y,
    );
    return (
      Math.abs(this.rootGroup.rotation.x - this.targetRotX) > 0.01 ||
      rootYDiff > 0.01 ||
      spinYDiff > 0.01 ||
      Math.abs(this.camera.fov - this.dollyFov) > 0.05 ||
      this.camera.position.distanceTo(dollyPos) > 0.05 ||
      this.lookTarget.distanceTo(this.initialLookTarget) > 0.05
    );
  }

  _buildRestoreTopDownTimeline(duration = 0.75) {
    const dollyPos = this._getDollyCameraPos(this.dollyFov);
    const targetRootY = this._shortestAngleTarget(this.rootGroup.rotation.y, this.cameraAngleY);
    const targetSpinY = this._shortestAngleTarget(this.spinGroup.rotation.y, this.targetSpinY);

    const startFov = Math.max(1, Math.min(179, this.camera.fov));
    const fovState = {
      invTan: 1 / Math.tan(THREE.MathUtils.degToRad(startFov / 2)),
    };
    const targetInvTan = 1 / Math.tan(THREE.MathUtils.degToRad(this.dollyFov / 2));

    this.rootGroup.rotation.order = 'YXZ';

    const tl = gsap.timeline({
      onUpdate: () => {
        this.camera.lookAt(this.lookTarget);
      },
      onComplete: () => {
        this.rootGroup.rotation.set(this.targetRotX, this.cameraAngleY, 0);
        this.spinGroup.rotation.set(0, this.targetSpinY, 0);
        this.camera.position.copy(dollyPos);
        this.lookTarget.copy(this.initialLookTarget);
        this.camera.fov = this.dollyFov;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(this.lookTarget);
      },
    });

    tl.to(
      this.rootGroup.rotation,
      { x: this.targetRotX, y: targetRootY, duration, ease: 'power3.inOut' },
      0,
    )
      .to(this.spinGroup.rotation, { y: targetSpinY, duration, ease: 'power3.inOut' }, 0)
      .to(
        this.camera.position,
        { x: dollyPos.x, y: dollyPos.y, z: dollyPos.z, duration, ease: 'power3.inOut' },
        0,
      )
      .to(
        this.lookTarget,
        {
          x: this.initialLookTarget.x,
          y: this.initialLookTarget.y,
          z: this.initialLookTarget.z,
          duration,
          ease: 'power3.inOut',
        },
        0,
      )
      .to(
        fovState,
        {
          invTan: targetInvTan,
          duration,
          ease: 'power3.inOut',
          onUpdate: () => {
            this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(1 / fovState.invTan));
            this.camera.updateProjectionMatrix();
          },
        },
        0,
      );

    return tl;
  }

  _runStepTimeline(step, animTl, { onUpdate, onComplete, pauseBefore = 0, prepTl = null } = {}) {
    const [startP, endP] = STEP_RANGES[step];
    const span = endP - startP;

    if (animTl.duration() > 0) {
      animTl.duration(this.stepDuration);
    }

    this.onProgress(step, true, startP);

    const tl = gsap.timeline({
      onUpdate: () => {
        const p = startP + animTl.progress() * span;
        this.onProgress(step, !tl.paused(), p);
        if (onUpdate) onUpdate();
      },
      onComplete: () => {
        if (this.timeline === tl) {
          this.timeline = null;
        }
        this.onProgress(step, this.autoAdvance && step < 4, endP);
        if (onComplete) onComplete();
      },
    });

    if (prepTl && prepTl.duration() > 0) {
      tl.add(prepTl);
    }
    if (pauseBefore > 0) {
      tl.to({}, { duration: pauseBefore });
    }
    tl.add(animTl);
    this.timeline = tl;
    return tl;
  }

  _getCamera2DDist() {
    const span = this.maze.size * CELL_SIZE;
    return span * 1.48 + 6;
  }

  _get2DLookY() {
    return -(this.maze.size * CELL_SIZE) * 0.18;
  }

  _setEdgeColor(mesh, hex) {
    mesh.material.color.setHex(hex);
    mesh.material.emissive.setHex(hex);
  }

  _setVertexColor(mesh, hex) {
    mesh.material.color.setHex(hex);
    mesh.material.emissive.setHex(hex);
  }

  _resetVisualState() {
    for (const v of this.vertexMeshes) {
      this._setVertexColor(v, VIS_COLORS.vertex);
      v.material.opacity = 1;
      v.material.emissiveIntensity = 0.22;
      v.scale.setScalar(1);
    }
    for (const e of this.edgeMeshes.values()) {
      this._setEdgeColor(e, VIS_COLORS.edge);
      e.material.opacity = 1;
      e.material.emissiveIntensity = 0.35;
      e.scale.set(1, 1, 1);
      e.visible = true;
    }
    for (const pm of this.edgeProgressMeshes.values()) {
      pm.visible = false;
      pm.material.opacity = 0;
      pm.material.emissiveIntensity = 0.9;
      pm.scale.set(0.001, 1, 1);
    }
    for (const ew of this.edgeWallMeshes.values()) {
      ew.scale.set(1, 0, 1);
    }
    for (const ow of this.outerWallMeshes) {
      ow.scale.set(1, 1, 1);
    }
    for (const f of this.floorMeshes) {
      f.material.opacity = 0;
      f.scale.set(0.01, 1, 0.01);
    }
    for (const w of this.wallMeshes) {
      w.scale.set(1, 0, 1);
    }
  }

  _applyStepsInstant(filterFn) {
    const { pasos } = this.maze.grafo;
    for (const p of pasos) {
      if (!filterFn(p)) continue;
      if (p.tipo === 'eliminar_arista') {
        const m = this.edgeMeshes.get(edgeKey(p.v, p.w));
        if (m) {
          m.material.opacity = 0;
          m.visible = false;
        }
        const ew = this.edgeWallMeshes.get(edgeKey(p.v, p.w));
        if (ew) ew.scale.set(1, 1, 1);
      } else if (p.tipo === 'agregar_arista') {
        const m = this.edgeMeshes.get(edgeKey(p.v, p.w));
        if (m) {
          this._setEdgeColor(m, VIS_COLORS.edge);
          m.material.opacity = 1;
          m.scale.set(1, 1, 1);
          m.visible = true;
        }
        const ew = this.edgeWallMeshes.get(edgeKey(p.v, p.w));
        if (ew) ew.scale.set(1, 0, 1);
      } else if (p.tipo === 'hueco_confirmado') {
        const vm = this.vertexMeshes[p.v];
        if (vm) {
          this._setVertexColor(vm, VIS_COLORS.hole);
          vm.material.opacity = 0.18;
          vm.material.emissiveIntensity = 0;
          vm.scale.setScalar(0.55);
        }
        if (Array.isArray(p.vecinos)) {
          for (const w of p.vecinos) {
            const em = this.edgeMeshes.get(edgeKey(p.v, w));
            if (em) {
              em.material.opacity = 0;
              em.visible = false;
            }
          }
        }
      }
    }
  }

  _applyFinalGraphState() {
    this._resetVisualState();
    this._applyStepsInstant(() => true);
  }

  _buildFallbackMeshSteps() {
    const size = this.maze.size;
    const steps = [];
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < size; j++) {
        const v = i * size + j;
        if (j !== size - 1) steps.push({ tipo: 'agregar_arista', v, w: v + 1, fase: 'malla' });
        if (i !== size - 1) steps.push({ tipo: 'agregar_arista', v, w: v + size, fase: 'malla' });
      }
    }
    return steps;
  }

  goToStep1(autoSetCamera = true, playAuto = false) {
    let prepTl = null;
    if (autoSetCamera) {
      this._killTimeline();
      this._setFovInstant(this.defaultFov);
      this.camera.position.copy(this.initialCameraPos);
      this.camera.quaternion.copy(this.initialCameraQuat);
      this.lookTarget.copy(this.initialLookTarget);
    } else if (this.initialized) {
      this._killTimeline();
      if (playAuto && this._needsTopDownRestore()) {
        prepTl = this._buildRestoreTopDownTimeline(0.75);
      }
    } else if (this.timeline) {
      this.timeline.kill();
      this.timeline = null;
      this.orbitActive = false;
    }
    this.currentStep = 1;
    this.isPlaying = playAuto;
    this.rootGroup.visible = true;
    this.visLight.visible = true;
    this.scene.background = new THREE.Color(VIS_COLORS.bg);
    this.scene.fog = null;

    this._resetVisualState();
    for (const em of this.edgeMeshes.values()) {
      em.visible = false;
      em.material.opacity = 0;
      em.scale.set(0.001, 1, 1);
    }
    if (!prepTl) {
      this.rootGroup.rotation.order = 'YXZ';
      this.rootGroup.rotation.set(this.targetRotX, this.cameraAngleY, 0);
      this.spinGroup.rotation.set(0, this.targetSpinY, 0);
    }

    this.onProgress(1, this.isPlaying, STEP_RANGES[1][0]);
    this.onStepChange(1, this.isPlaying);

    if (playAuto) {
      const animTl = gsap.timeline();
      if (!prepTl) {
        this.rootGroup.rotation.order = 'YXZ';
        this.rootGroup.rotation.set(this.targetRotX, this.cameraAngleY, 0);
        this.spinGroup.rotation.set(0, this.targetSpinY, 0);
      }

      const needsDolly = !prepTl && Math.abs(this.camera.fov - this.dollyFov) > 0.01;
      let startEdgesAt = 0;

      if (needsDolly) {
        const fadeMats = [
          ...this.vertexMeshes.map((m) => m.material),
          ...this.outerWallMeshes.map((m) => m.material),
        ];
        for (const m of fadeMats) {
          m.transparent = true;
          m.opacity = 0;
        }
        this._addDollyZoomToTimeline(animTl, this.dollyFov, 0.75, 0);
        animTl.to(fadeMats, { opacity: 1, duration: 0.65, ease: 'power2.out' }, 0);
        startEdgesAt = 0.65;
      }

      const recordedMeshSteps = this.maze.grafo.pasos.filter(
        (p) => p.tipo === 'agregar_arista' && p.fase === 'malla',
      );
      const meshSteps =
        recordedMeshSteps.length > 0 ? recordedMeshSteps : this._buildFallbackMeshSteps();

      const availDur = Math.max(0.5, this.stepDuration - startEdgesAt);
      const slot = availDur / Math.max(1, meshSteps.length);
      const edgeGrowDur = Math.max(slot, Math.min(0.18, slot * 1.6));
      let prevVertex = null;

      meshSteps.forEach((p, idx) => {
        const em = this.edgeMeshes.get(edgeKey(p.v, p.w));
        const vm = this.vertexMeshes[p.v];
        if (!em) return;

        const t = startEdgesAt + idx * slot;

        if (vm && vm !== prevVertex) {
          const prev = prevVertex;
          animTl.to(
            vm.scale,
            {
              x: 1.32,
              y: 1.32,
              z: 1.32,
              duration: Math.max(0.06, slot),
              overwrite: 'auto',
              onStart: () => {
                if (prev) {
                  this._setVertexColor(prev, VIS_COLORS.vertex);
                  prev.material.emissiveIntensity = 0.22;
                }
                this._setVertexColor(vm, VIS_COLORS.current);
                vm.material.emissiveIntensity = 0.9;
              },
            },
            t,
          );
          if (prev) {
            animTl.to(
              prev.scale,
              { x: 1, y: 1, z: 1, duration: Math.max(0.06, slot), overwrite: 'auto' },
              t,
            );
          }
          prevVertex = vm;
        }

        animTl.fromTo(
          em.scale,
          { x: 0.001, y: 1, z: 1 },
          {
            x: 1,
            y: 1,
            z: 1,
            duration: edgeGrowDur,
            ease: 'power2.out',
            immediateRender: false,
            onStart: () => {
              em.visible = true;
              em.material.opacity = 1;
              em.scale.x = 0.001;
              this._setEdgeColor(em, VIS_COLORS.edge);
              em.material.emissiveIntensity = 0.7;
            },
            onComplete: () => {
              em.material.emissiveIntensity = 0.35;
            },
          },
          t,
        );
      });

      if (prevVertex) {
        const lastV = prevVertex;
        animTl.to(
          lastV.scale,
          {
            x: 1,
            y: 1,
            z: 1,
            duration: 0.2,
            overwrite: 'auto',
            onComplete: () => {
              this._setVertexColor(lastV, VIS_COLORS.vertex);
              lastV.material.emissiveIntensity = 0.22;
            },
          },
          '>',
        );
      }

      this._runStepTimeline(1, animTl, {
        prepTl,
        pauseBefore: 0,
        onComplete: () => {
          if (this.autoAdvance && !this.disposed) {
            this.playStep2DFS();
            return;
          }
          this.isPlaying = false;
          this.onStepChange(1, false);
        },
      });
    }
  }

  playStep2DFS() {
    this._killTimeline();
    this.currentStep = 2;
    this.isPlaying = true;

    this._resetVisualState();
    const prepTl = this._needsTopDownRestore() ? this._buildRestoreTopDownTimeline(0.75) : null;

    const animTl = gsap.timeline();

    if (!prepTl && Math.abs(this.camera.fov - this.dollyFov) > 0.01) {
      this._addDollyZoomToTimeline(animTl, this.dollyFov, 0.75, 0);
    }

    const dfsSteps = this.maze.grafo.pasos.filter(
      (p) => p.tipo === 'visitar_vertice' || (p.tipo === 'eliminar_arista' && p.fase === 'dfs'),
    );

    const size = this.maze.size;
    const predecesores = this.maze.grafo.predecesores;
    const stepDur = Math.max(0.09, Math.min(0.22, 6.0 / Math.max(1, dfsSteps.length)));
    const edgeGrowDur = stepDur * 1.45;
    const arriveDur = stepDur * 0.45;
    const usedProgressMeshes = [];
    let prevVertex = null;
    let prevVertexIdx = -1;

    for (const p of dfsSteps) {
      if (p.tipo === 'visitar_vertice') {
        const vm = this.vertexMeshes[p.v];
        const prev = prevVertex;
        const parentV = Array.isArray(predecesores) ? predecesores[p.v] : -1;
        const key = parentV >= 0 ? edgeKey(parentV, p.v) : null;
        const pm = key ? this.edgeProgressMeshes.get(key) : null;
        const tStart = animTl.duration();

        if (pm && parentV >= 0) {
          const parentVm = this.vertexMeshes[parentV];
          const px = parentV % size;
          const pz = Math.floor(parentV / size);
          const dx = (p.v % size) - px;
          const dz = Math.floor(p.v / size) - pz;

          pm.position.set(
            px * CELL_SIZE + dx * this.edgeOffset,
            0.12,
            pz * CELL_SIZE + dz * this.edgeOffset,
          );
          pm.rotation.y = Math.atan2(-dz, dx);
          usedProgressMeshes.push(pm);

          // Si hubo retroceso (backtrack), mueve el foco al vértice padre antes de extender la arista
          if (prev && prevVertexIdx !== parentV && parentVm) {
            const backtrackDur = Math.min(edgeGrowDur * 0.5, stepDur);
            animTl.to(prev.scale, { x: 1, y: 1, z: 1, duration: backtrackDur }, tStart);
            animTl.to(
              parentVm.scale,
              {
                x: 1.38,
                y: 1.38,
                z: 1.38,
                duration: backtrackDur,
                onStart: () => {
                  this._setVertexColor(prev, VIS_COLORS.vertex);
                  prev.material.emissiveIntensity = 0.25;
                  this._setVertexColor(parentVm, VIS_COLORS.current);
                  parentVm.material.emissiveIntensity = 0.9;
                },
              },
              tStart,
            );
          }

          // Progreso continuo de la arista desde parentV hasta p.v
          animTl.fromTo(
            pm.scale,
            { x: 0.001, y: 1, z: 1 },
            {
              x: 1,
              y: 1,
              z: 1,
              duration: edgeGrowDur,
              ease: 'none',
              immediateRender: false,
              onStart: () => {
                pm.visible = true;
                pm.material.opacity = 1;
                pm.material.emissiveIntensity = 0.95;
              },
              onComplete: () => {
                pm.material.emissiveIntensity = 0.62;
              },
            },
            tStart,
          );

          // Al llegar la arista, ilumina el vértice destino y apaga el de salida
          const tArrive = tStart + edgeGrowDur;
          const leaveVm = parentVm || prev;
          animTl.to(
            vm.scale,
            {
              x: 1.38,
              y: 1.38,
              z: 1.38,
              duration: arriveDur,
              onStart: () => {
                if (leaveVm && leaveVm !== vm) {
                  this._setVertexColor(leaveVm, VIS_COLORS.vertex);
                  leaveVm.material.emissiveIntensity = 0.25;
                }
                this._setVertexColor(vm, VIS_COLORS.current);
                vm.material.emissiveIntensity = 0.9;
              },
            },
            tArrive,
          );
          if (leaveVm && leaveVm !== vm) {
            animTl.to(leaveVm.scale, { x: 1, y: 1, z: 1, duration: arriveDur }, tArrive);
          }
        } else {
          // Vértice raíz del DFS (sin arista padre)
          const rootDur = stepDur * 0.7;
          animTl.to(
            vm.scale,
            {
              x: 1.38,
              y: 1.38,
              z: 1.38,
              duration: rootDur,
              onStart: () => {
                if (prev && prev !== vm) {
                  this._setVertexColor(prev, VIS_COLORS.vertex);
                  prev.material.emissiveIntensity = 0.25;
                }
                this._setVertexColor(vm, VIS_COLORS.current);
                vm.material.emissiveIntensity = 0.9;
              },
            },
            tStart,
          );
          if (prev && prev !== vm) {
            animTl.to(prev.scale, { x: 1, y: 1, z: 1, duration: rootDur }, tStart);
          }
        }

        prevVertex = vm;
        prevVertexIdx = p.v;
      } else if (p.tipo === 'eliminar_arista') {
        const key = edgeKey(p.v, p.w);
        const em = this.edgeMeshes.get(key);
        const ew = this.edgeWallMeshes.get(key);
        if (!em) continue;

        const tFade = animTl.duration();
        const activeVm = this.vertexMeshes[p.v];
        if (activeVm && prevVertex && prevVertexIdx !== p.v) {
          const prev = prevVertex;
          animTl.to(prev.scale, { x: 1, y: 1, z: 1, duration: stepDur * 0.55 }, tFade);
          animTl.to(
            activeVm.scale,
            {
              x: 1.38,
              y: 1.38,
              z: 1.38,
              duration: stepDur * 0.55,
              onStart: () => {
                this._setVertexColor(prev, VIS_COLORS.vertex);
                prev.material.emissiveIntensity = 0.25;
                this._setVertexColor(activeVm, VIS_COLORS.current);
                activeVm.material.emissiveIntensity = 0.9;
              },
            },
            tFade,
          );
          prevVertex = activeVm;
          prevVertexIdx = p.v;
        }

        animTl.to(
          em.material,
          {
            opacity: 0.95,
            duration: stepDur * 0.55,
            onStart: () => {
              this._setEdgeColor(em, VIS_COLORS.danger);
              em.material.emissiveIntensity = 0.95;
            },
          },
          tFade,
        );

        const tHide = animTl.duration();
        animTl.to(
          em.material,
          {
            opacity: 0,
            duration: stepDur * 0.85,
            onComplete: () => {
              em.visible = false;
            },
          },
          tHide,
        );
        if (ew) {
          animTl.to(
            ew.scale,
            {
              y: 1,
              duration: Math.max(0.18, stepDur * 1.1),
              ease: 'power2.out',
            },
            tHide,
          );
        }
      }
    }

    // Pausa breve con todo el recorrido iluminado antes de volver al color original
    const tFadeBack = animTl.duration() + stepDur * 2.0;
    const fadeBackDur = Math.max(0.8, stepDur * 5.0);

    if (prevVertex) {
      const lastVertex = prevVertex;
      animTl.to(
        lastVertex.scale,
        {
          x: 1,
          y: 1,
          z: 1,
          duration: fadeBackDur,
          onComplete: () => {
            this._setVertexColor(lastVertex, VIS_COLORS.vertex);
            lastVertex.material.emissiveIntensity = 0.22;
          },
        },
        tFadeBack,
      );
    }

    if (usedProgressMeshes.length > 0) {
      animTl.fromTo(
        usedProgressMeshes.map((pm) => pm.material),
        { opacity: 1, emissiveIntensity: 0.62 },
        {
          opacity: 0,
          emissiveIntensity: 0.35,
          duration: fadeBackDur,
          ease: 'power2.inOut',
          immediateRender: false,
          onComplete: () => {
            for (const pm of usedProgressMeshes) {
              pm.visible = false;
            }
          },
        },
        tFadeBack,
      );
    }

    this._runStepTimeline(2, animTl, {
      prepTl,
      pauseBefore: prepTl ? 0 : this.autoAdvance ? this.dotPause : 0,
      onComplete: () => {
        if (this.autoAdvance && !this.disposed) {
          this.playStep3RoomsAndHoles();
          return;
        }
        this.isPlaying = false;
        this.onStepChange(2, false);
      },
    });

    this.onStepChange(2, true);
  }

  playStep3RoomsAndHoles() {
    this._killTimeline();
    this.currentStep = 3;
    this.isPlaying = true;

    this._resetVisualState();
    this._applyStepsInstant((p) => p.tipo === 'eliminar_arista' && p.fase === 'dfs');
    const prepTl = this._needsTopDownRestore() ? this._buildRestoreTopDownTimeline(0.75) : null;

    const animTl = gsap.timeline();

    const roomAndHoleSteps = this.maze.grafo.pasos.filter(
      (p) =>
        (p.tipo === 'agregar_arista' && p.fase === 'sala') ||
        p.tipo === 'probar_hueco' ||
        p.tipo === 'hueco_rechazado' ||
        p.tipo === 'hueco_confirmado',
    );

    for (const p of roomAndHoleSteps) {
      if (p.tipo === 'agregar_arista') {
        const key = edgeKey(p.v, p.w);
        const em = this.edgeMeshes.get(key);
        const ew = this.edgeWallMeshes.get(key);
        if (!em) continue;

        const t = animTl.duration();
        animTl.to(
          em.material,
          {
            opacity: 1,
            duration: 0.22,
            onStart: () => {
              em.visible = true;
              em.scale.x = 0.001;
              this._setEdgeColor(em, VIS_COLORS.edge);
              em.material.emissiveIntensity = 0.85;
            },
          },
          t,
        );
        animTl.fromTo(
          em.scale,
          { x: 0.001, y: 1, z: 1 },
          { x: 1, y: 1, z: 1, duration: 0.24, ease: 'power2.out', immediateRender: false },
          t,
        );
        if (ew) {
          animTl.to(ew.scale, { y: 0, duration: 0.22, ease: 'power2.in' }, t);
        }
      } else if (p.tipo === 'probar_hueco') {
        const vm = this.vertexMeshes[p.v];
        if (!vm) continue;
        animTl.to(
          vm.scale,
          {
            x: 1.4,
            y: 1.4,
            z: 1.4,
            duration: 0.22,
            onStart: () => {
              this._setVertexColor(vm, VIS_COLORS.current);
              vm.material.emissiveIntensity = 0.95;
            },
          },
          '>',
        );
      } else if (p.tipo === 'hueco_rechazado') {
        const vm = this.vertexMeshes[p.v];
        if (!vm) continue;
        animTl
          .to(vm.scale, {
            x: 1.55,
            y: 1.55,
            z: 1.55,
            duration: 0.16,
            onStart: () => {
              this._setVertexColor(vm, VIS_COLORS.danger);
              vm.material.emissiveIntensity = 1.0;
            },
          })
          .to(vm.scale, {
            x: 1,
            y: 1,
            z: 1,
            duration: 0.26,
            onComplete: () => {
              this._setVertexColor(vm, VIS_COLORS.vertex);
              vm.material.emissiveIntensity = 0.22;
            },
          });
      } else if (p.tipo === 'hueco_confirmado') {
        const vm = this.vertexMeshes[p.v];
        if (vm) {
          const t = animTl.duration();
          animTl.to(
            vm.material,
            {
              opacity: 0.18,
              emissiveIntensity: 0,
              duration: 0.3,
              onStart: () => {
                this._setVertexColor(vm, VIS_COLORS.hole);
              },
            },
            t,
          );
          animTl.to(vm.scale, { x: 0.55, y: 0.55, z: 0.55, duration: 0.3 }, t);
          if (Array.isArray(p.vecinos)) {
            for (const w of p.vecinos) {
              const em = this.edgeMeshes.get(edgeKey(p.v, w));
              if (em) {
                animTl.to(
                  em.material,
                  {
                    opacity: 0,
                    duration: 0.25,
                    onStart: () => {
                      if (em.visible) this._setEdgeColor(em, VIS_COLORS.danger);
                    },
                    onComplete: () => {
                      em.visible = false;
                    },
                  },
                  t,
                );
              }
            }
          }
        }
      }
    }

    this._runStepTimeline(3, animTl, {
      prepTl,
      pauseBefore: prepTl ? 0 : this.autoAdvance ? this.dotPause : 0,
      onComplete: () => {
        if (this.autoAdvance && !this.disposed) {
          this.playStep4To3D(false);
          return;
        }
        this.isPlaying = false;
        this.onStepChange(3, false);
      },
    });

    this.onStepChange(3, true);
  }

  _setFovInstant(fov) {
    gsap.killTweensOf(this.camera, 'fov');
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  _addDollyZoomToTimeline(tl, targetFov, duration, position = 0) {
    const cam = this.camera;
    const state = {
      initialized: false,
      target: null,
      dir: null,
      visibleHeight: 0,
    };

    tl.to(
      cam,
      {
        fov: targetFov,
        duration,
        ease: 'power2.inOut',
        onStart: () => {
          const target = this.lookTarget.clone();
          const dir = cam.position.clone().sub(target);
          const dist0 = dir.length();
          if (dist0 < 0.001) return;
          dir.normalize();
          state.target = target;
          state.dir = dir;
          state.visibleHeight = 2 * dist0 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
          state.initialized = true;
        },
        onUpdate: () => {
          if (!state.initialized) return;
          const dist = state.visibleHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
          cam.position.copy(state.target).addScaledVector(state.dir, dist);
          cam.updateProjectionMatrix();
        },
      },
      position,
    );
  }

  playStep4To3D(skipIntro = false) {
    this._killTimeline();
    this.currentStep = 4;
    this.isPlaying = !skipIntro;
    this.rootGroup.visible = true;
    this.visLight.visible = true;
    this.scene.background = new THREE.Color(VIS_COLORS.bg);
    this.scene.fog = null;

    this._applyFinalGraphState();

    // Pick a representative walkable cell near the center to demonstrate edge vs wall
    const repCell =
      this.maze.walkableCells.find((c) => c.degree === 2 || c.degree === 3) ||
      this.maze.walkableCells[0];
    const rx = repCell.x * CELL_SIZE;
    const rz = repCell.z * CELL_SIZE;

    const span = this.maze.size * CELL_SIZE;
    const orbitRadius = span * 0.92 + 5;
    const orbitY = span * 0.65 + 4;

    if (skipIntro) {
      this._setFovInstant(this.defaultFov);
      this.rootGroup.rotation.set(0, 0, 0);
      this.spinGroup.rotation.set(0, 0, 0);
      for (const f of this.floorMeshes) {
        f.material.opacity = 1;
        f.scale.set(1, 1, 1);
      }
      for (const w of this.wallMeshes) {
        w.scale.set(1, 1, 1);
      }
      this.lookTarget.set(this.center, 0.8, this.center);
      this.camera.position.set(
        this.center + Math.cos(this.orbitAngle) * orbitRadius,
        orbitY,
        this.center + Math.sin(this.orbitAngle) * orbitRadius,
      );
      this.camera.lookAt(this.lookTarget);
      this.orbitActive = true;
      this.isPlaying = false;
      this.onProgress(4, false, 1.0);
      this.onStepChange(4, false);
      return;
    }

    // Camino más corto para dejar el laberinto plano y alineado a (0, 0, 0)
    // (targetFlatSpinY es siempre un múltiplo exacto de 2*PI para evitar vueltas de más)
    const twoPi = Math.PI * 2;
    const startRootY = this.rootGroup.rotation.y;
    const startSpinY = this.spinGroup.rotation.y;
    const wrappedTotal = ((((startRootY + startSpinY) % twoPi) + twoPi * 1.5) % twoPi) - Math.PI;
    const targetFlatSpinY = startSpinY + startRootY - wrappedTotal;

    const animTl = gsap.timeline();

    const fovState = {
      invTan: 1 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)),
    };
    const targetInvTan = 1 / Math.tan(THREE.MathUtils.degToRad(this.defaultFov / 2));

    // 1. Acostar el grafo al plano XZ y alinear ambos ejes Y con el mundo
    animTl
      .to(this.rootGroup.rotation, { x: 0, y: 0, duration: 1.15, ease: 'power3.inOut' }, 0)
      .to(this.spinGroup.rotation, { y: targetFlatSpinY, duration: 1.15, ease: 'power3.inOut' }, 0)
      .to(
        this.camera.position,
        {
          x: this.center + orbitRadius * 0.72,
          y: orbitY * 0.88,
          z: this.center + orbitRadius * 0.72,
          duration: 1.15,
          ease: 'power3.inOut',
        },
        0,
      )
      .to(
        this.lookTarget,
        { x: this.center, y: 0.4, z: this.center, duration: 1.15, ease: 'power3.inOut' },
        0,
      )
      .to(
        fovState,
        {
          invTan: targetInvTan,
          duration: 1.15,
          ease: 'power3.inOut',
          onUpdate: () => {
            this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(1 / fovState.invTan));
            this.camera.updateProjectionMatrix();
          },
          onComplete: () => {
            this.camera.fov = this.defaultFov;
            this.camera.updateProjectionMatrix();
          },
        },
        0,
      );

    // ... el resto de playStep4To3D (pasos 2, 3, 4 y 5) queda igual

    // 2. Show floors only on active/walkable vertices
    animTl.to(
      this.floorMeshes.map((f) => f.material),
      { opacity: 1, duration: 0.45, stagger: 0.01 },
      '-=0.35',
    );
    animTl.to(
      this.floorMeshes.map((f) => f.scale),
      { x: 1, z: 1, duration: 0.45, stagger: 0.01, ease: 'back.out(1.4)' },
      '<',
    );

    // 3. Grow walls smoothly from the floor
    animTl.to(
      this.wallMeshes.map((w) => w.scale),
      { y: 1, duration: 0.7, stagger: 0.004, ease: 'power2.out' },
      '-=0.15',
    );

    // 4. Brief zoom into one representative cell (edge = open, no edge = wall)
    animTl
      .to(this.camera.position, {
        x: rx + 3.4,
        y: 4.8,
        z: rz + 4.2,
        duration: 1.0,
        ease: 'power2.inOut',
      })
      .to(this.lookTarget, { x: rx, y: 0.8, z: rz, duration: 1.0, ease: 'power2.inOut' }, '<')
      .to({}, { duration: 1.1 })
      // 5. Pull back smoothly to orbit the entire 3D labyrinth
      // 5. Pull back smoothly to the exact starting camera pose
      .to(this.camera.position, {
        x: this.initialCameraPos.x,
        y: this.initialCameraPos.y,
        z: this.initialCameraPos.z,
        duration: 1.35,
        ease: 'power2.inOut',
      })
      .to(
        this.lookTarget,
        {
          x: this.initialLookTarget.x,
          y: this.initialLookTarget.y,
          z: this.initialLookTarget.z,
          duration: 1.35,
          ease: 'power2.inOut',
        },
        '<',
      );

    this._runStepTimeline(4, animTl, {
      pauseBefore: this.autoAdvance ? this.dotPause : 0,
      onUpdate: () => {
        this.camera.lookAt(this.lookTarget);
      },
      onComplete: () => {
        this.isPlaying = false;
        this.onStepChange(4, false);
        if (this.autoAdvance && !this.disposed) {
          this.onFinishToHero();
        } else {
          this.orbitActive = true;
        }
      },
    });
    this.onStepChange(4, true);
  }

  enterOrbit() {
    this._killTimeline();
    this._setFovInstant(this.defaultFov);
    this.currentStep = 4;
    this.rootGroup.visible = true;
    this.visLight.visible = true;
    this.scene.background = new THREE.Color(VIS_COLORS.bg);
    this.scene.fog = null;

    const span = this.maze.size * CELL_SIZE;
    const orbitRadius = span * 0.92 + 5;
    const orbitY = span * 0.65 + 4;

    gsap.to(this.camera.position, {
      x: this.center + Math.cos(this.orbitAngle) * orbitRadius,
      y: orbitY,
      z: this.center + Math.sin(this.orbitAngle) * orbitRadius,
      duration: 0.95,
      ease: 'power2.inOut',
      onComplete: () => {
        this.orbitActive = true;
      },
    });
    gsap.to(this.lookTarget, {
      x: this.center,
      y: 0.8,
      z: this.center,
      duration: 0.95,
      ease: 'power2.inOut',
    });
    this.onStepChange(4, false);
  }

  hideForExplore() {
    this._killTimeline();
    this._setFovInstant(this.defaultFov);
    this.currentStep = 5;
    this.rootGroup.visible = false;
    this.visLight.visible = false;
    this.onStepChange(5, false);
  }

  togglePlay() {
    if (!this.timeline || this.timeline.progress() >= 1) {
      if (this.currentStep === 1) {
        this.autoAdvance = true;
        this.goToStep1(false, true);
      } else if (this.currentStep === 2) {
        this.autoAdvance = true;
        this.playStep3RoomsAndHoles();
      } else if (this.currentStep === 3) {
        this.autoAdvance = true;
        this.playStep4To3D(false);
      } else {
        this.autoAdvance = true;
        this.goToStep1(true, true);
      }
      return;
    }
    if (this.timeline.paused()) {
      this.timeline.resume();
      this.isPlaying = true;
      this.autoAdvance = true;
    } else {
      this.timeline.pause();
      this.isPlaying = false;
    }
    this.onStepChange(this.currentStep, this.isPlaying);
  }

  prevStep() {
    this.autoAdvance = true;
    if (this.currentStep <= 1) this.goToStep1(false, true);
    else if (this.currentStep === 2) this.goToStep1(false, true);
    else if (this.currentStep === 3) this.playStep2DFS();
    else this.playStep3RoomsAndHoles();
  }

  nextStep() {
    this.autoAdvance = false;
    if (this.currentStep === 1) this.playStep2DFS();
    else if (this.currentStep === 2) this.playStep3RoomsAndHoles();
    else if (this.currentStep === 3) this.playStep4To3D(false);
    else if (this.currentStep === 4) this.onFinishToHero();
  }

  jumpTo3D() {
    this.autoAdvance = false;
    this.playStep4To3D(true);
  }

  restart() {
    this.autoAdvance = false;
    this.goToStep1(true);
  }

  update(dt) {
    if (this.disposed) return;
    if (this.orbitActive) {
      this.spinGroup.rotation.y += dt * 0.22;
    }
  }

  dispose() {
    this.disposed = true;
    this._killTimeline();
    this._setFovInstant(this.defaultFov);
    this.scene.remove(this.rootGroup);
    this.scene.remove(this.visLight);
  }
}
