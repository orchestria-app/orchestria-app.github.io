// La cuenta de lo gastado y de los descansos de cada IA.
//
// Los servicios gratuitos tienen topes por minuto y por día. Aquí se apunta lo que se gasta,
// se aprende de sus avisos cuánto hay que esperar y se dice quién está disponible.

import { SERVICIOS } from './servicios.js';
import { tr, porTraducir } from './idioma.js';

const DIA = 24 * 3600 * 1000;

function hoy(ahora) { return new Date(ahora).toISOString().slice(0, 10); }

/** Segundos de espera que pide un aviso de error, o null si no lo dice. */
export function esperaDelAviso(texto) {
  const t = String(texto || '');
  let m = /try again in\s*(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)s)?/i.exec(t);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + Math.ceil(+m[3] || 0);
  m = /retry in\s*([\d.]+)\s*s/i.exec(t) || /"retryDelay"\s*:\s*"([\d.]+)s"/i.exec(t);
  if (m) return Math.ceil(+m[1]);
  return null;
}

/**
 * Crea el contador. `estado` es lo guardado ({ modelos: {}, servicios: {} }) y se modifica
 * en el sitio; `alCambiar` se llama cuando hay algo que guardar.
 */
export function crearCupos(estado = {}, reloj = () => Date.now(), alCambiar = () => {}) {
  if (!estado.modelos || typeof estado.modelos !== 'object') estado.modelos = {};
  if (!estado.servicios || typeof estado.servicios !== 'object') estado.servicios = {};

  function ficha(clave) {
    const nueva = () => ({ dia: '', peticiones: 0, tokens: 0, hasta: 0, motivo: '', fallos: 0, media: 0 });
    let f = estado.modelos[clave];
    if (!f || typeof f !== 'object') f = estado.modelos[clave] = nueva();      // nueva, o guardada con un formato estropeado
    for (const [campo, valor] of Object.entries(nueva())) if (typeof f[campo] !== typeof valor) f[campo] = valor;
    const dia = hoy(reloj());
    if (f.dia !== dia) { f.dia = dia; f.peticiones = 0; f.tokens = 0; f.fallos = 0; }
    return f;
  }

  function descansar(f, segundos, motivo) {
    f.hasta = reloj() + Math.min(segundos * 1000, DIA);
    f.motivo = motivo;
  }

  return {
    estado,

    /** Una consulta que ha salido bien. */
    apuntar(clave, { tokens = 0, ms = 0 } = {}) {
      const f = ficha(clave);
      f.peticiones += 1;
      f.tokens += tokens;
      f.fallos = Math.max(0, f.fallos - 1);
      if (ms) f.media = f.media ? Math.round(f.media * 0.7 + ms * 0.3) : ms;
      alCambiar();
    },

    /**
     * Una consulta que ha fallado. Devuelve la frase que explica qué pasa, en el idioma actual.
     * El motivo del descanso se guarda en español y se traduce al enseñarlo.
     */
    fallo(clave, { estado: codigo = 0, texto = '', esperar = null } = {}) {
      const servicio = clave.split(':', 1)[0];
      const f = ficha(clave);
      f.fallos += 1;
      let frase;
      if (codigo === 401 || (codigo === 400 && /api.?key|invalid.{0,20}key|unauthori[sz]ed|authentication/i.test(texto))) {
        estado.servicios[servicio] = { hasta: reloj() + DIA, motivo: porTraducir('la clave no vale') };
        frase = tr('la clave no vale');
      } else if (codigo === 402) {
        descansar(f, 86400, porTraducir('pide pago')); frase = tr('este modelo no es gratuito');
      } else if (codigo === 403) {
        descansar(f, 86400, porTraducir('sin permiso')); frase = tr('la clave no tiene permiso para este modelo');
      } else if (codigo === 404 || (codigo === 400 && /model|decommission|not found|not supported|does not exist/i.test(texto))) {
        descansar(f, 6 * 3600, porTraducir('retirado')); frase = tr('el servicio ya no ofrece este modelo');
      } else if (codigo === 413 || /too large|context length|too long|maximum context/i.test(texto)) {
        frase = tr('la consulta es demasiado larga para este modelo');
      } else if (codigo === 429) {
        const dicho = esperar ?? esperaDelAviso(texto);
        const diario = /per day|daily|perday|limit: 0|\bRPD\b|\bTPD\b/i.test(texto);
        // Con «limit: 0» el modelo no entra en el plan gratuito: la espera corta que anuncia no sirve de nada.
        const segundos = /limit: 0\b/i.test(texto) ? 12 * 3600 : (dicho ?? (diario ? 12 * 3600 : 60));
        descansar(f, segundos, porTraducir('cupo agotado'));
        frase = segundos > 3600 ? tr('ha agotado el cupo gratuito de hoy') : tr('ha agotado el cupo por ahora');
      } else if (codigo >= 500) {
        // Cuanto más falla hoy, más descansa: así no se pierde tiempo volviendo a probarla.
        descansar(f, [90, 600, 3600][Math.min(f.fallos, 3) - 1], porTraducir('saturado')); frase = tr('el servicio está saturado');
      } else if (codigo === 0) {
        descansar(f, [120, 900, 7200][Math.min(f.fallos, 3) - 1], porTraducir('no contesta')); frase = texto || tr('no contesta');
      } else {
        const dicho = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 140);
        frase = dicho ? tr('error {codigo} ({detalle})', { codigo, detalle: dicho }) : tr('error {codigo}', { codigo });
      }
      alCambiar();
      return frase;
    },

    /** Una IA a la que hubo que adelantar porque tardaba: se apunta su lentitud, sin castigarla más. */
    lenta(clave, ms) {
      const f = ficha(clave);
      f.media = Math.round(f.media ? f.media * 0.5 + ms * 0.75 : ms * 1.5);
      alCambiar();
    },

    /** Momento en que vuelve a estar disponible (0 si ya lo está). */
    vuelve(clave) {
      const ahora = reloj();
      const servicio = estado.servicios[clave.split(':', 1)[0]];
      const hasta = Math.max(estado.modelos[clave]?.hasta || 0, servicio?.hasta || 0);
      return hasta > ahora ? hasta : 0;
    },

    disponible(clave) { return this.vuelve(clave) === 0; },

    motivo(clave) {
      const servicio = estado.servicios[clave.split(':', 1)[0]];
      if (servicio && servicio.hasta > reloj()) return servicio.motivo;
      return estado.modelos[clave]?.motivo || '';
    },

    /** Parte del cupo diario conocido que ya se ha gastado, de 0 a 1 (0 si no se conoce el tope). */
    gastado(clave) {
      const servicio = clave.split(':', 1)[0];
      const tope = SERVICIOS[servicio]?.tope || {};
      const f = ficha(clave);
      let peticiones = f.peticiones;
      if (tope.compartido) {
        const dia = hoy(reloj());
        peticiones = Object.entries(estado.modelos)
          .filter(([otra, o]) => otra.startsWith(servicio + ':') && o.dia === dia)
          .reduce((suma, [, o]) => suma + o.peticiones, 0);
      }
      const partes = [];
      if (tope.peticionesDia) partes.push(peticiones / tope.peticionesDia);
      if (tope.tokensDia) partes.push(f.tokens / tope.tokensDia);
      return partes.length ? Math.min(1, Math.max(...partes)) : 0;
    },

    /**
     * El contador de hoy. Los tokens de las IAs potentes pesan más: peso = (potencia / 5) al cuadrado.
     * Donde el servicio no publica su cupo se usa uno nominal y se marca como estimado.
     * Devuelve { usados, porcentaje, filas: { clave: { usados, capacidad, quedan, peso, estimada, descansa } } }.
     */
    resumen(modelos) {
      const NOMINAL = 150000;
      const POR_CONSULTA = 2500;
      const dia = hoy(reloj());
      const filas = {};
      const contados = new Set();
      let usados = 0;
      let quedanPeso = 0;
      let capacidadPeso = 0;
      for (const m of modelos) {
        const datos = SERVICIOS[m.servicio] || {};
        const tope = datos.tope || {};
        const f = ficha(m.clave);
        const peso = Math.round((m.nota / 5) ** 2 * 10) / 10;
        usados += f.tokens;
        if (datos.dePago) { filas[m.clave] = { usados: f.tokens, capacidad: 0, quedan: 0, peso, estimada: false, descansa: false, dePago: true }; continue; }
        let capacidad = tope.tokensDia || (tope.peticionesDia ? tope.peticionesDia * POR_CONSULTA : 0);
        const estimada = !capacidad;
        if (estimada) capacidad = NOMINAL;
        let gastados = f.tokens;
        const descansa = this.vuelve(m.clave) > 0;
        if (tope.compartido) {
          // El cupo es de todo el servicio: se cuenta una vez, con el peso de su mejor modelo (el primero).
          gastados = Object.entries(estado.modelos).filter(([c, o]) => c.startsWith(m.servicio + ':') && o && o.dia === dia)
            .reduce((s, [, o]) => s + (o.tokens || 0), 0);
          const quedan = descansa ? 0 : Math.max(0, capacidad - gastados);
          filas[m.clave] = { usados: f.tokens, capacidad, quedan, peso, estimada, descansa, compartido: true };
          if (contados.has(m.servicio)) continue;
          contados.add(m.servicio);
          capacidadPeso += capacidad * peso;
          quedanPeso += quedan * peso;
          continue;
        }
        const quedan = descansa ? 0 : Math.max(0, capacidad - gastados);
        filas[m.clave] = { usados: f.tokens, capacidad, quedan, peso, estimada, descansa };
        capacidadPeso += capacidad * peso;
        quedanPeso += quedan * peso;
      }
      return { usados, porcentaje: capacidadPeso ? Math.round(quedanPeso / capacidadPeso * 100) : 0, filas };
    },

    hoyDe(clave) { const f = ficha(clave); return { peticiones: f.peticiones, tokens: f.tokens, fallos: f.fallos, media: f.media }; },

    /** Al cambiar la clave de un servicio se olvida que la anterior no valía. */
    perdonar(servicio) {
      delete estado.servicios[servicio];
      for (const [clave, f] of Object.entries(estado.modelos)) if (clave.startsWith(servicio + ':')) { f.hasta = 0; f.motivo = ''; }
      alCambiar();
    },
  };
}
