// El núcleo: la animación que enseña en vivo a qué IAs se está consultando.
//
// Es un átomo. En el centro late el núcleo; alrededor, en tres órbitas inclinadas, giran los
// electrones: uno por cada IA (o por Internet, o por el generador de imágenes), con el logotipo
// del modelo o de su compañía. Cada electrón cuenta su estado sin palabras:
//   conectando  -> gira deprisa y a media luz
//   escribiendo -> brilla y lanza un haz al núcleo
//   hecho       -> se calma, con un aro verde
//   fallo       -> se apaga, se pone rojo y se sale de la órbita
// Debajo solo queda un renglón con lo último que ha pasado. Al terminar, el átomo se recoge y
// queda una fila de fichas como resumen de quién contestó.

import { idioma, tr, porTraducir } from './idioma.js';

const SVG = 'http://www.w3.org/2000/svg';

// Lo que hace cada nodo, en español: se traduce al pintar la ficha.
const PAPEL = {
  respuesta: porTraducir('responde'), juez: porTraducir('juez'), redactor: porTraducir('prepara la descripción'),
  internet: porTraducir('búsqueda'), imagen: porTraducir('dibuja'),
};

// Logotipo por familia de modelo (lo primero que encaje en el nombre) y, si no, por servicio.
const POR_MODELO = [
  [/gpt|oss|^o\d|openai/, 'openai'], [/qwen/, 'qwen'], [/gemma/, 'gemma'], [/gemini/, 'gemini'],
  [/nemotron|nvidia/, 'nvidia'], [/llama/, 'meta'], [/command|aya/, 'cohere'],
  [/mistral|magistral|codestral|devstral|pixtral/, 'mistral'], [/deepseek/, 'deepseek'],
];
const POR_SERVICIO = { groq: 'groq', gemini: 'gemini', openrouter: 'openrouter', mistral: 'mistral', cohere: 'cohere', cerebras: 'cerebras', openai: 'openai', deepseek: 'deepseek' };
const A_COLOR = new Set(['cerebras', 'cohere', 'deepseek', 'gemini', 'gemma', 'meta', 'mistral', 'nvidia', 'qwen']);
const DE_TRAZO = { internet: 'globo', imagen: 'foto' };

// Las tres órbitas: inclinación en grados.
const ORBITAS = [-35, 35, 90];
const RITMO = { llamando: 2.4, escribiendo: 1.1, hecho: 0.32, fallo: 0.05 };

