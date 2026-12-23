# Portafolio One-Page (Hugo + Three.js)

Portafolio de José Sánchez en una sola página (`Inicio`, `Profesional`, `Academia`, `Proyectos`) con navegación por scroll, selector de idioma ES/EN y descarga de CV.

El laberinto 3D interactivo vive en `/demo3d/`, accesible desde la viñeta del hero. Todo el código 3D (`assets/js/main.js`, `Labyrinth3D.js`, `scene-builder.js`, etc.) se conserva sin cambios y se carga únicamente en esa pantalla a pantalla completa.

## Desarrollo

```bash
npm ci
npm run dev     # hugo server -D
npm run build   # hugo --gc --minify
```
