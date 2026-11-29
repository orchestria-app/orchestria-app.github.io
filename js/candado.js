// El candado: cifra las claves guardadas con una contraseña que solo sabe la persona.
//
// De la contraseña se saca una llave con PBKDF2 (SHA-256, 600.000 vueltas y una sal al azar) y con
// ella se cifra en AES-GCM. La contraseña no se guarda en ningún sitio: si se olvida, no hay forma
// de recuperar lo cifrado. La llave vive solo en la memoria de la página mientras está abierta.

export const VUELTAS = 600000;
export const MINIMO = 8;      // letras mínimas de la contraseña

const enBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const deBase64 = texto => Uint8Array.from(atob(texto), letra => letra.charCodeAt(0));

async function derivar(contrasena, sal, vueltas) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(contrasena), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: vueltas },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** ¿Es un sobre cifrado bien formado? Se comprueba antes de fiarse de lo guardado. */
export function esSobre(sobre) {
  return Boolean(sobre) && typeof sobre === 'object' && sobre.v === 1
    && Number.isInteger(sobre.vueltas) && sobre.vueltas >= 100000 && sobre.vueltas <= 5000000
    && [sobre.sal, sobre.iv, sobre.datos].every(parte => typeof parte === 'string' && /^[A-Za-z0-9+/]+=*$/.test(parte))
    && sobre.datos.length < 200000;
}

/** Llave nueva para una contraseña recién puesta. */
export async function crearLlave(contrasena, vueltas = VUELTAS) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { llave: await derivar(contrasena, sal, vueltas), sal: enBase64(sal), vueltas };
}

/** Mete `datos` (cualquier cosa que quepa en JSON) en un sobre cifrado. */
export async function cerrar(datos, { llave, sal, vueltas }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));      // uno nuevo cada vez: nunca se repite con la misma llave
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, llave, new TextEncoder().encode(JSON.stringify(datos)));
  return { v: 1, vueltas, sal, iv: enBase64(iv), datos: enBase64(cifrado) };
}

/**
 * Abre un sobre con la contraseña. Devuelve { datos, candado }, donde `candado` sirve para volver
 * a cerrar sin pedir la contraseña otra vez. Lanza un Error si la contraseña no es la buena o el
 * sobre está estropeado (no se pueden distinguir, y es mejor así).
 */
export async function abrir(sobre, contrasena) {
  if (!esSobre(sobre)) throw new Error('sobre estropeado');
  const llave = await derivar(contrasena, deBase64(sobre.sal), sobre.vueltas);
  let claro;
  try {
    claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(sobre.iv) }, llave, deBase64(sobre.datos));
  } catch {
    throw new Error('contraseña equivocada');
  }
  return { datos: JSON.parse(new TextDecoder().decode(claro)), candado: { llave, sal: sobre.sal, vueltas: sobre.vueltas } };
}
