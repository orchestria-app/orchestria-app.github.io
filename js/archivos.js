// Archivos: sacar los que escribe una IA, fabricar Word y Excel, leer Word y Excel, y pedir imágenes.
//
// Todo se hace en el propio navegador, sin bibliotecas: un .docx y un .xlsx son carpetas
// comprimidas (ZIP) con archivos XML dentro.

import { bloques, enLinea, infoDeValla } from './marcado.js';
import { tr, idiomaRegional } from './idioma.js';

const TIPOS = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', csv: 'text/csv', md: 'text/markdown', txt: 'text/plain', svg: 'image/svg+xml',
  xml: 'application/xml', py: 'text/x-python',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
};

export function extension(nombre) {
  const h = /\.([a-z0-9]{1,8})$/i.exec(nombre || '');
  return h ? h[1].toLowerCase() : '';
}

export function tipoDe(nombre) { return TIPOS[extension(nombre)] || 'text/plain'; }

/** Un nombre de archivo sin nada raro, para guardar y descargar. */
export function nombreLimpio(nombre) {
  const limpio = String(nombre || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/^\.+/, '').trim().slice(0, 80);
  return limpio || 'archivo.txt';
}

/** Los archivos con nombre que una IA ha escrito en bloques de código. */
export function extraerArchivos(markdown) {
  const archivos = [];
  const usados = new Set();
  for (const b of bloques(markdown)) {
    if (b.t !== 'codigo' || !b.v.trim()) continue;
    const { lenguaje, nombre } = infoDeValla(b.info);
    if (!nombre) continue;
    let final = nombreLimpio(nombre);
    for (let n = 2; usados.has(final.toLowerCase()); n++) final = nombreLimpio(nombre).replace(/(\.[a-z0-9]+)$/i, ` (${n})$1`);
    usados.add(final.toLowerCase());
    archivos.push({ nombre: final, lenguaje, contenido: b.v });
  }
  return archivos;
}

