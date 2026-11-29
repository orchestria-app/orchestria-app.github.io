// La pantalla: une el motor (director, catálogo, cupos) con lo que la persona ve y toca.

import { APP, CONTACTO, SERVICIOS, ORDEN, utilizable } from './servicios.js';
import { esSobre, crearLlave, cerrar as cerrarSobre, abrir as abrirSobre, MINIMO } from './candado.js';
import { descubrir, CADUCA } from './catalogo.js';
import { crearCupos } from './cupos.js';
import { atender, SinIA, Parada } from './director.js';
import { clasificar } from './selector.js';
import { pintar, infoDeValla } from './marcado.js';
import { extraerArchivos, fabricar, extension, nombreLimpio, leerCsv, tipoDe } from './archivos.js';
import { leerAdjunto, adjuntoDeEstanteria } from './adjuntos.js';
import { ajustes, estanteria, conversaciones, identificador, ponerAvisoDeGuardado } from './almacen.js';
import { crearNucleo } from './nucleo.js';
import { IDIOMAS, idioma, ponerIdioma, elegirIdioma, idiomaRegional, tr, plural, porTraducir } from './idioma.js';

const SVG = 'http://www.w3.org/2000/svg';
const DEMO = /demo/.test(location.hash);
const MAX_MANUAL = 4;

// El idioma se pone antes de pintar nada: el guardado o, si no hay, el del navegador (también en la demostración).
const PEDIDOS = navigator.languages?.length ? navigator.languages : [navigator.language];
ponerIdioma(elegirIdioma(ajustes.leer('idioma', null), PEDIDOS));

// ---------- Utilidades de página ----------

const $ = id => document.getElementById(id);

function h(etiqueta, props = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [nombre, valor] of Object.entries(props)) {
    if (valor == null || valor === false) continue;
    if (nombre === 'clase') e.className = valor;
    else if (nombre === 'texto') e.textContent = valor;
    else if (/^al[A-Z]/.test(nombre)) e.addEventListener(nombre.slice(2).toLowerCase(), valor);
    else e.setAttribute(nombre, valor === true ? '' : valor);
  }
  e.append(...hijos.flat().filter(x => x != null && x !== false));
  return e;
}

function icono(nombre) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const uso = document.createElementNS(SVG, 'use');
  uso.setAttribute('href', `iconos/trazos.svg#${nombre}`);
  svg.append(uso);
  return svg;
}

function accion(nombreIcono, etiqueta, alPulsar, clase = 'accion') {
  return h('button', { type: 'button', clase, 'aria-label': etiqueta, title: etiqueta, alClick: alPulsar }, icono(nombreIcono));
}

function chapa(servicio) {
  const datos = SERVICIOS[servicio] || { sigla: '?', color: '#4fd8ff' };
  const e = h('span', { clase: 'chapa', texto: datos.sigla });
  e.style.setProperty('--color', datos.color);
  return e;
}

function decir(texto) { $('voz').textContent = texto; }

let relojAviso = null;
function avisoGeneral(texto, ms = 7000) {
  const caja = $('aviso-general');
  caja.textContent = texto;
  caja.hidden = false;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { caja.hidden = true; }, ms);
}

function tamano(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toLocaleString(idioma(), { maximumFractionDigits: 1 })} MB`;
}

function hora(ms) { return new Date(ms).toLocaleTimeString(idioma(), { hour: '2-digit', minute: '2-digit' }); }
function fecha(ms) { return new Date(ms).toLocaleDateString(idioma(), { day: 'numeric', month: 'short' }) + ', ' + hora(ms); }
function segundos(ms) { return (ms / 1000).toLocaleString(idioma(), { maximumFractionDigits: 1 }) + ' s'; }

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    avisoGeneral(tr('Copiado.'), 2000);
  } catch {
    avisoGeneral(tr('El navegador no ha dejado copiar. Selecciona el texto y cópialo a mano.'));
  }
}

/** Pone en el idioma actual lo que index.html trae escrito en español (los atributos data-tr*). */
function traducirPagina() {
  document.documentElement.lang = idioma();
  for (const elemento of document.querySelectorAll('[data-tr]')) elemento.textContent = tr(elemento.dataset.tr);
  const atributos = { 'data-tr-title': 'title', 'data-tr-label': 'aria-label', 'data-tr-placeholder': 'placeholder', 'data-tr-content': 'content' };
  for (const [marca, atributo] of Object.entries(atributos)) {
    for (const elemento of document.querySelectorAll(`[${marca}]`)) elemento.setAttribute(atributo, tr(elemento.getAttribute(marca)));
  }
}

/** El desplegable para cambiar de idioma: guarda el elegido (también en la demostración) y recarga la página. */
function selectorDeIdioma() {
  const lista = h('select', { id: 's-idioma', alChange: evento => { ajustes.guardar('idioma', evento.target.value); location.reload(); } },
    Object.entries(IDIOMAS).map(([codigo, nombre]) => h('option', { value: codigo, lang: codigo, texto: nombre })));
  lista.value = idioma();
  return h('label', { clase: 'opcion idioma' }, h('span', { texto: tr('Idioma') }), lista);
}

// ---------- Estado ----------

const guardar = (nombre, valor) => { if (!DEMO) ajustes.guardar(nombre, valor); };

// Si la persona puso contraseña, las claves están en un sobre cifrado («cofre») y no se pueden
// leer hasta que la escriba. La llave vive solo en memoria mientras la página está abierta.
const CERRADO = !DEMO && esSobre(ajustes.leer('cofre', null));
let candado = null;

const estado = {
  cerrado: CERRADO,
  claves: CERRADO ? {} : ajustes.leer('claves', {}),
  claveTavily: CERRADO ? '' : ajustes.leer('tavily', ''),
  catalogo: ajustes.leer('catalogo', null),
  avisosCatalogo: {},
  votos: ajustes.leer('votos', {}),
  apagados: ajustes.leer('apagados', []),
  modo: ajustes.leer('modo', 'auto'),
  manual: ajustes.leer('manual', []),
  contraste: ajustes.leer('contraste', 'auto'),
  conPago: ajustes.leer('conPago', false) === true,
  internet: ajustes.leer('internet', 'auto'),
  adjuntos: [],
  conversacion: { id: identificador(), titulo: '', fecha: Date.now(), turnos: [] },
  ocupado: false,
  corte: null,
  red: (...argumentos) => fetch(...argumentos),
};

async function escribirCofre() {
  const sobre = await cerrarSobre({ claves: estado.claves, tavily: estado.claveTavily }, candado);
  if (!DEMO) ajustes.guardar('cofre', sobre);
}

let colaDeClaves = Promise.resolve();
/** Guarda las claves: cifradas si hay contraseña, tal cual si no. Con las claves bloqueadas no hace nada. */
function guardarClaves() {
  if (estado.cerrado) return colaDeClaves;
  if (!candado) { guardar('claves', estado.claves); guardar('tavily', estado.claveTavily); return colaDeClaves; }
  colaDeClaves = colaDeClaves.then(escribirCofre).catch(error => {
    console.error('No se han podido cifrar las claves', error.name);
    avisoGeneral(tr('No se han podido cifrar las claves: {motivo}.', { motivo: error.message }), 10000);
  });
  return colaDeClaves;
}

/** De lo que sale del cofre solo se aceptan claves de servicios conocidos. */
function clavesLimpias(dato) {
  return Object.fromEntries(Object.entries(dato && typeof dato === 'object' ? dato : {})
    .filter(([servicio, clave]) => Object.hasOwn(SERVICIOS, servicio) && typeof clave === 'string' && clave));
}

const cuposLeidos = ajustes.leer('cupos', {});
const estadoCupos = cuposLeidos && typeof cuposLeidos === 'object' && !Array.isArray(cuposLeidos) ? cuposLeidos : {};
const cupos = crearCupos(estadoCupos, () => Date.now(), () => guardar('cupos', estadoCupos));

const enMemoria = new Map();      // archivos de esta sesión, por si el navegador no deja guardarlos
const direcciones = new Map();    // id de archivo -> dirección temporal para enseñarlo

function modelosUtiles() {
  return (estado.catalogo?.modelos || []).filter(m => utilizable(m.servicio, estado.claves));
}

function mundo(senal) {
  return {
    modelos: estado.catalogo?.modelos || [], claves: estado.claves, cupos, votos: estado.votos,
    apagados: estado.apagados, claveTavily: estado.claveTavily, red: estado.red, senal, conPago: estado.conPago,
  };
}

// ---------- Catálogo ----------

async function cargarCatalogo(forzar = false, soloServicio = null) {
  const viejo = estado.catalogo;
  if (!forzar && viejo?.modelos?.length && Date.now() - viejo.hora < CADUCA) return;
  const nuevo = await descubrir(estado.claves, viejo, estado.red, soloServicio);
  estado.catalogo = { hora: nuevo.hora, modelos: nuevo.modelos };
  estado.avisosCatalogo = soloServicio ? { ...estado.avisosCatalogo, [soloServicio]: nuevo.avisos[soloServicio] } : nuevo.avisos;
  guardar('catalogo', estado.catalogo);
  refrescarCuentas();
}

/** Cifra corta: 950, 12,3 k, 1,2 M. */
function corto(n) {
  const cifra = (v, letra) => v.toLocaleString(idioma(), { maximumFractionDigits: 1 }) + ' ' + letra;
  return n >= 1e6 ? cifra(n / 1e6, 'M') : n >= 1000 ? cifra(n / 1000, 'k') : String(Math.round(n));
}

/** Cuándo se reinicia el cupo gratuito de un servicio, en una frase. */
function fraseReinicio(servicio) {
  const r = cupos.deServicio(servicio).reinicio;
  if (r.tipo === 'diario') return tr('Se reinicia cada día a las {hora}', { hora: hora(r.hora) });
  return {
    continuo: tr('Se recarga sola, poco a poco, minuto a minuto'),
    mensual: tr('Se reinicia cada mes'),
    unico: tr('No se reinicia: es un crédito de una sola vez'),
    saldo: tr('No se reinicia: gastas de tu saldo'),
  }[r.tipo] || '';
}

/** Lo gastado hoy en un servicio, y lo que dice él mismo si lo dice: «3 consultas · 4,1 k tokens · 1 imagen». */
function fraseGastoHoy(servicio) {
  const c = cupos.deServicio(servicio);
  const partes = [plural('{n} consulta', '{n} consultas', c.peticiones), tr('{n} tokens', { n: corto(c.tokens) })];
  if (c.imagenes) partes.push(plural('{n} imagen', '{n} imágenes', c.imagenes));
  return partes.join(' · ');
}

/** Las líneas del cupo de un servicio para «Mis IAs». */
function bloqueCupo(servicio) {
  const datos = SERVICIOS[servicio];
  if (!datos.cupo) return null;
  const c = cupos.deServicio(servicio);
  const lineas = [h('p', { clase: 'cupo-que', texto: tr(datos.cupo.texto) }),
    h('p', { texto: tr('Hoy llevas: {lista}', { lista: fraseGastoHoy(servicio) }) })];
  if (datos.cupo.reinicio === 'mensual') {
    lineas.push(h('p', { texto: datos.tope?.peticionesMes
      ? tr('Este mes: {n} de {tope} consultas', { n: c.mes.peticiones, tope: datos.tope.peticionesMes.toLocaleString(idioma()) })
      : plural('Este mes: {n} consulta', 'Este mes: {n} consultas', c.mes.peticiones) }));
  }
  if (c.real?.limite) lineas.push(h('p', { clase: 'cupo-real', texto: tr('Dato de {nombre}: te quedan {quedan} de {limite} consultas hoy', { nombre: datos.nombre, quedan: c.real.quedan, limite: c.real.limite }) }));
  if (Number.isFinite(c.real?.saldo)) lineas.push(h('p', { clase: 'cupo-real', texto: tr('Dato de {nombre}: te quedan {saldo} $ de saldo', { nombre: datos.nombre, saldo: c.real.saldo.toLocaleString(idioma(), { maximumFractionDigits: 2 }) }) }));
  if (avisosCupo[servicio]) lineas.push(h('p', { clase: 'cupo-aviso', texto: avisosCupo[servicio] }));
  const reinicio = fraseReinicio(servicio);
  if (reinicio) lineas.push(h('p', { clase: 'cupo-reinicio', texto: '↻ ' + reinicio }));
  return h('div', { clase: 'cupo', role: 'group', 'aria-label': tr('Cupo gratuito de {nombre}', { nombre: datos.nombre }) }, ...lineas);
}

// Lo que no se pudo preguntar a un servicio sobre su cupo: se dice, no se calla.
const avisosCupo = {};

/**
 * Pregunta su cupo real a los servicios que lo dicen desde una página web: OpenRouter (consultas
 * gratuitas de hoy) y Pollinations con clave (saldo). Devuelve true si algo ha cambiado.
 */
async function consultarCupos() {
  if (DEMO) return false;
  const tareas = [];
  if (estado.claves.openrouter) {
    tareas.push((async () => {
      const r = await estado.red('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${estado.claves.openrouter}` }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(tr('error {codigo}', { codigo: r.status }));
      const libre = (await r.json())?.data?.free_model_daily_requests;
      if (!Number.isFinite(libre?.remaining) || !Number.isFinite(libre?.limit)) throw new Error(tr('no lo dice'));
      cupos.real('openrouter', { quedan: libre.remaining, limite: libre.limit });
    })().then(() => { delete avisosCupo.openrouter; }, error => { avisosCupo.openrouter = tr('No se ha podido preguntar el cupo a {nombre}: {motivo}', { nombre: 'OpenRouter', motivo: error.message }); }));
  }
  if (estado.claves.pollen) {
    tareas.push((async () => {
      const r = await estado.red('https://gen.pollinations.ai/account/balance', { headers: { Authorization: `Bearer ${estado.claves.pollen}` }, signal: AbortSignal.timeout(15000) });
      if (r.status === 401 || r.status === 403) throw new Error(tr('tu clave no tiene permiso para ver el saldo'));
      if (!r.ok) throw new Error(tr('error {codigo}', { codigo: r.status }));
      const saldo = Number((await r.json())?.balance);
      if (!Number.isFinite(saldo)) throw new Error(tr('no lo dice'));
      cupos.real('pollen', { saldo });
    })().then(() => { delete avisosCupo.pollen; }, error => { avisosCupo.pollen = tr('No se ha podido preguntar el cupo a {nombre}: {motivo}', { nombre: 'Pollinations', motivo: error.message }); }));
  }
  if (!tareas.length) return false;
  await Promise.all(tareas);
  return true;
}

