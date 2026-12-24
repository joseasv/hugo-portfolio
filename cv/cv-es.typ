#set page(paper: "us-letter", margin: (x: 1.8cm, y: 1.7cm))
#set text(font: ("DejaVu Sans", "Liberation Sans"), size: 9.8pt, fill: rgb("#0f172a"), lang: "es")
#set par(justify: false, leading: 0.58em)

#let accent = rgb("#0f52ba")
#let muted = rgb("#475569")
#let rule = rgb("#cbd5e1")

#let section(title) = {
  v(0.75em)
  text(size: 11pt, weight: "bold", fill: accent, tracking: 0.04em)[#upper(title)]
  v(-0.55em)
  line(length: 100%, stroke: 0.75pt + rule)
  v(0.35em)
}

#let entry(role, org, period, body) = {
  grid(
    columns: (1fr, auto),
    column-gutter: 1em,
    [*#role* \ #text(fill: muted, size: 9.3pt)[#org]],
    align(right)[#text(fill: accent, weight: "semibold", size: 9pt)[#period]]
  )
  v(0.18em)
  body
  v(0.55em)
}

// Header
#text(size: 20pt, weight: "bold", fill: rgb("#0f172a"))[José Sánchez]
#v(-0.3em)
#text(size: 10.5pt, weight: "semibold", fill: accent)[Profesor de Ciencias de la Computación & Coordinador Académico · Game Programmer]
#v(0.2em)
#text(size: 9pt, fill: muted)[
  #link("mailto:joseasv@outlook.com")[joseasv\@outlook.com] ·
  #link("https://github.com/joseasv")[github.com/joseasv] ·
  #link("https://www.linkedin.com/in/joseasv")[linkedin.com/in/joseasv] ·
  #link("https://irisinterludio.itch.io/")[irisinterludio.itch.io]
]

#section("Perfil")
Profesor universitario de la Licenciatura en Computación en la Universidad del Zulia (LUZ), actualmente Coordinador Académico, y desarrollador independiente con especial enfoque en desarrollo de videojuegos. Experiencia en sistemas de juego, desarrollo web y de escritorio con Java (GWT, Jersey), Python (Django, FastAPI), PostgreSQL, JavaScript/TypeScript, React, Cocos Creator y Three.js.

#section("Experiencia Profesional")

#entry(
  "Profesor Universitario a Dedicación Exclusiva & Coordinador Académico",
  "Departamento de Computación, Universidad del Zulia (LUZ) · Maracaibo, Venezuela",
  "2014 – Presente",
)[
  - Docencia en Estructuras de Datos e Introducción a la Teoría de Grafos, y apoyo en Computación Gráfica y la electiva Introducción al Desarrollo de Videojuegos.
  - Coordinador Académico actual de la Licenciatura en Computación.
]

#entry(
  "Game Programmer",
  "One Fenix Down · Remoto",
  "2026 (1 año)",
)[
  - Bugfixing en mecánicas y flujos existentes del juego.
  - Implementación de nuevos sistemas de juego integrados en la arquitectura del proyecto.
]

#entry(
  "Remote Part-time Game Programmer",
  "ATH Digital Media (Brainable.com) · Nueva York, EE. UU.",
  "2018 – 2024",
)[
  - Diseño y desarrollo de juegos de entrenamiento cognitivo con JavaScript y Cocos Creator; 11 juegos publicados en Brainable.com.
  - Creación de prototipos, mecánicas centrales, generadores procedurales de niveles (30 niveles + tutorial por juego) y ajuste de progresión de dificultad.
]

#entry(
  "Programador a Tiempo Completo",
  "Fundación Petrociencia · Maracaibo, Venezuela",
  "2011 – 2018",
)[
  - Desarrollo de aplicaciones para la industria petrolera: app de escritorio en Java (*Diagramas Mecánicos*), app web en GWT (*PVT* sobre GlassFish), aplicación full-stack con Jersey REST + jQuery y sistemas en Python/Django sobre Postgres.
]

#entry(
  "Soporte Técnico (Help Desk)",
  "Oxiteno Andina · Santa Rita, Venezuela",
  "2011",
)[
  - Servicio técnico y soporte operativo.
]

#section("Ponencias y Charlas Académicas (2026)")
- *Desarrollando Juegos Sin Motor* — Experimental Gaming Zone 2026, Universidad del Zulia (formato Marp).
- *El Péndulo de la Memoria* — Semana de la Licenciatura en Computación 2026, Universidad del Zulia (formato Quarto).

#section("Formación Académica")
#entry(
  "Magíster Scientiarum (MSc) en Computación Aplicada",
  "Instituto de Cálculo Aplicado, Facultad de Ingeniería, Universidad del Zulia",
  "2011 – 2016",
)[]
#entry(
  "Licenciado en Computación (BSc, Computer Science)",
  "Departamento de Computación, Facultad Experimental de Ciencias, Universidad del Zulia",
  "2004 – 2010",
)[]

#section("Habilidades Técnicas")
JavaScript ES6, TypeScript, Cocos Creator, Three.js, Phaser CE, Java (GWT, Jersey), Python, Django, FastAPI, C, C++, C\#, OpenGL básico, Postgres, SQL, React, Node.js, Modelado 3D con Blender, Git, Game Design y Game Systems.
