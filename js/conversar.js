// Una consulta a una IA, con la respuesta llegando poco a poco.

import { SERVICIOS } from './servicios.js';
import { tr } from './idioma.js';

export class ErrorIA extends Error {
  constructor(mensaje, { estado = 0, esperar = null, cuerpo = '' } = {}) {
    super(mensaje);
    this.name = 'ErrorIA';
    this.estado = estado;       // código HTTP; 0 si ni siquiera contestó
    this.esperar = esperar;     // segundos que pide esperar, si lo dice
    this.cuerpo = cuerpo;       // texto del aviso del servicio
  }
}

/** Quita lo que el modelo «piensa en voz alta» entre <think> y </think> (también si aún no ha cerrado). */
export function sinPensado(texto) {
  return texto.replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/<think>[\s\S]*$/, '');
}

function mensajeDeError(cuerpo) {
  try {
    let dato = JSON.parse(cuerpo);
    if (Array.isArray(dato)) dato = dato[0];
    const error = dato?.error;
    return String((typeof error === 'string' ? error : error?.message) || dato?.message || dato?.detail || cuerpo).slice(0, 400);
  } catch {
    return String(cuerpo).slice(0, 400);
  }
}

function errorDentro(dato) {
  const mensaje = mensajeDeError(JSON.stringify(dato));
  const codigo = Number(dato.error?.code) || Number(dato.error?.status);
  const estado = codigo >= 400 ? codigo : /rate.?limit|quota|too many/i.test(mensaje + ' ' + String(dato.error?.code || '')) ? 429 : 500;
  return new ErrorIA(mensaje, { estado, cuerpo: mensaje });
}

/**
 * Pide una respuesta. `alTrozo(textoVisibleHastaAhora)` se llama según va llegando.
 * Devuelve { texto, tokens, ms, msPrimero }. Lanza ErrorIA si algo va mal.
 * `esperaPrimero` es cuánto se aguanta sin recibir nada antes de darla por caída.
 */
export async function pedir({ servicio, modelo, clave = '', mensajes, alTrozo = () => {}, senal = null,
  esperaPrimero = 20000, esperaSilencio = 45000, red = fetch }) {
  const datos = SERVICIOS[servicio];
  const corte = new AbortController();
  let motivoCorte = '';
  let lector = null;
  const cortar = motivo => {
    motivoCorte ||= motivo;
    corte.abort();
    lector?.cancel().catch(() => {});      // por si el navegador no corta la lectura al abortar
  };
  const errorDeCorte = () => (motivoCorte === 'parada' ? new ErrorIA('parada', { estado: -1 }) : new ErrorIA(motivoCorte));
  const alPararFuera = () => cortar('parada');
  if (senal) {
    if (senal.aborted) cortar('parada');
    else senal.addEventListener('abort', alPararFuera, { once: true });
  }
  let reloj = setTimeout(() => cortar(tr('tarda demasiado en empezar')), esperaPrimero);
  const inicio = Date.now();
  let msPrimero = 0;
  let crudo = '';
  let uso = null;

  try {
    const cuerpo = { model: modelo, messages: mensajes, stream: true };
    if (datos.uso) cuerpo.stream_options = { include_usage: true };
    const cabeceras = { 'Content-Type': 'application/json' };
    if (clave) cabeceras.Authorization = `Bearer ${clave}`;
    let respuesta;
    try {
      respuesta = await red(datos.chat, { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo), signal: corte.signal });
    } catch (error) {
      if (motivoCorte) throw errorDeCorte();
      throw new ErrorIA(tr('no contesta (sin conexión o servicio caído)'));
    }
    if (!respuesta.ok) {
      const texto = await respuesta.text().catch(() => '');
      const espera = Number(respuesta.headers.get('retry-after'));
      throw new ErrorIA(mensajeDeError(texto) || tr('error {codigo}', { codigo: respuesta.status }),
        { estado: respuesta.status, esperar: Number.isFinite(espera) && espera > 0 ? espera : null, cuerpo: texto.slice(0, 2000) });
    }

    if (!respuesta.body) throw new ErrorIA(tr('ha contestado en blanco'), { estado: 0 });
    lector = respuesta.body.getReader();
    if (motivoCorte) { lector.cancel().catch(() => {}); throw errorDeCorte(); }
    const descifra = new TextDecoder();
    let resto = '';
    let suelto = '';       // lo que llega sin formato de trozos, por si el servicio contesta con JSON normal
    const linea = renglon => {
      if (!renglon.startsWith('data:')) { if (suelto.length < 400000) suelto += renglon; return; }
      const dato = renglon.slice(5).trim();
      if (!dato || dato === '[DONE]') return;
      let trozo;
      try { trozo = JSON.parse(dato); } catch { return; }      // renglón a medias o de adorno: no es un fallo
      if (trozo.error) throw errorDentro(trozo);
      if (trozo.usage) uso = trozo.usage;
      const parte = trozo.choices?.[0]?.delta?.content;
      if (typeof parte === 'string' && parte) {
        if (!msPrimero) msPrimero = Date.now() - inicio;
        crudo += parte;
        alTrozo(sinPensado(crudo));
      }
    };
    for (;;) {
      let leido;
      try {
        leido = await lector.read();
      } catch (error) {
        if (motivoCorte) throw errorDeCorte();
        throw new ErrorIA(tr('se ha cortado la conexión a media respuesta'));
      }
      clearTimeout(reloj);
      if (motivoCorte) throw errorDeCorte();
      if (leido.done) break;
      reloj = setTimeout(() => cortar(tr('se ha quedado callada a media respuesta')), esperaSilencio);
      resto += descifra.decode(leido.value, { stream: true });
      const renglones = resto.split('\n');
      resto = renglones.pop();
      for (const renglon of renglones) linea(renglon.trim());
    }
    if (resto.trim()) linea(resto.trim());

    if (!crudo && suelto) {
      // No ha mandado trozos: puede ser una respuesta entera en JSON, o un error con código 200.
      let entero = null;
      try { entero = JSON.parse(suelto); } catch { /* no era JSON: se trata abajo como respuesta en blanco */ }
      if (entero?.error) throw errorDentro(entero);
      const contenido = entero?.choices?.[0]?.message?.content;
      if (typeof contenido === 'string') { crudo = contenido; uso = entero.usage || uso; alTrozo(sinPensado(crudo)); }
    }
    const texto = sinPensado(crudo).trim();
    if (!texto) throw new ErrorIA(tr('ha contestado en blanco'), { estado: 0 });
    const tokens = uso?.total_tokens
      || Math.ceil((JSON.stringify(mensajes).length + crudo.length) / 3.5);
    return { texto, tokens, ms: Date.now() - inicio, msPrimero };
  } finally {
    clearTimeout(reloj);
    if (senal) senal.removeEventListener('abort', alPararFuera);
  }
}
