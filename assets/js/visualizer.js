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
    this.edgeWallMeshes = new Map();
    this.outerWallMeshes = [];
    this.floorMeshes = [];
    this.wallMeshes = [];
    this.orbitAngle = 0.65;
    this.orbitActive = false;
    this.currentStep = 1;
    this.isPlaying = false;
    this.autoAdvance = Boolean(options.autoAdvance);
    this.timeline = null;
    this.disposed = false;

    this._buildReusableObjects();
    scene.add(this.rootGroup);
    const shouldAutoSetCamera = !options.preserveCamera;
    if (this.autoAdvance) {
      this.goToStep1(shouldAutoSetCamera, true);
    } else {
      this.goToStep1(shouldAutoSetCamera, false);
    }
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
    const edgeGeo = new THREE.BoxGeometry(CELL_SIZE - 0.5, 0.14, 0.14);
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
        if (x + 1 < size) pairs.push([x * CELL_SIZE + CELL_SIZE / 2, z * CELL_SIZE, 0, v + 1]);
        if (z + 1 < size)
          pairs.push([x * CELL_SIZE, z * CELL_SIZE + CELL_SIZE / 2, Math.PI / 2, v + size]);

        for (const [ex, ez, rotY, w] of pairs) {
          const mat = new THREE.MeshStandardMaterial({
            color: VIS_COLORS.edge,
            emissive: VIS_COLORS.edge,
            emissiveIntensity: 0.35,
            roughness: 0.35,
            transparent: true,
            opacity: 1,
          });
          const mesh = new THREE.Mesh(edgeGeo, mat);
          mesh.position.set(ex, 0.12, ez);
          mesh.rotation.y = rotY;
          this.content.add(mesh);
          this.edgeMeshes.set(edgeKey(v, w), mesh);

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

  goToStep1(autoSetCamera = true, playAuto = false) {
    if (autoSetCamera) {
      this._killTimeline();
      this._setFovInstant(this.defaultFov);
      this.camera.position.copy(this.initialCameraPos);
      this.camera.quaternion.copy(this.initialCameraQuat);
      this.lookTarget.copy(this.initialLookTarget);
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
    this.rootGroup.rotation.order = 'YXZ';
    this.rootGroup.rotation.set(this.targetRotX, this.cameraAngleY, 0);
    this.spinGroup.rotation.set(0, this.targetSpinY, 0);

    this.onProgress(1, this.isPlaying, 0.05);
    this.onStepChange(1, this.isPlaying);

    if (playAuto) {
      // Start from the midpoint quaternion (facing viewer cenitally) and transparent,
      // then finish slerping to targetQuat while fading in
      const fadeMats = [
        ...this.vertexMeshes.map((m) => m.material),
        ...[...this.edgeMeshes.values()].map((m) => m.material),
        ...this.outerWallMeshes.map((m) => m.material),
      ];
      for (const m of fadeMats) {
        m.transparent = true;
        m.opacity = 0;
      }

      const tl = gsap.timeline({
        onUpdate: () => {
          this.onProgress(1, true, 0.02 + tl.progress() * 0.23);
        },
        onComplete: () => {
          if (this.autoAdvance && !this.disposed) {
            this.playStep2DFS();
          }
        },
      });
      this.rootGroup.rotation.order = 'YXZ';
      this.rootGroup.rotation.set(this.targetRotX, this.cameraAngleY, 0);
      this.spinGroup.rotation.set(0, this.targetSpinY, 0);
      this._addDollyZoomToTimeline(tl, this.dollyFov, 0.75, 0);
      tl.to(fadeMats, { opacity: 1, duration: 0.65, ease: 'power2.out' }, 0).to(
        {},
        { duration: 3.0 },
      );
      this.timeline = tl;
    }
  }

  playStep2DFS() {
    this._killTimeline();
    this.currentStep = 2;
    this.isPlaying = true;

    this._resetVisualState();

    const tl = gsap.timeline({
      onUpdate: () => {
        this.onProgress(2, !tl.paused(), 0.25 + tl.progress() * 0.25);
      },
      onComplete: () => {
        if (this.autoAdvance && !this.disposed) {
          this.playStep3RoomsAndHoles();
          return;
        }
        this.isPlaying = false;
        this.onProgress(2, false, 0.5);
        this.onStepChange(2, false);
      },
    });
    this.timeline = tl;

    if (Math.abs(this.camera.fov - this.dollyFov) > 0.01) {
      this._addDollyZoomToTimeline(tl, this.dollyFov, 0.75, 0);
    }

    const dfsSteps = this.maze.grafo.pasos.filter(
      (p) => p.tipo === 'visitar_vertice' || (p.tipo === 'eliminar_arista' && p.fase === 'dfs'),
    );

    const stepDur = Math.max(0.09, Math.min(0.22, 6.0 / Math.max(1, dfsSteps.length)));
    let prevVertex = null;

    for (const p of dfsSteps) {
      if (p.tipo === 'visitar_vertice') {
        const vm = this.vertexMeshes[p.v];
        const prev = prevVertex;
        tl.to(
          vm.scale,
          {
            x: 1.38,
            y: 1.38,
            z: 1.38,
            duration: stepDur,
            onStart: () => {
              if (prev && prev !== vm) {
                this._setVertexColor(prev, VIS_COLORS.vertex);
                prev.material.emissiveIntensity = 0.25;
                gsap.to(prev.scale, { x: 1, y: 1, z: 1, duration: stepDur });
              }
              this._setVertexColor(vm, VIS_COLORS.current);
              vm.material.emissiveIntensity = 0.9;
            },
          },
          '>',
        );
        prevVertex = vm;
      } else if (p.tipo === 'eliminar_arista') {
        const key = edgeKey(p.v, p.w);
        const em = this.edgeMeshes.get(key);
        const ew = this.edgeWallMeshes.get(key);
        if (!em) continue;
        tl.to(
          em.material,
          {
            opacity: 0.95,
            duration: stepDur * 0.55,
            onStart: () => {
              this._setEdgeColor(em, VIS_COLORS.danger);
              em.material.emissiveIntensity = 0.95;
            },
          },
          '>',
        ).to(em.material, {
          opacity: 0,
          duration: stepDur * 0.85,
          onStart: () => {
            if (ew) {
              gsap.to(ew.scale, {
                y: 1,
                duration: Math.max(0.18, stepDur * 1.1),
                ease: 'power2.out',
              });
            }
          },
          onComplete: () => {
            em.visible = false;
          },
        });
      }
    }

    if (prevVertex) {
      tl.to(prevVertex.scale, {
        x: 1,
        y: 1,
        z: 1,
        duration: 0.3,
        onComplete: () => {
          this._setVertexColor(prevVertex, VIS_COLORS.vertex);
          prevVertex.material.emissiveIntensity = 0.25;
        },
      });
    }
    if (this.autoAdvance) {
      tl.to({}, { duration: 3.0 });
    }

    this.onStepChange(2, true);
  }

  playStep3RoomsAndHoles() {
    this._killTimeline();
    this.currentStep = 3;
    this.isPlaying = true;

    this._resetVisualState();
    this._applyStepsInstant((p) => p.tipo === 'eliminar_arista' && p.fase === 'dfs');

    const tl = gsap.timeline({
      onUpdate: () => {
        this.onProgress(3, !tl.paused(), 0.5 + tl.progress() * 0.25);
      },
      onComplete: () => {
        if (this.autoAdvance && !this.disposed) {
          this.playStep4To3D(false);
          return;
        }
        this.isPlaying = false;
        this.onProgress(3, false, 0.75);
        this.onStepChange(3, false);
      },
    });
    this.timeline = tl;

    const roomAndHoleSteps = this.maze.grafo.pasos.filter(
      (p) =>
        p.tipo === 'agregar_arista' ||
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
        tl.to(
          em.material,
          {
            opacity: 1,
            duration: 0.22,
            onStart: () => {
              em.visible = true;
              em.scale.set(0.1, 1, 1);
              this._setEdgeColor(em, VIS_COLORS.edge);
              em.material.emissiveIntensity = 0.85;
              gsap.to(em.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'power2.out' });
              if (ew) {
                gsap.to(ew.scale, { y: 0, duration: 0.22, ease: 'power2.in' });
              }
            },
          },
          '>',
        );
      } else if (p.tipo === 'probar_hueco') {
        const vm = this.vertexMeshes[p.v];
        if (!vm) continue;
        tl.to(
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
        tl.to(vm.scale, {
          x: 1.55,
          y: 1.55,
          z: 1.55,
          duration: 0.16,
          onStart: () => {
            this._setVertexColor(vm, VIS_COLORS.danger);
            vm.material.emissiveIntensity = 1.0;
          },
        }).to(vm.scale, {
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
          tl.to(
            vm.material,
            {
              opacity: 0.18,
              emissiveIntensity: 0,
              duration: 0.3,
              onStart: () => {
                this._setVertexColor(vm, VIS_COLORS.hole);
                gsap.to(vm.scale, { x: 0.55, y: 0.55, z: 0.55, duration: 0.3 });
                if (Array.isArray(p.vecinos)) {
                  for (const w of p.vecinos) {
                    const em = this.edgeMeshes.get(edgeKey(p.v, w));
                    if (em) {
                      this._setEdgeColor(em, VIS_COLORS.danger);
                      gsap.to(em.material, {
                        opacity: 0,
                        duration: 0.25,
                        onComplete: () => {
                          em.visible = false;
                        },
                      });
                    }
                  }
                }
              },
            },
            '>',
          );
        }
      }
    }

    if (this.autoAdvance) {
      tl.to({}, { duration: 3.0 });
    }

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
          const dist =
            state.visibleHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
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

    const tl = gsap.timeline({
      onUpdate: () => {
        this.camera.lookAt(this.lookTarget);
        this.onProgress(4, !tl.paused(), 0.75 + tl.progress() * 0.25);
      },
      onComplete: () => {
        this.isPlaying = false;
        this.onProgress(4, false, 1.0);
        this.onStepChange(4, false);
        if (this.autoAdvance && !this.disposed) {
          this.onFinishToHero();
        } else {
          this.orbitActive = true;
        }
      },
    });
    this.timeline = tl;

    const fovState = {
      invTan: 1 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)),
    };
    const targetInvTan = 1 / Math.tan(THREE.MathUtils.degToRad(this.defaultFov / 2));

    // 1. Acostar el grafo al plano XZ y alinear ambos ejes Y con el mundo
    tl.to(this.rootGroup.rotation, { x: 0, y: 0, duration: 1.15, ease: 'power3.inOut' }, 0)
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
    tl.to(
      this.floorMeshes.map((f) => f.material),
      { opacity: 1, duration: 0.45, stagger: 0.01 },
      '-=0.35',
    );
    tl.to(
      this.floorMeshes.map((f) => f.scale),
      { x: 1, z: 1, duration: 0.45, stagger: 0.01, ease: 'back.out(1.4)' },
      '<',
    );

    // 3. Grow walls smoothly from the floor
    tl.to(
      this.wallMeshes.map((w) => w.scale),
      { y: 1, duration: 0.7, stagger: 0.004, ease: 'power2.out' },
      '-=0.15',
    );

    // 4. Brief zoom into one representative cell (edge = open, no edge = wall)
    tl.to(this.camera.position, {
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
      )
      .to({}, { duration: 3.0 });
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
    if (!this.timeline) {
      if (this.currentStep === 1) {
        this.autoAdvance = true;
        this.playStep2DFS();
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
    this.autoAdvance = false;
    if (this.currentStep <= 1) this.goToStep1(true, false);
    else if (this.currentStep === 2) this.goToStep1(true, false);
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