function fraseDelContador(utiles) {
  const resumen = cupos.resumen(utiles);
  return tr('Hoy llevas {usados} tokens. Potencia disponible: {p} %', { usados: corto(resumen.usados), p: resumen.porcentaje });
}

// ---------- Vincular la cuenta de OpenRouter (sin servidor: OAuth con PKCE) ----------

function enBase64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function vincularOpenRouter() {
  const verificador = enBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const reto = enBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador)));
  ajustes.guardar('vinculo', { verificador, hora: Date.now() });
  const vuelta = location.origin + location.pathname;
  location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(vuelta)}&code_challenge=${reto}&code_challenge_method=S256`;
}

/** Al volver de OpenRouter con un código en la dirección, se cambia por la clave. Devuelve true si la hay nueva. */
async function terminarVinculo() {
  const codigo = new URLSearchParams(location.search).get('code');
  if (!codigo) return false;
  history.replaceState(null, '', location.pathname);
  const pendiente = ajustes.leer('vinculo', null);
  ajustes.guardar('vinculo', null);
  // Solo vale si esta misma aplicación empezó el vínculo hace menos de diez minutos.
  const verificador = pendiente && typeof pendiente.verificador === 'string' && Date.now() - pendiente.hora < 600000 ? pendiente.verificador : '';
  const fallo = motivo => { avisoGeneral(tr('No se ha podido vincular la cuenta: {motivo}.', { motivo }), 10000); return false; };
  if (!verificador) return fallo(tr('el enlace de vuelta se ha abierto en otro navegador'));
  if (estado.cerrado) return fallo(tr('tus claves están bloqueadas'));
  if (estado.claves.openrouter) return fallo(tr('ya tienes una clave de OpenRouter guardada'));
  if (!confirm(tr('¿Acabas de pulsar «Vincular mi cuenta» de OpenRouter? Acepta solo si has sido tú.'))) return false;
  try {
    const respuesta = await estado.red('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codigo, code_verifier: verificador, code_challenge_method: 'S256' }),
      signal: AbortSignal.timeout(20000),
    });
    const clave = respuesta.ok ? (await respuesta.json()).key : '';
    if (typeof clave !== 'string' || !clave) return fallo(`error ${respuesta.status}`);
    estado.claves = { ...estado.claves, openrouter: clave };
    guardarClaves();
    cupos.perdonar('openrouter');
    avisoGeneral(tr('Cuenta de OpenRouter vinculada.'), 6000);
    return true;
  } catch (error) {
    console.error('No se ha podido vincular OpenRouter', error);
    return fallo(tr('no contesta'));
  }
}

// Donaciones por PayPal, con cantidades pequeñas como en ChitON. {cantidad} se cambia por la elegida.
const DONAR = 'https://paypal.me/em3ge89/{cantidad}EUR';
const CANTIDADES = ['0.25', '0.50', '1', '2', '5', null];      // null = la que la persona quiera

function enlaceDeDonar() {
  if (!/OrchestrIAApp/.test(navigator.userAgent)) return DONAR;
  try {
    const dado = window.OrchestrIAAndroid?.donar && window.__orchestriaLlave ? String(window.OrchestrIAAndroid.donar(window.__orchestriaLlave) || '') : '';
    return /^https:\/\//.test(dado) ? dado : '';
  } catch {
    return '';      // una aplicación antigua sin esa función: no se enseña el enlace
  }
}

function pintarDonar() {
  const hueco = document.querySelector('.donar');
  if (!hueco) return;
  const enlace = enlaceDeDonar();
  if (!enlace) { hueco.replaceChildren(); return; }
  const euros = new Intl.NumberFormat(idioma(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const centimos = new Intl.NumberFormat(idioma(), { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
  hueco.replaceChildren(
    h('span', { texto: tr('OrchestrIA es gratis y no tiene anuncios. Si te resulta útil:') + ' ' + tr('☕ invítame a un café') }),
    h('span', { clase: 'cantidades' }, CANTIDADES.map(cantidad => h('a', {
      clase: 'cantidad', target: '_blank', rel: 'noopener noreferrer',
      // Con cantidad, PayPal abre ya con ese importe; sin ella, deja escribir el que se quiera.
      href: cantidad ? enlace.replace('{cantidad}', cantidad) : enlace.replace(/\/?\{cantidad\}EUR$/, ''),
      texto: !cantidad ? tr('Otra') : cantidad.includes('.') ? centimos.format(Number(cantidad)) : euros.format(Number(cantidad)),
    }))));
}

function refrescarCuentas() {
  const utiles = modelosUtiles().filter(m => !estado.apagados.includes(m.clave));
  $('cuenta-ias').textContent = String(utiles.length);
  const linea = document.querySelector('.estado-ias');
  if (linea) {
    const datos = { n: utiles.length, s: new Set(utiles.map(m => m.servicio)).size };
    const frase = !utiles.length ? (estado.catalogoMirado ? tr('No encuentro ninguna IA disponible: revisa la conexión a Internet.') : tr('Buscando IAs disponibles…'))
      : datos.n === 1 ? tr('Tienes {n} IA lista de {s} servicio.', datos)
      : datos.s === 1 ? tr('Tienes {n} IAs listas de {s} servicio.', datos)
      : tr('Tienes {n} IAs listas de {s} servicios.', datos);
    linea.replaceChildren(frase + ' ',
      h('a', { href: '#', texto: tr('Añadir más IAs gratis'), alClick: e => { e.preventDefault(); abrirIAs(); } }),
      utiles.length > 0 && h('span', { clase: 'contador', texto: fraseDelContador(utiles) }));
  }
  // La barra fina bajo la cabecera: cuánta potencia gratuita queda hoy.
  const resumen = cupos.resumen(utiles);
  const barra = $('energia');
  barra.firstElementChild.style.width = `${resumen.porcentaje}%`;
  barra.classList.toggle('poca', resumen.porcentaje < 25);
  barra.setAttribute('aria-label', tr('Potencia disponible hoy: {p} %', { p: resumen.porcentaje }));
  barra.title = fraseDelContador(utiles);
  if (estado.atomo?.elemento.isConnected) {
    for (const servicio of new Set(utiles.map(m => m.servicio))) {
      estado.atomo.nodo({ id: 'adorno:' + servicio, servicio, papel: 'respuesta', nombre: SERVICIOS[servicio].nombre, sigla: SERVICIOS[servicio].sigla, color: SERVICIOS[servicio].color, estado: 'hecho' });
    }
  }
  pintarElegidas();
}

// ---------- Bienvenida ----------

// Las ideas de ejemplo, en español: se traducen al pintarlas. Cada traducción tiene que seguir
// siendo de su clase para el clasificador (la de la imagen, una imagen; la de actualidad, con Internet).
const IDEAS = [
  [porTraducir('Contrastar'), porTraducir('¿Me conviene más amortizar la hipoteca o invertir ese dinero?')],
  [porTraducir('Documento'), porTraducir('Hazme un documento de Word con un plan de entrenamiento de cuatro semanas para empezar a correr')],
  [porTraducir('Imagen'), porTraducir('Dibújame un faro al atardecer, en acuarela')],
  [porTraducir('Actualidad'), porTraducir('¿Qué noticias de tecnología importantes hay hoy?')],
];

function pintarBienvenida() {
  // El átomo de la bienvenida: giran los logotipos de los servicios que la persona tiene listos.
  estado.atomo = crearNucleo(null, '', { adorno: true });
  const reactor = estado.atomo.elemento;
  const ideas = h('div', { clase: 'ideas' }, IDEAS.map(([clase, frase]) =>
    h('button', { type: 'button', clase: 'idea', alClick: () => { $('texto').value = tr(frase); ajustarCaja(); $('texto').focus(); } },
      h('b', { texto: tr(clase) }), h('span', { texto: tr(frase) }))));
  $('charla').replaceChildren(h('section', { clase: 'bienvenida' },
    reactor,
    h('h1', { texto: tr('¿Qué necesitas?') }),
    h('p', { texto: tr('{app} manda cada consulta a la IA gratuita más capaz para esa tarea, pregunta a varias cuando conviene contrastar y te enseña en vivo a quién consulta.', { app: APP }) }),
    ideas,
    h('p', { clase: 'estado-ias' }),
    h('p', { clase: 'donar' }),
    h('p', { clase: 'idioma-actual' },
      h('a', { href: '#', lang: idioma(), texto: IDIOMAS[idioma()], 'aria-label': `${tr('Idioma')}: ${IDIOMAS[idioma()]}`, title: tr('Cambiar de idioma'), alClick: e => { e.preventDefault(); abrirIAs(); } }))));
  refrescarCuentas();
  pintarDonar();
}

// ---------- Adjuntos ----------

function pintarAdjuntos() {
  $('adjuntos').replaceChildren(...estado.adjuntos.map(adjunto => h('span', { clase: 'ficha' + (adjunto.cargando ? ' cargando' : ''), title: adjunto.aviso || adjunto.nombre },
    icono(adjunto.clase === 'imagen' ? 'foto' : 'hoja'),
    h('span', { texto: adjunto.cargando ? tr('Leyendo {nombre}…', { nombre: adjunto.nombre }) : adjunto.nombre }),
    h('button', { type: 'button', 'aria-label': tr('Quitar {nombre}', { nombre: adjunto.nombre }), alClick: () => { estado.adjuntos = estado.adjuntos.filter(a => a !== adjunto); pintarAdjuntos(); } }, icono('cerrar')))));
}

async function adjuntar(archivos) {
  for (const archivo of archivos) {
    const pendiente = { nombre: archivo.name || 'pegado.png', clase: 'texto', cargando: true, imagenes: [], texto: '' };
    estado.adjuntos.push(pendiente);
    pintarAdjuntos();
    try {
      const leido = await leerAdjunto(archivo, pendiente.nombre);
      Object.assign(pendiente, leido, { cargando: false });
      if (leido.aviso) avisoGeneral(tr('{nombre}: {aviso}.', { nombre: leido.nombre, aviso: leido.aviso }));
      else if (!leido.texto?.trim() && !leido.imagenes?.length) avisoGeneral(tr('{nombre} no tiene texto que se pueda leer: la IA no verá nada de él.', { nombre: leido.nombre }), 10000);
    } catch (error) {
      estado.adjuntos = estado.adjuntos.filter(a => a !== pendiente);
      // Los errores con frase propia (ya en el idioma de la persona) se enseñan tal cual; los de las bibliotecas, que vienen en inglés, se cambian por una frase propia.
      const motivo = /password/i.test(error?.name + ' ' + error?.message) ? tr('está protegido con contraseña')
        : error?.constructor === Error && error.message ? error.message : tr('está dañado o tiene un formato que no sé abrir');
      console.error('No se ha podido leer el adjunto', error);
      avisoGeneral(tr('No puedo adjuntar {nombre}: {motivo}.', { nombre: pendiente.nombre, motivo }), 9000);
    }
    pintarAdjuntos();
  }
}

function adjuntarTexto(nombre, texto) {
  estado.adjuntos.push({ nombre, clase: 'texto', texto, imagenes: [], aviso: '' });
  pintarAdjuntos();
  $('texto').focus();
  decir(tr('{nombre} añadido a la siguiente consulta.', { nombre }));
  avisoGeneral(tr('«{nombre}» va adjunto a tu siguiente consulta.', { nombre }), 3500);
}

// ---------- Estantería ----------

async function leerRegistro(id) {
  if (enMemoria.has(id)) return enMemoria.get(id);
  try {
    return await estanteria.leer(id) || null;
  } catch (error) {
    console.error('No se ha podido leer de la estantería', error);
    avisoGeneral(tr('El navegador no deja leer la estantería ahora mismo.'));
    return null;
  }
}

async function alEstante(nombre, blob, texto, origen) {
  const registro = { id: identificador(), nombre: nombreLimpio(nombre), tipo: blob.type || tipoDe(nombre), blob, texto, origen, fecha: Date.now(), tamano: blob.size };
  enMemoria.set(registro.id, registro);
  let guardado = true;
  if (!DEMO) {      // en la demostración no se toca la estantería de verdad
    try {
      await estanteria.guardar(registro);
    } catch (error) {
      console.error('No se ha podido guardar en la estantería', error);
      guardado = false;
    }
  }
  refrescarEstanteria();
  return { meta: { id: registro.id, nombre: registro.nombre, tipo: registro.tipo, tamano: registro.tamano }, guardado };
}

async function refrescarEstanteria() {
  let cuantos = enMemoria.size;
  try { cuantos = Math.max(cuantos, (await estanteria.todos()).length); } catch { /* sin almacén: valen los de esta sesión */ }
  $('cuenta-estanteria').textContent = String(cuantos);
  $('cuenta-estanteria').hidden = cuantos === 0;
}

async function direccionDe(id) {
  if (direcciones.has(id)) return direcciones.get(id);
  const registro = await leerRegistro(id);
  if (!registro) return null;
  const url = URL.createObjectURL(registro.blob);
  direcciones.set(id, url);
  return url;
}

async function usarEnConsulta(id) {
  const registro = await leerRegistro(id);
  if (!registro) { avisoGeneral(tr('Ese archivo ya no está en la estantería.')); return; }
  try {
    const adjunto = await adjuntoDeEstanteria(registro);
    estado.adjuntos.push(adjunto);
    pintarAdjuntos();
    for (const ventana of document.querySelectorAll('dialog[open]')) ventana.close();
    $('texto').focus();
    avisoGeneral(tr('«{nombre}» va adjunto a tu siguiente consulta.', { nombre: registro.nombre }), 3500);
  } catch (error) {
    avisoGeneral(tr('No puedo adjuntar {nombre}: {motivo}.', { nombre: registro.nombre, motivo: error.message }));
  }
}

async function descargar(id) {
  const registro = await leerRegistro(id);
  if (!registro) { avisoGeneral(tr('Ese archivo ya no está en la estantería.')); return; }
  // Dentro de la aplicación de Android no existen las descargas del navegador: se le pide a la
  // aplicación que guarde el archivo en la carpeta Descargas. La llave solo la tiene la página
  // principal, así que un marco aislado (la vista previa) no puede usar este camino.
  const puente = window.OrchestrIAAndroid;
  if (puente && window.__orchestriaLlave) {
    try {
      const datos = await new Promise((bien, mal) => {
        const lector = new FileReader();
        lector.onload = () => bien(String(lector.result).split(',', 2)[1] || '');
        lector.onerror = () => mal(lector.error);
        lector.readAsDataURL(registro.blob);
      });
      const fallo = puente.guardar(window.__orchestriaLlave, registro.nombre, registro.tipo || '', datos);
      avisoGeneral(fallo
        ? tr('No se ha podido guardar «{nombre}»: {motivo}.', { nombre: registro.nombre, motivo: fallo })
        : tr('«{nombre}» está en la carpeta Descargas del móvil.', { nombre: registro.nombre }), 6000);
    } catch (error) {
      console.error('No se ha podido pasar el archivo a la aplicación', error);
      avisoGeneral(tr('No se ha podido guardar «{nombre}»: {motivo}.', { nombre: registro.nombre, motivo: tr('el archivo es demasiado grande') }));
    }
    return;
  }
  const url = URL.createObjectURL(registro.blob);
  const enlace = h('a', { href: url, download: registro.nombre });
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function ver(id) {
  const registro = await leerRegistro(id);
  if (!registro) { avisoGeneral(tr('Ese archivo ya no está en la estantería.')); return; }
  const cuerpo = $('c-vista');
  $('t-vista').textContent = registro.nombre;
  const ext = extension(registro.nombre);
  let contenido;
  if (/^image\//.test(registro.tipo)) {
    contenido = h('img', { clase: 'vista-imagen', src: await direccionDe(id), alt: registro.texto || registro.nombre });
  } else {
    const texto = registro.texto || await registro.blob.text();
    if (ext === 'docx' || ext === 'md') { contenido = h('div', { clase: 'texto' }); pintar(contenido, texto); }
    else if (ext === 'xlsx' || ext === 'csv') {
      const filas = leerCsv(texto);
      const tabla = h('table');
      filas.forEach((fila, n) => tabla.append(h('tr', {}, fila.map(celda => h(n ? 'td' : 'th', { texto: celda })))));
      contenido = h('div', { clase: 'texto' }, h('div', { clase: 'tabla' }, tabla));
    } else if (ext === 'html' || ext === 'htm') {
      // La página generada se enseña funcionando, pero dentro de una jaula (vista.html) que no puede
      // leer las claves ni conectarse a ningún sitio.
      const marco = h('iframe', { clase: 'vista-pagina', sandbox: 'allow-scripts', src: 'vista.html', title: registro.nombre, referrerpolicy: 'no-referrer' });
      const entregar = evento => {
        if (evento.source !== marco.contentWindow || !evento.data?.vistaLista) return;
        window.removeEventListener('message', entregar);
        marco.contentWindow.postMessage({ pagina: texto }, '*');
      };
      window.addEventListener('message', entregar);
      $('d-vista').addEventListener('close', () => window.removeEventListener('message', entregar), { once: true });
      contenido = h('div', {}, marco, h('details', { clase: 'fuentes' }, h('summary', { texto: tr('Ver el código de la página') }), h('pre', { clase: 'vista-texto', texto: texto.slice(0, 200000) })));
    } else contenido = h('pre', { clase: 'vista-texto', texto: texto.slice(0, 200000) });
  }
  cuerpo.replaceChildren(contenido, h('div', { clase: 'pie-ventana' },
    h('button', { type: 'button', clase: 'boton', alClick: () => usarEnConsulta(id) }, icono('cadena'), tr('Usar en la siguiente consulta')),
    h('button', { type: 'button', clase: 'boton principal', alClick: () => descargar(id) }, icono('descargar'), tr('Descargar'))));
  abrir('d-vista');
}

function tarjetaArchivo(meta, alBorrar = null) {
  const esImagen = /^image\//.test(meta.tipo);
  const tarjeta = h('div', { clase: 'archivo' });
  if (esImagen) {
    const mini = h('img', { clase: 'mini', alt: '' });
    direccionDe(meta.id).then(url => { if (url) mini.src = url; });
    tarjeta.append(mini);
  } else tarjeta.append(icono('hoja'));
  tarjeta.append(
    h('div', { clase: 'datos' }, h('b', { texto: meta.nombre, title: meta.nombre }), h('small', { texto: tamano(meta.tamano) + (meta.fecha ? ' · ' + fecha(meta.fecha) : '') })),
    h('div', { clase: 'acciones' },
      accion('cadena', tr('Usar {nombre} en la siguiente consulta', { nombre: meta.nombre }), () => usarEnConsulta(meta.id)),
      accion('ojo', tr('Ver {nombre}', { nombre: meta.nombre }), () => ver(meta.id)),
      accion('descargar', tr('Descargar {nombre}', { nombre: meta.nombre }), () => descargar(meta.id)),
      alBorrar && accion('papelera', tr('Borrar {nombre}', { nombre: meta.nombre }), alBorrar)));
  return tarjeta;
}

async function abrirEstanteria() {
  const cuerpo = $('c-estanteria');
  let lista = [];
  try { lista = await estanteria.todos(); } catch { /* sin almacén: valen los de esta sesión */ }
  // Se suman los de esta sesión que no llegaron a guardarse (demostración o navegador sin almacén).
  lista = [...lista, ...[...enMemoria.values()].filter(r => !lista.some(g => g.id === r.id))].sort((a, b) => b.fecha - a.fecha);
  const pintarLista = () => {
    cuerpo.replaceChildren(
      h('p', { texto: tr('Aquí se guardan los archivos e imágenes que generan las IAs. Con el botón de la cadena los adjuntas a otra consulta: así encadenas un trabajo con el siguiente.') }),
      lista.length
        ? h('div', { clase: 'lista' }, lista.map(registro => tarjetaArchivo(registro, async () => {
          try { await estanteria.borrar(registro.id); } catch (error) { console.error(error); avisoGeneral(tr('No se ha podido borrar: el navegador no deja tocar la estantería.')); return; }
          enMemoria.delete(registro.id);
          lista = lista.filter(r => r !== registro);
          pintarLista();
          refrescarEstanteria();
        })))
        : h('p', { clase: 'vacio', texto: tr('Todavía no hay nada. Pide un documento, una hoja de cálculo, un programa o una imagen.') }),
      lista.length > 1 && h('div', { clase: 'pie-ventana' }, h('button', { type: 'button', clase: 'boton peligro', alClick: async () => {
        if (!confirm(tr('¿Borrar todos los archivos de la estantería? No se puede deshacer.'))) return;
        try { await estanteria.vaciar(); } catch (error) { console.error(error); avisoGeneral(tr('No se ha podido vaciar: el navegador no deja tocar la estantería.')); return; }
        enMemoria.clear();
        lista = [];
        pintarLista();
        refrescarEstanteria();
      } }, icono('papelera'), tr('Vaciar la estantería'))));
  };
  pintarLista();
  abrir('d-estanteria');
}

// ---------- Pintar un turno ----------

function pintarPregunta(pregunta) {
  return h('div', { clase: 'pregunta' }, pregunta.texto,
    pregunta.adjuntos.length > 0 && h('div', { clase: 'fichas' }, pregunta.adjuntos.map(a =>
      h('span', { clase: 'ficha fija' }, icono(a.clase === 'imagen' ? 'foto' : 'hoja'), h('span', { texto: a.nombre })))));
}

const EXTENSIONES = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', html: 'html', css: 'css', json: 'json', bash: 'sh', sh: 'sh', shell: 'sh', powershell: 'ps1', sql: 'sql', java: 'java', kotlin: 'kt', csv: 'csv', markdown: 'md', md: 'md', svg: 'svg', xml: 'xml', yaml: 'yml', c: 'c', cpp: 'cpp', go: 'go', rust: 'rs', php: 'php', ruby: 'rb' };

function barraDeCodigo(bloque, elemento) {
  const { lenguaje, nombre } = infoDeValla(bloque.info);
  const barra = h('div', { clase: 'barra' },
    h('span', { texto: nombre || lenguaje || tr('código') }),
    accion('copiar', tr('Copiar este bloque'), () => copiar(bloque.v)),
    !nombre && accion('guardar', tr('Guardar este bloque en la estantería'), async () => {
      // La hora del nombre se saca sin pasar por el idioma, para que no dependa de cómo escribe cada uno las horas.
      const archivo = `codigo-${new Date().toTimeString().slice(0, 5).replace(':', '')}.${EXTENSIONES[lenguaje] || 'txt'}`;
      const { guardado } = await alEstante(archivo, new Blob([bloque.v], { type: tipoDe(archivo) }), bloque.v, 'generado');
      avisoGeneral(guardado ? tr('Guardado en la estantería como «{archivo}».', { archivo }) : tr('Guardado solo para esta sesión: el navegador no deja almacenar.'));
    }));
  elemento.prepend(barra);
}

let hablando = null;
function escuchar(texto, boton) {
  if (!('speechSynthesis' in window)) { avisoGeneral(tr('Este navegador no sabe leer en voz alta.')); return; }
  speechSynthesis.cancel();
  if (hablando === boton) { hablando = null; boton.setAttribute('aria-pressed', 'false'); return; }
  if (hablando) hablando.setAttribute('aria-pressed', 'false');
  const limpio = texto.replace(/```[\s\S]*?```/g, () => ` (${tr('aquí va un bloque de código')}) `).replace(/[#*_`>|]/g, ' ').replace(/\[(\d+)\]/g, '').replace(/\s+/g, ' ');
  const frase = new SpeechSynthesisUtterance(limpio);
  frase.lang = idiomaRegional(PEDIDOS);
  frase.onend = frase.onerror = () => { if (hablando === boton) { hablando = null; boton.setAttribute('aria-pressed', 'false'); } };
  hablando = boton;
  boton.setAttribute('aria-pressed', 'true');
  speechSynthesis.speak(frase);
}

