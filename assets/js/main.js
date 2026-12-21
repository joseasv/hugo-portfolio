import * as THREE from 'three';
import { DIRS, generateLabyrinth } from './Labyrinth3D.js';
import { CELL_SIZE, buildDungeonScene } from './scene-builder.js';

const rootEl = document.getElementById('dungeon-app');
if (rootEl) {
  initDungeonApp(rootEl);
}

async function initDungeonApp(app) {
  const indexUrl = app.dataset.indexUrl;
  const modelsBase = app.dataset.modelsBase;
  const canvasWrap = document.getElementById('viewport-3d');
  const automapEl = document.getElementById('automap-grid');
  const mapDock = document.getElementById('map-dock');
  const mobileMapToggle = document.getElementById('mobile-map-toggle');
  const promptBtn = document.getElementById('interact-prompt');
  const promptLabel = document.getElementById('interact-prompt-label');
  const chronicleBody = document.getElementById('chronicle-body');
  const chronicleDrawer = document.getElementById('chronicle-drawer');
  const exploredCounter = document.getElementById('explored-counter');
  const exploredCounterBadge = document.getElementById('explored-counter-badge');
  const modeToggleBtn = document.getElementById('mode-toggle');
  const regenBtn = document.getElementById('regen-maze');
  const closeDrawerBtn = document.getElementById('close-chronicle');
  const openIndexBtn = document.getElementById('open-index-btn');
  const touchHintEl = document.getElementById('touch-hint');
  const revealToastEl = document.getElementById('reveal-toast');

  const i18n = {
    openPrompt: app.dataset.i18nOpen || 'Open',
    modeDay: app.dataset.i18nDay || '3D Labyrinth',
    modeClassic: app.dataset.i18nClassic || 'Classic Mode',
    fullPage: app.dataset.i18nFullPage || 'Full page',
    slidesHtml: app.dataset.i18nSlidesHtml || 'Slides (HTML)',
    slidesPdf: app.dataset.i18nSlidesPdf || 'Slides (PDF)',
    slidesPending: app.dataset.i18nSlidesPending || 'Slides coming soon',
    watchVideo: app.dataset.i18nVideo || 'Watch video',
    playGame: app.dataset.i18nPlay || 'Play / View',
    viewRepo: app.dataset.i18nRepo || 'Source code',
    downloadCv: app.dataset.i18nDownloadCv || 'Download CV (PDF)',
    jobMain: app.dataset.i18nJobMain || 'Main Job',
    jobSub: app.dataset.i18nJobSub || 'Sub-Job',
  };

  let data = { nodes: [], cvPdf: '', jobPrimary: '', jobSecondary: '' };
  try {
    const res = await fetch(indexUrl);
    if (res.ok) data = await res.json();
  } catch (err) {
    console.error('Failed to load Hugo index.json', err);
  }

  // Three.js Renderer + Camera + Scene
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  canvasWrap.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 140);
  const scene = new THREE.Scene();

  let maze = null;
  let sceneHandle = null;
  let isClassicMode = localStorage.getItem('render-mode') === 'classic';
  let itemsRevealed = false;
  let toastTimer = 0;

  function isNodeVisible(node) {
    return Boolean(node && (node.kind === 'cv' || itemsRevealed));
  }

  function showRevealToast() {
    if (!revealToastEl) return;
    revealToastEl.hidden = false;
    revealToastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      revealToastEl.classList.remove('is-visible');
      revealToastEl.hidden = true;
    }, 5000);
  }

  function revealSecondaryNodes() {
    if (itemsRevealed) return;
    itemsRevealed = true;
    if (sceneHandle?.revealAll) sceneHandle.revealAll();
    renderAutomap();
    updatePrompt();
    showRevealToast();
  }

  const player = {
    x: 3,
    z: 5,
    dir: 0,
    camX: 3 * CELL_SIZE,
    camZ: 5 * CELL_SIZE + 0.85,
    camYaw: 0,
    targetX: 3 * CELL_SIZE,
    targetZ: 5 * CELL_SIZE + 0.85,
    targetYaw: 0,
  };

  const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function dismissTouchHint() {
    if (touchHintEl) touchHintEl.classList.add('is-dismissed');
  }

  function setClassicMode(classic) {
    isClassicMode = classic;
    document.documentElement.dataset.renderMode = classic ? 'classic' : 'daylight';
    try {
      localStorage.setItem('render-mode', classic ? 'classic' : 'daylight');
    } catch {}
    if (modeToggleBtn) {
      modeToggleBtn.setAttribute('aria-pressed', String(classic));
      modeToggleBtn.textContent = classic ? i18n.modeDay : i18n.modeClassic;
    }
    if (sceneHandle) {
      sceneHandle.setClassicMode(classic);
    }
  }

  function computeCameraTarget(x, z, dir) {
    const yaw = -dir * (Math.PI / 2);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const backOffset = 0.85;
    return {
      cx: x * CELL_SIZE - fx * backOffset,
      cz: z * CELL_SIZE - fz * backOffset,
      yaw,
    };
  }

  function syncPlayerTarget(snap = false) {
    const { cx, cz, yaw } = computeCameraTarget(player.x, player.z, player.dir);
    player.targetX = cx;
    player.targetZ = cz;

    let delta = (yaw - player.camYaw) % (Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    player.targetYaw = player.camYaw + delta;

    if (snap || isClassicMode || reduceMotionQuery.matches) {
      player.camX = player.targetX;
      player.camZ = player.targetZ;
      player.camYaw = player.targetYaw;
    }
  }

  function renderAutomap() {
    if (!automapEl || !maze) return;
    automapEl.innerHTML = '';

    const VIEW_SIZE = 5;
    automapEl.style.setProperty('--grid-size', String(VIEW_SIZE));

    // Ventana fija de 5x5 centrada en el jugador (cuando el laberinto es > 5x5)
    const half = Math.floor(VIEW_SIZE / 2);
    const maxStart = Math.max(0, maze.size - VIEW_SIZE);
    const startX = Math.max(0, Math.min(maxStart, player.x - half));
    const startZ = Math.max(0, Math.min(maxStart, player.z - half));

    const visitedCount = maze.walkableCells.filter((c) => c.visited).length;

    for (let rz = 0; rz < VIEW_SIZE; rz++) {
      for (let rx = 0; rx < VIEW_SIZE; rx++) {
        const x = startX + rx;
        const z = startZ + rz;
        const cell = maze.grid[z]?.[x];

        if (!cell || !cell.isWalkable) {
          const wallEl = document.createElement('div');
          wallEl.className = 'map-cell is-wall';
          automapEl.appendChild(wallEl);
          continue;
        }

        const isAdjacentToVisited =
          !cell.visited &&
          DIRS.some((d) => {
            if (!(cell.openMask & d.bit)) return false;
            const nb = maze.grid[z + d.dz]?.[x + d.dx];
            return Boolean(nb?.visited);
          });

        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'map-cell is-floor';

        if (cell.visited) {
          el.classList.add('is-visited');
          if (cell.courtyard) el.classList.add('is-courtyard');
          if (!(cell.openMask & 1)) el.classList.add('w-n');
          if (!(cell.openMask & 2)) el.classList.add('w-e');
          if (!(cell.openMask & 4)) el.classList.add('w-s');
          if (!(cell.openMask & 8)) el.classList.add('w-w');
        } else if (isAdjacentToVisited) {
          el.classList.add('is-reachable');
        } else {
          el.classList.add('is-unexplored');
        }

        if (cell.x === player.x && cell.z === player.z) {
          el.classList.add('is-player');
          el.dataset.dir = String(player.dir);
        }

        // Solo el cristal amarillo (CV) aparece al iniciar; los otros 3 se revelan al verlo
        if (cell.node && isNodeVisible(cell.node)) {
          el.classList.add('has-node', `node-${cell.node.kind}`);
          if (cell.opened) el.classList.add('is-opened');
          el.title = cell.node.title;
          el.setAttribute('aria-label', cell.node.title);
        } else {
          el.setAttribute('aria-label', `(${x}, ${z})`);
        }

        el.addEventListener('click', () => {
          warpToCell(cell, isNodeVisible(cell.node));
          if (mapDock && mobileMapToggle) {
            mapDock.classList.remove('is-mobile-open');
            mobileMapToggle.setAttribute('aria-expanded', 'false');
          }
        });

        automapEl.appendChild(el);
      }
    }

    const ratio = `${visitedCount}/${maze.walkableCells.length}`;
    if (exploredCounter) exploredCounter.textContent = ratio;
    if (exploredCounterBadge) exploredCounterBadge.textContent = ratio;
  }

  function getTargetNodeCell() {
    const curr = maze.grid[player.z]?.[player.x];
    if (curr?.node && isNodeVisible(curr.node)) return curr;
    const d = DIRS[player.dir];
    if (curr && curr.openMask & d.bit) {
      const front = maze.grid[player.z + d.dz]?.[player.x + d.dx];
      if (front?.node && isNodeVisible(front.node)) return front;
    }
    return null;
  }

  function updatePrompt() {
    if (!promptBtn || !promptLabel) return;
    const target = getTargetNodeCell();
    if (target) {
      promptBtn.hidden = false;
      promptLabel.textContent = `${i18n.openPrompt}: ${target.node.title}`;
    } else {
      promptBtn.hidden = true;
    }
  }

  function renderChronicle(node, includeDirectory = false) {
    if (!chronicleBody) return;

    const actions = [];
    if (node.pdfUrl) {
      actions.push(
        `<a class="btn btn-primary" href="${escapeAttr(node.pdfUrl)}" download>${escapeHtml(i18n.downloadCv)}</a>`,
      );
    }
    if (node.slidesHtml) {
      actions.push(
        `<a class="btn btn-primary" href="${escapeAttr(node.slidesHtml)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.slidesHtml)}</a>`,
      );
    }
    if (node.slidesPdf) {
      actions.push(
        `<a class="btn" href="${escapeAttr(node.slidesPdf)}" download>${escapeHtml(i18n.slidesPdf)}</a>`,
      );
    }
    if (node.externalUrl) {
      actions.push(
        `<a class="btn btn-primary" href="${escapeAttr(node.externalUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.externalLabel || i18n.playGame)}</a>`,
      );
    }
    if (node.videoUrl) {
      actions.push(
        `<a class="btn" href="${escapeAttr(node.videoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.watchVideo)}</a>`,
      );
    }
    if (node.repoUrl) {
      actions.push(
        `<a class="btn" href="${escapeAttr(node.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.viewRepo)}</a>`,
      );
    }
    if (node.url) {
      actions.push(
        `<a class="btn" href="${escapeAttr(node.url)}">${escapeHtml(i18n.fullPage)} →</a>`,
      );
    }

    const stackHtml =
      Array.isArray(node.stack) && node.stack.length
        ? `<div class="badge-row">${node.stack.map((s) => `<span class="badge">${escapeHtml(s)}</span>`).join('')}</div>`
        : '';

    const imgHtml = node.image
      ? `<img class="chronicle-img" src="${escapeAttr(node.image)}" alt="${escapeAttr(node.title)}" loading="lazy">`
      : '';

    const jobsBox =
      node.kind === 'cv'
        ? `
        <div class="job-card">
          <div class="job-row"><span>${escapeHtml(i18n.jobMain)}</span><strong>${escapeHtml(data.jobPrimary)}</strong></div>
          <div class="job-row"><span>${escapeHtml(i18n.jobSub)}</span><strong>${escapeHtml(data.jobSecondary)}</strong></div>
        </div>
      `
        : '';

    const subItemsHtml =
      Array.isArray(node.subItems) && node.subItems.length
        ? `
          <div class="chronicle-subitems">
            ${node.subItemsTitle ? `<h3 class="subitems-heading">${escapeHtml(node.subItemsTitle)}</h3>` : ''}
            ${node.subItems
              .map((item) => {
                const itemActions = [];
                if (item.externalUrl) {
                  itemActions.push(
                    `<a class="btn btn-sm btn-primary" href="${escapeAttr(item.externalUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.externalLabel || i18n.playGame)}</a>`,
                  );
                }
                if (item.slidesHtml) {
                  itemActions.push(
                    `<a class="btn btn-sm btn-primary" href="${escapeAttr(item.slidesHtml)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.slidesHtml)}</a>`,
                  );
                }
                if (item.slidesPdf) {
                  itemActions.push(
                    `<a class="btn btn-sm" href="${escapeAttr(item.slidesPdf)}" download>${escapeHtml(i18n.slidesPdf)}</a>`,
                  );
                }
                if (item.videoUrl) {
                  itemActions.push(
                    `<a class="btn btn-sm" href="${escapeAttr(item.videoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.watchVideo)}</a>`,
                  );
                }
                if (item.repoUrl) {
                  itemActions.push(
                    `<a class="btn btn-sm" href="${escapeAttr(item.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i18n.viewRepo)}</a>`,
                  );
                }
                if (item.url) {
                  itemActions.push(
                    `<a class="btn btn-sm" href="${escapeAttr(item.url)}">${escapeHtml(i18n.fullPage)} →</a>`,
                  );
                }
                const itemStack =
                  Array.isArray(item.stack) && item.stack.length
                    ? `<div class="badge-row">${item.stack.map((s) => `<span class="badge">${escapeHtml(s)}</span>`).join('')}</div>`
                    : '';
                return `
                  <article class="subitem-card">
                    ${item.image ? `<img class="subitem-img" src="${escapeAttr(item.image)}" alt="${escapeAttr(item.title)}" loading="lazy">` : ''}
                    <h4>${escapeHtml(item.title)}</h4>
                    ${item.subtitle ? `<p class="subitem-sub">${escapeHtml(item.subtitle)}</p>` : ''}
                    <p>${escapeHtml(item.summary || '')}</p>
                    ${itemStack}
                    <div class="chronicle-actions">${itemActions.join('')}</div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    const dirItems = includeDirectory
      ? `<div class="quick-directory" id="modal-directory"></div>`
      : '';

    chronicleBody.innerHTML = `
      <div class="badge-row">
        <span class="badge badge-accent">${escapeHtml(node.badge)}</span>
      </div>
      <h2>${escapeHtml(node.title)}</h2>
      ${node.subtitle ? `<p class="chronicle-sub">${escapeHtml(node.subtitle)}</p>` : ''}
      ${jobsBox}
      ${imgHtml}
      ${stackHtml}
      <div class="chronicle-prose">${node.bodyHtml || `<p>${escapeHtml(node.summary || '')}</p>`}</div>
      ${subItemsHtml}
      <div class="chronicle-actions">${actions.join('')}</div>
      ${dirItems}
    `;

    if (includeDirectory) {
      const dirEl = document.getElementById('modal-directory');
      if (dirEl && maze) {
        for (const cell of maze.walkableCells) {
          if (!cell.node || !isNodeVisible(cell.node)) continue;
          const n = cell.node;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dir-item';
          btn.innerHTML = `
            <span class="dir-badge">${escapeHtml(n.badge)}</span>
            <strong>${escapeHtml(n.title)}</strong>
          `;
          btn.addEventListener('click', () => warpToCell(cell, true));
          dirEl.appendChild(btn);
        }
      }
    }

    if (chronicleDrawer) chronicleDrawer.classList.add('is-open');
  }

  function openCell(cell) {
    if (!cell?.node || !isNodeVisible(cell.node)) return;
    cell.opened = true;
    cell.visited = true;
    renderChronicle(cell.node, false);
    if (cell.node.kind === 'cv') {
      revealSecondaryNodes();
    } else {
      renderAutomap();
    }
  }

  function warpToCell(cell, shouldOpen = false) {
    if (!cell?.isWalkable) return;
    player.x = cell.x;
    player.z = cell.z;
    const openDir = [0, 1, 2, 3].find((d) => cell.openMask & DIRS[d].bit);
    if (openDir !== undefined && !cell.node) {
      player.dir = openDir;
    }
    cell.visited = true;
    syncPlayerTarget(false);
    renderAutomap();
    updatePrompt();
    if (shouldOpen && cell.node) {
      openCell(cell);
    }
  }

  function moveStep(deltaForward) {
    dismissTouchHint();
    const moveDir = deltaForward > 0 ? player.dir : (player.dir + 2) % 4;
    const curr = maze.grid[player.z][player.x];
    if (!(curr.openMask & DIRS[moveDir].bit)) return;

    const nx = player.x + DIRS[moveDir].dx;
    const nz = player.z + DIRS[moveDir].dz;
    const next = maze.grid[nz]?.[nx];
    if (!next?.isWalkable) return;

    player.x = nx;
    player.z = nz;
    next.visited = true;
    syncPlayerTarget(false);
    renderAutomap();
    updatePrompt();
  }

  function turn(deltaDir) {
    dismissTouchHint();
    player.dir = (player.dir + deltaDir + 4) % 4;
    syncPlayerTarget(false);
    renderAutomap();
    updatePrompt();
  }

  async function buildWorld() {
    while (scene.children.length > 0) {
      scene.remove(scene.children[0]);
    }
    itemsRevealed = false;
    if (revealToastEl) {
      clearTimeout(toastTimer);
      revealToastEl.classList.remove('is-visible');
      revealToastEl.hidden = true;
    }
    maze = generateLabyrinth(data.nodes);
    player.x = maze.start.x;
    player.z = maze.start.z;
    player.dir = maze.start.dir;

    sceneHandle = await buildDungeonScene(scene, maze, modelsBase);
    sceneHandle.setClassicMode(isClassicMode);
    syncPlayerTarget(true);
    renderAutomap();
    updatePrompt();
  }

  // Event bindings
  if (modeToggleBtn) {
    modeToggleBtn.addEventListener('click', () => setClassicMode(!isClassicMode));
  }
  if (regenBtn) {
    regenBtn.addEventListener('click', () => buildWorld());
  }
  if (mobileMapToggle && mapDock) {
    mobileMapToggle.addEventListener('click', () => {
      const open = mapDock.classList.toggle('is-mobile-open');
      mobileMapToggle.setAttribute('aria-expanded', String(open));
    });
  }
  if (promptBtn) {
    promptBtn.addEventListener('click', () => {
      const target = getTargetNodeCell();
      if (target) openCell(target);
    });
  }
  if (closeDrawerBtn && chronicleDrawer) {
    closeDrawerBtn.addEventListener('click', () => chronicleDrawer.classList.remove('is-open'));
  }
  if (openIndexBtn && chronicleDrawer) {
    openIndexBtn.addEventListener('click', () => {
      if (chronicleDrawer.classList.contains('is-open')) {
        chronicleDrawer.classList.remove('is-open');
        return;
      }
      const cvNode = data.nodes.find((n) => n.kind === 'cv') || data.nodes[0];
      if (cvNode) {
        renderChronicle(cvNode, true);
        revealSecondaryNodes();
      }
    });
  }

  document.querySelectorAll('[data-nav-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.navAction;
      if (act === 'forward') moveStep(1);
      else if (act === 'back') moveStep(-1);
      else if (act === 'left') turn(-1);
      else if (act === 'right') turn(1);
      else if (act === 'turn180') turn(2);
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    switch (e.key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        e.preventDefault();
        moveStep(1);
        break;
      case 'ArrowDown':
      case 's':
      case 'S':
        e.preventDefault();
        moveStep(-1);
        break;
      case 'ArrowLeft':
      case 'a':
      case 'A':
        e.preventDefault();
        turn(-1);
        break;
      case 'ArrowRight':
      case 'd':
      case 'D':
        e.preventDefault();
        turn(1);
        break;
      case 'e':
      case 'E':
      case 'Enter': {
        if (document.activeElement && document.activeElement.tagName === 'A') return;
        const target = getTargetNodeCell();
        if (target) {
          e.preventDefault();
          openCell(target);
        }
        break;
      }
      case 'Escape':
        if (chronicleDrawer) chronicleDrawer.classList.remove('is-open');
        break;
    }
  });

  function tryRaycastOpen(clientX, clientY) {
    if (!sceneHandle) return false;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    const targets = sceneHandle.interactives.filter((i) => i.revealed).map((i) => i.hitMesh);
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length > 0 && hits[0].distance < 10) {
      const cell = hits[0].object.userData.cell;
      if (cell) {
        warpToCell(cell, true);
        return true;
      }
    }
    return false;
  }

  // Touch Gestures on 3D Canvas:
  // - Tap -> open 3D object if tapped directly, otherwise move forward
  // - Swipe down -> step back (while facing forward)
  // - Swipe right -> turn right 90°
  // - Swipe left -> turn left 90°
  // - Swipe up -> move forward
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let lastTouchHandledAt = 0;

  renderer.domElement.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = performance.now();
    },
    { passive: true },
  );

  renderer.domElement.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      const dist = Math.hypot(dx, dy);
      const elapsed = performance.now() - touchStartTime;
      lastTouchHandledAt = performance.now();

      if (dist < 18 && elapsed < 350) {
        // Short tap: open chest if tapped, otherwise advance forward
        if (!tryRaycastOpen(t.clientX, t.clientY)) {
          moveStep(1);
        }
        return;
      }

      const threshold = 40;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx > threshold) turn(1);
        else if (dx < -threshold) turn(-1);
      } else {
        if (dy > threshold) moveStep(-1);
        else if (dy < -threshold) moveStep(1);
      }
    },
    { passive: true },
  );

  // Desktop mouse click on 3D chests/lecterns (ignores synthetic click right after touch)
  renderer.domElement.addEventListener('click', (e) => {
    if (performance.now() - lastTouchHandledAt < 450) return;
    tryRaycastOpen(e.clientX, e.clientY);
  });

  // Responsive canvas sizing
  function resizeCanvas() {
    const w = Math.max(1, canvasWrap.clientWidth);
    const h = Math.max(1, canvasWrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(canvasWrap);

  setClassicMode(isClassicMode);
  await buildWorld();
  resizeCanvas();

  let prevTime = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;

    const speed = 1 - Math.exp(-13 * dt);
    player.camX += (player.targetX - player.camX) * speed;
    player.camZ += (player.targetZ - player.camZ) * speed;
    player.camYaw += (player.targetYaw - player.camYaw) * speed;

    camera.position.set(player.camX, 1.56, player.camZ);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = player.camYaw;

    if (sceneHandle) {
      const t = now * 0.001;
      for (const item of sceneHandle.interactives) {
        if (item.modelCtrl?.lidDaylight) {
          const targetLidRot = item.cell.opened ? -1.15 : 0;
          const nextRot =
            item.modelCtrl.lidDaylight.rotation.x +
            (targetLidRot - item.modelCtrl.lidDaylight.rotation.x) * speed;
          item.modelCtrl.lidDaylight.rotation.x = nextRot;
          if (item.modelCtrl.lidClassic) {
            item.modelCtrl.lidClassic.rotation.x = nextRot;
          }
        }
        if (item.modelCtrl?.floatObj) {
          item.modelCtrl.floatObj.position.y =
            item.modelCtrl.baseY + Math.sin(t * 2.1 + item.cell.x) * 0.07;
          item.modelCtrl.floatObj.rotation.y += dt * 0.65;
        }
      }
      if (sceneHandle.motes && !isClassicMode && !reduceMotionQuery.matches) {
        sceneHandle.motes.position.y = Math.sin(t * 0.6) * 0.14;
      }
    }

    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}
