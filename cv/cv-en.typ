#set page(paper: "us-letter", margin: (x: 1.8cm, y: 1.7cm))
#set text(font: ("DejaVu Sans", "Liberation Sans"), size: 9.8pt, fill: rgb("#0f172a"), lang: "en")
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
#text(size: 10.5pt, weight: "semibold", fill: accent)[Computer Science Professor & Academic Coordinator · Game Programmer]
#v(0.2em)
#text(size: 9pt, fill: muted)[
  #link("mailto:joseasv@outlook.com")[joseasv\@outlook.com] ·
  #link("https://github.com/joseasv")[github.com/joseasv] ·
  #link("https://www.linkedin.com/in/joseasv")[linkedin.com/in/joseasv] ·
  #link("https://irisinterludio.itch.io/")[irisinterludio.itch.io]
]

#section("Profile")
Computer Science professor and Academic Coordinator at Universidad del Zulia (LUZ), and generalist programmer focused on game development. Experienced in gameplay systems, as well as desktop and web software development with Java (GWT, Jersey), Python (Django, FastAPI), Postgres, JavaScript/TypeScript, React, Cocos Creator, and Three.js.

#section("Experience")

#entry(
  "Full-time Computer Science Professor & Academic Coordinator",
  "Departamento de Computación, Universidad del Zulia (LUZ) · Maracaibo, Venezuela",
  "2014 – Present",
)[
  - Teaching Data Structures and Introduction to Graph Theory, with additional teaching support in Computer Graphics and the elective course Introduction to Game Development.
  - Currently serving as Academic Coordinator of the Computer Science Program.
]

#entry(
  "Game Programmer",
  "One Fenix Down · Remote",
  "2026 (1 year)",
)[
  - Bugfixing across existing gameplay mechanics and game flows.
  - Implementing new gameplay systems integrated into the project architecture.
]

#entry(
  "Remote Part-time Game Programmer",
  "ATH Digital Media (Brainable.com) · New York, USA",
  "2018 – 2024",
)[
  - Designed and developed brain-training game concepts using JavaScript and Cocos Creator; 11 games uploaded to Brainable.com.
  - Built prototypes, core mechanics, procedural level generators (30 levels + tutorial level per game), and difficulty progression tuning.
]

#entry(
  "Full-time Programmer",
  "Fundación Petrociencia · Maracaibo, Venezuela",
  "2011 – 2018",
)[
  - Built desktop and web applications for the oil production industry: a Java desktop graphical app (*Diagramas Mecánicos*), a GWT web app (*PVT* on GlassFish), a Jersey REST + jQuery full-stack app, and Python/Django applications backed by Postgres.
]

#entry(
  "Full-time Help Desk",
  "Oxiteno Andina · Santa Rita, Venezuela",
  "2011",
)[
  - Technical Service.
]

#section("Academic Talks & Presentations (2026)")
- *Desarrollando Juegos Sin Motor* — Experimental Gaming Zone 2026, Universidad del Zulia (Marp).
- *El Péndulo de la Memoria* — Semana de la Licenciatura en Computación 2026, Universidad del Zulia (Quarto).

#section("Education")
#entry(
  "Master of Science (MSc), Applied Computing",
  "Instituto de Cálculo Aplicado, Facultad de Ingeniería, Universidad del Zulia",
  "2011 – 2016",
)[]
#entry(
  "Bachelor of Science, Computer Science",
  "Departamento de Computación, Facultad Experimental de Ciencias, Universidad del Zulia",
  "2004 – 2010",
)[]

#section("Technical Skills")
JavaScript ES6, TypeScript, Cocos Creator, Three.js, Phaser CE, Java (GWT, Jersey), Python, Django, FastAPI, C, C++, C\#, Basic OpenGL, Postgres, SQL, React, Node.js, 3D Modeling with Blender, Git, Game Design & Game Systems.
