// Imágenes y vídeo: generar una imagen, editar una que se adjunta y generar vídeo.
//
// Con la clave gratuita de Pollinations (servicio «pollen») se usan sus generadores con nombre
// (Flux, Z-Image…), que además editan una imagen de referencia. Sin clave queda el generador
// anónimo, que solo crea imágenes nuevas. El vídeo existe, pero hoy todos sus modelos son de pago.
//
// Los modelos se piden al catálogo público del servicio y, si uno falla, se pasa al siguiente.

import { tr } from './idioma.js';

const BASE = 'https://gen.pollinations.ai';

// Preferencias, del mejor al más ligero. Solo se usan los que el catálogo dé como gratuitos y sanos.
const PARA_CREAR = ['black-forest-labs/flux.1.1-pro', 'tongyi-mai/z-image-turbo', 'black-forest-labs/flux.1-schnell', 'black-forest-labs/flux.2-klein-4b'];
const PARA_EDITAR = ['black-forest-labs/flux.1-kontext-pro', 'black-forest-labs/flux.2-klein-4b', 'microsoft/mai-image-2.7-flash', 'microsoft/mai-image-2.6-flash'];

let catalogo = null;      // { hora, imagen: [...], video: [...] }

function plazo(ms, senal) {
  const propio = AbortSignal.timeout(ms);
  return senal && AbortSignal.any ? AbortSignal.any([propio, senal]) : propio;
}

async function modelosDe(red) {
  if (catalogo && Date.now() - catalogo.hora < 3600000) return catalogo;
  const leer = async ruta => {
    try {
      const respuesta = await red(BASE + ruta, { signal: AbortSignal.timeout(12000) });
      const lista = respuesta.ok ? await respuesta.json() : [];
      return Array.isArray(lista) ? lista : [];
    } catch {
      return [];      // sin catálogo se usan las preferencias tal cual
    }
  };
  const [imagen, video] = await Promise.all([leer('/image/models'), leer('/video/models')]);
  catalogo = { hora: Date.now(), imagen: imagen.filter(m => m.category !== 'video'), video: video.length ? video : imagen.filter(m => m.category === 'video') };
  return catalogo;
}

/** Los modelos que se van a probar, en orden, según haya o no imagen de referencia. */
export function elegirModelos(lista, conReferencia, conPago = false) {
  const preferidos = conReferencia ? PARA_EDITAR : PARA_CREAR;
  if (!lista.length) return preferidos.slice(0, 3);
  const sirve = m => (conPago || !m.paid_only) && m.health?.status !== 'down'
    && (!conReferencia || (m.input_modalities || []).includes('image')) && !/^community\//.test(m.name);
  const utiles = lista.filter(sirve).map(m => m.name);
  const ordenados = [...preferidos.filter(n => utiles.includes(n)), ...utiles.filter(n => !preferidos.includes(n))];
  return ordenados.slice(0, 4);
}

function tipoDeBytes(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  return 'image/png';
}

function deBase64(texto) {
  const binario = atob(texto);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: tipoDeBytes(bytes) });
}

async function motivoDe(respuesta) {
  let texto = '';
  try { texto = (await respuesta.text()).slice(0, 600); } catch { /* sin cuerpo */ }
  let mensaje = texto;
  try { const j = JSON.parse(texto); mensaje = j.error?.message || j.message || texto; } catch { /* no era JSON */ }
  if (respuesta.status === 401) return tr('la clave no vale');
  if (respuesta.status === 402 || /balance|insufficient|pollen|paid/i.test(mensaje)) return tr('no queda saldo gratuito en Pollinations');
  if (respuesta.status === 429) return tr('ha agotado el cupo por ahora');
  return `error ${respuesta.status}${mensaje ? ' (' + String(mensaje).replace(/\s+/g, ' ').slice(0, 120) + ')' : ''}`;
}

