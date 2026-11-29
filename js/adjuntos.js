// Leer lo que la persona adjunta: fotos, PDF, Word, Excel y archivos de texto.
// Todo se lee en el propio navegador; a la IA solo viaja el texto o la imagen reducida.

import { extension, textoDeDocx, textoDeXlsx } from './archivos.js';
import { tr } from './idioma.js';

export const MAX_ARCHIVO = 25 * 1024 * 1024;
const MAX_LETRAS = 120000;
const LADO_IMAGEN = 1568;
const PAGINAS_PDF = 60;

const DE_TEXTO = /^(txt|md|markdown|csv|tsv|json|xml|html?|css|js|mjs|ts|tsx|jsx|py|java|kt|c|h|cpp|cs|go|rs|rb|php|sh|ps1|bat|sql|ya?ml|ini|toml|log|srt|tex|svg)$/;

function aDataUrl(blob) {
  return new Promise((bien, mal) => {
    const lector = new FileReader();
    lector.onload = () => bien(lector.result);
    lector.onerror = () => mal(new Error(tr('no he podido leer la imagen')));
    lector.readAsDataURL(blob);
  });
}

/** Reduce una imagen a un tamaño que las IA aceptan y la devuelve como dirección de datos JPEG. */
export async function reducirImagen(blob) {
  let mapa;
  try { mapa = await createImageBitmap(blob); } catch { throw new Error(tr('no reconozco este formato de imagen')); }
  const escala = Math.min(1, LADO_IMAGEN / Math.max(mapa.width, mapa.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(mapa.width * escala));
  lienzo.height = Math.max(1, Math.round(mapa.height * escala));
  const pincel = lienzo.getContext('2d');
  pincel.fillStyle = '#ffffff';
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  mapa.close?.();
  return lienzo.toDataURL('image/jpeg', 0.86);
}

let pdfjs = null;
async function cargarPdf() {
  if (!pdfjs) {
    pdfjs = await import('../terceros/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../terceros/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

async function leerPdf(bytes) {
  const lib = await cargarPdf();
  const documento = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
  const paginas = Math.min(documento.numPages, PAGINAS_PDF);
  const partes = [];
  for (let n = 1; n <= paginas; n++) {
    const pagina = await documento.getPage(n);
    const contenido = await pagina.getTextContent();
    let texto = '';
    for (const pieza of contenido.items) texto += pieza.str + (pieza.hasEOL ? '\n' : ' ');
    partes.push(texto.replace(/[ \t]+/g, ' ').trim());
  }
  const texto = partes.filter(Boolean).join('\n\n');
  const imagenes = [];
  if (texto.length < 80 * paginas) {
    // Sin texto: es un PDF escaneado. Se dibujan las primeras páginas para una IA que vea imágenes.
    for (let n = 1; n <= Math.min(paginas, 3); n++) {
      const pagina = await documento.getPage(n);
      const vista = pagina.getViewport({ scale: 1 });
      const ajustada = pagina.getViewport({ scale: Math.min(2, LADO_IMAGEN / Math.max(vista.width, vista.height)) });
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(ajustada.width);
      lienzo.height = Math.round(ajustada.height);
      await pagina.render({ canvasContext: lienzo.getContext('2d'), viewport: ajustada }).promise;
      imagenes.push(lienzo.toDataURL('image/jpeg', 0.86));
    }
  }
  const total = documento.numPages;
  await documento.destroy();
  return { texto, imagenes, total, leidas: paginas };
}

function recortar(texto, avisos) {
  if (texto.length <= MAX_LETRAS) return texto;
  avisos.push(tr('es muy largo: solo se usa el principio'));
  return texto.slice(0, MAX_LETRAS);
}

/**
 * Lee un archivo (File o Blob con nombre) y devuelve el adjunto listo para una consulta:
 * { nombre, clase: 'imagen' | 'texto', texto, imagenes: [direcciones de datos], aviso, tamano }
 * Lanza un Error con una frase clara, en el idioma actual, si no se puede leer.
 */
export async function leerAdjunto(archivo, nombre = archivo.name || 'archivo') {
  if (archivo.size > MAX_ARCHIVO) throw new Error(tr('pesa más de 25 megas'));
  const ext = extension(nombre);
  const avisos = [];
  const base = { nombre, tamano: archivo.size, texto: '', imagenes: [], aviso: '' };

  if (/^image\//.test(archivo.type) && ext !== 'svg') {
    return { ...base, clase: 'imagen', imagenes: [await reducirImagen(archivo)] };
  }
  if (ext === 'pdf' || archivo.type === 'application/pdf') {
    const leido = await leerPdf(new Uint8Array(await archivo.arrayBuffer()));
    if (leido.total > leido.leidas) avisos.push(tr('tiene {total} páginas: se leen las {leidas} primeras', { total: leido.total, leidas: leido.leidas }));
    if (leido.imagenes.length) {
      avisos.push(tr('es un PDF escaneado: se envían como imagen las primeras páginas'));
      return { ...base, clase: 'imagen', imagenes: leido.imagenes, texto: leido.texto, aviso: avisos.join('; ') };
    }
    return { ...base, clase: 'texto', texto: recortar(leido.texto, avisos), aviso: avisos.join('; ') };
  }
  if (ext === 'docx') {
    const texto = await textoDeDocx(new Uint8Array(await archivo.arrayBuffer()));
    return { ...base, clase: 'texto', texto: recortar(texto, avisos), aviso: avisos.join('; ') };
  }
  if (ext === 'xlsx') {
    const texto = await textoDeXlsx(new Uint8Array(await archivo.arrayBuffer()));
    return { ...base, clase: 'texto', texto: recortar(texto, avisos), aviso: avisos.join('; ') };
  }
  if (DE_TEXTO.test(ext) || /^text\//.test(archivo.type) || archivo.type === 'application/json') {
    if (archivo.size > 4 * 1024 * 1024) throw new Error(tr('es un archivo de texto de más de 4 megas'));
    let texto;
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(await archivo.arrayBuffer());
    } catch {
      texto = new TextDecoder('windows-1252').decode(await archivo.arrayBuffer());
    }
    return { ...base, clase: 'texto', texto: recortar(texto, avisos), aviso: avisos.join('; ') };
  }
  throw new Error(tr('no sé leer este tipo de archivo (valen fotos, PDF, Word .docx, Excel .xlsx y archivos de texto)'));
}

/** Un archivo de la estantería como adjunto: si guardó su texto de origen, se usa tal cual. */
export async function adjuntoDeEstanteria(registro) {
  if (registro.texto && !/^image\//.test(registro.tipo)) {
    return { nombre: registro.nombre, clase: 'texto', texto: registro.texto.slice(0, MAX_LETRAS), imagenes: [], aviso: '', tamano: registro.tamano };
  }
  const blob = registro.blob instanceof Blob ? registro.blob : new Blob([registro.blob], { type: registro.tipo });
  return leerAdjunto(blob.type ? blob : new Blob([blob], { type: registro.tipo }), registro.nombre);
}

export { aDataUrl };