function h(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function trazo(etiqueta, atributos) {
  const e = document.createElementNS(SVG, etiqueta);
  for (const [nombre, valor] of Object.entries(atributos)) e.setAttribute(nombre, String(valor));
  return e;
}

function reactor() {
  const svg = trazo('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  for (const [radio, guiones, clase] of [[54, '70 28', 'giro-a'], [44, '12 10', 'giro-b'], [33, '50 20 8 20', 'giro-c']]) {
    svg.append(trazo('circle', { cx: 60, cy: 60, r: radio, 'stroke-dasharray': guiones, class: 'anillo ' + clase }));
  }
  svg.append(trazo('circle', { cx: 60, cy: 60, r: 15, class: 'centro' }));
  return svg;
}

/** El dibujo de un nodo: logotipo del modelo o del servicio, icono propio, o sus siglas. */
function insignia(datos) {
  const caja = h('span', 'insignia');
  if (DE_TRAZO[datos.papel]) {
    const svg = trazo('svg', { class: 'i', 'aria-hidden': 'true' });
    svg.append(trazo('use', { href: `iconos/trazos.svg#${DE_TRAZO[datos.papel]}` }));
    caja.append(svg);
    return caja;
  }
  const servicio = String(datos.servicio || String(datos.id || '').split(':')[1] || '');
  const nombre = String(datos.nombre || '').toLowerCase();
  const logo = POR_MODELO.find(([patron]) => patron.test(nombre))?.[1] || POR_SERVICIO[servicio];
  if (logo) {
    const imagen = h('img');
    imagen.alt = '';
    imagen.src = `iconos/logos/${logo}${A_COLOR.has(logo) ? '-color' : ''}.svg`;
    imagen.addEventListener('error', () => imagen.replaceWith(h('b', '', datos.sigla || '?')), { once: true });
    caja.append(imagen);
  } else caja.append(h('b', '', datos.sigla || '?'));
  return caja;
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
 * Con `opciones.adorno` es solo el átomo girando, sin reloj ni fichas (para la bienvenida).
 */
export function crearNucleo(guardado = null, motivo = '', opciones = {}) {
  const adorno = Boolean(opciones.adorno);
  const elemento = h('section', 'nucleo' + (adorno ? ' adorno' : ''));
  elemento.setAttribute('aria-label', tr('IAs consultadas'));

  const escena = h('div', 'atomo');
  const dibujo = trazo('svg', { class: 'orbitas', 'aria-hidden': 'true' });
  const elipses = ORBITAS.map(() => dibujo.appendChild(trazo('ellipse', { class: 'orbita' })));
  const centro = h('div', 'reactor');
  centro.append(reactor());
  const cuenta = h('span', 'cuenta-atras', '');
  escena.append(dibujo, centro, cuenta);

  const fichas = h('div', 'haces');
  const pie = h('p', 'motivo', motivo);
  elemento.append(escena, fichas, pie);

  const nodos = new Map();      // id -> { datos, ficha, electron, haz, orbita, fase, radio, opaco }
  const inicio = Date.now();
  const quieta = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let reloj = null;
  let cuadro = 0;
  let antes = 0;
  let acabado = false;
  let conectado = false;

  function pintarFicha(registro) {
    const { datos, ficha } = registro;
    ficha.dataset.estado = datos.estado;
    ficha.dataset.papel = datos.papel;
    ficha.querySelector('.estado').textContent = fraseDeEstado(datos);
    ficha.title = `${datos.detalle || ''} · ${tr(PAPEL[datos.papel] || datos.papel)}`;
    if (registro.electron) {
      registro.electron.dataset.estado = datos.estado;
      registro.electron.dataset.papel = datos.papel;
    }
    // Durante la consulta solo se lee un renglón: el de lo último que ha pasado.
    for (const otro of nodos.values()) otro.ficha.classList.toggle('ultimo', otro === registro);
  }

  // Coloca cada electrón en su órbita. `dt` son los segundos pasados desde el cuadro anterior.
  function colocar(dt) {
    const ancho = escena.clientWidth;
    const alto = escena.clientHeight;
    if (!ancho || !alto) return;
    const cx = ancho / 2;
    const cy = alto / 2;
    // Cada órbita se hace tan grande como quepa, inclinada, sin que sus electrones se salgan de la escena.
    const radios = ORBITAS.map(grados => {
      const g = grados * Math.PI / 180;
      const alto1 = Math.sqrt(Math.sin(g) ** 2 + 0.16 * Math.cos(g) ** 2);
      const ancho1 = Math.sqrt(Math.cos(g) ** 2 + 0.16 * Math.sin(g) ** 2);
      const a = Math.max(30, Math.min((cy - 26) / alto1, (cx - 30) / ancho1));
      return [a, a * 0.4];
    });
    dibujo.setAttribute('viewBox', `0 0 ${ancho} ${alto}`);
    elipses.forEach((elipse, i) => {
      elipse.setAttribute('cx', cx); elipse.setAttribute('cy', cy);
      elipse.setAttribute('rx', radios[i][0]); elipse.setAttribute('ry', radios[i][1]);
      elipse.setAttribute('transform', `rotate(${ORBITAS[i]} ${cx} ${cy})`);
    });
    for (const registro of nodos.values()) {
      const estado = registro.datos.estado;
      registro.fase += (RITMO[estado] || 1) * dt;
      // El que falla se va saliendo de la órbita y apagando.
      const meta = estado === 'fallo' ? 1.22 : 1;
      registro.radio += (meta - registro.radio) * Math.min(1, dt * 2.5);
      const giro = ORBITAS[registro.orbita] * Math.PI / 180;
      const [a, b] = radios[registro.orbita];
      const ex = a * registro.radio * Math.cos(registro.fase);
      const ey = b * registro.radio * Math.sin(registro.fase);
      const x = cx + ex * Math.cos(giro) - ey * Math.sin(giro);
      const y = cy + ex * Math.sin(giro) + ey * Math.cos(giro);
      const fondo = Math.sin(registro.fase);        // de -1 (detrás del núcleo) a 1 (delante)
      const escala = 0.8 + 0.2 * (fondo + 1) / 2;
      registro.electron.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${escala})`;
      registro.electron.style.zIndex = fondo > 0 ? '3' : '1';
      registro.haz.setAttribute('x1', cx); registro.haz.setAttribute('y1', cy);
      registro.haz.setAttribute('x2', x); registro.haz.setAttribute('y2', y);
    }
  }

  function girar(ahora) {
    if (acabado) return;
    if (elemento.isConnected) conectado = true;
    else if (conectado) { clearInterval(reloj); return; }      // lo han quitado de la página
    const dt = antes ? Math.min(0.1, (ahora - antes) / 1000) : 0;
    antes = ahora;
    colocar(dt);
    cuadro = requestAnimationFrame(girar);
  }

  function nodo(evento) {
    let registro = nodos.get(evento.id);
    if (!registro) {
      const ficha = h('div', 'haz');
      ficha.style.setProperty('--color', evento.color || '#4fd8ff');
      ficha.append(insignia(evento), h('b', '', evento.nombre), h('span', 'estado', ''));
      fichas.append(ficha);
      const n = nodos.size;
      registro = { datos: { letras: 0 }, ficha, electron: null, haz: null, orbita: n % ORBITAS.length, fase: n * 2.1 + 0.6, radio: 1.25 };
      if (!guardado) {
        registro.electron = h('div', 'electron');
        registro.electron.style.setProperty('--color', evento.color || '#4fd8ff');
        registro.electron.append(insignia(evento));
        registro.electron.title = evento.nombre;
        registro.haz = dibujo.appendChild(trazo('line', { class: 'rayo-atomo' }));
        registro.haz.style.setProperty('--color', evento.color || '#4fd8ff');
        escena.append(registro.electron);
      }
      nodos.set(evento.id, registro);
    }
    const { tipo, ...datos } = evento;
    Object.assign(registro.datos, datos);
    if (registro.haz) registro.haz.dataset.estado = registro.datos.estado;
    pintarFicha(registro);
    if (!guardado && quieta) colocar(0);
  }

  function fin() {
    acabado = true;
    clearInterval(reloj);
    cancelAnimationFrame(cuadro);
    elemento.classList.add('quieto');
    if (!guardado) cuenta.textContent = segundos(Date.now() - inicio);
  }

  if (guardado) {
    for (const datos of guardado) nodo({ ...datos });
    fin();
  } else {
    if (!adorno) reloj = setInterval(() => { cuenta.textContent = segundos(Date.now() - inicio); }, 100);
    if (quieta) setTimeout(() => colocar(0), 0);
    else cuadro = requestAnimationFrame(girar);
  }

  return {
    elemento,
    plan(texto) { pie.textContent = texto; },
    nodo,
    letras(id, cuantas) {
      const registro = nodos.get(id);
      if (!registro) return;
      registro.datos.letras = cuantas;
      if (registro.datos.estado === 'escribiendo') registro.ficha.querySelector('.estado').textContent = fraseDeEstado(registro.datos);
    },
    fin,
    nodos() { return [...nodos.values()].map(r => ({ ...r.datos })); },
  };
}