function votar(turno, respuesta, valor, botones) {
  const anterior = turno.votos?.[respuesta.clave] || 0;
  const nuevo = anterior === valor ? 0 : valor;
  turno.votos = { ...turno.votos, [respuesta.clave]: nuevo };
  estado.votos[respuesta.clave] = (estado.votos[respuesta.clave] || 0) - anterior + nuevo;
  guardar('votos', estado.votos);
  botones.bien.setAttribute('aria-pressed', String(nuevo === 1));
  botones.mal.setAttribute('aria-pressed', String(nuevo === -1));
  guardarConversacion();
}

/**
 * Avisar de un contenido ofensivo o inadecuado: no hay servidor, así que se abre el correo de la
 * persona con el aviso ya escrito para quien hace la aplicación. Nada se envía si ella no lo envía.
 */
function avisarDe(quien, contenido) {
  if (!confirm(tr('¿Avisar de que este contenido es ofensivo, peligroso o inadecuado? Se abrirá tu correo con un mensaje ya escrito para quien hace {app}. Puedes revisarlo antes de enviarlo.', { app: APP }))) return;
  const cuerpo = [tr('Qué está mal (escríbelo aquí):'), '', '', '----', `IA: ${quien}`, new Date().toISOString(), '', tr('Contenido del que se avisa:'), String(contenido).slice(0, 1200)].join('\n');
  location.href = `mailto:${CONTACTO}?subject=${encodeURIComponent(APP + ': ' + tr('aviso de contenido inadecuado'))}&body=${encodeURIComponent(cuerpo)}`;
}