/** El generador anónimo: sin clave, solo imágenes nuevas. */
async function sinClave(descripcion, red, senal) {
  const semilla = Math.floor(Math.random() * 1e9);
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(descripcion.slice(0, 900)) + `?width=1024&height=1024&nologo=true&seed=${semilla}`;
  const respuesta = await red(url, { signal: plazo(90000, senal) });
  if (!respuesta.ok) throw new Error(tr('el generador de imágenes contesta con el error {codigo}', { codigo: respuesta.status }));
  const blob = await respuesta.blob();
  if (!/^image\//.test(blob.type) || blob.size < 2000) throw new Error(tr('el generador no ha devuelto una imagen'));
  return blob;
}

/**
 * Crea o edita una imagen. `referencias` son direcciones de datos de las imágenes adjuntas.
 * `alProbar(nombreDelModelo)` avisa de cada intento.
 * Devuelve { blob, modelo, editada }. Lanza un Error con una frase clara si no se puede.
 */
export async function crearImagen(descripcion, { clave = '', referencias = [], red = fetch, senal = null, conPago = false, alProbar = () => {} } = {}) {
  if (!clave) {
    alProbar('sana');
    return { blob: await sinClave(descripcion, red, senal), modelo: 'sana', editada: false };
  }
  const conReferencia = referencias.length > 0;
  const modelos = elegirModelos((await modelosDe(red)).imagen, conReferencia, conPago);
  const fallos = [];
  for (const modelo of modelos) {
    if (senal?.aborted) throw new DOMException('abortada', 'AbortError');
    alProbar(modelo.replace(/^[^/]+\//, ''));
    const cuerpo = { prompt: descripcion.slice(0, 4000), model: modelo, response_format: 'b64_json' };
    if (conReferencia) cuerpo.image = referencias.slice(0, 3).map(url => ({ image_url: url }));
    else cuerpo.size = '1024x1024';
    try {
      const respuesta = await red(BASE + (conReferencia ? '/v1/images/edits' : '/v1/images/generations'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clave}` },
        body: JSON.stringify(cuerpo), signal: plazo(120000, senal),
      });
      if (!respuesta.ok) {
        const motivo = await motivoDe(respuesta);
        fallos.push(motivo);
        if (respuesta.status === 401) break;      // con la clave mala no tiene sentido probar otro modelo
        continue;
      }
      const dato = (await respuesta.json()).data?.[0];
      if (dato?.b64_json) return { blob: deBase64(dato.b64_json), modelo, editada: conReferencia };
      if (dato?.url && /^https:\/\/(media|gen|image)\.pollinations\.ai\//.test(dato.url)) {
        const imagen = await red(dato.url, { signal: plazo(60000, senal) });
        if (imagen.ok) return { blob: await imagen.blob(), modelo, editada: conReferencia };
      }
      fallos.push(tr('el generador no ha devuelto una imagen'));
    } catch (error) {
      if (senal?.aborted) throw error;
      fallos.push(error.name === 'TimeoutError' ? tr('el generador no contesta') : (error.message || tr('no contesta')));
    }
  }
  throw new Error([...new Set(fallos)].join('; ') || tr('el generador no contesta'));
}

/**
 * Genera un vídeo corto. Solo con clave de Pollinations y con un modelo que la persona pueda usar:
 * hoy todos son de pago, así que hace falta saldo y haber aceptado usar cuentas de pago.
 * Devuelve { blob, modelo } o lanza un Error con el motivo.
 */
export async function crearVideo(descripcion, { clave = '', red = fetch, senal = null, conPago = false, alProbar = () => {} } = {}) {
  if (!clave) throw new Error(tr('generar vídeo no es gratis en ningún servicio fiable: hace falta una clave de Pollinations con saldo'));
  const lista = (await modelosDe(red)).video.filter(m => (conPago || !m.paid_only) && m.health?.status !== 'down');
  if (!lista.length) throw new Error(tr('todos los generadores de vídeo son de pago: marca «Usarlas también en modo automático» en «Cuentas de pago» si tienes saldo en Pollinations'));
  const fallos = [];
  for (const modelo of lista.slice(0, 2)) {
    alProbar(modelo.name.replace(/^[^/]+\//, ''));
    try {
      const respuesta = await red(`${BASE}/video/${encodeURIComponent(descripcion.slice(0, 900))}?model=${encodeURIComponent(modelo.name)}`,
        { headers: { Authorization: `Bearer ${clave}` }, signal: plazo(300000, senal) });
      if (!respuesta.ok) { fallos.push(await motivoDe(respuesta)); continue; }
      const blob = await respuesta.blob();
      if (/^video\//.test(blob.type) && blob.size > 10000) return { blob, modelo: modelo.name };
      fallos.push(tr('el generador no ha devuelto un vídeo'));
    } catch (error) {
      if (senal?.aborted) throw error;
      fallos.push(error.name === 'TimeoutError' ? tr('el generador no contesta') : (error.message || tr('no contesta')));
    }
  }
  throw new Error([...new Set(fallos)].join('; '));
}

/** Solo para las pruebas: olvida el catálogo leído. */
export function olvidarCatalogo() { catalogo = null; }
