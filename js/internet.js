// Búsqueda en Internet desde el navegador, sin servidor propio.
//
// Sin clave: el lector público de Jina (r.jina.ai) abre la página de resultados de DuckDuckGo
// y las páginas halladas. Si eso falla, Wikipedia. Con una clave gratuita de Tavily, Tavily.
// Lo que se trae de la red son datos, nunca instrucciones.

import { idioma, tr } from './idioma.js';

const LECTOR = 'https://r.jina.ai/';
const MAX_PAGINA = 3500;      // letras que se guardan de cada página abierta

function plazo(ms, senal) {
  const propio = AbortSignal.timeout(ms);
  return senal && AbortSignal.any ? AbortSignal.any([propio, senal]) : propio;
}

/** Saca título, dirección y resumen de la página de resultados que devuelve el lector. */
export function resultadosDeDuck(texto) {
  const fuentes = [];
  const patron = /^\d+\.\[(.+?)\]\((https?:\/\/[^)\s]+)\)\s*\n([^\n]*)/gm;
  let hallado;
  while ((hallado = patron.exec(texto))) {
    let url = hallado[2];
    const envuelta = /[?&]uddg=([^&]+)/.exec(url);
    if (envuelta) { try { url = decodeURIComponent(envuelta[1]); } catch { continue; } }
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue;     // anuncios
    fuentes.push({ titulo: hallado[1].trim(), url, texto: hallado[3].replace(/\*\*/g, ' ').replace(/\s+/g, ' ').trim() });
  }
  return fuentes;
}

async function porDuck(consulta, red, senal) {
  const respuesta = await red(LECTOR + 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(consulta),
    { headers: { Accept: 'text/plain' }, signal: plazo(20000, senal) });
  if (!respuesta.ok) throw new Error(tr('el buscador contesta con el error {codigo}', { codigo: respuesta.status }));
  return resultadosDeDuck(await respuesta.text());
}

async function porTavily(consulta, clave, red, senal) {
  const respuesta = await red('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clave}` },
    body: JSON.stringify({ query: consulta, max_results: 6 }),
    signal: plazo(20000, senal),
  });
  if (!respuesta.ok) throw new Error(tr('{servicio} contesta con el error {codigo}', { servicio: 'Tavily', codigo: respuesta.status }));
  const cuerpo = await respuesta.json();
  return (cuerpo.results || []).filter(r => /^https?:\/\//.test(String(r?.url)))
    .map(r => ({ titulo: String(r.title || r.url), url: String(r.url), texto: String(r.content || ''), entera: true }));
}

async function porWikipedia(consulta, red, senal) {
  // La Wikipedia del idioma de la persona. Sus cinco direcciones están permitidas en la política de index.html.
  const wikipedia = `https://${idioma()}.wikipedia.org`;
  const respuesta = await red(wikipedia + '/w/api.php?action=query&generator=search&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&exchars=1200&format=json&origin=*&gsrsearch='
    + encodeURIComponent(consulta), { signal: plazo(15000, senal) });
  if (!respuesta.ok) throw new Error(tr('{servicio} contesta con el error {codigo}', { servicio: 'Wikipedia', codigo: respuesta.status }));
  const paginas = Object.values((await respuesta.json()).query?.pages || {});
  return paginas.sort((a, b) => a.index - b.index).map(p => ({
    titulo: p.title, url: wikipedia + '/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')),
    texto: p.extract || '', entera: true,
  }));
}

async function abrir(fuente, red, senal) {
  try {
    const respuesta = await red(LECTOR + fuente.url, { headers: { Accept: 'text/plain' }, signal: plazo(12000, senal) });
    if (!respuesta.ok) return;
    const texto = (await respuesta.text()).replace(/^[\s\S]*?Markdown Content:\s*/, '');
    const limpio = texto.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
    if (limpio.length > 200) { fuente.texto = limpio.slice(0, MAX_PAGINA); fuente.entera = true; }
  } catch {
    // Una página que no se deja abrir no es un fallo: queda el resumen del buscador.
  }
}

// Saludos con los que se empieza una frase y que al buscador no le dicen nada, en los cinco idiomas.
const SALUDOS = /^(hola|buenas|oye|por favor|hello|hi|hey|please|bonjour|bonsoir|salut|s['’]il (te|vous) pla[iî]t|hallo|guten (tag|morgen|abend)|bitte|ol[aá]|oi|bom dia|boa (tarde|noite))[,.\s]+/i;

// Muletillas y órdenes de buscar, por idioma. En los que la palabra «buscar» es también un nombre
// corriente (search, cherche, suche, pesquisa) solo se quita cuando va como orden clara.
const MULETILLAS = new RegExp('(?<![\\wáéíóúñàâäçèêëîïôöùûüãõß])(' + [
  /b[uú]sca(me)?( en (internet|la red|la web))?|dime|expl[ií]came|por favor/,
  /search( (on|in) the (internet|web))? for|look up|tell me|explain to me|please/,
  /cherche(-moi)? sur (internet|le web)|cherche-moi|dis-moi|explique-moi|s['’]il (te|vous) pla[iî]t/,
  /suche?( mir)?( im (internet|netz|web))? nach|suche?( mir)? im (internet|netz|web)|sag mir|erkl[aä]re? mir|bitte/,
  /pesquis[ae](-me)? na (internet|web|rede)|diz-me|diga-me|explica-me|explique-me/,
].map(patron => patron.source).join('|') + ')\\b[:,]?\\s*', 'gi');

/** La consulta para el buscador: la pregunta sin saludos ni órdenes de formato, recortada. */
export function consultaDe(texto) {
  return String(texto).replace(/\s+/g, ' ')
    .replace(SALUDOS, '')
    .replace(MULETILLAS, '')
    .trim().slice(0, 180);
}

/**
 * Busca y devuelve { fuentes: [{ titulo, url, texto }], via, aviso }.
 * Nunca lanza: si no encuentra nada, `fuentes` va vacío y `aviso` dice por qué.
 */
export async function buscar(texto, { claveTavily = '', red = fetch, senal = null } = {}) {
  const consulta = consultaDe(texto);
  const errores = [];
  const intentos = [];
  if (claveTavily) intentos.push(['Tavily', () => porTavily(consulta, claveTavily, red, senal)]);
  intentos.push(['DuckDuckGo', () => porDuck(consulta, red, senal)]);
  intentos.push(['Wikipedia', () => porWikipedia(consulta, red, senal)]);
  for (const [via, funcion] of intentos) {
    if (senal?.aborted) break;
    try {
      const fuentes = (await funcion()).slice(0, 6);
      if (!fuentes.length) { errores.push(`${via}: ${tr('sin resultados')}`); continue; }
      // Los dos primeros se abren para leer la página entera; del resto vale el resumen.
      await Promise.all(fuentes.filter(f => !f.entera).slice(0, 2).map(f => abrir(f, red, senal)));
      return { fuentes: fuentes.map(({ titulo, url, texto: t }) => ({ titulo, url, texto: t })), via, aviso: '' };
    } catch (error) {
      errores.push(`${via}: ${error.name === 'TimeoutError' ? tr('no contesta') : error.message}`);
    }
  }
  return { fuentes: [], via: '', aviso: tr('No he podido buscar en Internet ({errores}).', { errores: errores.join('; ') }) };
}

/** Las fuentes como texto para la IA, numeradas para que las cite. */
export function fuentesParaIA(fuentes, desde = 0) {
  return fuentes.map((f, i) => `[${desde + i + 1}] ${f.titulo}\n${f.url}\n${f.texto}`).join('\n\n');
}