// ---------- ZIP ----------

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(datos) {
  let c = 0xffffffff;
  for (let i = 0; i < datos.length; i++) c = TABLA_CRC[(c ^ datos[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const codifica = new TextEncoder();

/** Un ZIP sin comprimir con las piezas dadas: [{ nombre, datos: Uint8Array | string }]. */
export function crearZip(piezas) {
  const trozos = [];
  const indice = [];
  let posicion = 0;
  for (const pieza of piezas) {
    const datos = typeof pieza.datos === 'string' ? codifica.encode(pieza.datos) : pieza.datos;
    const nombre = codifica.encode(pieza.nombre);
    const crc = crc32(datos);
    const cabeza = new DataView(new ArrayBuffer(30));
    cabeza.setUint32(0, 0x04034b50, true); cabeza.setUint16(4, 20, true); cabeza.setUint16(6, 0x0800, true);
    cabeza.setUint16(8, 0, true); cabeza.setUint32(10, 0x00210000, true);       // fecha fija: 1 de enero de 1980
    cabeza.setUint32(14, crc, true); cabeza.setUint32(18, datos.length, true); cabeza.setUint32(22, datos.length, true);
    cabeza.setUint16(26, nombre.length, true); cabeza.setUint16(28, 0, true);
    trozos.push(new Uint8Array(cabeza.buffer), nombre, datos);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true); central.setUint16(10, 0, true); central.setUint32(12, 0x00210000, true);
    central.setUint32(16, crc, true); central.setUint32(20, datos.length, true); central.setUint32(24, datos.length, true);
    central.setUint16(28, nombre.length, true); central.setUint32(42, posicion, true);
    indice.push(new Uint8Array(central.buffer), nombre);
    posicion += 30 + nombre.length + datos.length;
  }
  const largoIndice = indice.reduce((s, t) => s + t.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, piezas.length, true); fin.setUint16(10, piezas.length, true);
  fin.setUint32(12, largoIndice, true); fin.setUint32(16, posicion, true);
  const todo = new Uint8Array(posicion + largoIndice + 22);
  let p = 0;
  for (const t of [...trozos, ...indice, new Uint8Array(fin.buffer)]) { todo.set(t, p); p += t.length; }
  return todo;
}

const MAX_DESCOMPRIMIDO = 15 * 1024 * 1024;      // por pieza
const MAX_TOTAL = 60 * 1024 * 1024;              // por archivo entero

async function inflar(datos, limite) {
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const lector = flujo.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.length;
    if (total > limite) { await lector.cancel(); throw new Error(tr('el archivo comprimido es demasiado grande')); }
    partes.push(value);
  }
  const todo = new Uint8Array(total);
  let p = 0;
  for (const parte of partes) { todo.set(parte, p); p += parte.length; }
  return todo;
}

/** Abre un ZIP y devuelve una función para leer como texto las piezas que se pidan. */
export function abrirZip(bytes) {
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fin = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (vista.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error(tr('no es un archivo de Office válido'));
  const cuantas = vista.getUint16(fin + 10, true);
  let p = vista.getUint32(fin + 16, true);
  const entradas = new Map();
  for (let n = 0; n < cuantas && p + 46 <= bytes.length; n++) {
    if (vista.getUint32(p, true) !== 0x02014b50) break;
    const largoNombre = vista.getUint16(p + 28, true);
    const nombre = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + largoNombre));
    entradas.set(nombre, {
      metodo: vista.getUint16(p + 10, true), comprimido: vista.getUint32(p + 20, true),
      real: vista.getUint32(p + 24, true), lugar: vista.getUint32(p + 42, true),
    });
    p += 46 + largoNombre + vista.getUint16(p + 30, true) + vista.getUint16(p + 32, true);
  }
  let presupuesto = MAX_TOTAL;      // lo que queda por descomprimir entre todas las piezas
  return {
    nombres: [...entradas.keys()],
    async texto(nombre) {
      const e = entradas.get(nombre);
      if (!e) return null;
      if (e.real > MAX_DESCOMPRIMIDO || presupuesto <= 0) throw new Error(tr('el archivo comprimido es demasiado grande'));
      if (e.lugar + 30 > bytes.length) throw new Error(tr('el archivo está dañado'));
      const inicio = e.lugar + 30 + vista.getUint16(e.lugar + 26, true) + vista.getUint16(e.lugar + 28, true);
      const datos = bytes.subarray(inicio, inicio + e.comprimido);
      const claro = e.metodo === 0 ? datos : e.metodo === 8 ? await inflar(datos, Math.min(MAX_DESCOMPRIMIDO, presupuesto)) : null;
      if (!claro) throw new Error(tr('tiene una compresión que no sé abrir'));
      presupuesto -= claro.length;
      return new TextDecoder().decode(claro);
    },
  };
}

// ---------- XML ----------

function x(texto) {
  return String(texto).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function letraDeCodigo(codigo) {
  return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : '';
}

function sinXml(texto) {
  return texto.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (_, n) => letraDeCodigo(+n)).replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => letraDeCodigo(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

const CABEZA_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELS_RAIZ = destino => `${CABEZA_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${destino}"/></Relationships>`;

// ---------- Word ----------

function tramos(texto, extra = '') {
  return enLinea(texto).map(t => {
    const estilo = (t.t === 'negrita' ? '<w:b/>' : '') + (t.t === 'cursiva' ? '<w:i/>' : '')
      + (t.t === 'codigo' ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : '')
      + (t.t === 'enlace' ? '<w:color w:val="1155CC"/><w:u w:val="single"/>' : '') + extra;
    const valor = t.t === 'enlace' && t.v !== t.url ? `${t.v} (${t.url})` : t.v;
    return valor.split('\n').map((parte, i) =>
      `<w:r>${estilo ? `<w:rPr>${estilo}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${x(parte)}</w:t></w:r>`).join('');
  }).join('');
}

function parrafo(dentro, propiedades = '') {
  return `<w:p>${propiedades ? `<w:pPr>${propiedades}</w:pPr>` : ''}${dentro}</w:p>`;
}

/** Un documento de Word a partir de Markdown. Devuelve los bytes del .docx. */
export function crearDocx(markdown) {
  const cuerpo = [];
  for (const b of bloques(markdown)) {
    if (b.t === 'titulo') {
      const cuerpoLetra = [36, 30, 26, 24, 22, 22][b.nivel - 1];
      cuerpo.push(parrafo(tramos(b.v, `<w:b/><w:sz w:val="${cuerpoLetra}"/>`), '<w:keepNext/><w:spacing w:before="280" w:after="120"/>'));
    } else if (b.t === 'parrafo') cuerpo.push(parrafo(tramos(b.v)));
    else if (b.t === 'cita') cuerpo.push(parrafo(tramos(b.v, '<w:i/>'), '<w:ind w:left="567"/>'));
    else if (b.t === 'raya') cuerpo.push(parrafo('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>'));
    else if (b.t === 'lista') {
      b.puntos.forEach((p, i) => {
        const marca = b.ordenada ? `${i + 1}.` : '•';
        const sangria = p.hondo ? 1080 : 540;
        cuerpo.push(parrafo(`<w:r><w:t xml:space="preserve">${marca}</w:t></w:r><w:r><w:tab/></w:r>${tramos(p.v)}`,
          `<w:tabs><w:tab w:val="left" w:pos="${sangria}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${sangria}" w:hanging="360"/>`));
      });
    } else if (b.t === 'codigo') {
      for (const renglon of b.v.split('\n')) {
        cuerpo.push(parrafo(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${x(renglon)}</w:t></w:r>`,
          '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0"/>'));
      }
      cuerpo.push(parrafo(''));
    } else if (b.t === 'tabla') {
      const borde = '<w:top w:val="single" w:sz="4" w:color="888888"/><w:left w:val="single" w:sz="4" w:color="888888"/><w:bottom w:val="single" w:sz="4" w:color="888888"/><w:right w:val="single" w:sz="4" w:color="888888"/><w:insideH w:val="single" w:sz="4" w:color="888888"/><w:insideV w:val="single" w:sz="4" w:color="888888"/>';
      const fila = (celdas, negrita) => `<w:tr>${celdas.map(c => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${parrafo(tramos(c, negrita ? '<w:b/>' : ''), '<w:spacing w:after="0"/>')}</w:tc>`).join('')}</w:tr>`;
      const ancho = b.cabeza.length;
      const completa = celdas => Array.from({ length: ancho }, (_, i) => celdas[i] ?? '');
      cuerpo.push(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${borde}</w:tblBorders></w:tblPr>${fila(b.cabeza, true)}${b.filas.map(f => fila(completa(f), false)).join('')}</w:tbl>`, parrafo(''));
    }
  }
  const documento = `${CABEZA_XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${cuerpo.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const estilos = `${CABEZA_XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="${idiomaRegional()}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`;
  return crearZip([
    { nombre: '[Content_Types].xml', datos: `${CABEZA_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { nombre: '_rels/.rels', datos: RELS_RAIZ('word/document.xml') },
    { nombre: 'word/document.xml', datos: documento },
    { nombre: 'word/styles.xml', datos: estilos },
    { nombre: 'word/_rels/document.xml.rels', datos: `${CABEZA_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
  ]);
}

/** El texto de un .docx. */
export async function textoDeDocx(bytes) {
  const xml = await abrirZip(bytes).texto('word/document.xml');
  if (xml == null) throw new Error(tr('no encuentro el texto dentro del documento'));
  return sinXml(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>\s*<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\t\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Excel ----------

/** Lee CSV (separado por comas, puntos y coma o tabuladores) y devuelve filas de celdas. */
export function leerCsv(texto) {
  const limpio = String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const primera = limpio.split('\n', 1)[0];
  const cuenta = c => primera.split(c).length - 1;
  const separador = cuenta('\t') > 0 && cuenta('\t') >= cuenta(',') ? '\t' : cuenta(';') > cuenta(',') ? ';' : ',';
  const filas = [];
  let fila = [];
  let celda = '';
  let entreComillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entreComillas) {
      if (c === '"' && limpio[i + 1] === '"') { celda += '"'; i++; }
      else if (c === '"') entreComillas = false;
      else celda += c;
    } else if (c === '"' && !celda) entreComillas = true;
    else if (c === separador) { fila.push(celda.trim()); celda = ''; }
    else if (c === '\n') { fila.push(celda.trim()); celda = ''; if (fila.some(v => v !== '')) filas.push(fila); fila = []; }
    else celda += c;
  }
  fila.push(celda.trim());
  if (fila.some(v => v !== '')) filas.push(fila);
  return filas;
}

function columna(n) {
  let letras = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) letras = String.fromCharCode(65 + ((n - 1) % 26)) + letras;
  return letras;
}

/** Una hoja de Excel a partir de filas de celdas (o de texto CSV). Devuelve los bytes del .xlsx. */
export function crearXlsx(filasOCsv) {
  const filas = typeof filasOCsv === 'string' ? leerCsv(filasOCsv) : filasOCsv;
  const hoja = filas.map((fila, f) => `<row r="${f + 1}">${fila.map((valor, c) => {
    const lugar = columna(c) + (f + 1);
    const numero = /^-?\d+(\.\d+)?$/.test(valor) ? valor : /^-?\d+,\d+$/.test(valor) ? valor.replace(',', '.') : null;
    if (numero !== null && numero.length < 16 && !/^-?0\d/.test(numero)) return `<c r="${lugar}"><v>${numero}</v></c>`;
    return valor === '' ? '' : `<c r="${lugar}" t="inlineStr"><is><t xml:space="preserve">${x(valor)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return crearZip([
    { nombre: '[Content_Types].xml', datos: `${CABEZA_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>` },
    { nombre: '_rels/.rels', datos: RELS_RAIZ('xl/workbook.xml') },
    { nombre: 'xl/workbook.xml', datos: `${CABEZA_XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(tr('Hoja1'))}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: `${CABEZA_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>` },
    { nombre: 'xl/worksheets/sheet1.xml', datos: `${CABEZA_XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${hoja}</sheetData></worksheet>` },
  ]);
}

const MAX_HOJAS = 50;
const MAX_LETRAS_HOJAS = 400000;

/**
 * Los trozos de XML que van de la apertura de una etiqueta a su cierre. Se recorre con indexOf
 * y no con expresiones regulares, para que un archivo manipulado no pueda atascar la página.
 */
function entre(xml, etiqueta, maximo = 500000) {
  const trozos = [];
  const abre = '<' + etiqueta;
  const cierra = '</' + etiqueta + '>';
  let p = 0;
  while (trozos.length < maximo) {
    const a = xml.indexOf(abre, p);
    if (a < 0) break;
    const sigue = xml[a + abre.length];
    if (sigue !== '>' && sigue !== ' ' && sigue !== '/') { p = a + abre.length; continue; }      // otra etiqueta que empieza igual
    const finApertura = xml.indexOf('>', a);
    if (finApertura < 0) break;
    if (xml[finApertura - 1] === '/') { trozos.push(xml.slice(a, finApertura + 1)); p = finApertura + 1; continue; }
    const c = xml.indexOf(cierra, finApertura);
    if (c < 0) break;
    trozos.push(xml.slice(a, c + cierra.length));
    p = c + cierra.length;
  }
  return trozos;
}

function textoDeLasT(xml) {
  return entre(xml, 't').map(t => t.replace(/<[^>]+>/g, '')).join('');
}

/** El contenido de un .xlsx como texto: una hoja tras otra, celdas separadas por tabuladores. */
export async function textoDeXlsx(bytes) {
  const zip = abrirZip(bytes);
  const compartidas = [];
  const xmlCompartidas = await zip.texto('xl/sharedStrings.xml');
  if (xmlCompartidas) {
    for (const si of entre(xmlCompartidas, 'si')) compartidas.push(sinXml(textoDeLasT(si)));
  }
  const hojas = zip.nombres.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  const salida = [];
  let letras = 0;
  for (const [n, nombre] of hojas.slice(0, MAX_HOJAS).entries()) {
    if (letras > MAX_LETRAS_HOJAS) break;      // ya hay más de lo que se le puede dar a una IA
    const xml = await zip.texto(nombre);
    const renglones = [];
    for (const fila of entre(xml, 'row')) {
      const celdas = [];
      for (const c of entre(fila, 'c')) {
        const tipo = /\bt="(\w+)"/.exec(c.slice(0, c.indexOf('>') + 1))?.[1];
        const valor = entre(c, 'v')[0]?.replace(/<[^>]+>/g, '');
        celdas.push(tipo === 's' ? (compartidas[+valor] ?? '') : tipo === 'inlineStr' ? sinXml(textoDeLasT(c)) : sinXml(valor ?? ''));
      }
      renglones.push(celdas.join('\t'));
      letras += renglones.at(-1).length + 1;
      if (letras > MAX_LETRAS_HOJAS) break;
    }
    if (renglones.length) salida.push((hojas.length > 1 ? `Hoja ${n + 1}\n` : '') + renglones.join('\n'));
  }
  return salida.join('\n\n');
}

// ---------- De archivo escrito por la IA a archivo de verdad ----------

/**
 * Convierte lo que escribió la IA en el archivo pedido. Devuelve { blob, tipo, texto }:
 * `texto` es lo que se le dará a otra IA si este archivo se encadena a una consulta.
 */
export function fabricar(archivo) {
  const ext = extension(archivo.nombre);
  const tipo = tipoDe(archivo.nombre);
  if (ext === 'docx') return { blob: new Blob([crearDocx(archivo.contenido)], { type: tipo }), tipo, texto: archivo.contenido };
  if (ext === 'xlsx') return { blob: new Blob([crearXlsx(archivo.contenido)], { type: tipo }), tipo, texto: archivo.contenido };
  return { blob: new Blob([archivo.contenido], { type: tipo }), tipo, texto: archivo.contenido };
}

// ---------- Imágenes ----------

/** Pide una imagen a Pollinations (gratis, sin clave). Devuelve un Blob. */
export async function generarImagen(descripcion, { red = fetch, senal = null, ancho = 1024, alto = 1024 } = {}) {
  const semilla = Math.floor(Math.random() * 1e9);
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(descripcion.slice(0, 900))
    + `?width=${ancho}&height=${alto}&nologo=true&seed=${semilla}`;
  const propio = AbortSignal.timeout(90000);
  const respuesta = await red(url, { signal: senal && AbortSignal.any ? AbortSignal.any([propio, senal]) : propio });
  if (!respuesta.ok) throw new Error(tr('el generador de imágenes contesta con el error {codigo}', { codigo: respuesta.status }));
  const blob = await respuesta.blob();
  if (!/^image\//.test(blob.type) || blob.size < 2000) throw new Error(tr('el generador no ha devuelto una imagen'));
  return blob;
}
