// El núcleo: la animación que enseña en vivo a qué IAs se está consultando.
//
// A la izquierda, el reactor con sus anillos girando; a la derecha, un haz por cada IA
// (o por Internet, o por el generador de imágenes) con su estado: conectando, escribiendo,
// hecho o fallo. Al terminar se queda quieto como resumen de quién contestó.

import { idioma, tr, porTraducir } from './idioma.js';

const SVG = 'http://www.w3.org/2000/svg';

// Lo que hace cada nodo, en español: se traduce al pintar la fila.
const PAPEL = {
  respuesta: porTraducir('responde'), juez: porTraducir('juez'), redactor: porTraducir('prepara la descripción'),
  internet: porTraducir('búsqueda'), imagen: porTraducir('dibuja'),
};

function h(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function reactor() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  const anillos = [[54, '70 28', 'giro-a'], [44, '12 10', 'giro-b'], [33, '50 20 8 20', 'giro-c']];
  for (const [radio, trazo, clase] of anillos) {
    const c = document.createElementNS(SVG, 'circle');
    c.setAttribute('cx', '60'); c.setAttribute('cy', '60'); c.setAttribute('r', String(radio));
    c.setAttribute('stroke-dasharray', trazo);
    c.setAttribute('class', 'anillo ' + clase);
    svg.append(c);
  }
  const centro = document.createElementNS(SVG, 'circle');
  centro.setAttribute('cx', '60'); centro.setAttribute('cy', '60'); centro.setAttribute('r', '15');
  centro.setAttribute('class', 'centro');
  svg.append(centro);
  return svg;
}

function segundos(ms) {
  return (ms / 1000).toLocaleString(idioma(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
}

function fraseDeEstado(nodo) {
  if (nodo.estado === 'llamando') return nodo.papel === 'internet' ? tr('buscando…') : nodo.papel === 'imagen' ? tr('dibujando…') : tr('conectando…');
  if (nodo.estado === 'escribiendo') return nodo.letras ? tr('escribiendo · {n} letras', { n: nodo.letras }) : tr('escribiendo…');
  if (nodo.estado === 'hecho') {
    if (nodo.ms && nodo.tokens) return tr('{tiempo} · {n} tokens', { tiempo: segundos(nodo.ms), n: nodo.tokens });
    if (nodo.tokens) return tr('{n} tokens', { n: nodo.tokens });
    return nodo.ms ? segundos(nodo.ms) : tr('hecho');
  }
  if (nodo.estado === 'fallo') return nodo.frase || tr('no contesta');
  return '';
}

/**
 * Crea un núcleo. Devuelve { elemento, plan(texto), nodo(evento), letras(id, n), fin(), nodos() }.
 * Con `guardado` (lista de nodos ya terminados) pinta directamente el resumen quieto.
 */
export function crearNucleo(guardado = null, motivo = '') {
  const elemento = h('section', 'nucleo');
  elemento.setAttribute('aria-label', tr('IAs consultadas'));
  const izquierda = h('div', 'reactor');
  izquierda.append(reactor());
  const cuenta = h('span', 'cuenta-atras', '');
  izquierda.append(cuenta);
  const derecha = h('div', 'haces');
  const pie = h('p', 'motivo', motivo);
  const columna = h('div', 'columna');
  columna.append(derecha, pie);
  elemento.append(izquierda, columna);

  const nodos = new Map();      // id -> { datos, fila, estado }
  const inicio = Date.now();
  let reloj = null;

  function pintarFila(id) {
    const { datos, fila } = nodos.get(id);
    fila.dataset.estado = datos.estado;
    fila.dataset.papel = datos.papel;
    fila.querySelector('.estado').textContent = fraseDeEstado(datos);
    fila.querySelector('.quien small').textContent = `${datos.detalle} · ${tr(PAPEL[datos.papel] || datos.papel)}`;
  }

  function nodo(evento) {
    let registro = nodos.get(evento.id);
    if (!registro) {
      const fila = h('div', 'haz');
      const rayo = h('span', 'rayo');
      const chapa = h('span', 'chapa', evento.sigla || '?');
      chapa.style.setProperty('--color', evento.color || '#4fd8ff');
      fila.style.setProperty('--color', evento.color || '#4fd8ff');
      const quien = h('div', 'quien');
      quien.append(h('b', '', evento.nombre), h('small', '', ''));
      fila.append(rayo, chapa, quien, h('span', 'estado', ''));
      derecha.append(fila);
      registro = { datos: { letras: 0 }, fila };
      nodos.set(evento.id, registro);
    }
    const { tipo, ...datos } = evento;
    Object.assign(registro.datos, datos);
    pintarFila(evento.id);
  }

  function fin() {
    clearInterval(reloj);
    elemento.classList.add('quieto');
    const total = Date.now() - inicio;
    cuenta.textContent = guardado ? '' : segundos(total);
  }

  if (guardado) {
    for (const datos of guardado) nodo({ ...datos });
    fin();
  } else {
    reloj = setInterval(() => { cuenta.textContent = segundos(Date.now() - inicio); }, 100);
  }

  return {
    elemento,
    plan(texto) { pie.textContent = texto; },
    nodo,
    letras(id, cuantas) {
      const registro = nodos.get(id);
      if (!registro) return;
      registro.datos.letras = cuantas;
      if (registro.datos.estado === 'escribiendo') registro.fila.querySelector('.estado').textContent = fraseDeEstado(registro.datos);
    },
    fin,
    nodos() { return [...nodos.values()].map(r => ({ ...r.datos })); },
  };
}
