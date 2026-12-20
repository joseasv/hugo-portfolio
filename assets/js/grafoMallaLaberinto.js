/* Grafo no dirigido de tipo malla cuadrada. El grafo está implementado con
 * una matriz de adyacencia y no depende de Three.js. */

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export class GrafoMallaLaberinto {
  constructor(lado = 5) {
    const filas = lado;
    const columnas = lado;
    const numVertices = filas * columnas;

    this.lado = lado;
    this.filas = filas;
    this.columnas = columnas;
    this.numVertices = numVertices;

    // Matriz de adyacencia del grafo
    this.ady = Array.from({ length: numVertices }, () => Array(numVertices).fill(0));

    // Arreglos necesarios para el recorrido en profundidad aleatorio
    this.visitados = Array.from({ length: numVertices }).fill(false);
    this.predecesores = Array.from({ length: numVertices }).fill(-1);

    // Arreglo para intentar abrir huecos en el laberinto
    this.activo = Array.from({ length: numVertices }).fill(true);

    /* Llenar el grafo con las aristas dispuestas para formar una malla */
    for (let i = 0; i < filas; i++) {
      for (let j = 0; j < columnas; j++) {
        const v = i * columnas + j;

        if (j !== columnas - 1) {
          this.agregarArista(v, v + 1); // Arista a la derecha
        }

        if (i !== filas - 1) {
          this.agregarArista(v, v + columnas); // Arista hacia abajo
        }
      }
    }

    // Llamada para la ejecución del recorrido en profundidad aleatorio
    // Este recorrido va a eliminar aristas para producir un laberinto
    this.recorrido(0);

    // En este siguiente paso se abren salas con el laberinto ya creado
    this.abrirSala(2);
    //this.abrirSala(3);

    // Protege el inicio (borde sur central) y agrega 3 huecos
    const inicio = (filas - 1) * columnas + Math.floor(columnas / 2);
    this.agregarHuecos(3, [inicio]);
  }

  agregarArista(v, w) {
    this.ady[v][w] = 1;
    this.ady[w][v] = 1;
  }

  eliminarArista(v, w) {
    this.ady[v][w] = 0;
    this.ady[w][v] = 0;
  }

  adyacentes(v) {
    const lista = [];
    for (let w = 0; w < this.numVertices; w++) {
      if (this.ady[v][w] === 1) lista.push(w);
    }
    return lista;
  }

  abrirSala(tamano) {
    if (tamano > this.filas || tamano > this.columnas) return;
    const x0 = randInt(0, this.filas - tamano);
    const y0 = randInt(0, this.columnas - tamano);

    for (let i = x0; i < x0 + tamano; i++) {
      for (let j = y0; j < y0 + tamano; j++) {
        const v = i * this.columnas + j;
        if (j < y0 + tamano - 1) this.agregarArista(v, v + 1);
        if (i < x0 + tamano - 1) this.agregarArista(v, v + this.columnas);
      }
    }
  }

  /* Método recursivo para el recorrido en profundidad aleatorio */
  recorrido(v) {
    this.visitados[v] = true;

    const vecinos = this.adyacentes(v).sort(() => Math.random() - 0.5);

    for (const w of vecinos) {
      if (!this.visitados[w]) {
        this.predecesores[w] = v;
        this.recorrido(w);
      } else if (w !== this.predecesores[v]) {
        this.eliminarArista(v, w);
      }
    }
  }

  // Metodo para intentar abrir huecos (Vertices sin aristas) en el laberinto
  agregarHuecos(cantidad, protegidos = []) {
    const candidatos = Array.from({ length: this.numVertices }, (_, i) => i)
      .filter((v) => !protegidos.includes(v))
      .sort(() => Math.random() - 0.5);

    let quitados = 0;
    for (const v of candidatos) {
      if (quitados >= cantidad) break;

      // Desactivar temporalmente el vértice y recordar sus aristas
      const vecinos = this.adyacentes(v);
      this.activo[v] = false;
      for (const w of vecinos) this.eliminarArista(v, w);

      if (this.esConexo()) {
        quitados++;
      } else {
        // Era un vértice de corte: revertir
        this.activo[v] = true;
        for (const w of vecinos) this.agregarArista(v, w);
      }
    }
  }

  // Algoritmo de recorrido en anchura para probar si el grafo es conexo
  esConexo() {
    const inicio = this.activo.indexOf(true);
    if (inicio === -1) return true;

    const vistos = new Set([inicio]);
    const cola = [inicio];

    while (cola.length > 0) {
      const v = cola.shift();
      for (const w of this.adyacentes(v)) {
        if (this.activo[w] && !vistos.has(w)) {
          vistos.add(w);
          cola.push(w);
        }
      }
    }

    const totalActivos = this.activo.filter(Boolean).length;
    return vistos.size === totalActivos;
  }
}
