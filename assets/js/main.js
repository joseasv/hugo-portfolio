import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, TiltShiftEffect } from 'postprocessing';
import gsap from 'gsap';
import { DIRS, generateLabyrinth } from './Labyrinth3D.js';
import { CELL_SIZE, buildDungeonScene, createSkyDome } from './scene-builder.js';
import { GraphMazeVisualizer } from './visualizer.js';

const rootEl = document.getElementById('dungeon-app');
if (rootEl) {
  initDungeonApp(rootEl);
}

async function initDungeonApp(app) {
  const indexUrl = app.dataset.indexUrl;
  const modelsBase = app.dataset.modelsUrl;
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
  const regenBtn = document.getElementById('regen-maze');
  const closeDrawerBtn = document.getElementById('close-chronicle');
  const openIndexBtn = document.getElementById('open-index-btn');
  const touchHintEl = document.getElementById('touch-hint');
  const revealToastEl = document.getElementById('reveal-toast');
  const exploreHud = document.getElementById('explore-hud');
  const visHero = document.getElementById('vis-hero');
  const visHeroTopActions = document.getElementById('vis-hero-top-actions');
  const visStartBtn = document.getElementById('vis-start-btn');
  const visNewMazeBtn = document.getElementById('vis-new-maze-btn');
  const visHeroExploreBtn = document.getElementById('vis-hero-explore-btn');
  const visHeroSizeSelect = document.getElementById('vis-hero-size-select');
  const visPanel = document.getElementById('vis-panel');
  const visProgressFill = document.getElementById('vis-progress-fill');
  const visDots = Array.from(document.querySelectorAll('.vis-dot'));

  // Asegurar que exista el punto final (100% / paso 5) en la línea de progreso
  if (visDots.length > 0 && !visDots.some((d) => Number(d.dataset.stepDot) === 5)) {
    const templateDot = visDots[visDots.length - 1];
    const dotsContainer = templateDot.parentElement;
    if (dotsContainer) {
      const endDot = templateDot.cloneNode(false);
      endDot.dataset.stepDot = '5';
      endDot.classList.remove('is-active', 'is-complete');
      if (templateDot.style.insetInlineStart) {
        endDot.style.insetInlineStart = '100%';
      } else if (templateDot.style.left) {
        endDot.style.left = '100%';
      } else {
        endDot.style.insetInlineStart = '100%';
      }
      endDot.setAttribute('aria-label', 'Explorar');
      if (endDot.hasAttribute('title')) endDot.title = 'Explorar';
      dotsContainer.appendChild(endDot);
      visDots.push(endDot);
    }
  }
  const visStepTitle = document.getElementById('vis-step-title');
  const visStepDesc = document.getElementById('vis-step-desc');
  const visPrevBtn = document.getElementById('vis-prev-btn');
  const visPlayBtn = document.getElementById('vis-play-btn');
  const visNextBtn = document.getElementById('vis-next-btn');
  const visReturnBtn = document.getElementById('vis-return-btn');

  function findDirectChildOf(parent, el) {
    let cur = el;
    while (cur && cur.parentElement && cur.parentElement !== parent) {
      cur = cur.parentElement;
    }
    return cur && cur.parentElement === parent ? cur : null;
  }

  function setupVisCarousel() {
    if (!visPanel || !visStepTitle || !visStepDesc) return null;
    const titleRow = findDirectChildOf(visPanel, visStepTitle);
    const descRow = findDirectChildOf(visPanel, visStepDesc);
    if (!titleRow || !descRow) return null;
    if (titleRow.querySelector('button') || descRow.querySelector('button')) return null;

    const rawGap = getComputedStyle(visPanel).rowGap;
    const panelGap = rawGap && rawGap !== 'normal' ? rawGap : '0.55rem';

    const viewport = document.createElement('div');
    viewport.className = 'vis-carousel-viewport';
    viewport.style.position = 'relative';
    viewport.style.overflow = 'hidden';

    const slide = document.createElement('div');
    slide.className = 'vis-carousel-slide';
    slide.style.display = 'grid';
    slide.style.gap = panelGap;
    slide.style.willChange = 'transform, opacity';

    visPanel.insertBefore(viewport, titleRow);
    slide.appendChild(titleRow);
    if (descRow !== titleRow) {
      slide.appendChild(descRow);
    }
    viewport.appendChild(slide);

    return { viewport, slide, gap: panelGap };
  }

  const visCarousel = setupVisCarousel();
  let lastRenderedStep = null;
  let carouselTl = null;

  function clearVisCarousel() {
    if (carouselTl) {
      carouselTl.kill();
      carouselTl = null;
    }
    if (visCarousel) {
      visCarousel.viewport.querySelectorAll('.vis-carousel-ghost').forEach((el) => el.remove());
      visCarousel.viewport.style.height = '';
      gsap.set(visCarousel.slide, { xPercent: 0, opacity: 1 });
    }
  }

  function setVisCopyImmediate(info) {
    clearVisCarousel();
    if (visStepTitle) visStepTitle.textContent = info.title;
    if (visStepDesc) visStepDesc.textContent = info.desc;
  }

  function renderVisCopy(info, step, shouldAnimate) {
    if (!visCarousel || !shouldAnimate || reduceMotionQuery.matches) {
      setVisCopyImmediate(info);
      return;
    }

    const { viewport, slide, gap } = visCarousel;
    const dir = step > lastRenderedStep ? 1 : -1;
    const fromH = viewport.getBoundingClientRect().height || slide.offsetHeight;
    const startX = Number(gsap.getProperty(slide, 'xPercent')) || 0;
    const rawOp = Number(gsap.getProperty(slide, 'opacity'));
    const startOp = Number.isFinite(rawOp) ? rawOp : 1;

    if (carouselTl) {
      carouselTl.kill();
      carouselTl = null;
    }
    viewport.querySelectorAll('.vis-carousel-ghost').forEach((el) => el.remove());

    const ghost = slide.cloneNode(true);
    ghost.classList.add('vis-carousel-ghost');
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.position = 'absolute';
    ghost.style.insetBlockStart = '0';
    ghost.style.insetInline = '0';
    ghost.style.display = 'grid';
    ghost.style.gap = gap;
    ghost.style.pointerEvents = 'none';
    ghost.style.margin = '0';
    viewport.appendChild(ghost);
    gsap.set(ghost, { xPercent: startX, opacity: startOp });

    if (visStepTitle) visStepTitle.textContent = info.title;
    if (visStepDesc) visStepDesc.textContent = info.desc;
    gsap.set(slide, { xPercent: dir * 105, opacity: 0.15 });
    const toH = slide.offsetHeight;

    if (fromH > 0 && Math.abs(toH - fromH) > 0.5) {
      viewport.style.height = `${fromH}px`;
    }

    carouselTl = gsap.timeline({
      onComplete: () => {
        ghost.remove();
        viewport.style.height = '';
        gsap.set(slide, { xPercent: 0, opacity: 1 });
        carouselTl = null;
      },
    });

    carouselTl
      .to(ghost, { xPercent: -dir * 105, duration: 0.44, ease: 'power4.out' }, 0)
      .to(ghost, { opacity: 0, duration: 0.28, ease: 'power2.out' }, 0)
      .to(slide, { xPercent: 0, duration: 0.44, ease: 'power4.out' }, 0)
      .to(slide, { opacity: 1, duration: 0.3, ease: 'power2.out' }, 0);

    if (fromH > 0 && Math.abs(toH - fromH) > 0.5) {
      carouselTl.to(viewport, { height: toH, duration: 0.36, ease: 'power3.out' }, 0);
    }
  }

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

  const HERO_FOV = 62;
  const camera = new THREE.PerspectiveCamera(HERO_FOV, 1, 0.1, 800);
  const scene = new THREE.Scene();

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const tiltShiftEffect = new TiltShiftEffect({
    offset: 0.0,
    rotation: 0.0,
    focusArea: 0.72,
    feather: 0.15,
    resolutionScale: 0.5,
  });
  const tiltShiftPass = new EffectPass(camera, tiltShiftEffect);
  composer.addPass(tiltShiftPass);

  function setShaderMode(mode, instant = false) {
    const isDiorama = mode === 'diorama';
    const targetFeather = isDiorama ? 0.22 : 0.0;
    if (instant || reduceMotionQuery.matches) {
      tiltShiftEffect.feather = targetFeather;
      return;
    }
    gsap.to(tiltShiftEffect, { feather: targetFeather, duration: 0.6, ease: 'power2.inOut' });
  }

  function setGroupOpacity(group, opacity) {
    if (!group) return;
    group.traverse((obj) => {
      if (!obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        m.transparent = opacity < 0.999;
        m.opacity = opacity;
      }
    });
  }

  function getHeroCameraPose() {
    const center = ((maze.size - 1) * CELL_SIZE) / 2;
    const span = maze.size * CELL_SIZE;
    const radius = span * 0.92 + 7;
    const height = span * 0.68 + 5;
    return {
      pos: new THREE.Vector3(
        center + Math.cos(heroOrbitAngle) * radius,
        height,
        center + Math.sin(heroOrbitAngle) * radius,
      ),
      target: new THREE.Vector3(center, -7.8, center),
    };
  }

  function setHeroCamera() {
    if (!maze) return;
    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(camera.rotation);
    gsap.killTweensOf(camera, 'fov');
    camera.fov = HERO_FOV;
    camera.updateProjectionMatrix();
    const { pos, target } = getHeroCameraPose();
    camera.position.copy(pos);
    camera.lookAt(target);
  }

  let maze = null;
  let sceneHandle = null;
  let visualizer = null;
  let dungeonGroup = null;
  let dungeonSpin = null;
  let skyDome = null;
  let currentSize = 5;
  let isExploring = false;
  let isHeroOrbit = true;
  let heroOrbitAngle = 0.65;
  let itemsRevealed = false;
  let toastTimer = 0;

  const STEP_COPY = {
    1: {
      badge: 'Paso 1 / 5',
      title: 'Grafo malla',
      desc: 'Primero creo una estructura abstracta llamada grafo compuesta de puntos (Futuras celdas del laberinto) y líneas (Caminos libres entre celdas). Las líneas conectan dos puntos para formar una malla.',
    },
    2: {
      badge: 'Paso 2 / 5',
      title: 'Recorrido en profundidad aleatorio',
      desc: 'Un algoritmo básico de grafos, el recorrido en profundidad, va a visitar cada punto desde un origen. Al visitar un punto visitado previamente, se elimina esa línea.',
    },
    3: {
      badge: 'Paso 3 / 5',
      title: 'Sala y espacios vacíos',
      desc: 'Para que el laberinto sea más interesante, se agrega una sala 3x3, es decir, se vuelven a agregar líneas. Luego, intento quitar 2 puntos aleatorios para agregar espacios vacíos.',
    },
    4: {
      badge: 'Paso 4 / 5',
      title: 'Transformación a 3D',
      desc: 'Por último, el grafo se agrega una escena 3D y se acuesta al plano XZ: donde hay una línea hay paso abierto y donde no hay líneas crece una pared.',
    },
    5: {
      badge: 'Paso 5 / 5',
      title: 'Explorar',
      desc: 'Modo primera persona (dungeon crawler).',
    },
  };

  function syncSizeSelects(size) {
    const val = String(size);
    if (visHeroSizeSelect && visHeroSizeSelect.value !== val) visHeroSizeSelect.value = val;
  }

  function updateProgressUI(step, playing, progress01) {
    const pct = Math.max(0, Math.min(100, (progress01 || 0) * 100));
    if (visProgressFill) visProgressFill.style.inlineSize = `${pct}%`;
    const isAtEnd = pct >= 99.9 || step >= 5;
    for (const dot of visDots) {
      const s = Number(dot.dataset.stepDot);
      dot.classList.toggle('is-complete', isAtEnd ? s < 5 : s < step);
      dot.classList.toggle('is-active', isAtEnd ? s === 5 : s === step);
    }
    if (visPlayBtn) visPlayBtn.textContent = playing ? '⏸ Pausa' : '▶ Play';
  }

  function updateVisUI(step, playing) {
    if (isHeroOrbit) {
      clearVisCarousel();
      lastRenderedStep = null;
      if (visHero) visHero.hidden = false;
      if (visHeroTopActions) visHeroTopActions.hidden = false;
      if (visPanel) visPanel.hidden = true;
      if (visReturnBtn) visReturnBtn.hidden = true;
      if (exploreHud) exploreHud.hidden = true;
      if (openIndexBtn) openIndexBtn.hidden = true;
      if (touchHintEl) touchHintEl.hidden = true;
      return;
    }
    const info = STEP_COPY[step] || STEP_COPY[1];
    const wasPanelHidden = Boolean(visPanel?.hidden);
    if (visHero) visHero.hidden = true;
    if (visHeroTopActions) visHeroTopActions.hidden = true;
    if (visPlayBtn) visPlayBtn.textContent = playing ? '⏸ Pausa' : '▶ Play';
    if (visPanel) visPanel.hidden = step === 5;
    if (visReturnBtn) visReturnBtn.hidden = step !== 5;
    if (exploreHud) exploreHud.hidden = step !== 5;
    if (openIndexBtn) openIndexBtn.hidden = step !== 5;
    if (touchHintEl) touchHintEl.hidden = step !== 5;

    if (step === 5) {
      clearVisCarousel();
      lastRenderedStep = null;
      return;
    }

    if (step !== lastRenderedStep) {
      const shouldAnimate = !wasPanelHidden && lastRenderedStep !== null;
      renderVisCopy(info, step, shouldAnimate);
      lastRenderedStep = step;
    }
  }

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

    if (snap || reduceMotionQuery.matches) {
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
    if (!isExploring) {
      promptBtn.hidden = true;
      return;
    }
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

  async function buildWorld(
    newSize = currentSize,
    jumpStraightTo3D = false,
    startInHero = false,
    preserveCamera = false,
    transitionQuats = null,
  ) {
    currentSize = newSize;
    syncSizeSelects(currentSize);
    isExploring = false;
    isHeroOrbit = startInHero;
    if (visualizer) {
      visualizer.dispose();
      visualizer = null;
    }
    if (!skyDome) {
      skyDome = createSkyDome();
      scene.add(skyDome);
    }

    itemsRevealed = false;
    if (revealToastEl) {
      clearTimeout(toastTimer);
      revealToastEl.classList.remove('is-visible');
      revealToastEl.hidden = true;
    }

    maze = generateLabyrinth(data.nodes, currentSize);
    player.x = maze.start.x;
    player.z = maze.start.z;
    player.dir = maze.start.dir;

    const center = ((maze.size - 1) * CELL_SIZE) / 2;
    if (!dungeonGroup) {
      dungeonGroup = new THREE.Group();
      dungeonGroup.name = 'dungeon_crawler_root';
      dungeonGroup.rotation.order = 'YXZ';
      dungeonSpin = new THREE.Group();
      dungeonGroup.add(dungeonSpin);
      scene.add(dungeonGroup);
    } else {
      while (dungeonSpin.children.length > 0) {
        dungeonSpin.remove(dungeonSpin.children[0]);
      }
    }
    dungeonGroup.visible = startInHero;
    dungeonGroup.position.set(center, 0, center);
    dungeonGroup.rotation.set(0, 0, 0);
    dungeonSpin.rotation.set(0, 0, 0);

    const dungeonContent = new THREE.Group();
    dungeonContent.position.set(-center, 0, -center);
    dungeonSpin.add(dungeonContent);

    sceneHandle = await buildDungeonScene(dungeonContent, maze, modelsBase);

    syncPlayerTarget(true);
    renderAutomap();
    updatePrompt();

    if (startInHero) {
      if (skyDome) skyDome.visible = true;
      scene.background = new THREE.Color(0x93c5fd);
      setShaderMode('diorama', true);
      updateVisUI(0, false);
      setHeroCamera();
      return;
    }

    if (skyDome) skyDome.visible = false;
    setShaderMode('visualizer', false);
    visualizer = new GraphMazeVisualizer(scene, camera, maze, updateVisUI, {
      autoAdvance: !jumpStraightTo3D,
      preserveCamera,
      cameraAngleY: transitionQuats?.cameraAngleY ?? 0,
      targetSpinY: transitionQuats?.spinY ?? 0,
      targetRotX: transitionQuats?.rotX ?? Math.PI / 2,
      onProgress: updateProgressUI,
      onFinishToHero: () => {
        if (!dungeonGroup) return;
        const fadeOutVis = { op: 1 };
        const visGroup = visualizer?.rootGroup;
        gsap.to(fadeOutVis, {
          op: 0,
          duration: 0.45,
          ease: 'power2.in',
          onUpdate: () => {
            if (visGroup) setGroupOpacity(visGroup, fadeOutVis.op);
          },
          onComplete: () => {
            if (visualizer) {
              visualizer.dispose();
              visualizer = null;
            }
            setHeroCamera();
            if (skyDome) skyDome.visible = true;
            dungeonGroup.visible = true;
            setGroupOpacity(dungeonGroup, 0);
            const fadeInMaze = { op: 0 };
            gsap.to(fadeInMaze, {
              op: 1,
              duration: 0.55,
              ease: 'power2.out',
              onUpdate: () => {
                setGroupOpacity(dungeonGroup, fadeInMaze.op);
              },
              onComplete: () => {
                isHeroOrbit = true;
                setShaderMode('diorama', false);
                updateVisUI(0, false);
              },
            });
          },
        });
      },
    });
    if (jumpStraightTo3D) {
      visualizer.jumpTo3D();
    }
  }

  function enterExploreMode() {
    if (!dungeonGroup) return;
    isHeroOrbit = false;
    gsap.killTweensOf(dungeonGroup.rotation);
    gsap.killTweensOf(dungeonSpin.rotation);
    dungeonGroup.rotation.set(0, 0, 0);
    dungeonSpin.rotation.set(0, 0, 0);
    setGroupOpacity(dungeonGroup, 1);
    // Resetear el minimapa a blanco (solo la celda de inicio visitada)
    for (const c of maze.walkableCells) {
      c.visited = false;
      c.opened = false;
    }
    maze.grid[maze.start.z][maze.start.x].visited = true;
    player.x = maze.start.x;
    player.z = maze.start.z;
    player.dir = maze.start.dir;
    itemsRevealed = false;

    const { cx, cz, yaw } = computeCameraTarget(player.x, player.z, player.dir);
    if (visualizer) visualizer.hideForExplore();
    else updateVisUI(5, false);
    dungeonGroup.visible = true;
    scene.background = new THREE.Color(0x93c5fd);
    setShaderMode('explore', false);

    gsap.killTweensOf(camera, 'fov');
    camera.fov = HERO_FOV;
    camera.updateProjectionMatrix();
    if (skyDome) skyDome.visible = true;

    gsap.to(camera.position, {
      x: cx,
      y: 1.56,
      z: cz,
      duration: 1.0,
      ease: 'power3.inOut',
      onComplete: () => {
        syncPlayerTarget(true);
        isExploring = true;
        renderAutomap();
        updatePrompt();
      },
    });
    gsap.to(camera.rotation, {
      x: 0,
      y: yaw,
      z: 0,
      duration: 1.0,
      ease: 'power3.inOut',
    });
  }

  function returnToOrbitMode() {
    if (!dungeonGroup) return;
    isExploring = false;
    isHeroOrbit = false;
    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(camera.rotation);
    gsap.killTweensOf(camera, 'fov');
    camera.fov = HERO_FOV;
    camera.updateProjectionMatrix();
    if (chronicleDrawer) chronicleDrawer.classList.remove('is-open');
    if (promptBtn) promptBtn.hidden = true;
    if (visualizer) {
      if (skyDome) skyDome.visible = false;
      dungeonGroup.visible = false;
      setShaderMode('visualizer', false);
      visualizer.enterOrbit();
    } else {
      if (skyDome) skyDome.visible = true;
      dungeonGroup.visible = true;
      setShaderMode('diorama', false);
      const { pos, target } = getHeroCameraPose();
      const lookState = {
        x: player.camX - Math.sin(player.camYaw) * 4,
        y: 1.56,
        z: player.camZ - Math.cos(player.camYaw) * 4,
      };
      gsap.killTweensOf(camera.position);
      gsap.to(camera.position, {
        x: pos.x,
        y: pos.y,
        z: pos.z,
        duration: 1.0,
        ease: 'power3.inOut',
        onUpdate: () => {
          camera.lookAt(lookState.x, lookState.y, lookState.z);
        },
        onComplete: () => {
          isHeroOrbit = true;
          updateVisUI(0, false);
        },
      });
      gsap.to(lookState, {
        x: target.x,
        y: target.y,
        z: target.z,
        duration: 1.0,
        ease: 'power3.inOut',
      });
    }
  }

  // Event bindings

  if (regenBtn) {
    regenBtn.addEventListener('click', () => buildWorld(currentSize, true));
  }
  if (visPrevBtn) {
    visPrevBtn.addEventListener('click', () => {
      if (!visualizer) {
        buildWorld(currentSize, false, false);
        return;
      }
      visualizer.prevStep();
    });
  }
  if (visPlayBtn) {
    visPlayBtn.addEventListener('click', () => {
      if (!visualizer) {
        buildWorld(currentSize, false, false);
        return;
      }
      visualizer.togglePlay();
    });
  }
  if (visNextBtn) {
    visNextBtn.addEventListener('click', () => {
      if (!visualizer) {
        buildWorld(currentSize, false, false);
        return;
      }
      visualizer.nextStep();
    });
  }
  if (visStartBtn) {
    visStartBtn.addEventListener('click', () => {
      if (!dungeonGroup || !dungeonSpin || !maze) {
        buildWorld(currentSize, false, false);
        return;
      }
      isHeroOrbit = false;
      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(camera.rotation);
      gsap.killTweensOf(dungeonGroup.rotation);
      gsap.killTweensOf(dungeonSpin.rotation);
      setShaderMode('visualizer', false);
      if (visHero) visHero.hidden = true;
      if (visHeroTopActions) visHeroTopActions.hidden = true;

      // Dirección unitaria desde el punto de mira hacia la cámara
      const toCamera = new THREE.Vector3();
      camera.getWorldDirection(toCamera).negate();

      // Alinear el pivote padre al ángulo de la cámara sin salto visual
      const cameraAngleY = Math.atan2(toCamera.x, toCamera.z);
      dungeonSpin.rotation.y += dungeonGroup.rotation.y - cameraAngleY;
      dungeonGroup.rotation.y = cameraAngleY;

      // 1. Giro más corto en Y al múltiplo de 90° más cercano (siempre entre -45° y +45°)
      const step = Math.PI / 2;
      const targetSpinY = Math.round(dungeonSpin.rotation.y / step) * step;

      // 2. Inclinación exacta en X para que la cara superior (+Y) apunte directo a la cámara
      const targetRotX = Math.acos(THREE.MathUtils.clamp(toCamera.y, -1, 1));

      gsap.to(dungeonSpin.rotation, {
        y: targetSpinY,
        duration: 0.75,
        ease: 'power2.inOut',
      });
      gsap.to(dungeonGroup.rotation, {
        x: targetRotX,
        duration: 0.75,
        ease: 'power2.inOut',
      });

      const fadeOut = { op: 1 };
      gsap.to(fadeOut, {
        op: 0,
        duration: 0.75,
        ease: 'power2.inOut',
        onUpdate: () => setGroupOpacity(dungeonGroup, fadeOut.op),
        onComplete: () => {
          buildWorld(currentSize, false, false, true, {
            cameraAngleY,
            spinY: targetSpinY,
            rotX: targetRotX,
          });
        },
      });
    });
  }
  if (visNewMazeBtn) {
    visNewMazeBtn.addEventListener('click', () => buildWorld(currentSize, false, true));
  }
  if (visHeroExploreBtn) {
    visHeroExploreBtn.addEventListener('click', () => enterExploreMode());
  }
  if (visHeroSizeSelect) {
    visHeroSizeSelect.addEventListener('change', () => {
      const nextSize = Math.max(4, Math.min(10, Number(visHeroSizeSelect.value) || 5));
      buildWorld(nextSize, false, true);
    });
  }
  if (visReturnBtn) {
    visReturnBtn.addEventListener('click', () => returnToOrbitMode());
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
    if (!isExploring) return;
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
    if (!isExploring || !sceneHandle) return false;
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
    composer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(canvasWrap);

  await buildWorld(currentSize, false, true);
  resizeCanvas();

  let prevTime = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;

    if (isHeroOrbit && maze && dungeonSpin) {
      dungeonSpin.rotation.y += dt * 0.16;
    } else if (isExploring) {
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
        if (sceneHandle.motes && !reduceMotionQuery.matches) {
          sceneHandle.motes.position.y = Math.sin(t * 0.6) * 0.14;
        }
      }
    } else if (visualizer) {
      visualizer.update(dt);
    }

    if (isHeroOrbit) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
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
