// Modo demostración (dirección terminada en #demo): IAs de mentira que contestan sin salir a Internet.
// Sirve para enseñar la aplicación y para probar la pantalla sin gastar cupo de nadie.

export const CLAVES = { groq: 'demo', gemini: 'demo', cohere: 'demo', openrouter: 'demo' };

export const MODELOS = [
  { clave: 'groq:openai/gpt-oss-120b', servicio: 'groq', id: 'openai/gpt-oss-120b', nombre: 'gpt-oss-120b', nota: 8, ve: false, razona: true, codigo: true, traduce: false, rapido: true, contexto: 131072 },
  { clave: 'groq:qwen/qwen3.8-27b', servicio: 'groq', id: 'qwen/qwen3.8-27b', nombre: 'qwen3.8-27b', nota: 6, ve: true, razona: true, codigo: true, traduce: false, rapido: true, contexto: 131072 },
  { clave: 'gemini:gemini-flash-latest', servicio: 'gemini', id: 'gemini-flash-latest', nombre: 'gemini-flash', nota: 8, ve: true, razona: false, codigo: true, traduce: true, rapido: false, contexto: 0 },
  { clave: 'gemini:gemini-flash-lite-latest', servicio: 'gemini', id: 'gemini-flash-lite-latest', nombre: 'gemini-flash-lite', nota: 6, ve: true, razona: false, codigo: false, traduce: true, rapido: true, contexto: 0 },
  { clave: 'cohere:command-a-plus-05-2026', servicio: 'cohere', id: 'command-a-plus-05-2026', nombre: 'command-a-plus-05-2026', nota: 8, ve: false, razona: false, codigo: false, traduce: true, rapido: false, contexto: 0 },
  { clave: 'openrouter:nvidia/nemotron-3-ultra-550b-a55b:free', servicio: 'openrouter', id: 'nvidia/nemotron-3-ultra-550b-a55b:free', nombre: 'nemotron-3-ultra-550b-a55b', nota: 8, ve: false, razona: true, codigo: false, traduce: false, rapido: false, contexto: 1000000 },
  { clave: 'pollinations:openai-fast', servicio: 'pollinations', id: 'openai-fast', nombre: 'openai-fast', nota: 4, ve: false, razona: false, codigo: false, traduce: false, rapido: true, contexto: 0 },
];

const espera = (ms, senal) => new Promise((bien, mal) => {
  if (senal?.aborted) { mal(new DOMException('abortada', 'AbortError')); return; }
  const reloj = setTimeout(bien, ms);
  senal?.addEventListener('abort', () => { clearTimeout(reloj); mal(new DOMException('abortada', 'AbortError')); }, { once: true });
});