function tarjetaRespuesta(turno, respuesta, esVeredicto = false) {
  const cuerpo = h('div', { clase: 'texto' });
  pintar(cuerpo, respuesta.texto, barraDeCodigo);
  const botones = {};
  botones.bien = accion('bien', tr('Buena respuesta: tenerla más en cuenta'), () => votar(turno, respuesta, 1, botones));
  botones.mal = accion('mal', tr('Mala respuesta: tenerla menos en cuenta'), () => votar(turno, respuesta, -1, botones), 'accion abajo');
  const voto = turno.votos?.[respuesta.clave] || 0;
  botones.bien.setAttribute('aria-pressed', String(voto === 1));
  botones.mal.setAttribute('aria-pressed', String(voto === -1));
  const altavoz = accion('altavoz', tr('Leer en voz alta'), () => escuchar(respuesta.texto, altavoz));
  altavoz.setAttribute('aria-pressed', 'false');
  return h('article', { clase: 'tarjeta' + (esVeredicto ? ' veredicto' : '') },
    h('header', {},
      chapa(respuesta.servicio),
      esVeredicto && h('span', { clase: 'rotulo', texto: tr('Veredicto') }),
      h('b', { texto: respuesta.nombre }),
      h('small', { texto: `${SERVICIOS[respuesta.servicio]?.nombre || ''}${respuesta.ms ? ' · ' + segundos(respuesta.ms) : ''}` }),
      h('div', { clase: 'acciones' },
        altavoz,
        accion('copiar', tr('Copiar la respuesta'), () => copiar(respuesta.texto)),
        accion('cadena', tr('Usar esta respuesta en la siguiente consulta'), () => adjuntarTexto(tr('respuesta de {nombre}.md', { nombre: respuesta.nombre }), respuesta.texto)),
        botones.bien, botones.mal,
        accion('bandera', tr('Avisar de contenido inadecuado'), () => avisarDe(`${respuesta.nombre} (${SERVICIOS[respuesta.servicio]?.nombre || respuesta.servicio})`, respuesta.texto)))),
    respuesta.titulo && h('p', { clase: 'encargo', texto: respuesta.titulo }),
    cuerpo);
}

