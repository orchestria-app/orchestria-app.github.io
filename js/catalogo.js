// El catálogo: pregunta a cada servicio qué modelos ofrece y los valora.
//
// No hay nombres de modelo escritos a mano para usar: se descubren. Lo que sí hay son
// patrones para reconocer por el nombre lo potente que es cada uno y para qué vale.

import { SERVICIOS, ORDEN, utilizable } from './servicios.js';
import { tr } from './idioma.js';

export const CADUCA = 12 * 3600 * 1000;      // cada cuánto se vuelve a preguntar
const MAX_POR_SERVICIO = 6;

// Lo que sale en las listas pero no sirve para conversar.
const NO_CONVERSA = new RegExp(
  'embed|whisper|tts|speech|audio|guard|rerank|image|ocr|moderat|transcri|robotic|\\blive\\b|-live|' +
  'computer-use|research|lyria|banana|omni|clip|parse|detect|retriev|bge|orpheus|allam|aqa|antigravity|' +
  'decision|genie|customtools|tiny-aya|arabic|instruct-v0|base$|dall-e|realtime|sora|babbage|davinci|instruct|search', 'i');

// Nota de potencia de 1 a 10 por el nombre (gana el primer patrón que encaje:
// los pequeños van delante para que «flash-lite» no se confunda con «flash»).
const NOTAS = [
  [/gpt-[\d.]+-(mini|nano)|grok-[\d.]+-(mini|fast)/, 7],
  [/^(gpt-\d|o\d|chatgpt)|grok-\d|deepseek-reasoner/, 9],
  [/flash-lite|gemma-4-(26|31)b/, 6],
  [/gpt-oss-20b|openai-fast|openrouter\/free/, 4],
  [/lightning|nano|\b\d(\.\d)?b\b|r7b|instant|(^|[-/])mini|tiny|flint|lfm/, 3],
  [/gemini-(pro-latest|[\d.]+-pro)/, 9],
  [/gemini-(flash-latest|[\d.]+-flash)/, 8],
  [/gpt-oss-120b|nemotron-3-ultra|command-a-(plus|reasoning)|mistral-large|deepseek|magistral-medium/, 8],
  [/command-a|mistral-medium|ernie-5|particle|nemotron.*super/, 7],
  [/qwen|llama-3\.3-70b|mistral-small|command-r-plus|aya-(expanse|vision)|codestral|devstral/, 6],
  [/command-r/, 5],
];

const RAZONA = /gpt-oss|reasoning|-pro\b|pro-latest|ultra|qwen3|magistral|thinking|deepseek/;
const CODIGO = /gpt-oss-120b|qwen|code|codestral|devstral|gemini-(pro|flash-latest|[\d.]+-(pro|flash)$)|deepseek/;
const TRADUCE = /translate|aya|gemini|command-a|mistral-(large|medium)/;
const RAPIDO = /lite|lightning|fast|instant|nano|20b/;

