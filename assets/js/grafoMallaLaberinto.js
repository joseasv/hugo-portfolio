/* Grafo no dirigido de tipo malla cuadrada. El grafo está implementado con
 * una matriz de adyacencia y no depende de Three.js. */

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export class GrafoMallaLaberinto {
  constructor(tam = 5) {
    const filas = tam;
    const columnas = tam;
    const numVertices = filas * columnas;

    this.tam = tam;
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

    // Sin tomar en cuenta el vertice 0 agrega 3 huecos
    this.agregarHuecos(3);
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
  agregarHuecos(cantidad) {
    // Arreglo desordenado que contiene a todos los vertices menos el vertice 0
    const candidatos = Array.from({ length: this.numVertices - 1 }, (_, i) => i + 1).sort(
      () => Math.random() - 0.5,
    );

    let vEliminados = 0;
    for (const v of candidatos) {
      if (vEliminados >= cantidad) break;

      // Desactivar temporalmente el vértice y recordar sus aristas
      const vecinos = this.adyacentes(v);

      for (const w of vecinos) this.eliminarArista(v, w);
      this.visitados[v] = false;
      if (this.esConexo(vEliminados + 1)) {
        vEliminados++;
      } else {
        // Era un vértice de corte: revertir
        this.visitados[v] = true;
        for (const w of vecinos) this.agregarArista(v, w);
      }
    }
  }

  // Algoritmo de recorrido en anchura para probar si el grafo es conexo
  esConexo(numEliminados = 0) {
    // Buscar el primer vertice que quedo visitado
    const inicio = this.visitados.indexOf(true);
    if (inicio === -1) return true;

    // Estructuras de datos locales para el recorrido en anchura
    const visitados = Array.from({ length: this.numVertices }).fill(false);
    const cola = [inicio]; // El vertice de inicio se marca como visitado e ingresa a la cola
    visitados[inicio] = true;
    let cuentaVisitados = 1; // Antes de entrar al while ya hay un visitado

    while (cola.length > 0) {
      const v = cola.shift();
      for (const w of this.adyacentes(v)) {
        if (!visitados[w]) {
          cuentaVisitados++;
          visitados[w] = true;
          cola.push(w);
        }
      }
    }

    return cuentaVisitados === this.numVertices - numEliminados;
  }
}