function aTrozos(texto, senal, ritmo) {
  const codifica = new TextEncoder();
  const palabras = texto.match(/\S+\s*/g) || [texto];
  return new Response(new ReadableStream({
    async start(control) {
      try {
        for (const palabra of palabras) {
          await espera(ritmo, senal);
          control.enqueue(codifica.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: palabra } }] })}\n\n`));
        }
        control.enqueue(codifica.encode(`data: ${JSON.stringify({ choices: [], usage: { total_tokens: 300 + palabras.length * 2 } })}\n\ndata: [DONE]\n\n`));
        control.close();
      } catch (error) {
        control.error(error);
      }
    },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const DOCUMENTO = 'Aquí tienes el documento. Lo he dejado en la estantería para que lo descargues o lo uses en otra consulta.\n\n```markdown plan-de-entrenamiento.docx\n# Plan para empezar a correr\n\nCuatro semanas, tres días por semana. **Descansa** al menos un día entre sesiones.\n\n| Semana | Sesión | Total |\n|---|---|---|\n| 1 | 1 min corriendo + 2 min andando, 8 veces | 24 min |\n| 2 | 2 min corriendo + 2 min andando, 7 veces | 28 min |\n| 3 | 4 min corriendo + 2 min andando, 5 veces | 30 min |\n| 4 | 8 min corriendo + 2 min andando, 3 veces | 30 min |\n\n## Consejos\n\n- Calienta cinco minutos andando rápido.\n- Corre a un ritmo al que puedas hablar.\n- Si algo duele, para.\n```\n\nTambién te dejo la tabla como hoja de cálculo:\n\n```csv plan.xlsx\nSemana;Corriendo;Andando;Repeticiones\n1;1;2;8\n2;2;2;7\n3;4;2;5\n4;8;2;3\n```';

const VEREDICTO = 'Depende sobre todo de **tu tipo de interés** y de tu colchón de seguridad. Como regla práctica:\n\n1. Mantén primero un fondo de emergencia de tres a seis meses de gastos.\n2. Si tu hipoteca está por encima del 3 % o 4 %, amortizar es una rentabilidad segura difícil de igualar.\n3. Si está por debajo del 2 % y tu horizonte es de más de diez años, invertir de forma diversificada suele rendir más, con riesgo.\n\n## Contraste\n\n- **Coinciden** en que primero va el fondo de emergencia y en que el interés de la hipoteca es el dato clave.\n- **Discrepan** en el umbral: una habla del 3 % y otra del 4 %.\n- Me fío más de la respuesta que separa hipoteca fija y variable, porque es la que explica el riesgo. No es asesoramiento financiero personal.';

function respuestaPara(cuerpo, servicio) {
  const sistema = cuerpo.messages[0]?.content || '';
  const ultimo = cuerpo.messages.at(-1).content;
  const pregunta = typeof ultimo === 'string' ? ultimo : ultimo[0].text;
  if (/juez de un contraste/.test(sistema)) return VEREDICTO;
  if (/generador de imágenes/.test(sistema)) return 'A lighthouse on a rocky cliff at sunset, loose watercolor painting, warm orange sky, soft washes, white paper texture.';
  if (/word|documento|docx|excel|hoja de c/i.test(pregunta)) return DOCUMENTO;
  if (/Datos recogidos de Internet/.test(pregunta)) return 'Según las fuentes consultadas ahora mismo, lo más destacado de hoy es el lanzamiento de varios modelos abiertos [1] y un acuerdo europeo sobre centros de datos [2]. Son datos de demostración.';
  if (/hipoteca|invertir/i.test(pregunta)) {
    return `Visto desde ${servicio}: lo primero es comparar el interés de tu hipoteca con lo que esperas ganar invirtiendo.\n\n- Con hipoteca **variable** o por encima del ${servicio === 'groq' ? '3' : '4'} %, amortizar suele compensar.\n- Con hipoteca fija y barata, invertir a largo plazo suele dar más, pero puede bajar.\n\nGuarda siempre un fondo de emergencia antes de hacer cualquiera de las dos cosas.`;
  }
  if (/python|programa|c[oó]digo/i.test(pregunta)) return 'Esto lee el archivo y suma la segunda columna:\n\n```python sumar.py\nimport csv\n\nwith open("datos.csv", newline="", encoding="utf-8") as archivo:\n    total = sum(float(fila[1]) for fila in csv.reader(archivo))\n\nprint(total)\n```\n\nCámbiale el nombre del archivo si hace falta.';
  return 'Esta es una respuesta de demostración. En la aplicación real contestaría la IA elegida, con sus propias palabras.';
}

async function imagenDeMuestra() {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 512;
  const p = lienzo.getContext('2d');
  const cielo = p.createLinearGradient(0, 0, 0, 512);
  cielo.addColorStop(0, '#2b2f77'); cielo.addColorStop(0.55, '#ff8a5c'); cielo.addColorStop(1, '#ffd27d');
  p.fillStyle = cielo; p.fillRect(0, 0, 512, 512);
  p.fillStyle = '#ffe9a8'; p.beginPath(); p.arc(256, 330, 46, 0, Math.PI * 2); p.fill();
  p.fillStyle = '#1b2a4a'; p.fillRect(0, 380, 512, 132);
  p.fillStyle = '#f4f1e8'; p.beginPath(); p.moveTo(352, 380); p.lineTo(366, 190); p.lineTo(394, 190); p.lineTo(408, 380); p.fill();
  p.fillStyle = '#c0392b'; p.fillRect(360, 170, 40, 22);
  p.fillStyle = '#22180f'; p.beginPath(); p.moveTo(280, 400); p.quadraticCurveTo(380, 340, 512, 392); p.lineTo(512, 420); p.lineTo(280, 420); p.fill();
  return new Promise(bien => lienzo.toBlob(bien, 'image/jpeg', 0.9));
}

const BUSQUEDA = 'Markdown Content:\n1.[Nuevos modelos abiertos de IA (demostración)](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fmodelos&rut=a)\nVarios laboratorios publican hoy modelos abiertos.\nexample.org\n\n2.[Acuerdo europeo sobre centros de datos (demostración)](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Facuerdo&rut=b)\nLos países firman un acuerdo sobre consumo de energía.\nexample.org\n';

let primeraDeCohere = true;

export async function redDemo(url, opciones = {}) {
  const senal = opciones.signal;
  const direccion = String(url);
  if (direccion.includes('r.jina.ai')) {
    await espera(900, senal);
    return new Response(direccion.includes('duckduckgo') ? BUSQUEDA : 'Markdown Content:\n' + 'Texto de demostración de la página abierta. '.repeat(12));
  }
  if (direccion.includes('image.pollinations.ai')) {
    await espera(2200, senal);
    return new Response(await imagenDeMuestra(), { headers: { 'Content-Type': 'image/jpeg' } });
  }
  const servicio = direccion.includes('groq') ? 'groq' : direccion.includes('googleapis') ? 'gemini' : direccion.includes('cohere') ? 'cohere' : direccion.includes('openrouter') ? 'openrouter' : 'pollinations';
  if (servicio === 'cohere' && primeraDeCohere) {
    primeraDeCohere = false;
    await espera(1400, senal);
    return new Response(JSON.stringify({ error: { message: 'Rate limit reached. Please try again in 12m0s.' } }), { status: 429 });
  }
  const arranque = { groq: 500, gemini: 1300, cohere: 900, openrouter: 1700, pollinations: 1100 }[servicio];
  await espera(arranque, senal);
  return aTrozos(respuestaPara(JSON.parse(opciones.body), servicio), senal, servicio === 'groq' ? 22 : 45);
}
