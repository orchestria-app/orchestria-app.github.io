// Markdown seguro: el texto de una IA se convierte en un árbol y el árbol en elementos de página.
//
// Nunca se usa innerHTML con texto de una IA ni de Internet: todo entra como texto, de modo que
// una respuesta maliciosa no puede colar programas en la página (ni llegar a las claves guardadas).

/** Parte un renglón en trozos: texto, negrita, cursiva, código y enlaces. */
export function enLinea(texto) {
  const trozos = [];
  const patron = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(\*[^*\s][^*\n]*?\*)|(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<>)\]]+)/g;
  let ultimo = 0;
  let h;
  while ((h = patron.exec(texto))) {
    if (h.index > ultimo) trozos.push({ t: 'texto', v: texto.slice(ultimo, h.index) });
    if (h[1]) trozos.push({ t: 'codigo', v: h[1].slice(1, -1) });
    else if (h[2]) trozos.push({ t: 'negrita', v: h[2].slice(2, -2) });
    else if (h[3]) trozos.push({ t: 'cursiva', v: h[3].slice(1, -1) });
    else if (h[4]) trozos.push({ t: 'enlace', v: /^\[([^\]]+)\]/.exec(h[4])[1], url: h[5] });
    else trozos.push({ t: 'enlace', v: h[6], url: h[6] });
    ultimo = patron.lastIndex;
  }
  if (ultimo < texto.length) trozos.push({ t: 'texto', v: texto.slice(ultimo) });
  return trozos;
}

function celdas(renglon) {
  return renglon.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
}

/** Convierte Markdown en una lista de bloques. */
export function bloques(markdown) {
  const renglones = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const salida = [];
  let i = 0;
  while (i < renglones.length) {
    const r = renglones[i];
    const valla = /^\s*(```+|~~~+)\s*(.*)$/.exec(r);
    if (valla) {
      const cierre = valla[1][0].repeat(3);
      const cuerpo = [];
      i++;
      while (i < renglones.length && !renglones[i].trim().startsWith(cierre)) cuerpo.push(renglones[i++]);
      i++;
      salida.push({ t: 'codigo', info: valla[2].trim(), v: cuerpo.join('\n') });
      continue;
    }
    if (!r.trim()) { i++; continue; }
    const titulo = /^(#{1,6})\s+(.*)$/.exec(r);
    if (titulo) { salida.push({ t: 'titulo', nivel: titulo[1].length, v: titulo[2].replace(/\s+#+$/, '') }); i++; continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(r)) { salida.push({ t: 'raya' }); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(r) && i + 1 < renglones.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(renglones[i + 1])) {
      const cabeza = celdas(r);
      const filas = [];
      i += 2;
      while (i < renglones.length && /\|/.test(renglones[i]) && renglones[i].trim()) filas.push(celdas(renglones[i++]));
      salida.push({ t: 'tabla', cabeza, filas });
      continue;
    }
    if (/^\s*>/.test(r)) {
      const cuerpo = [];
      while (i < renglones.length && /^\s*>/.test(renglones[i])) cuerpo.push(renglones[i++].replace(/^\s*>\s?/, ''));
      salida.push({ t: 'cita', v: cuerpo.join(' ') });
      continue;
    }
    const punto = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(r);
    if (punto) {
      const ordenada = /\d/.test(punto[2]);
      const puntos = [];
      while (i < renglones.length) {
        const p = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(renglones[i]);
        if (p) { puntos.push({ v: p[3], hondo: p[1].length >= 2 }); i++; }
        else if (renglones[i].trim() && /^\s{2,}/.test(renglones[i]) && puntos.length) { puntos[puntos.length - 1].v += ' ' + renglones[i].trim(); i++; }
        else break;
      }
      salida.push({ t: 'lista', ordenada, puntos });
      continue;
    }
    const parrafo = [];
    while (i < renglones.length && renglones[i].trim()
      && !/^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)/.test(renglones[i])
      && !(/^\s*\|.*\|\s*$/.test(renglones[i]) && parrafo.length)) parrafo.push(renglones[i++].trim());
    if (parrafo.length) salida.push({ t: 'parrafo', v: parrafo.join('\n') });
    else i++;
  }
  return salida;
}

/** Lenguaje y nombre de archivo que trae la línea de apertura de un bloque de código. */
export function infoDeValla(info) {
  const partes = String(info || '').split(/\s+/).filter(Boolean);
  let lenguaje = '';
  let nombre = '';
  for (const parte of partes) {
    const limpio = parte.replace(/^(nombre|name|file|filename|title)[=:]/i, '').replace(/^["']|["']$/g, '');
    if (/^[\w.\- áéíóúñÁÉÍÓÚÑ()]+\.[a-z0-9]{1,8}$/i.test(limpio) && !/[\\/]/.test(limpio)) nombre ||= limpio;
    else if (!lenguaje && /^[\w+#-]+$/.test(parte)) lenguaje = parte.toLowerCase();
  }
  return { lenguaje, nombre };
}

// ---- De aquí en adelante hace falta una página (document) ----

function ponerEnLinea(padre, texto) {
  for (const trozo of enLinea(texto)) {
    if (trozo.t === 'texto') padre.append(trozo.v);
    else if (trozo.t === 'codigo') { const e = document.createElement('code'); e.textContent = trozo.v; padre.append(e); }
    else if (trozo.t === 'negrita') { const e = document.createElement('strong'); ponerEnLinea(e, trozo.v); padre.append(e); }
    else if (trozo.t === 'cursiva') { const e = document.createElement('em'); ponerEnLinea(e, trozo.v); padre.append(e); }
    else if (trozo.t === 'enlace') {
      const e = document.createElement('a');
      e.href = trozo.url; e.target = '_blank'; e.rel = 'noopener noreferrer'; e.textContent = trozo.v;
      padre.append(e);
    }
  }
}

/**
 * Pinta Markdown dentro de `destino`. `alCodigo(bloque, elemento)` deja añadir botones a cada
 * bloque de código (guardar, copiar).
 */
export function pintar(destino, markdown, alCodigo = null) {
  destino.replaceChildren();
  for (const b of bloques(markdown)) {
    let e;
    if (b.t === 'titulo') { e = document.createElement('h' + Math.min(6, b.nivel + 2)); ponerEnLinea(e, b.v); }
    else if (b.t === 'parrafo') { e = document.createElement('p'); ponerEnLinea(e, b.v); }
    else if (b.t === 'raya') e = document.createElement('hr');
    else if (b.t === 'cita') { e = document.createElement('blockquote'); ponerEnLinea(e, b.v); }
    else if (b.t === 'lista') {
      e = document.createElement(b.ordenada ? 'ol' : 'ul');
      for (const p of b.puntos) { const li = document.createElement('li'); if (p.hondo) li.className = 'hondo'; ponerEnLinea(li, p.v); e.append(li); }
    } else if (b.t === 'tabla') {
      e = document.createElement('div'); e.className = 'tabla';
      const tabla = document.createElement('table');
      const cabeza = tabla.createTHead().insertRow();
      for (const c of b.cabeza) { const th = document.createElement('th'); ponerEnLinea(th, c); cabeza.append(th); }
      const cuerpo = tabla.createTBody();
      for (const fila of b.filas) { const tr = cuerpo.insertRow(); for (const c of fila) ponerEnLinea(tr.insertCell(), c); }
      e.append(tabla);
    } else if (b.t === 'codigo') {
      e = document.createElement('div'); e.className = 'bloque-codigo';
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = b.v;
      pre.append(code);
      e.append(pre);
      if (alCodigo) alCodigo(b, e);
    }
    if (e) destino.append(e);
  }
}
