// Los servicios de IA gratuitos que la aplicación sabe usar directamente desde el navegador.
//
// Solo entran servicios que dejan llamarse desde una página web (permiso CORS), comprobado
// el 29 de noviembre de 2026. NVIDIA y GitHub Models no lo dejan y por eso no están.
// Todos hablan el mismo idioma (el formato de «chat completions» de OpenAI).

import { porTraducir } from './idioma.js';

export const APP = 'OrchestrIA';
// A dónde llegan los avisos de contenido inadecuado (el mismo correo de la política de privacidad).
export const CONTACTO = 'jarvis.cordoba.ia@gmail.com';

export const SERVICIOS = {
  pollinations: {
    nombre: 'Pollinations', sigla: 'Po', color: '#7ee787',
    chat: 'https://text.pollinations.ai/openai',
    modelos: 'https://text.pollinations.ai/models',
    sinClave: true,
    requisito: porTraducir('No pide clave ni cuenta. Es la IA de arranque: sencilla, para empezar sin configurar nada.'),
    tope: {},
  },
  pollen: {
    nombre: 'Pollinations (con clave)', sigla: 'Pn', color: '#b8f28b',
    chat: 'https://gen.pollinations.ai/v1/chat/completions',
    modelos: 'https://gen.pollinations.ai/v1/models',
    pagina: 'https://enter.pollinations.ai/keys',
    requisito: porTraducir('Cuenta gratuita. Da generadores de imagen fiables, edición de imágenes y muchos modelos de texto.'),
    tope: {}, soloGratis: true, uso: true,
  },
  groq: {
    nombre: 'Groq', sigla: 'Gq', color: '#ff7a59',
    chat: 'https://api.groq.com/openai/v1/chat/completions',
    modelos: 'https://api.groq.com/openai/v1/models',
    pagina: 'https://console.groq.com/keys',
    requisito: porTraducir('Cuenta gratuita, sin tarjeta. Es la más rápida.'),
    tope: { tokensDia: 200000, peticionesDia: 1000 },
    maxEntrada: 6500,        // el plan gratuito admite unos 8.000 tokens por minuto y modelo
    uso: true, rapido: true,
  },
  gemini: {
    nombre: 'Google Gemini', sigla: 'Ge', color: '#6ea8ff',
    chat: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelos: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
    pagina: 'https://aistudio.google.com/apikey',
    requisito: porTraducir('Cuenta de Google, sin tarjeta. Lee imágenes y documentos largos.'),
    tope: {},
    uso: true,
  },
  openrouter: {
    nombre: 'OpenRouter', sigla: 'Or', color: '#c4a7ff',
    chat: 'https://openrouter.ai/api/v1/chat/completions',
    modelos: 'https://openrouter.ai/api/v1/models',
    pagina: 'https://openrouter.ai/settings/keys',
    requisito: porTraducir('Cuenta gratuita, sin tarjeta. Unas cincuenta consultas al día entre todos sus modelos gratuitos.'),
    solo: /:free$|^openrouter\/free$/,
    tope: { peticionesDia: 50, compartido: true },
    uso: true,
  },
  mistral: {
    nombre: 'Mistral', sigla: 'Mi', color: '#ffb454',
    chat: 'https://api.mistral.ai/v1/chat/completions',
    modelos: 'https://api.mistral.ai/v1/models',
    pagina: 'https://console.mistral.ai/api-keys',
    requisito: porTraducir('Cuenta gratuita. A veces pide activar un plan: elige el gratuito («Experiment»).'),
    tope: {},
  },
  cohere: {
    nombre: 'Cohere', sigla: 'Co', color: '#ff9ecb',
    chat: 'https://api.cohere.ai/compatibility/v1/chat/completions',
    modelos: 'https://api.cohere.com/v1/models?endpoint=chat&page_size=200',
    pagina: 'https://dashboard.cohere.com/api-keys',
    requisito: porTraducir('Cuenta gratuita, clave de prueba: mil consultas al mes.'),
    tope: { peticionesDia: 33, compartido: true },
  },
  cerebras: {
    nombre: 'Cerebras', sigla: 'Ce', color: '#5eead4',
    chat: 'https://api.cerebras.ai/v1/chat/completions',
    modelos: 'https://api.cerebras.ai/v1/models',
    pagina: 'https://cloud.cerebras.ai',
    requisito: porTraducir('Muy rápida, pero puede pedir tarjeta para dar el crédito de prueba. Si la pide, déjala sin poner.'),
    tope: { tokensDia: 1000000 },
    rapido: true,
  },
  // Cuentas de pago de la propia persona. Nunca entran en el modo automático si ella no lo activa.
  openai: {
    nombre: 'OpenAI', sigla: 'AI', color: '#9be9c0',
    chat: 'https://api.openai.com/v1/chat/completions',
    modelos: 'https://api.openai.com/v1/models',
    pagina: 'https://platform.openai.com/api-keys',
    requisito: porTraducir('Cuenta de pago: cada consulta se cobra en tu cuenta de este servicio.'),
    tope: {}, dePago: true, uso: true,
  },
  deepseek: {
    nombre: 'DeepSeek', sigla: 'DS', color: '#8fb4ff',
    chat: 'https://api.deepseek.com/chat/completions',
    modelos: 'https://api.deepseek.com/models',
    pagina: 'https://platform.deepseek.com/api_keys',
    requisito: porTraducir('Cuenta de pago: cada consulta se cobra en tu cuenta de este servicio.'),
    tope: {}, dePago: true,
  },
  xai: {
    nombre: 'xAI (Grok)', sigla: 'xA', color: '#e6e6e6',
    chat: 'https://api.x.ai/v1/chat/completions',
    modelos: 'https://api.x.ai/v1/models',
    pagina: 'https://console.x.ai',
    requisito: porTraducir('Cuenta de pago: cada consulta se cobra en tu cuenta de este servicio.'),
    tope: {}, dePago: true,
  },
};

// Orden en que se enseñan en «Mis IAs».
export const ORDEN = ['pollinations', 'pollen', 'groq', 'gemini', 'openrouter', 'mistral', 'cohere', 'cerebras', 'openai', 'deepseek', 'xai'];

/** ¿Se puede usar este servicio con las claves que hay? */
export function utilizable(servicio, claves) {
  const datos = SERVICIOS[servicio];
  return Boolean(datos && (datos.sinClave || (claves && claves[servicio])));
}
