// El idioma de la interfaz: cuál está puesto y cómo se dice cada frase en él.
//
// La clave de cada texto es la propia frase en español. Si a un idioma le falta una frase,
// se enseña en español antes que dejar un hueco. No toca la página ni el navegador: se prueba con Node,
// donde el idioma es siempre el español.

import { TEXTOS } from './textos.js';

export const IDIOMAS = { es: 'Español', en: 'English', fr: 'Français', de: 'Deutsch', pt: 'Português' };

const DE_BASE = 'es';          // el idioma en que está escrito el código, y el de reserva
const SI_NO_HAY = 'en';        // el que se pone si el navegador no pide ninguno de los cinco

// Cómo se llama cada idioma en español, para decírselo a las IAs en sus instrucciones.
const EN_ESPANOL = { es: 'español', en: 'inglés', fr: 'francés', de: 'alemán', pt: 'portugués' };

// La variante regional que se usa para la voz y para los documentos cuando el navegador no dice otra.
const REGIONAL = { es: 'es-ES', en: 'en-US', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR' };

let actual = DE_BASE;

const vale = codigo => typeof codigo === 'string' && Object.hasOwn(IDIOMAS, codigo);

/** El código del idioma actual: 'es', 'en', 'fr', 'de' o 'pt'. */
export function idioma() { return actual; }

/** Pone el idioma. Si el código no es uno de los cinco, se queda el español. Devuelve el que queda puesto. */
export function ponerIdioma(codigo) {
  actual = vale(codigo) ? codigo : DE_BASE;
  return actual;
}

/**
 * El idioma con el que arrancar: el guardado en los ajustes; si no hay, el primero de los que pide
 * el navegador (navigator.languages) que sea uno de los cinco; y si tampoco, el inglés.
 */
export function elegirIdioma(guardado, delNavegador = []) {
  if (vale(guardado)) return guardado;
  for (const pedido of delNavegador || []) {
    const codigo = String(pedido || '').toLowerCase().split(/[-_]/)[0];
    if (vale(codigo)) return codigo;
  }
  return SI_NO_HAY;
}

/** El nombre del idioma actual dicho en español («inglés»), para las instrucciones a las IAs. */
export function idiomaEnEspanol() { return EN_ESPANOL[actual]; }

/**
 * El idioma actual con región («en-US»), para la voz y los documentos. Si entre los que pide el
 * navegador hay una variante de este idioma («en-GB»), se prefiere esa.
 */
export function idiomaRegional(delNavegador = []) {
  const suya = (delNavegador || []).find(pedido => String(pedido).toLowerCase().startsWith(actual + '-'));
  return suya || REGIONAL[actual];
}

function rellenar(frase, datos) {
  if (!datos) return frase;
  return frase.replace(/\{(\w+)\}/g, (hueco, nombre) => (Object.hasOwn(datos, nombre) ? String(datos[nombre]) : hueco));
}

/**
 * La frase en el idioma actual. `texto` es la frase en español; `datos` rellena sus huecos:
 * tr('Tienes {n} IAs listas de {s} servicios.', { n, s }).
 */
export function tr(texto, datos = null) {
  const diccionario = actual === DE_BASE ? null : TEXTOS[actual];
  const traducida = diccionario && Object.hasOwn(diccionario, texto) ? diccionario[texto] : '';
  return rellenar(traducida || String(texto ?? ''), datos);
}

/** Como tr, con una frase para uno y otra para varios; el hueco {n} lleva la cantidad. */
export function plural(una, varias, n, datos = null) {
  return tr(n === 1 ? una : varias, { ...datos, n });
}

/**
 * Marca una frase que se guarda en español y se traduce más tarde, al pintarla, con tr(variable).
 * No hace nada: sirve para que la prueba de textos sepa que esa frase necesita traducción.
 */
export function porTraducir(texto) { return texto; }
