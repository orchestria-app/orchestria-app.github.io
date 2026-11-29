// Lo que la aplicación guarda, siempre en este navegador y en ningún otro sitio:
// los ajustes y las claves (localStorage) y la estantería y las conversaciones (IndexedDB).

const PREFIJO = 'orchestria.';
const enMemoria = new Map();      // reserva si el navegador no deja guardar (modo privado estricto)
let avisado = false;

/** Se llama una vez si el navegador no deja guardar, para poder decírselo a la persona. */
export let alNoGuardar = () => {};
export function ponerAvisoDeGuardado(funcion) { alNoGuardar = funcion; }

export const ajustes = {
  leer(nombre, porDefecto) {
    try {
      const crudo = localStorage.getItem(PREFIJO + nombre);
      if (crudo != null) return JSON.parse(crudo);
    } catch {
      // Sin permiso para leer o dato estropeado: vale lo de memoria o el valor por defecto.
    }
    return enMemoria.has(nombre) ? enMemoria.get(nombre) : porDefecto;
  },
  guardar(nombre, valor) {
    enMemoria.set(nombre, valor);
    try {
      localStorage.setItem(PREFIJO + nombre, JSON.stringify(valor));
    } catch {
      if (!avisado) { avisado = true; alNoGuardar(); }
    }
  },
  borrarTodo() {
    enMemoria.clear();
    try {
      for (const clave of Object.keys(localStorage)) if (clave.startsWith(PREFIJO)) localStorage.removeItem(clave);
    } catch {
      // Si no se puede leer, tampoco había nada guardado.
    }
  },
};

let base = null;
function abrir() {
  base ||= new Promise((bien, mal) => {
    const peticion = indexedDB.open('orchestria', 1);
    peticion.onupgradeneeded = () => {
      const db = peticion.result;
      if (!db.objectStoreNames.contains('archivos')) db.createObjectStore('archivos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('conversaciones')) db.createObjectStore('conversaciones', { keyPath: 'id' });
    };
    peticion.onsuccess = () => bien(peticion.result);
    peticion.onerror = () => { base = null; mal(new Error('el navegador no deja guardar datos')); };
  });
  return base;
}

async function operar(almacen, modo, accion) {
  const db = await abrir();
  return new Promise((bien, mal) => {
    const tx = db.transaction(almacen, modo);
    const peticion = accion(tx.objectStore(almacen));
    tx.oncomplete = () => bien(peticion?.result);
    tx.onerror = () => mal(tx.error || new Error('no se ha podido guardar'));
    tx.onabort = () => mal(tx.error || new Error('no queda sitio para guardar'));
  });
}

export function identificador() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function coleccion(almacen) {
  return {
    guardar: registro => operar(almacen, 'readwrite', a => a.put(registro)),
    leer: id => operar(almacen, 'readonly', a => a.get(id)),
    borrar: id => operar(almacen, 'readwrite', a => a.delete(id)),
    vaciar: () => operar(almacen, 'readwrite', a => a.clear()),
    async todos() {
      const lista = await operar(almacen, 'readonly', a => a.getAll());
      return (lista || []).sort((x, y) => (y.fecha || 0) - (x.fecha || 0));
    },
  };
}

// Estantería: { id, nombre, tipo, blob, texto, origen, fecha, tamano }
export const estanteria = coleccion('archivos');
// Conversaciones: { id, titulo, fecha, turnos: [...] }
export const conversaciones = coleccion('conversaciones');
