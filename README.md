# Portafolio v2 — Grano de Oro 3D & Modo Clásico (Hugo + Three.js)

Segunda versión interactiva del portafolio de **José Sánchez** (Profesor Universitario y Coordinador Académico en LUZ + Game Programmer), construida con **Hugo (Go)**, **Markdown** y **Three.js**.

## Características principales

- **Escenario 3D Diurno Low-Poly ("Grano de Oro"):** Laberinto compacto 7×7 basado en grafos con piedra clara, arcadas abiertas al cielo azul, haces de luz y árboles en patios abiertos.
- **Modo Clásico Vectorial conmutable (*Wizardry / The Dark Spire*):** Alterna al instante a líneas blancas puras sobre negro con oclusión real (`EdgesGeometry`).
- **Modelos `.glb` en `static/models/`:** `chest.glb` (con tapa articulada `chest_lid`), `pedestal.glb`, `lectern.glb` y `tree.glb`. Compatible con modelos **KayKit** (`.glb` / `.gltf` con tapa `lid`).
- **SEO completo + Páginas dedicadas:** Todo el contenido Markdown genera páginas HTML indexables (`/academic/`, `/projects/`, `/talks/*`, `/cv/`, `/contact/`), `Schema.org Person` y `index.json` automático.
- **Diseño móvil sin forzar rotación:** En vertical (*portrait*) divide la pantalla horizontalmente (visor 3D arriba, pestañas táctiles abajo); en apaisado (*landscape*) y escritorio despliega el 3D a pantalla completa.

## Cómo probar en local

```sh
npm install
hugo server -D
```

### Reemplazar modelos `.glb` con piezas de KayKit (opcional)

Puedes exportar o copiar un `.glb` (con su textura embebida, por ejemplo desde Blender) a `static/models/chest.glb` o `static/models/tree.glb`. Si el cofre conserva un nodo hijo con `lid` en su nombre (como hace KayKit), la animación de apertura seguirá funcionando automáticamente.