/** Nota de un modelo por su nombre; si no se le conoce, por su tamaño. */
export function nota(id) {
  const nombre = id.toLowerCase();
  const sinCasa = nombre.replace(/^[^/]+\//, '');      // «openai/gpt-…» también debe encajar en los patrones que empiezan por el nombre
  for (const [patron, valor] of NOTAS) if (patron.test(nombre) || patron.test(sinCasa)) return valor;
  const tamano = /(\d+(?:\.\d+)?)b\b/.exec(nombre);
  if (tamano) {
    const miles = parseFloat(tamano[1]);
    return miles >= 100 ? 7 : miles >= 25 ? 6 : miles >= 10 ? 4 : 3;
  }
  return 5;
}

function ve(servicio, id, crudo) {
  const nombre = id.toLowerCase();
  if (servicio === 'openrouter') return Boolean(crudo?.architecture?.input_modalities?.includes('image'));
  if (servicio === 'pollinations') return Boolean(crudo?.vision);
  if (servicio === 'pollen') return Boolean(crudo?.input_modalities?.includes('image'));
  if (servicio === 'gemini') return /^gemini|gemma-4/.test(nombre);
  if (servicio === 'groq') return /qwen3|llama-4|vision|scout|maverick/.test(nombre);
  if (servicio === 'cohere') return /vision/.test(nombre);
  if (servicio === 'openai') return /^(gpt-\d|o\d|chatgpt)/.test(nombre);
  if (servicio === 'mistral') return /pixtral|vision|mistral-(small|medium|large)-latest/.test(nombre);
  return false;
}

/** Nombre corto para enseñar: sin la casa delante ni «:free» detrás. */
export function nombreCorto(id) {
  return id.replace(/^[^/]+\//, '').replace(/:free$/, '').replace(/-latest$/, '');
}

/** De la lista cruda de un servicio, las fichas de los modelos que convienen, del mejor al peor. */
export function fichas(servicio, lista) {
  const datos = SERVICIOS[servicio];
  const todas = [];
  const vistos = new Set();
  for (const crudo of Array.isArray(lista) ? lista : []) {
    if (!crudo || crudo.active === false) continue;
    let id = String(crudo.id || crudo.name || '');
    if (id.startsWith('models/')) id = id.slice(7);
    if (!id || vistos.has(id)) continue;
    if (datos.solo && !datos.solo.test(id)) continue;
    if (datos.soloGratis && (crudo.paid_only || (crudo.category && crudo.category !== 'text') || /^community\//.test(id))) continue;
    if (NO_CONVERSA.test(id)) continue;
    vistos.add(id);
    const nombre = id.toLowerCase();
    todas.push({
      clave: `${servicio}:${id}`, servicio, id, nombre: nombreCorto(id),
      nota: nota(id),
      ve: ve(servicio, id, crudo),
      razona: RAZONA.test(nombre),
      codigo: CODIGO.test(nombre),
      traduce: TRADUCE.test(nombre),
      rapido: Boolean(datos.rapido) || RAPIDO.test(nombre),
      contexto: Number(crudo.context_window || crudo.context_length || 0) || 0,
    });
  }
  // Dentro de la misma nota: primero los alias «latest» (apuntan siempre al vigente) y luego
  // el último por orden alfabético, que suele ser el más nuevo.
  todas.sort((a, b) => b.nota - a.nota
    || Number(/latest/.test(b.id)) - Number(/latest/.test(a.id))
    || (a.id < b.id ? 1 : -1));
  // Como mucho dos por nota, para que no se quede fuera el ligero que casi nunca falla.
  const porNota = new Map();
  const elegidas = [];
  for (const ficha of todas) {
    const cuantas = porNota.get(ficha.nota) || 0;
    if (cuantas >= 2) continue;
    porNota.set(ficha.nota, cuantas + 1);
    elegidas.push(ficha);
    if (elegidas.length >= MAX_POR_SERVICIO) break;
  }
  return elegidas;
}

async function preguntar(servicio, clave, red) {
  const datos = SERVICIOS[servicio];
  const cabeceras = clave ? { Authorization: `Bearer ${clave}` } : {};
  const respuesta = await red(datos.modelos, { headers: cabeceras, signal: AbortSignal.timeout(15000) });
  if (respuesta.status === 401 || respuesta.status === 403) throw new Error(tr('la clave no vale'));
  if (!respuesta.ok) throw new Error(tr('el servicio contesta con el error {codigo}', { codigo: respuesta.status }));
  const cuerpo = await respuesta.json();
  const lista = Array.isArray(cuerpo) ? cuerpo : (cuerpo.data || cuerpo.models || []);
  return fichas(servicio, lista);
}

/**
 * Pregunta a todos los servicios utilizables (a la vez) y devuelve sus modelos.
 * `anterior` es lo último que se supo: si un servicio no contesta, se conserva.
 * Devuelve { hora, modelos, avisos: { servicio: frase } }, con las frases en el idioma actual.
 */
export async function descubrir(claves, anterior = null, red = fetch, soloServicio = null) {
  const avisos = {};
  const porServicio = {};
  for (const ficha of anterior?.modelos || []) (porServicio[ficha.servicio] ||= []).push(ficha);
  const servicios = ORDEN.filter(s => utilizable(s, claves));
  await Promise.all(servicios.filter(s => !soloServicio || s === soloServicio).map(async servicio => {
    try {
      const nuevas = await preguntar(servicio, claves?.[servicio], red);
      if (!nuevas.length) throw new Error(tr('no ofrece ningún modelo de conversación gratuito'));
      porServicio[servicio] = nuevas;
    } catch (error) {
      avisos[servicio] = error.name === 'TimeoutError' ? tr('no contesta') : (error.message || tr('no contesta'));
      if (avisos[servicio] === tr('la clave no vale')) delete porServicio[servicio];
    }
  }));
  const modelos = servicios.flatMap(s => porServicio[s] || []);
  return { hora: Date.now(), modelos, avisos };
}
