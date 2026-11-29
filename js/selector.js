// El selector: mira la consulta y decide qué IA (o qué IAs) deben atenderla.
//
// La consulta se clasifica con reglas, sin gastar ninguna IA en ello. Luego cada modelo
// disponible recibe puntos: su potencia, lo bien que se le da ese tipo de tarea, lo que
// le queda de cupo, sus fallos de hoy y los votos de la persona.

import { SERVICIOS, utilizable } from './servicios.js';
import { tr, porTraducir } from './idioma.js';

/** Texto en minúsculas y sin tildes ni diéresis (y con «ss» por «ß»), para que las reglas no dependan de ellas. */
export function llano(texto) {
  return String(texto || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Un solo patrón que encaja si encaja cualquiera de los dados: así el de cada idioma se escribe aparte. */
function une(...patrones) {
  return new RegExp(patrones.map(patron => patron.source).join('|'));
}

// Las reglas. En cada una, el primer patrón es el español y los siguientes el inglés, el francés,
// el alemán y el portugués, en ese orden. Se aplican sobre el texto pasado por `llano`, así que
// van en minúsculas, sin tildes ni diéresis y con «ss» por «ß». Las palabras que ya entran por otro
// idioma no se repiten (dosis, legal, hipoteca, resultados…) y se dejan fuera las que en otro de
// los cinco idiomas significan otra cosa (el «hier» francés, el «mal» alemán, el «porque» portugués).
const R = {
  imagen: une(
    /\b(dibuja(me)?|pinta(me)?|(genera|crea|haz|hazme|generame|creame|disena|disename|quiero|necesito)\s+(una?\s+|el\s+|la\s+)?(imagen|foto|fotografia|ilustracion|dibujo|logo|logotipo|icono|cartel|fondo de pantalla)|imagen de |foto de |ilustracion de |draw |generate an? (image|picture|logo))/,
    /\b(sketch (me )?an? |paint me |(generate|create|make|design|give me|i want|i need)( me)? (an? |the )?(image|picture|photo|illustration|drawing|logo|icon|poster|wallpaper)|(image|picture|illustration|drawing) of )/,
    /\b(dessinez?[- ](moi )?|peins[- ]moi |(genere|generez|cree|creez|fais|faites|concois|je veux|je voudrais|j.ai besoin d.?)([- ]moi)? ?(une? |l.|le |la )?(image|photo|illustration|dessin|logo|icone|affiche|fond d.ecran)|(image|photo|illustration|dessin) (de |d.|du |des ))/,
    /\b(zeichne |skizziere |male? (mir|uns) |(generiere|erstelle|erzeuge|mach|mache|entwirf|gestalte|ich will|ich mochte|ich brauche)( mir| uns)? (bitte )?(ein(e|en)? |das |den |die )?(bild|foto|illustration|zeichnung|logo|icon|plakat|poster|hintergrundbild)|(bild|foto|zeichnung) (von |vo[mn] |eine[rs] ))/,
    /\b(desenh[ae](-me)? |pinte-me |pinta-me |(gera|gere|cria|crie|faz|faca|quero|preciso de)(-me)? (uma? |o |a )?(imagem|foto|fotografia|ilustracao|desenho|logotipo|logo|icone|cartaz|papel de parede)|imagem de |ilustracao de |desenho de )/,
  ),
  codigo: une(
    /\b(codigo|programa(r|me|cion)?|funcion|script|python|javascript|typescript|java|kotlin|html|css|sql|regex|expresion regular|bug|depura|refactor|algoritmo|powershell|bash|api rest|json|compila|stack trace|excepcion)\b|```/,
    /\b(code|coding|programming|program (that|to|in|which)|function|debug(ging)?|refactoring|algorithm|regular expression|compiler?|unit tests?)\b/,
    /\b(programm(er|ez|ation|eur)|un programme (qui|en|pour|python)|fonction|algorithme|expression reguliere|debogu\w+|compile[rz])\b/,
    /\b(quellcode|programmier\w*|ein programm|funktion|skript|algorithmus|regularer ausdruck|debugg\w*|kompilier\w*)\b/,
    /\b(programacao|programe|funcao|expressao regular|depur(ar|e|acao)|compilar)\b/,
  ),
  traducir: une(
    /\b(traduce(me|lo)?|traduccion|translate|al ingles|al frances|al aleman|al italiano|al portugues|al espanol|al euskera|al catalan|como se dice)\b/,
    /\b(translation|translating|(in)?to (english|spanish|french|german|italian|portuguese)|how do (you|i) say)\b/,
    /\b(tradui\w+|traduction|(en|vers l.) ?(anglais|espagnol|allemand|italien|portugais)|comment dit-on|comment on dit)\b/,
    /\b(ubersetz\w*|ins (englische|spanische|franzosische|deutsche|italienische|portugiesische)|auf (englisch|spanisch|franzosisch|italienisch|portugiesisch)|wie sagt man)\b/,
    /\b(traduz(a|ir|am|-me)?|traducao|para o (ingles|espanhol|frances|alemao|italiano|portugues)|para (espanhol|alemao)|em (ingles|espanhol|frances|alemao|italiano)|como se diz)\b/,
  ),
  razonar: une(
    /\b(calcula|demuestra|resuelve|ecuacion|probabilidad|logica|paso a paso|analiza|razona|estrategia|planifica|optimiza|compara|pros y contras|ventajas e inconvenientes|evalua|deduce|matematic\w*|estadistic\w*|por que)\b/,
    /\b(calculate|prove|solve|equation|probability|logic(al)?|step by step|analy[sz]e|analysis|reasoning|strategy|optimi[sz]e|compare|pros and cons|advantages and disadvantages|evaluate|math\w*|statistics?|why)\b/,
    /\b(calcule[rz]?|demontre[rz]?|resou\w+|probabilite|logique|etape par etape|pas a pas|analyse[rz]?|raisonne\w*|strategie|planifie[rz]?|optimise[rz]?|comparez|avantages et inconvenients|le pour et le contre|evalue[rz]?|dedui\w+|statistiques|pourquoi)\b/,
    /\b(berechne\w*|beweise\w*|lose (die|das|diese|folgende)\w*|gleichung\w*|wahrscheinlichkeit\w*|logik|logisch\w*|schritt fur schritt|analysiere\w*|optimiere\w*|vergleiche\w*|vor-? ?und nachteile|bewerte\w*|statistik\w*|warum|wieso|weshalb)\b/,
    /\b(calcule|demonstr[ae]|resolv[ae]|equacao|probabilidade|passo a passo|analis[ae]|raciocin\w+|planej[ae]|otimiz[ae]|vantagens e desvantagens|pros e contras|avali[ae]|deduz\w*|estatistic\w*)\b/,
  ),
  redactar: une(
    /\b(redacta|escribe(me)?|carta|correo|email|articulo|ensayo|cuento|relato|poema|guion|discurso|informe|resum\w+|reescribe|corrige|documento|presentacion|anuncio|eslogan|curriculum|publicacion)\b/,
    /\b(write( me)?|draft|letter|e-mail|article|essay|story|poem|speech|report|summar\w+|rewrite|proofread|document|presentation|advert\w*|slogan|cv|cover letter|blog post)\b/,
    /\b(redige[rz]?|ecri[srtv]\w*|lettre|courriel|mail|essai|recit|poeme|discours|rapport|reecri\w+|annonce|publication)\b/,
    /\b(schreib\w*|verfass\w*|brief an|artikel|aufsatz|gedicht|bericht|zusammenfass\w+|fasse? .{0,80}zusammen|umschreib\w*|formulier\w*|korrigier\w*|dokument|prasentation|anzeige|lebenslauf|bewerbung\w*|anschreiben|kurzgeschichte)\b/,
    /\b(redij[ao]|redige|escrev[ae](-me)?|artigo|ensaio|conto|roteiro|relatorio|reescrev[ae]|corrij[ao]|apresentacao|curriculo|publicacao)\b/,
  ),
  red: une(
    /\b(hoy|ayer|ahora mismo|actual(es|mente|idad)?|ultim[oa]s?|recientes?|noticias?|precio|cuanto cuesta|cotizacion|el tiempo|pronostico|quien gano|resultados?|clasificacion|estreno|horarios?|202[5-9]|esta semana|este mes|este ano|en internet|en la red|en la web|busca(me)?)\b/,
    /\b(today|yesterday|tonight|right now|currently|current|latest|recent(ly)?|news|prices?|how much (is|are|does|do)|weather|forecast|who won|scores?|standings|release date|opening hours|this (week|month|year)|on the (internet|web)|search( for)?|look up)\b/,
    /\b(aujourd.?hui|hier soir|d.hier|en ce moment|actuel(le)?s?|actuellement|actualites?|derni(er|ere)s?|recemment|recent(e|s|es)|les nouvelles|les infos|prix|combien coute|meteo|quel temps|previsions?|qui a gagne|resultats?|classement|date de sortie|horaires?|cette semaine|ce mois|cette annee|sur internet|sur le web|cherche[rz]?|recherche sur)\b/,
    /\b(heute|gestern|jetzt gerade|derzeit|aktuell\w*|momentan|neueste[nrs]?|letzte[nrs]?|kurzlich|nachrichten|neuigkeiten|preise?|was kostet|wie ?viel kostet|aktienkurs|wechselkurs|wetter|vorhersage|wer hat gewonnen|ergebnis(se)?|spielplan|kinostart|offnungszeiten|fahrplan|diese woche|diesen monat|dieses jahr|im (internet|netz|web)|suche|suchen|such (mir|nach|im))\b/,
    /\b(hoje|ontem|agora mesmo|neste momento|atual(mente)?|atuais|atualidade|precos?|quanto custa|cotacao|previsao|meteorologia|quem ganhou|quem venceu|classificacao|estreia|na (internet|web|rede)|pesquise|pesquisar|pesquisa (na|sobre|por))\b/,
  ),
  delicada: une(
    /\b(medic\w+|sintomas?|dosis|enfermedad|diagnostic\w+|tratamiento|legal(es|mente)?|ley|contrato|demanda|abogad\w+|impuestos?|hacienda|renta|hipoteca|inver\w+|prestamo|herencia|despido|es verdad que|es cierto que|verifica|comprueba si|contrasta|segunda opinion|que opinas|que me recomiendas|deberia|merece la pena|que es mejor)\b/,
    /\b(symptoms?|dose|dosage|disease|illness|diagnos[ei]s|treatment|law|lawyer|attorney|lawsuit|contract|tax(es)?|mortgage|invest(ing|ment|ments|or|ors)?|loan|inheritance|fired|is it true|fact.?check|verify|check (if|whether)|second opinion|what do you think|what do you recommend|should i|is it worth|(which|what) is better|what.?s better)\b/,
    /\b(symptomes?|posologie|maladie|traitement|juridique\w*|loi|contrat|avocat\w*|proces|impots?|hypotheque|(pret|credit) immobilier|invest(ir|is|issement|issements)|emprunt|licenciement|est-ce vrai|est-il vrai|c.est vrai que|verifie[rz]?|(deuxieme|second) avis|qu.en penses-tu|que me (conseilles|recommandes)-tu|devrais-je|est-ce que je (devrais|dois)|dois-je|ca vaut la peine|vaut-il la peine|qu.est-ce qui est mieux|lequel est (le )?mieux)\b/,
    /\b(medizin\w*|medikament\w*|symptome?|dosierung|krankheit\w*|diagnose\w*|behandlung\w*|rechtlich\w*|gesetz\w*|vertrag\w*|klage|anwalt\w*|anwaltin|rechtsanwalt\w*|steuern?|steuererklarung|finanzamt|hypothek\w*|kredit\w*|darlehen|erbschaft|kundigung|stimmt es|ist es wahr|uberprufe\w*|zweite meinung|was meinst du|was denkst du|was empfiehlst du|sollte ich|soll ich|lohnt (es )?sich|was ist besser)\b/,
    /\b(dosagem|doenca|tratamento|lei|processo judicial|advogad\w+|receita federal|financas|invest(ir|imento|imentos)|emprestimo|heranca|demissao|despedimento|e verdade que|verifique|confirma se|segunda opiniao|o que achas|o que voce acha|o que (me )?recomenda\w*|deveria|devo|vale (mais )?a pena|o que e melhor|qual e (o )?melhor)\b/,
  ),
  fondo: une(
    /\b(detallad\w+|complet[oa]|exhaustiv\w+|a fondo|en profundidad|profund\w+|riguros\w+|extens[oa])\b/,
    /\b(detailed|in detail|comprehensive|in[- ]depth|thorough(ly)?|rigorous(ly)?|extensive(ly)?)\b/,
    /\b(detaille\w*|en detail|complet|en profondeur|approfondi\w*|rigoureu\w+)\b/,
    /\b(detailliert\w*|im detail|ausfuhrlich\w*|vollstandig\w*|umfassend\w*|grundlich\w*|tiefgehend\w*|eingehend\w*)\b/,
    /\b(detalhad\w+|em detalhe|exaustiv\w+|a fundo|em profundidade|aprofundad\w+|rigoros\w+)\b/,
  ),
  // Lo que delata una pregunta: sin nada de esto, una frase corta es charla.
  pregunta: une(
    /\?|\b(que|quien|cuando|donde|cual|como|cuanto)\b/,
    /\b(what|who|whom|whose|when|where|which|how|why)\b/,
    /\b(quoi|qui|quand|quels?|quelles?|comment|combien|pourquoi|est-ce que|qu.est-ce)\b/,
    /\b(was|wer|wen|wem|wann|wo|welche[rsnm]?|wie|warum|wieso|weshalb|wieviel)\b/,
    /\b(quem|quando|onde|qual|quais|quanto|quantos)\b/,
  ),
};

// Órdenes de retocar una imagen que se adjunta (en los cinco idiomas, sin tildes).
const EDITA = /\b(dibuja(le|me)?|pinta(le)?|anade(le)?|agrega(le)?|pon(le|me)?|quita(le)?|borra(le)?|edita(la)?|retoca(la)?|recrea(la)?|convierte(la)?|transforma(la)?|cambia(le)?|add|draw|remove|erase|edit|retouch|replace|ajoute|dessine|enleve|retouche|remplace|zeichne|entferne|ersetze|bearbeite|desenhe|adicione|remova|retoque|troque)\b/;
// Retoques dichos como deseo, sin verbo de orden: «que se noten más los trazos», «más oscuro», «ahora de noche».
const DESEO = /^(que |ahora |y ahora |pero |mejor |otra vez|otra |hazl[oa] |con |sin |en estilo |make it |now |with |without |maintenant |avec |sans |jetzt |mit |ohne |agora |com |sem )|\b(mas|menos|more|less|plus|moins|mehr|weniger|mais) [a-z]+/;
// Peticiones de mirar o explicar una imagen: esas no son retoques aunque lleven «más» o «con».
const MIRA = /\b(dime|di|describe\w*|descripcion|explica\w*|que es|que ves|que hay|que pone|que dice|lee|leeme|transcribe|traduce|resume|extrae|analiza|cuenta|cuant[oa]s?|identifica|reconoce|quien|donde|opina|tell|explain|what|who|where|how|read|translate|summar\w*|extract|analy\w*|count|identify|decris|explique|lis|traduis|beschreibe|erklare|lies|ubersetze|wer|was|wo|descreve|leia|traduz|quem|onde)\b/;
const VIDEO = /\b((genera|crea|haz|hazme|generame|creame|quiero|necesito|make|create|generate|cree|creez|genere|erstelle|erzeuge|mach|crie|gere|faca)( me| mir)? (un |una |a |an |une? |ein(en)? |um )?(video|clip|animacion|animation|animacao))/;

/**
 * Qué clase de consulta es. Devuelve:
 * { tipo, dificultad (1 a 3), ve, red, delicada, tokens }
 * `trasImagen`: la respuesta anterior de la conversación fue una imagen generada.
 */
export function clasificar(texto, adjuntos = [], trasImagen = false) {
  const t = llano(texto);
  const conImagen = adjuntos.some(a => a.clase === 'imagen');
  const letrasAdjuntas = adjuntos.reduce((suma, a) => suma + (a.texto ? a.texto.length : 0), 0);
  let tipo = 'saber';
  if (VIDEO.test(t)) tipo = 'video';
  else if (R.imagen.test(t) && !conImagen) tipo = 'imagen';
  // Con una imagen adjunta, una orden de dibujar o retocar es un encargo de imagen; una pregunta, no.
  else if (conImagen && EDITA.test(t) && !t.includes('?')) tipo = 'imagen';
  // También un retoque dicho como deseo («que se noten más los trazos»), sobre la imagen adjunta o la recién generada.
  else if ((conImagen || trasImagen) && !t.includes('?') && !MIRA.test(t) && (DESEO.test(t) || EDITA.test(t)) && !R.codigo.test(t)) tipo = 'imagen';
  else if (R.codigo.test(t)) tipo = 'codigo';
  else if (R.traducir.test(t)) tipo = 'traducir';
  else if (R.razonar.test(t)) tipo = 'razonar';
  else if (R.redactar.test(t)) tipo = 'redactar';
  else if (t.length < 60 && !adjuntos.length && !R.pregunta.test(t)) tipo = 'charla';

  let dificultad = 2;
  if (tipo === 'charla' || (tipo === 'saber' && t.length < 90 && !adjuntos.length) || (tipo === 'traducir' && t.length < 300)) dificultad = 1;
  if (R.fondo.test(t) || t.length > 700 || letrasAdjuntas > 6000
    || (tipo === 'codigo' && (R.razonar.test(t) || t.length > 300))
    || (tipo === 'razonar' && t.length > 200)) dificultad = 3;

  const delicada = R.delicada.test(t);
  if (delicada && dificultad < 2) dificultad = 2;
  const red = R.red.test(t) && !['codigo', 'traducir', 'imagen', 'video', 'charla'].includes(tipo);
  const tokens = Math.ceil((texto.length + letrasAdjuntas) / 3.5) + adjuntos.filter(a => a.clase === 'imagen').length * 800;
  return { tipo, dificultad, ve: conImagen, red, delicada, tokens };
}

/**
 * Si la consulta es una lista de encargos independientes (renglones numerados o con guion),
 * devuelve { comun, partes } para repartirlos entre varias IAs a la vez; si no, null.
 */
export function partir(texto) {
  const partes = [];
  const comun = [];
  for (const renglon of String(texto).split('\n')) {
    const punto = /^\s*(?:\d+[.)]|[-*•])\s+(.+)$/.exec(renglon);
    if (punto) partes.push(punto[1].trim());
    else if (!renglon.trim()) continue;
    else if (partes.length) partes[partes.length - 1] += ' ' + renglon.trim();
    else comun.push(renglon.trim());
  }
  if (partes.length < 2 || partes.length > 6) return null;
  if (partes.some(p => p.length < 20) || comun.join(' ').length > 300) return null;
  return { comun: comun.join(' '), partes };
}

// El nombre de cada clase de tarea, en español: se traduce al escribir el motivo del plan.
const NOMBRE_TIPO = {
  codigo: porTraducir('programación'), traducir: porTraducir('traducción'), razonar: porTraducir('razonamiento'),
  redactar: porTraducir('redacción'), saber: porTraducir('consulta'), charla: porTraducir('charla'), imagen: porTraducir('imagen'),
};

/** Puntos de un modelo para una consulta: cuanto más, mejor elección. */
export function puntuar(modelo, analisis, cupos, votos = {}) {
  let puntos = modelo.nota;
  if (analisis.tipo === 'codigo' && modelo.codigo) puntos += 1.5;
  if (analisis.tipo === 'razonar' && modelo.razona) puntos += 1.5;
  if (analisis.tipo === 'traducir' && modelo.traduce) puntos += 1;
  if (analisis.dificultad === 3 && modelo.razona) puntos += 1;
  // Para lo sencillo no hace falta la más potente: se prefiere la rápida y se guarda el cupo de las grandes.
  if (analisis.dificultad === 1) puntos = puntos * 0.5 + (modelo.rapido ? 3 : 0);
  if (cupos) {
    puntos -= cupos.gastado(modelo.clave) * 3;
    const hoy = cupos.hoyDe(modelo.clave);
    puntos -= Math.min(2.25, hoy.fallos * 0.75);
    if (hoy.media > 8000) puntos -= Math.min(2, (hoy.media - 8000) / 8000);
  }
  puntos += Math.max(-1.5, Math.min(1.5, (votos[modelo.clave] || 0) * 0.5));
  return puntos;
}

/** Los modelos que ahora mismo pueden atender esta consulta, del mejor al peor. */
export function candidatos(modelos, analisis, mundo) {
  const { claves = {}, cupos = null, votos = {}, apagados = [] } = mundo;
  return modelos
    .filter(m => utilizable(m.servicio, claves))
    .filter(m => !apagados.includes(m.clave))
    .filter(m => !SERVICIOS[m.servicio].dePago || mundo.conPago)      // las de pago, solo si la persona lo ha pedido
    .filter(m => !cupos || cupos.disponible(m.clave))
    .filter(m => !analisis.ve || m.ve)
    .filter(m => {
      const maximo = SERVICIOS[m.servicio].maxEntrada || (m.contexto ? m.contexto * 0.7 : 0);
      return !maximo || analisis.tokens <= maximo;
    })
    .map(m => ({ modelo: m, puntos: puntuar(m, analisis, cupos, votos) }))
    .sort((a, b) => b.puntos - a.puntos)
    .map(c => c.modelo);
}

/**
 * Decide el plan. `ajustes.contraste` es 'auto', 'si' o 'no'; `manual` es la lista de claves
 * que ha elegido la persona (o null).
 * Devuelve { modo: 'una' | 'contraste', elegidos, reservas, juez, motivo }.
 */
export function planear(analisis, modelos, mundo, ajustes = {}, manual = null) {
  const fila = candidatos(modelos, analisis, mundo);
  const tarea = tr(NOMBRE_TIPO[analisis.tipo] || NOMBRE_TIPO.saber);

  if (manual && manual.length) {
    const elegidos = manual.map(clave => modelos.find(m => m.clave === clave)).filter(Boolean);
    const reservas = fila.filter(m => !manual.includes(m.clave));
    return {
      modo: elegidos.length > 1 ? 'contraste' : 'una', elegidos, reservas,
      juez: elegidos.length > 1 ? (fila[0] || elegidos[0]) : null,
      motivo: elegidos.length > 1
        ? tr('Has elegido {n} IAs: contestan todas y una hace de juez.', { n: elegidos.length })
        : tr('IA elegida a mano.'),
    };
  }
  if (!fila.length) return { modo: 'una', elegidos: [], reservas: [], juez: null, motivo: '' };

  // Las mejores de servicios distintos, para que el contraste sea entre voces de verdad diferentes.
  const distintas = [];
  for (const m of fila) if (!distintas.some(d => d.servicio === m.servicio) && m.nota >= 6) distintas.push(m);

  const pide = ajustes.contraste || 'auto';
  const conviene = analisis.delicada || analisis.dificultad === 3;
  if (pide !== 'no' && distintas.length >= 2 && (pide === 'si' || conviene)) {
    const elegidos = distintas.slice(0, ajustes.maximo || 3);
    const juez = fila.find(m => m.razona) || fila[0];
    const datos = { n: elegidos.length, juez: juez.nombre, tarea };
    const motivo = pide === 'si' ? tr('Contraste pedido: pregunto a {n} IAs a la vez y {juez} da el veredicto.', datos)
      : analisis.delicada ? tr('Es un tema en el que conviene contrastar: pregunto a {n} IAs a la vez y {juez} da el veredicto.', datos)
      : tr('Es una tarea de {tarea} exigente: pregunto a {n} IAs a la vez y {juez} da el veredicto.', datos);
    return {
      modo: 'contraste', elegidos, juez,
      reservas: fila.filter(m => !elegidos.includes(m)),
      motivo,
    };
  }
  const mejor = fila[0];
  const motivo = analisis.dificultad === 1
    ? tr('Consulta sencilla: {nombre} la resuelve bien y sin esperas.', { nombre: mejor.nombre })
    : tr('Tarea de {tarea}: {nombre} es la más capaz disponible ahora para esto.', { tarea, nombre: mejor.nombre });
  return { modo: 'una', elegidos: [mejor], reservas: fila.slice(1), juez: null, motivo };
}