function pintarTurno(turno) {
  const piezas = [pintarPregunta(turno.pregunta)];
  if (turno.nodos?.length) piezas.push(crearNucleo(turno.nodos, turno.motivo).elemento);
  if (turno.avisos?.length) {
    const lista = h('ul', { clase: 'avisos' }, turno.avisos.map(a => h('li', { texto: a })));
    // Muchos avisos seguidos tapan la respuesta: se pliegan.
    piezas.push(turno.avisos.length > 2
      ? h('details', { clase: 'plegados' }, h('summary', { texto: tr('Ver los {n} avisos de esta consulta', { n: turno.avisos.length }) }), lista)
      : lista);
  }
  if (turno.error) piezas.push(h('div', { clase: 'fallo-general', role: 'alert', texto: turno.error }));
  if (turno.imagen) {
    const imagen = turno.imagen.video
      ? h('video', { controls: true, playsinline: true, preload: 'metadata', 'aria-label': turno.imagen.descripcion })
      : h('img', { alt: turno.imagen.descripcion, width: 512, height: 512 });
    direccionDe(turno.imagen.id).then(url => {
      if (url) imagen.src = url;
      else imagen.replaceWith(h('p', { clase: 'vacio', texto: tr('La imagen ya no está en la estantería.') }));
    });
    piezas.push(h('figure', { clase: 'imagen-hecha' }, imagen,
      h('figcaption', { texto: tr('Descripción enviada al generador: {descripcion}', { descripcion: turno.imagen.descripcion }) }),
      h('div', { clase: 'botonera' },
        h('button', { type: 'button', clase: 'boton fino', alClick: () => usarEnConsulta(turno.imagen.id) }, icono('cadena'), tr('Usar en la siguiente consulta')),
        h('button', { type: 'button', clase: 'boton fino', alClick: () => descargar(turno.imagen.id) }, icono('descargar'), tr('Descargar')),
        h('button', { type: 'button', clase: 'boton fino', alClick: () => avisarDe(turno.imagen.modelo || 'Pollinations', tr('Descripción enviada al generador: {descripcion}', { descripcion: turno.imagen.descripcion })) }, icono('bandera'), tr('Avisar')))));
  }
  if (turno.veredicto) piezas.push(tarjetaRespuesta(turno, turno.veredicto, true));
  if (turno.respuestas?.length) {
    const tarjetas = turno.respuestas.map(r => tarjetaRespuesta(turno, r));
    if (turno.veredicto) {
      piezas.push(h('details', { clase: 'varias' },
        h('summary', { texto: tr('Ver las {n} respuestas por separado', { n: tarjetas.length }) }),
        h('div', { clase: 'rejilla' }, tarjetas)));
    } else if (tarjetas.length > 1 && turno.modo !== 'reparto') piezas.push(h('div', { clase: 'rejilla' }, tarjetas));
    else piezas.push(...tarjetas);
  }
  if (turno.archivos?.length) piezas.push(h('div', { clase: 'producidos' }, turno.archivos.map(meta => tarjetaArchivo(meta))));
  if (turno.fuentes?.length) {
    piezas.push(h('details', { clase: 'fuentes' },
      h('summary', { texto: plural('{n} fuente de Internet consultada', '{n} fuentes de Internet consultadas', turno.fuentes.length) }),
      h('ol', {}, turno.fuentes.map(f => h('li', {}, h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer', texto: f.titulo }))))));
  }
  return piezas;
}

// ---------- Enviar una consulta ----------

function historialParaIA() {
  const historial = [];
  for (const turno of estado.conversacion.turnos) {
    const respuesta = turno.veredicto?.texto || (turno.modo === 'reparto' ? turno.respuestas.map(r => `${r.titulo}\n${r.texto}`).join('\n\n') : turno.respuestas?.[0]?.texto)
      || (turno.imagen ? `[Generé una imagen con esta descripción: ${turno.imagen.descripcion}]` : '');
    if (!respuesta) continue;
    historial.push({ papel: 'usuario', texto: turno.pregunta.texto }, { papel: 'ia', texto: respuesta });
  }
  return historial;
}

function guardarConversacion() {
  if (DEMO || !estado.conversacion.turnos.length) return;
  estado.conversacion.fecha = Date.now();
  conversaciones.guardar(estado.conversacion).catch(error => {
    console.error('No se ha podido guardar la conversación', error);
    if (!estado.avisadoHistorial) avisoGeneral(tr('El navegador no deja guardar la conversación: no aparecerá en el historial.'), 10000);
    estado.avisadoHistorial = true;
  });
}

function ponerOcupado(ocupado) {
  estado.ocupado = ocupado;
  const boton = $('b-enviar');
  boton.classList.toggle('parar', ocupado);
  boton.setAttribute('aria-label', ocupado ? tr('Detener la consulta') : tr('Enviar'));
  boton.title = ocupado ? tr('Detener') : tr('Enviar (Intro)');
  boton.querySelector('use').setAttribute('href', `iconos/trazos.svg#${ocupado ? 'parar' : 'enviar'}`);
}

function estaAbajo() {
  const charla = $('charla');
  return charla.scrollHeight - charla.scrollTop - charla.clientHeight < 140;
}
function irAbajo() { const charla = $('charla'); charla.scrollTop = charla.scrollHeight; }

async function guardarProducidos(resultado, turno) {
  const textos = resultado.veredicto ? [resultado.veredicto.texto] : resultado.respuestas.map(r => r.texto);
  let sinGuardar = false;
  const deFuera = resultado.fuentes.length > 0 || turno.pregunta.adjuntos.length > 0;
  for (const texto of textos) {
    for (const archivo of extraerArchivos(texto)) {
      try {
        // Si en la consulta entró texto de fuera (Internet o adjuntos), un programa ejecutable pudo
        // colarse sin que nadie lo pidiera: se guarda como texto para que no se ejecute por descuido.
        if (deFuera && /\.(bat|cmd|ps1|vbs|hta|js|wsf|reg|lnk|scr|sh|exe|msi)$/i.test(archivo.nombre)) {
          archivo.nombre += '.txt';
          turno.avisos.push(tr('«{nombre}» es un programa y esta consulta usó contenido de fuera: lo guardo como texto. Revísalo antes de quitarle el «.txt».', { nombre: archivo.nombre }));
        }
        const hecho = fabricar(archivo);
        const { meta, guardado } = await alEstante(archivo.nombre, hecho.blob, hecho.texto, 'generado');
        turno.archivos.push(meta);
        sinGuardar ||= !guardado;
      } catch (error) {
        console.error('No se ha podido fabricar', archivo.nombre, error);
        turno.avisos.push(tr('No he podido fabricar el archivo «{nombre}»: {motivo}. Su contenido está en la respuesta.', { nombre: archivo.nombre, motivo: error.message }));
      }
    }
  }
  if (resultado.imagen) {
    const marca = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const tipoHecho = resultado.imagen.blob.type || '';
    const nombre = resultado.imagen.video ? `video-${marca}.mp4` : `imagen-${marca}.${tipoHecho.includes('png') ? 'png' : tipoHecho.includes('webp') ? 'webp' : 'jpg'}`;
    const { meta, guardado } = await alEstante(nombre, resultado.imagen.blob, resultado.imagen.descripcion, 'imagen');
    turno.imagen = { id: meta.id, nombre: meta.nombre, descripcion: resultado.imagen.descripcion, video: Boolean(resultado.imagen.video), modelo: resultado.imagen.modelo || '' };
    sinGuardar ||= !guardado;
  }
  if (sinGuardar) turno.avisos.push(tr('El navegador no deja almacenar archivos: lo generado solo estará disponible hasta que cierres la página. Descárgalo si lo quieres conservar.'));
}

async function enviar() {
  if (estado.ocupado) { estado.corte?.abort(); return; }
  if (estado.preparando) return;      // una segunda pulsación mientras se prepara la primera
  const caja = $('texto');
  const escrito = caja.value.trim();
  if (!escrito && !estado.adjuntos.length) { caja.focus(); return; }
  if (estado.adjuntos.some(a => a.cargando)) { avisoGeneral(tr('Espera un momento: todavía estoy leyendo lo que has adjuntado.')); return; }
  if (!(estado.catalogo?.modelos || []).length) {
    avisoGeneral(tr('Todavía no tengo la lista de IAs. Compruebo la conexión…'));
    estado.preparando = true;
    await cargarCatalogo(true).catch(error => console.error(error)).finally(() => { estado.preparando = false; });
    if (!modelosUtiles().length) { avisoGeneral(tr('No consigo conectar con ningún servicio de IA. Revisa tu conexión a Internet.'), 10000); return; }
  }
  if (estado.modo === 'manual' && !estado.manual.length) { abrirElegir(); return; }

  const adjuntos = estado.adjuntos;
  // Un retoque sin adjunto («ahora más oscuro») justo después de una imagen se refiere a esa imagen:
  // se adjunta sola, para que el generador la edite en vez de dibujar otra cosa.
  const previa = estado.conversacion.turnos.at(-1)?.imagen;
  if (escrito && previa && !previa.video && !adjuntos.some(a => a.clase === 'imagen')
    && clasificar(escrito, adjuntos, true).tipo === 'imagen' && clasificar(escrito, adjuntos, false).tipo !== 'imagen') {
    try {
      const registro = await leerRegistro(previa.id);
      if (registro) adjuntos.push(await adjuntoDeEstanteria(registro));
    } catch (error) {
      console.error('No he podido adjuntar la imagen anterior', error);      // se sigue sin ella: el director rehace la descripción
    }
  }
  estado.adjuntos = [];
  pintarAdjuntos();
  caja.value = '';
  ajustarCaja();
  const texto = escrito || tr('Mira lo que adjunto y dime qué es y qué contiene.');
  const turno = {
    pregunta: { texto, adjuntos: adjuntos.map(a => ({ nombre: a.nombre, clase: a.clase })) },
    motivo: '', nodos: [], respuestas: [], veredicto: null, fuentes: [], avisos: [], archivos: [], imagen: null, error: null, votos: {},
  };

  const charla = $('charla');
  charla.querySelector('.bienvenida')?.remove();
  const articulo = h('article', { clase: 'turno' });
  const nucleo = crearNucleo();
  const vivo = h('div', {});
  articulo.append(pintarPregunta(turno.pregunta), nucleo.elemento, vivo);
  charla.append(articulo);
  irAbajo();

  const tarjetas = new Map();       // id del nodo -> { tarjeta, cuerpo, ultimo, programado }
  const avisar = evento => {
    if (evento.tipo === 'plan') {
      turno.motivo = evento.plan.motivo;
      nucleo.plan(evento.plan.motivo);
      decir(evento.plan.motivo);
    } else if (evento.tipo === 'nodo') {
      nucleo.nodo(evento);
      if (evento.estado === 'llamando') decir(tr('Consultando a {nombre}.', { nombre: evento.nombre }));
      if (evento.estado === 'fallo') { tarjetas.get(evento.id)?.tarjeta.remove(); tarjetas.delete(evento.id); }
    } else if (evento.tipo === 'trozo' && (evento.papel === 'respuesta' || evento.papel === 'juez')) {
      let viva = tarjetas.get(evento.id);
      if (!viva) {
        const datos = nucleo.nodos().find(n => n.id === evento.id) || {};
        const cuerpo = h('div', { clase: 'texto escribiendo' });
        const marca = h('span', { clase: 'chapa', texto: datos.sigla || '?' });
        marca.style.setProperty('--color', datos.color || '#4fd8ff');
        const tarjeta = h('article', { clase: 'tarjeta' + (evento.papel === 'juez' ? ' veredicto' : '') },
          h('header', {}, marca, evento.papel === 'juez' && h('span', { clase: 'rotulo', texto: tr('Veredicto') }),
            h('b', { texto: datos.nombre || '' }), h('small', { texto: datos.detalle || '' })),
          cuerpo);
        if (evento.papel === 'juez') vivo.prepend(tarjeta); else vivo.append(tarjeta);
        viva = { tarjeta, cuerpo, ultimo: '', programado: false };
        tarjetas.set(evento.id, viva);
      }
      viva.ultimo = evento.texto;
      nucleo.letras(evento.id, evento.texto.length);
      if (!viva.programado) {
        viva.programado = true;
        setTimeout(() => {
          viva.programado = false;
          const pegado = estaAbajo();
          pintar(viva.cuerpo, viva.ultimo);
          if (pegado) irAbajo();
        }, 90);
      }
    }
  };

  ponerOcupado(true);
  estado.corte = new AbortController();
  try {
    const resultado = await atender({
      texto, adjuntos, historial: historialParaIA(),
      manual: estado.modo === 'manual' ? estado.manual : null,
      ajustes: { internet: estado.internet, contraste: estado.contraste },
    }, mundo(estado.corte.signal), avisar);
    const ficha = r => ({ clave: r.clave, nombre: r.modelo.nombre, servicio: r.modelo.servicio, texto: r.texto, ms: r.ms, tokens: r.tokens, titulo: r.titulo || '' });
    turno.modo = resultado.plan.modo;
    turno.respuestas = resultado.respuestas.map(ficha);
    turno.veredicto = resultado.veredicto ? ficha(resultado.veredicto) : null;
    turno.fuentes = resultado.fuentes.map(f => ({ titulo: f.titulo, url: f.url }));
    turno.avisos = resultado.avisos.slice();
    await guardarProducidos(resultado, turno);
    decir(tr('Respuesta lista.'));
  } catch (error) {
    if (error instanceof Parada) turno.error = tr('Consulta detenida.');
    else if (error instanceof SinIA) turno.error = error.message;
    else { console.error(error); turno.error = tr('Ha habido un fallo inesperado: {motivo}', { motivo: error.message }); }
    decir(turno.error);
    // Lo que no se llegó a contestar vuelve a la caja, para no tener que escribirlo ni adjuntarlo otra vez.
    if (!turno.respuestas.length && !turno.imagen) {
      estado.adjuntos = [...adjuntos, ...estado.adjuntos];
      pintarAdjuntos();
      if (!caja.value) { caja.value = escrito; ajustarCaja(); }
    }
  } finally {
    ponerOcupado(false);
    estado.corte = null;
  }
  nucleo.fin();
  turno.nodos = nucleo.nodos();
  const pegado = estaAbajo();
  articulo.replaceChildren(...pintarTurno(turno));
  if (pegado) irAbajo();
  estado.conversacion.turnos.push(turno);
  if (!estado.conversacion.titulo) estado.conversacion.titulo = texto.slice(0, 70);
  guardarConversacion();
  refrescarCuentas();
}

// ---------- Ventanas ----------

function abrir(id) {
  const ventana = $(id);
  if (!ventana.open) ventana.showModal();
}

function rasgos(modelo) {
  return [modelo.ve && tr('ve imágenes'), modelo.razona && tr('razona'), modelo.codigo && tr('programa'), modelo.rapido && tr('rápida')]
    .filter(Boolean).map(texto => h('span', { clase: 'rasgo', texto }));
}

function potencia(modelo) {
  const frase = tr('Potencia {nota} de 10', { nota: modelo.nota });
  const barra = h('span', { clase: 'potencia', title: frase, role: 'img', 'aria-label': frase }, h('i'));
  barra.firstChild.style.width = `${modelo.nota * 10}%`;
  return barra;
}

function descansoDe(modelo) {
  const vuelve = cupos.vuelve(modelo.clave);
  if (!vuelve) return null;
  // El motivo está guardado en español (cupos.js) y se traduce aquí, al enseñarlo.
  const motivo = tr(cupos.motivo(modelo.clave)) || tr('sin cupo');
  return vuelve - Date.now() > 20 * 3600 * 1000
    ? tr('Descansa ({motivo}): vuelve mañana', { motivo })
    : tr('Descansa ({motivo}): vuelve a las {hora}', { motivo, hora: hora(vuelve) });
}

/** Lo que se ve en «Mis IAs» mientras las claves siguen cifradas: pedir la contraseña. */
function panelBloqueado(alAbrir) {
  const campo = h('input', { type: 'password', autocomplete: 'current-password', placeholder: tr('Contraseña'), 'aria-label': tr('Contraseña') });
  const estadoPanel = h('p', { clase: 'estado-candado', role: 'status' });
  const boton = h('button', { type: 'button', clase: 'boton principal' }, tr('Desbloquear'));
  const probar = async () => {
    if (!campo.value) { campo.focus(); return; }
    boton.disabled = true;
    estadoPanel.textContent = tr('comprobando…');
    try {
      const abierto = await abrirSobre(ajustes.leer('cofre', null), campo.value);
      candado = abierto.candado;
      estado.claves = clavesLimpias(abierto.datos?.claves);
      estado.claveTavily = typeof abierto.datos?.tavily === 'string' ? abierto.datos.tavily : '';
      estado.cerrado = false;
      alAbrir();
      cargarCatalogo(true).then(alAbrir).catch(error => console.error(error));
    } catch {
      boton.disabled = false;
      estadoPanel.textContent = tr('Esa no es la contraseña.');
      campo.select();
    }
  };
  boton.addEventListener('click', probar);
  campo.addEventListener('keydown', e => { if (e.key === 'Enter') probar(); });
  return h('section', { clase: 'servicio candado' },
    h('header', {}, icono('candado'), h('h3', { texto: tr('Tus claves están bloqueadas') })),
    h('p', { texto: tr('Escribe tu contraseña para usar tus claves. Mientras tanto, la aplicación funciona solo con las IAs que no piden clave.') }),
    h('div', { clase: 'fila-clave' }, campo, boton),
    estadoPanel,
    h('button', { type: 'button', clase: 'enlace', alClick: () => {
      if (!confirm(tr('¿Borrar las claves cifradas? No se pueden recuperar sin la contraseña: tendrás que pegarlas otra vez.'))) return;
      ajustes.guardar('cofre', null);
      estado.cerrado = false;
      alAbrir();
    } }, tr('He olvidado la contraseña')));
}

/**
 * Una fila plegable de «Mis IAs»: cerrada enseña solo su renglón de cabecera. `abiertos` recuerda
 * cuáles están desplegadas para que sigan así cuando la ventana se vuelve a pintar.
 */
function plegable(id, abiertos, clase, cabecera, ...dentro) {
  const fila = h('details', { clase: 'servicio ' + clase, open: abiertos.has(id), 'data-id': id },
    h('summary', {}, cabecera),
    h('div', { clase: 'dentro' }, dentro.flat(2)));
  fila.addEventListener('toggle', () => { if (fila.open) abiertos.add(id); else abiertos.delete(id); });
  return fila;
}

/** La fila de «Mis IAs» para poner o quitar la contraseña que cifra las claves. */
function panelCandado(repintar, abiertos) {
  if (!globalThis.crypto?.subtle) return null;      // sin https el navegador no deja cifrar
  const titulo = h('h3', { texto: tr('Proteger las claves con una contraseña') });
  if (candado) {
    return plegable('candado', abiertos, 'candado',
      [icono('candado'), titulo, h('span', { clase: 'marca-estado bien', texto: tr('activada') })],
      h('p', { texto: tr('Tus claves están cifradas con una contraseña. Se te pide cada vez que abres la aplicación.') }),
      h('div', { clase: 'fila-clave' },
        h('button', { type: 'button', clase: 'boton', alClick: async () => { await colaDeClaves; location.reload(); } }, tr('Bloquear ahora')),
        h('button', { type: 'button', clase: 'boton', alClick: async () => {
          if (!confirm(tr('¿Quitar la contraseña? Las claves volverán a guardarse sin cifrar en este navegador.'))) return;
          await colaDeClaves;
          candado = null;
          guardarClaves();
          if (!DEMO) ajustes.guardar('cofre', null);
          repintar();
        } }, tr('Quitar la contraseña'))));
  }
  const una = h('input', { type: 'password', autocomplete: 'new-password', placeholder: tr('Contraseña (mínimo {n} letras)', { n: MINIMO }), 'aria-label': tr('Contraseña (mínimo {n} letras)', { n: MINIMO }) });
  const otra = h('input', { type: 'password', autocomplete: 'new-password', placeholder: tr('Repite la contraseña'), 'aria-label': tr('Repite la contraseña') });
  const estadoPanel = h('p', { clase: 'estado-candado', role: 'status' });
  const boton = h('button', { type: 'button', clase: 'boton' }, tr('Poner contraseña'));
  boton.addEventListener('click', async () => {
    if (una.value.length < MINIMO) { estadoPanel.textContent = tr('La contraseña tiene que tener al menos {n} letras.', { n: MINIMO }); una.focus(); return; }
    if (una.value !== otra.value) { estadoPanel.textContent = tr('Las dos contraseñas no coinciden.'); otra.focus(); return; }
    boton.disabled = true;
    estadoPanel.textContent = tr('comprobando…');
    try {
      candado = await crearLlave(una.value);
      await escribirCofre();
      // Solo cuando el sobre cifrado ya está guardado se quitan las claves sin cifrar.
      if (!DEMO) { ajustes.guardar('claves', {}); ajustes.guardar('tavily', ''); }
      repintar();
    } catch (error) {
      candado = null;
      boton.disabled = false;
      estadoPanel.textContent = tr('No se han podido cifrar las claves: {motivo}.', { motivo: error.message });
    }
  });
  return plegable('candado', abiertos, 'candado',
    [icono('candado'), titulo],
    h('p', { texto: tr('Las claves se guardarán cifradas y tendrás que escribir la contraseña cada vez que abras la aplicación. Si la olvidas no se puede recuperar: tendrás que pegar las claves otra vez.') }),
    h('div', { clase: 'fila-clave' }, una, otra, boton),
    estadoPanel);
}

function abrirIAs() {
  const cuerpo = $('c-ias');
  const abiertos = new Set();
  const pintarTodo = () => {
    if (estado.cerrado) {
      cuerpo.replaceChildren(selectorDeIdioma(), panelBloqueado(pintarTodo));
      return;
    }
    const encendidos = modelosUtiles().filter(m => !estado.apagados.includes(m.clave));
    const contador = cupos.resumen(encendidos);

    /** La fila de un servicio: cerrada dice quién es y cómo está; abierta deja poner la clave y elegir modelos. */
    const filaDe = servicio => {
      const datos = SERVICIOS[servicio];
      const tieneClave = Boolean(estado.claves[servicio]);
      const modelos = (estado.catalogo?.modelos || []).filter(m => m.servicio === servicio);
      const aviso = estado.avisosCatalogo[servicio];
      const lista = datos.sinClave || tieneClave;
      const marca = h('span', {
        clase: 'marca-estado' + (aviso ? ' mal' : lista && modelos.length ? ' bien' : lista ? '' : ' conectar'),
        texto: aviso ? aviso : lista ? (modelos.length ? plural('{n} modelo', '{n} modelos', modelos.length) : tr('comprobando…')) : tr('Conectar'),
      });
      const dentro = [h('p', { texto: tr(datos.requisito) }), bloqueCupo(servicio)];
      if (!datos.sinClave) {
        const campo = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: tr('Pega aquí la clave'), 'aria-label': tr('Clave de {nombre}', { nombre: datos.nombre }), value: estado.claves[servicio] || '' });
        const guardarClave = async () => {
          const clave = campo.value.trim();
          if (!clave) { campo.focus(); return; }
          estado.claves = { ...estado.claves, [servicio]: clave };
          cupos.perdonar(servicio);
          marca.className = 'marca-estado';
          marca.textContent = tr('probando la clave…');
          await cargarCatalogo(true, servicio).catch(error => { console.error(error); estado.avisosCatalogo[servicio] = tr('no contesta'); });
          // El aviso llega ya en el idioma de la persona: se compara con la misma frase traducida.
          if (estado.avisosCatalogo[servicio] === tr('la clave no vale')) {
            const { [servicio]: _mala, ...resto } = estado.claves;
            estado.claves = resto;
          }
          guardarClaves();
          pintarTodo();
        };
        campo.addEventListener('keydown', e => { if (e.key === 'Enter') guardarClave(); });
        dentro.push(h('div', { clase: 'fila-clave' }, campo,
          h('button', { type: 'button', clase: 'boton principal', alClick: guardarClave }, tr('Guardar y probar')),
          tieneClave
            ? h('button', { type: 'button', clase: 'boton', alClick: () => {
              const { [servicio]: _quitada, ...resto } = estado.claves;
              estado.claves = resto;
              guardarClaves();
              estado.catalogo = { hora: estado.catalogo?.hora || 0, modelos: (estado.catalogo?.modelos || []).filter(m => m.servicio !== servicio) };
              guardar('catalogo', estado.catalogo);
              delete estado.avisosCatalogo[servicio];
              abiertos.delete(servicio);
              refrescarCuentas();
              pintarTodo();
            } }, tr('Quitar'))
            : h('a', { clase: 'boton', href: datos.pagina, target: '_blank', rel: 'noopener noreferrer' }, datos.dePago ? tr('Conseguir clave ↗') : tr('Conseguir clave gratis ↗')),
          servicio === 'openrouter' && !tieneClave && !DEMO && h('button', { type: 'button', clase: 'boton', alClick: () => vincularOpenRouter().catch(error => { console.error(error); avisoGeneral(tr('No se ha podido vincular la cuenta: {motivo}.', { motivo: error.message })); }) }, tr('Vincular mi cuenta'))));
      }
      if (lista && modelos.length) {
        dentro.push(h('ul', { clase: 'modelos' }, modelos.map(modelo => {
          const casilla = h('input', { type: 'checkbox', checked: !estado.apagados.includes(modelo.clave) });
          casilla.addEventListener('change', () => {
            estado.apagados = casilla.checked ? estado.apagados.filter(c => c !== modelo.clave) : [...estado.apagados, modelo.clave];
            guardar('apagados', estado.apagados);
            refrescarCuentas();
          });
          const hoy = cupos.hoyDe(modelo.clave);
          const descanso = descansoDe(modelo);
          const cuenta = contador.filas[modelo.clave];
          return h('li', { clase: 'modelo' },
            h('label', { title: tr('Desmárcala para no usarla') }, casilla, h('b', { texto: modelo.nombre }), potencia(modelo)),
            rasgos(modelo),
            hoy.peticiones > 0 && h('span', { clase: 'gasto', texto: tr('{n} hoy', { n: hoy.peticiones }) }),
            // El detalle del cupo solo cuando ya se ha gastado algo: con todo a cero no dice nada.
            cuenta && cuenta.usados > 0 && !datos.dePago && h('span', { clase: 'gasto ancho', texto: tr('{usados} de {tope} tokens · peso ×{peso}', { usados: corto(cuenta.usados), tope: (cuenta.estimada ? '≈ ' : '') + corto(cuenta.capacidad), peso: cuenta.peso.toLocaleString(idioma()) }) }),
            descanso && h('span', { clase: 'descanso', texto: descanso }));
        })));
      }
      return plegable(servicio, abiertos, (lista ? 'conectado' : 'suelto') + (datos.dePago ? ' de-pago' : ''),
        [chapa(servicio), h('h3', { texto: datos.nombre }), datos.dePago && h('span', { clase: 'rasgo', texto: tr('de pago') }), marca],
        dentro);
    };

    const conectadas = ORDEN.filter(s => SERVICIOS[s].sinClave || estado.claves[s]);
    const porConectar = ORDEN.filter(s => !conectadas.includes(s) && !SERVICIOS[s].dePago);
    const dePago = ORDEN.filter(s => !conectadas.includes(s) && SERVICIOS[s].dePago);

    const campoBusqueda = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: tr('Clave de Tavily (opcional)'), 'aria-label': tr('Clave de {nombre}', { nombre: 'Tavily' }), value: estado.claveTavily });
    const busqueda = plegable('busqueda', abiertos, 'conectado',
      [icono('globo'), h('h3', { texto: tr('Búsqueda en Internet') }), h('span', { clase: 'marca-estado bien', texto: estado.claveTavily ? tr('con Tavily') : tr('sin clave') })],
      h('p', { texto: tr('Funciona sin configurar nada (DuckDuckGo leído a través de Jina, y Wikipedia de reserva). Si quieres resultados más fiables, Tavily da mil búsquedas gratis al mes.') }),
      h('div', { clase: 'fila-clave' }, campoBusqueda,
        h('button', { type: 'button', clase: 'boton', alClick: () => { estado.claveTavily = campoBusqueda.value.trim(); guardarClaves(); pintarTodo(); } }, tr('Guardar')),
        h('a', { clase: 'boton', href: 'https://app.tavily.com', target: '_blank', rel: 'noopener noreferrer' }, tr('Conseguir clave ↗'))));

    const casillaPago = h('input', { type: 'checkbox', checked: estado.conPago });
    casillaPago.addEventListener('change', () => { estado.conPago = casillaPago.checked; guardar('conPago', estado.conPago); });
    const pago = plegable('pago', abiertos, 'grupo',
      [icono('chip'), h('h3', { texto: tr('Cuentas de pago') }), h('span', { clase: 'marca-estado', texto: plural('{n} servicio', '{n} servicios', dePago.length) })],
      h('p', { texto: tr('Si ya pagas por alguna IA, pega aquí su clave de API. Cada consulta se cobra en tu cuenta de ese servicio. Las suscripciones de chat (ChatGPT Plus y parecidas) no dan clave de API.') }),
      h('label', { clase: 'opcion-pago' }, casillaPago, tr('Usarlas también en modo automático')),
      dePago.map(filaDe));

    const datosTuyos = plegable('datos', abiertos, 'grupo',
      [icono('ojo'), h('h3', { texto: tr('Dónde van tus datos') })],
      h('ul', { clase: 'nota-privada' },
        h('li', { texto: tr('Las claves, las conversaciones y los archivos se guardan solo en este navegador. No hay servidor propio ni cuentas.') }),
        h('li', { texto: tr('Cada consulta, con lo que adjuntes, viaja directamente al servicio de la IA elegida (y a varias si hay contraste).') }),
        h('li', { texto: tr('Si se busca en Internet, la frase de búsqueda pasa por Jina y DuckDuckGo (o Tavily). Las imágenes las dibuja Pollinations a partir de la descripción.') }),
        h('li', { texto: tr('No pegues claves en un ordenador compartido: quien use este navegador podría usarlas.') }),
        h('li', {}, h('a', { href: 'privacidad.html', target: '_blank', rel: 'noopener', texto: tr('Política de privacidad') }))));

    cuerpo.replaceChildren(...[
      selectorDeIdioma(),
      h('div', { clase: 'panel-contador' },
        h('strong', { texto: fraseDelContador(encendidos) }),
        h('h3', { clase: 'cupo-titulo', texto: tr('Tu cupo gratis de hoy') }),
        h('ul', { clase: 'cupo-lista' }, ORDEN.filter(s => !SERVICIOS[s].dePago && SERVICIOS[s].cupo && (SERVICIOS[s].sinClave || estado.claves[s])).map(s => {
          const c = cupos.deServicio(s);
          const real = c.real?.limite ? ' · ' + tr('quedan {quedan} de {limite}', { quedan: c.real.quedan, limite: c.real.limite })
            : Number.isFinite(c.real?.saldo) ? ' · ' + tr('saldo {saldo} $', { saldo: c.real.saldo.toLocaleString(idioma(), { maximumFractionDigits: 2 }) }) : '';
          return h('li', {}, chapa(s), h('b', { texto: SERVICIOS[s].nombre }), h('span', { texto: fraseGastoHoy(s) + real }), h('small', { texto: '↻ ' + fraseReinicio(s) }));
        })),
        h('small', { texto: tr('Los tokens de las IAs más potentes cuentan más. Los cupos marcados con ≈ son estimados: el servicio no los publica.') })),
      h('h3', { clase: 'grupo-ias', texto: tr('Conectadas') }),
      conectadas.map(filaDe),
      porConectar.length > 0 && h('h3', { clase: 'grupo-ias', texto: tr('Añadir más IAs gratuitas') }),
      porConectar.length > 0 && h('p', { texto: tr('Cuantas más IAs gratuitas conectes, mejor elige la aplicación y más cupo tienes al día. Cada clave se consigue en un par de minutos y no hace falta tarjeta.') }),
      porConectar.map(filaDe),
      h('h3', { clase: 'grupo-ias', texto: tr('Más opciones') }),
      busqueda, pago, panelCandado(pintarTodo, abiertos), datosTuyos,
      h('div', { clase: 'pie-ventana' },
        h('button', { type: 'button', clase: 'boton', alClick: async e => {
          e.currentTarget.disabled = true;
          await cargarCatalogo(true).catch(error => console.error(error));
          pintarTodo();
        } }, tr('Actualizar la lista de modelos')),
        h('button', { type: 'button', clase: 'boton peligro', alClick: async () => {
          if (!confirm(tr('¿Borrar claves, conversaciones, archivos y ajustes de este navegador? No se puede deshacer.'))) return;
          ajustes.borrarTodo();
          await Promise.allSettled([estanteria.vaciar(), conversaciones.vaciar()]);
          location.reload();
        } }, icono('papelera'), tr('Borrar todos mis datos')))].flat().filter(Boolean));
  };
  pintarTodo();
  abrir('d-ias');
  // El cupo real de los servicios que lo dicen llega después: se vuelve a pintar si el panel sigue abierto.
  consultarCupos().then(cambio => { if (cambio && $('d-ias').open && !estado.cerrado) pintarTodo(); });
}

function pintarElegidas() {
  const boton = $('b-elegir');
  const manual = estado.modo === 'manual';
  $('m-auto').setAttribute('aria-pressed', String(!manual));
  $('m-manual').setAttribute('aria-pressed', String(manual));
  $('o-contraste').hidden = manual;
  boton.hidden = !manual;
  if (!manual) return;
  const utiles = modelosUtiles();
  estado.manual = estado.manual.filter(clave => utiles.some(m => m.clave === clave));
  const nombres = estado.manual.map(clave => utiles.find(m => m.clave === clave).nombre);
  boton.textContent = nombres.length ? tr('{nombres} (cambiar)', { nombres: nombres.join(' + ') }) : tr('Elegir IAs…');
}

function abrirElegir() {
  const cuerpo = $('c-elegir');
  const utiles = modelosUtiles().filter(m => !estado.apagados.includes(m.clave)).sort((a, b) => b.nota - a.nota);
  let elegidas = estado.manual.filter(clave => utiles.some(m => m.clave === clave));
  const pintarLista = () => {
    cuerpo.replaceChildren(
      h('p', { texto: tr('Marca una IA, o hasta {max} para contrastar sus respuestas. Las que descansan han agotado su cupo gratuito por ahora.', { max: MAX_MANUAL }) }),
      utiles.length
        ? h('ul', { clase: 'modelos' }, utiles.map(modelo => {
          const descanso = descansoDe(modelo);
          const casilla = h('input', { type: 'checkbox', checked: elegidas.includes(modelo.clave), disabled: Boolean(descanso) || (!elegidas.includes(modelo.clave) && elegidas.length >= MAX_MANUAL) });
          casilla.addEventListener('change', () => {
            elegidas = casilla.checked ? [...elegidas, modelo.clave] : elegidas.filter(c => c !== modelo.clave);
            pintarLista();
          });
          return h('li', { clase: 'modelo' },
            h('label', {}, casilla, chapa(modelo.servicio), h('b', { texto: modelo.nombre }), potencia(modelo)),
            rasgos(modelo),
            descanso && h('span', { clase: 'descanso', texto: descanso }));
        }))
        : h('p', { clase: 'vacio', texto: tr('No hay IAs disponibles. Añade claves en «Mis IAs».') }),
      h('div', { clase: 'pie-ventana' },
        h('button', { type: 'button', clase: 'boton principal', alClick: () => {
          estado.manual = elegidas;
          guardar('manual', estado.manual);
          pintarElegidas();
          $('d-elegir').close();
          $('texto').focus();
        } }, elegidas.length > 1 ? tr('Preguntar a estas {n}', { n: elegidas.length }) : tr('Aceptar'))));
  };
  pintarLista();
  abrir('d-elegir');
}

async function abrirHistorial() {
  const cuerpo = $('c-historial');
  let lista = [];
  let sinHistorial = false;
  try { lista = await conversaciones.todos(); } catch (error) { console.error(error); sinHistorial = true; }
  const pintarLista = () => {
    cuerpo.replaceChildren(lista.length
      ? h('ul', { clase: 'lista' }, lista.map(conversacion => h('li', { clase: 'conversacion' },
        h('button', { type: 'button', clase: 'abrir', alClick: () => { ponerConversacion(conversacion); $('d-historial').close(); } },
          h('b', { texto: conversacion.titulo || tr('Sin título') }),
          h('small', { texto: plural('{fecha} · {n} consulta', '{fecha} · {n} consultas', conversacion.turnos.length, { fecha: fecha(conversacion.fecha) }) })),
        accion('papelera', tr('Borrar esta conversación'), async () => {
          if (conversacion.id === estado.conversacion.id && estado.ocupado) { avisoGeneral(tr('Espera a que termine la consulta en curso.')); return; }
          try { await conversaciones.borrar(conversacion.id); } catch (error) { console.error(error); avisoGeneral(tr('No se ha podido borrar: el navegador no deja tocar el historial.')); return; }
          lista = lista.filter(c => c !== conversacion);
          if (conversacion.id === estado.conversacion.id) nueva();
          pintarLista();
        }))))
      : h('p', { clase: 'vacio', texto: sinHistorial ? tr('El navegador no deja leer el historial ahora mismo (¿modo privado?).') : tr('Aquí aparecerán tus conversaciones. Se guardan solo en este navegador.') }));
  };
  pintarLista();
  abrir('d-historial');
}

function ponerConversacion(conversacion) {
  if (estado.ocupado) { avisoGeneral(tr('Espera a que termine la consulta en curso.')); return; }
  estado.conversacion = conversacion;
  $('charla').replaceChildren(...conversacion.turnos.map(turno => h('article', { clase: 'turno' }, pintarTurno(turno))));
  irAbajo();
}

/**
 * Claves traídas en la dirección (…#claves=…): sirve para pasar las claves de un aparato a otro
 * sin teclearlas. Lo que va detrás de la almohadilla no se envía a ningún servidor. Nunca se
 * guardan sin preguntar, y la dirección se limpia enseguida para que no quede en el historial.
 * Devuelve true si se han guardado claves nuevas.
 */
function importarClaves() {
  const hallado = /[#&]claves=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!hallado) return false;
  history.replaceState(null, '', location.pathname);
  if (estado.cerrado) { avisoGeneral(tr('Desbloquea primero tus claves en «Mis IAs».'), 9000); return false; }
  let datos;
  try {
    datos = JSON.parse(atob(hallado[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    avisoGeneral(tr('El enlace de claves no es válido.'));
    return false;
  }
  const validas = Object.entries(datos && typeof datos === 'object' ? datos : {})
    .filter(([servicio, clave]) => Object.hasOwn(SERVICIOS, servicio) && !SERVICIOS[servicio].sinClave && typeof clave === 'string' && /^[\w.-]{10,300}$/.test(clave))
    .filter(([servicio]) => !estado.claves[servicio]);      // un enlace nunca sustituye una clave que ya tienes
  if (!validas.length) { avisoGeneral(tr('El enlace de claves no es válido.')); return false; }
  const nombres = validas.map(([servicio]) => SERVICIOS[servicio].nombre).join(', ');
  if (!confirm(tr('Este enlace trae claves para: {servicios}. ¿Guardarlas en este aparato? Acepta solo si el enlace lo has creado tú: si lo creó otra persona, tus consultas irían a sus cuentas y podría verlas.', { servicios: nombres }))) return false;
  estado.claves = { ...estado.claves, ...Object.fromEntries(validas) };
  guardarClaves();
  for (const [servicio] of validas) cupos.perdonar(servicio);
  avisoGeneral(tr('Claves guardadas: {servicios}.', { servicios: nombres }), 6000);
  return true;
}

function nueva() {
  if (estado.ocupado) { avisoGeneral(tr('Espera a que termine la consulta en curso, o detenla.')); return; }
  window.speechSynthesis?.cancel();
  estado.conversacion = { id: identificador(), titulo: '', fecha: Date.now(), turnos: [] };
  pintarBienvenida();
  $('texto').focus();
}

// ---------- Redactor ----------

function ajustarCaja() {
  const caja = $('texto');
  caja.style.height = 'auto';
  caja.style.height = `${Math.min(caja.scrollHeight + 2, window.innerHeight * 0.38)}px`;
}

function prepararDictado() {
  // Dentro de la aplicación de Android el dictado no puede funcionar (no pide permiso de micrófono).
  if (/OrchestrIAApp/.test(navigator.userAgent)) return;
  const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Reconocedor) return;
  const boton = $('b-dictar');
  boton.hidden = false;
  let oyendo = null;
  boton.addEventListener('click', () => {
    if (oyendo) { oyendo.stop(); return; }
    const reconocedor = new Reconocedor();
    reconocedor.lang = idiomaRegional(PEDIDOS);
    reconocedor.interimResults = false;
    reconocedor.onresult = evento => {
      const dicho = [...evento.results].map(r => r[0].transcript).join(' ').trim();
      const caja = $('texto');
      caja.value = (caja.value ? caja.value.trimEnd() + ' ' : '') + dicho;
      ajustarCaja();
    };
    reconocedor.onerror = evento => {
      if (evento.error === 'not-allowed') avisoGeneral(tr('El navegador no tiene permiso para usar el micrófono.'));
      else if (evento.error !== 'aborted' && evento.error !== 'no-speech') avisoGeneral(tr('No he podido oírte. Prueba otra vez.'));
    };
    reconocedor.onend = () => { oyendo = null; boton.classList.remove('escuchando'); boton.setAttribute('aria-label', tr('Dictar con la voz')); };
    oyendo = reconocedor;
    boton.classList.add('escuchando');
    boton.setAttribute('aria-label', tr('Dejar de dictar'));
    reconocedor.start();
  });
}

function enchufar() {
  const caja = $('texto');
  caja.addEventListener('input', ajustarCaja);
  caja.addEventListener('keydown', evento => {
    if (evento.key === 'Enter' && !evento.shiftKey && !evento.isComposing) { evento.preventDefault(); enviar(); }
  });
  caja.addEventListener('paste', evento => {
    const archivos = [...(evento.clipboardData?.files || [])];
    if (archivos.length) { evento.preventDefault(); adjuntar(archivos); }
  });
  $('b-enviar').addEventListener('click', enviar);
  $('b-adjuntar').addEventListener('click', () => $('archivo').click());
  $('archivo').addEventListener('change', evento => { adjuntar([...evento.target.files]); evento.target.value = ''; });
  $('b-nueva').addEventListener('click', nueva);
  $('b-ias').addEventListener('click', abrirIAs);
  $('b-estanteria').addEventListener('click', abrirEstanteria);
  $('b-historial').addEventListener('click', abrirHistorial);
  $('b-elegir').addEventListener('click', abrirElegir);
  $('m-auto').addEventListener('click', () => { estado.modo = 'auto'; guardar('modo', 'auto'); pintarElegidas(); });
  $('m-manual').addEventListener('click', () => { estado.modo = 'manual'; guardar('modo', 'manual'); pintarElegidas(); if (!estado.manual.length) abrirElegir(); });
  for (const [id, nombre] of [['s-contraste', 'contraste'], ['s-internet', 'internet']]) {
    $(id).value = estado[nombre];
    $(id).addEventListener('change', evento => { estado[nombre] = evento.target.value; guardar(nombre, estado[nombre]); });
  }
  for (const ventana of document.querySelectorAll('dialog')) {
    ventana.querySelector('.cerrar').addEventListener('click', () => ventana.close());
    ventana.addEventListener('click', evento => { if (evento.target === ventana) ventana.close(); });
  }
  let dentro = 0;
  document.addEventListener('dragenter', evento => { if (evento.dataTransfer?.types.includes('Files')) { dentro++; document.body.classList.add('soltar'); } });
  document.addEventListener('dragleave', () => { dentro = Math.max(0, dentro - 1); if (!dentro) document.body.classList.remove('soltar'); });
  document.addEventListener('dragover', evento => { if (evento.dataTransfer?.types.includes('Files')) evento.preventDefault(); });
  document.addEventListener('drop', evento => {
    dentro = 0;
    document.body.classList.remove('soltar');
    if (evento.dataTransfer?.files.length) { evento.preventDefault(); adjuntar([...evento.dataTransfer.files]); }
  });
  prepararDictado();
  window.addEventListener('orchestria-android', pintarDonar);      // la aplicación acaba de dar su llave
  // Un enlace con claves que llega con la aplicación ya abierta (no recarga la página).
  window.addEventListener('hashchange', () => {
    if (importarClaves()) cargarCatalogo(true).catch(error => console.error(error));
  });
}

// ---------- Arranque ----------

async function arrancar() {
  if (window.top !== window.self) {
    // Dentro de un marco de otra página no se arranca: nadie debe poder disfrazar la aplicación.
    document.documentElement.lang = idioma();
    document.body.replaceChildren(h('p', { clase: 'sin-js', texto: tr('Abre {app} en su propia pestaña.', { app: APP }) }));
    return;
  }
  traducirPagina();
  document.title = APP;      // el nombre es propio y no se traduce
  $('nombre-app').replaceChildren(APP.slice(0, -2), h('span', { clase: 'ia', texto: APP.slice(-2) }));
  ponerAvisoDeGuardado(() => avisoGeneral(tr('Este navegador no deja guardar datos (¿modo privado?): las claves y ajustes se perderán al cerrar.'), 12000));
  if (DEMO) {
    const demo = await import('./demo.js');
    estado.red = demo.redDemo;
    estado.claves = demo.CLAVES;
    estado.catalogo = { hora: Date.now(), modelos: demo.MODELOS };
    estado.modo = 'auto';
    estado.contraste = 'auto';
    estado.internet = 'auto';
    $('lema').textContent = tr('demostración: las respuestas son de mentira');
  }
  if (window.innerWidth < 640) $('texto').placeholder = tr('Escribe tu consulta…');
  enchufar();
  pintarBienvenida();
  pintarAdjuntos();
  refrescarEstanteria();
  if (!DEMO) {
    if (estado.cerrado) abrirIAs();      // lo primero, pedir la contraseña de las claves
    const hayClavesNuevas = (await terminarVinculo()) || importarClaves();
    try {
      await cargarCatalogo(hayClavesNuevas);
      estado.catalogoMirado = true;
      refrescarCuentas();
      if (!modelosUtiles().length) avisoGeneral(tr('No he podido conectar con ningún servicio de IA. ¿Tienes conexión a Internet?'), 10000);
    } catch (error) {
      console.error(error);
      avisoGeneral(tr('No he podido comprobar qué IAs hay disponibles. ¿Tienes conexión a Internet?'), 10000);
    }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(error => console.error('Sin modo instalable:', error));
    }
  }
  if (DEMO && /demo=/.test(location.hash)) {
    $('texto').value = decodeURIComponent(location.hash.split('demo=')[1]);
    enviar();
  }
}

arrancar().catch(error => {
  console.error('La aplicación no ha podido arrancar', error);
  document.getElementById('charla')?.replaceChildren(h('div', { clase: 'fallo-general', role: 'alert',
    texto: tr('{app} no ha podido arrancar ({motivo}). Recarga la página; si sigue igual, borra los datos de este sitio en el navegador.', { app: APP, motivo: error.message }) }));
});
