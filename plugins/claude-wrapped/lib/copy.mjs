// Template copy for the story ("--no-ai" mode): Spanish (neutral, "tú"), cheeky, short variants by value band.
// Everything that depends on the data lives in the returned `copy` object, keyed per slide, so a later
// step can replace any line with a Claude-written one without touching the template. Plain text only:
// the template escapes it before it reaches the DOM.

const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const dec = (n, d = 1) => n.toFixed(d).replace('.', ',');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fmtDate = (iso) => (iso ? `${+iso.slice(8, 10)} de ${MONTHS[+iso.slice(5, 7) - 1]}` : '');
const plural = (n, one, many) => (n === 1 ? one : many);
const stripArticle = (name) => String(name).replace(/^(El|La)\s+/, '');

// "14 días y medio", "3 días", "1 día y medio".
function daysText(hours) {
  const d = hours / 24, whole = Math.floor(d), frac = d - whole;
  if (frac >= 0.75) return `${fmt(whole + 1)} días`;
  if (frac >= 0.25) return `${fmt(whole)} ${plural(whole, 'día', 'días')} y medio`;
  return `${fmt(whole)} ${plural(whole, 'día', 'días')}`;
}

// Numbers each archetype's lines can quote, taken from stats.json (missing values become 0).
function metrics(s) {
  const a = s.archetype || {}, c = a.counters || {}, p = a.person || {};
  const prompts = s.volume?.prompts || 0, sessions = s.volume?.sessions || 0;
  return {
    prompts, sessions, activeDays: s.period?.activeDays || 0, hours: s.hours?.total || 0,
    subagents: s.subagents?.count || 0, sps: s.subagents?.perSession || 0,
    pps: sessions ? Math.round(prompts / sessions) : 0, longest: c.longestPromptChars || 0, why: c.why || 0,
    interruptions: c.interruptions || 0, toolErrors: p.toolErrors || 0, commits: c.commits || 0, rmrf: c.rmrf || 0,
    lookups: c.lookups || 0, rubber: c.rubberPrompts || 0, porfa: s.karma?.breakdown?.porfa || 0,
    nightPct: Math.round((p.night || 0) * 100), streak: s.streak?.longest?.days || 0,
  };
}

// id -> [first-person brag for the share card, voice, punch line, tooltip description, tooltip metric]
const ARCH = {
  patron: [(m) => `${fmt(m.subagents)} subagentes trabajaron para mí. Ninguno pidió aumento.`, (m) => `No escribes código: lo mandas a escribir. ${fmt(m.subagents)} subagentes trabajaron para ti y ninguno pidió aumento.`, () => '¿Te atreves a un día sin subagentes?', 'Orquesta: delega en subagentes y supervisa desde arriba.', (m) => `${fmt(m.subagents)} subagentes`],
  piloto: [() => 'Escribo un mensaje y me voy. Claude hace el resto.', (m) => `${fmt(m.pps)} mensajes por sesión y te vas. Claude hace el resto; tú vuelves a ver si explotó algo.`, () => 'Quédate a mirar una sesión entera. Es como una serie, pero de tu código.', 'Delega y desaparece: pocos mensajes, muchas acciones.', (m) => `${fmt(m.pps)} mensajes por sesión`],
  gps: [(m) => `${fmt(m.prompts)} indicaciones cortitas. Manejo desde el asiento de atrás.`, (m) => `${fmt(m.prompts)} indicaciones cortitas. No delegas: manejas desde el asiento de atrás.`, () => 'Escribe un solo mensaje con todo y suelta el volante.', 'Guía paso a paso con mensajes cortos y muchos giros.', (m) => `${fmt(m.prompts)} mensajes`],
  biblia: [(m) => `Mi prompt más largo tuvo ${fmt(m.longest)} caracteres. Amén.`, (m) => `Tu mensaje más largo tuvo ${fmt(m.longest)} caracteres. Eso no es un prompt: es el Antiguo Testamento.`, () => 'Pide algo en menos de 140 caracteres. Amén.', 'Escribe prompts larguísimos y detallados.', (m) => `récord: ${fmt(m.longest)} caracteres`],
  porque: [(m) => `Pregunté «por qué» ${fmt(m.why)} veces. Y sigo preguntando.`, (m) => `Preguntaste «por qué» ${fmt(m.why)} veces. Hasta un niño de cuatro años se habría cansado antes.`, () => 'Un día entero aceptando la primera respuesta. Sin repreguntar.', 'Quiere entenderlo todo antes de tocar nada.', (m) => `${fmt(m.why)} «por qué»`],
  freno: [(m) => `Frené a Claude ${fmt(m.interruptions)} veces. Alguna habrá sido necesaria.`, (m) => `Frenaste a Claude ${fmt(m.interruptions)} veces. Alguna habrá sido necesaria.`, () => 'Déjalo terminar una vez. Después lo corriges.', 'Verifica y frena: nada pasa sin su visto bueno.', (m) => `${fmt(m.interruptions)} interrupciones`],
  bombero: [(m) => `Apagué ${fmt(m.toolErrors)} incendios. Algunos los prendí yo.`, (m) => `Tus herramientas fallaron ${fmt(m.toolErrors)} veces y ahí estabas tú, apagando incendios. Alguno lo prendiste tú.`, () => 'Una semana sin apagar nada: escribe algo nuevo.', 'Vive en modo depuración: leer, buscar y arreglar.', (m) => `${fmt(m.toolErrors)} errores`],
  castor: [(m) => `${fmt(m.commits)} commits. Construyo más rápido de lo que nadie revisa.`, (m) => `${fmt(m.commits)} commits. Construyes más rápido de lo que nadie puede revisar.`, () => 'Un día sin crear archivos: arregla uno de los que ya hiciste.', 'Construye sin parar: archivos nuevos y commits todos los días.', (m) => `${fmt(m.commits)} commits`],
  kamikaze: [(m) => `${fmt(m.rmrf)} rm -rf. El miedo lo tienen los demás.`, (m) => `${fmt(m.rmrf)} rm -rf y sigues con trabajo. Tú no tienes miedo; el miedo lo tiene el resto.`, () => 'Antes del próximo rm -rf, cuenta hasta tres. En voz alta.', 'Opera sin red: rm -rf y force push como si nada.', (m) => `${fmt(m.rmrf)} rm -rf`],
  sabueso: [(m) => `${fmt(m.lookups)} consultas y ni un commit. Yo investigo.`, (m) => `${fmt(m.lookups)} consultas a la web y a otros sistemas. Tú no programas: investigas.`, () => 'Toma una decisión sin abrir un solo link.', 'Investiga: busca, lee y cruza datos antes de actuar.', (m) => `${fmt(m.lookups)} consultas`],
  titere: [(m) => `Dije «dale» ${fmt(m.rubber)} veces. Claude mueve los hilos.`, (m) => `${fmt(m.rubber)} veces respondiste solo «listo», «dale» u «ok». Claude mueve los hilos y tú asientes.`, () => 'Spoiler: si Claude te pide la clave del banco, también le dices «dale».', 'Aprueba con un «dale» y deja que Claude lleve los hilos.', (m) => `${fmt(m.rubber)} aprobaciones`],
  todoterreno: [() => 'Un poco de todo. El algoritmo se rindió conmigo.', () => 'Un poco de todo y nada en exceso. El algoritmo intentó encasillarte y se rindió.', () => 'Spoiler: no tener arquetipo también es un arquetipo.', 'Hace de todo un poco y no se deja encasillar.', (m) => `${fmt(m.prompts)} mensajes`],
  vampiro: [(m) => `El ${m.nightPct}% de mi trabajo pasó de madrugada.`, (m) => `El ${m.nightPct}% de tu trabajo pasó entre medianoche y las 5. De día nadie te vio.`, () => 'Una semana cerrando la laptop antes de medianoche. Una.', 'Trabaja cuando el resto duerme.', (m) => `${m.nightPct}% de madrugada`],
  inquilino: [(m) => `${fmt(m.hours)} horas con Claude. Ya debería pagarme alquiler.`, (m) => `${fmt(m.hours)} horas con Claude. A esta altura deberías pagarle alquiler.`, () => 'Un sábado entero sin abrir la terminal. Afuera también hay cosas.', 'Vive en la terminal: horas, rachas y fines de semana.', (m) => `${fmt(m.hours)} h`],
  pancito: [(m) => `Dije «porfa» ${fmt(m.porfa)} veces. Cuando la IA mande, estoy a salvo.`, (m) => `Dijiste «porfa» ${fmt(m.porfa)} veces. Cuando las máquinas tomen el control, tú estás a salvo.`, () => 'Un día dando órdenes secas. Claude lo va a superar.', 'Educado hasta con las máquinas.', (m) => `${fmt(m.porfa)} «porfa»`],
  turista: [(m) => `${fmt(m.prompts)} mensajes. Claude todavía no se sabe mi nombre.`, (m) => `${fmt(m.prompts)} ${plural(m.prompts, 'mensaje', 'mensajes')} en todo el período. Claude todavía no se aprendió tu nombre.`, () => 'Vuelve con 50 mensajes y te decimos quién eres de verdad.', 'Recién llegó: todavía no hay datos para encasillarlo.', (m) => `${fmt(m.prompts)} mensajes`],
};
export const ARCHETYPE_IDS = Object.keys(ARCH);

export function templateCopy(s) {
  const m = metrics(s);
  const copy = {};
  const hours = s.hours?.total || 0;

  // time
  copy.time = {
    sticker: s.hours?.perDay > 0 ? `${dec(s.hours.perDay)} h al día` : '',
    sub: hours < 10 ? 'Menos de medio día en total. Apenas nos estábamos conociendo.' : `Son ${daysText(hours)} sin parpadear.`,
    punch: hours < 20 ? 'Solo estamos calentando. El próximo año, más.' : hours < 150 ? 'Tu silla ya tiene tu forma.' : hours < 600 ? '¿Has probado el aire libre? Dicen que tiene buena resolución.' : 'A estas alturas Claude debería figurar en tu contrato de alquiler.',
  };

  // streak
  const L = s.streak?.longest?.days || 0, rec = s.streak?.record;
  copy.streak = {
    sticker: L < 3 ? 'ni una racha' : L < 8 ? 'buen ritmo' : L < 21 ? 'constante' : 'cero días libres',
    note: rec ? `Tu día récord: el ${fmtDate(rec.date)}, con ${fmt(rec.count)} ${plural(rec.count, 'mensaje', 'mensajes')}.` : '',
    sub: L < 3 ? 'Todavía no es una racha, pero es un comienzo.' : L < 8 ? `Y el día ${L + 1} te tomaste un respiro. Merecido.` : L < 21 ? `El día ${L + 1} Claude te extrañó.` : `Y el día ${L + 1} tampoco descansaste.`,
  };

  // tools
  const top = s.tools?.top?.[0];
  copy.tools = { sticker: top && s.tools.total ? `${top.name}: ${Math.round((top.count / s.tools.total) * 100)}%` : '' };

  // model
  const fams = s.models?.byMessages || [], f0 = fams[0];
  const named = fams.slice(1).filter((f) => f.family !== 'Other');
  const least = named.sort((a, b) => a.share - b.share)[0];
  copy.model = {
    sticker: !f0 ? '' : f0.share >= 70 ? 'relación seria' : f0.share >= 45 ? 'con favoritos' : 'sin exclusividad',
    sub: !f0 ? '' : f0.share >= 95 || !least ? 'Fiel hasta el final.' : `${least.family} sigue esperando su oportunidad.`,
  };

  // word of the year
  const w = s.word;
  copy.word = w?.word ? {
    sub: w.shareOfPrompts >= 25 ? 'Casi siempre fue lo primero que escribiste.' : w.shareOfPrompts >= 8 ? 'Muchas veces fue lo primero que escribiste.' : 'Se te escapó más de lo que crees.',
    punch: w.word === 'listo' ? 'Spoiler: casi nunca estaba listo.' : `Todo un diccionario y elegiste «${w.word}».`,
  } : {};

  // swears
  const sw = s.swears?.total || 0;
  copy.swears = { sub: sw < 5 ? 'Contados con los dedos. Claude lo agradece.' : sw < 30 ? 'Claude no guarda rencor. Todavía.' : 'Claude lo tomó con filosofía. Ya apuntó la fecha.' };

  // karma
  const k = s.karma || {};
  copy.karma = {
    sticker: !k.swears ? 'karma impecable' : k.ratio >= 5 ? 'karma positivo' : k.ratio >= 2 ? 'karma en equilibrio' : 'karma en rojo',
    punch: !k.swears ? 'Cero insultos. Claude te pondría en su lista de buenos.' : !k.thanks ? 'Ni un solo «gracias». Pides mucho, agradeces poco.' : k.thanks < k.kind * 0.2 ? `Pero solo ${fmt(k.thanks)} «gracias». Pides mucho, agradeces poco.` : 'Educado hasta con las máquinas. Claude lo anotó.',
  };

  // rm -rf
  const r = s.rmrf || 0;
  copy.rmrf = {
    sticker: r < 10 ? 'casi prudente' : 'sin backup',
    sub: r < 10 ? 'con la mano temblando, pero lo hiciste.' : 'y ni una vez pediste confirmación.',
    punch: r < 10 ? 'Casi todo sobrevivió. Casi.' : r < 50 ? 'Alguna carpeta se despidió sin avisar.' : 'Algunas carpetas no volvieron.',
  };

  // battle (only rendered with --include-private)
  const b = s.battle || {};
  copy.battle = { sticker: b.days >= 7 ? 'no la soltaste' : 'corta e intensa', sub: b.days >= 10 ? 'Al final salió. Creemos.' : 'Fue corta, pero intensa. Salió.' };

  // weird moment (only rendered with --include-private)
  copy.weird = { sticker: 'modo telenovela', sub: 'Claude todavía no sabe qué habían hablado.' };

  // archetype + share card + tooltips
  const id = s.archetype?.main?.id in ARCH ? s.archetype.main.id : 'todoterreno';
  copy.archetype = { voice: ARCH[id][1](m), punch: ARCH[id][2](m) };
  copy.card = { brag: ARCH[id][0](m) };
  copy.traits = {};
  for (const t of s.archetype?.traits || []) {
    if (ARCH[t.id]) copy.traits[t.id] = { t: t.name, d: ARCH[t.id][3], m: ARCH[t.id][4](m) };
  }
  return copy;
}

// ---- Claude-written copy (--copy): schema, validation and merge ----------------------------------------------
// Every overridable line, with the max length that fits its slot in the layout (checked by rendering max-length
// lines on the extreme fixture) and a one-line intent. `slide` says when the slide exists; a missing key only
// warns when its slide is shown. Trait tooltips (copy.traits) are not overridable: they stay the template's.
export const COPY_FIELDS = [
  { key: 'time.sticker', max: 20, slide: 'time', intent: 'Stamp next to the hours total; quote hours.perDay.' },
  { key: 'time.sub', max: 80, slide: 'time', intent: 'Line under the hours total; translate hours.total into something tangible (days).' },
  { key: 'time.punch', max: 90, slide: 'time', intent: 'Sly closing line of the hours slide.' },
  { key: 'streak.sticker', max: 20, slide: 'streak', intent: 'Stamp on the longest-streak number (streak.longest.days).' },
  { key: 'streak.note', max: 70, slide: 'streak', intent: 'Record day: quote streak.record.date and streak.record.count.' },
  { key: 'streak.sub', max: 80, slide: 'streak', intent: 'Sly closing line: what happened the day after the streak ended.' },
  { key: 'tools.sticker', max: 20, slide: 'tools', intent: 'Stamp with the top tool and its share, from tools.top and tools.total.' },
  { key: 'model.sticker', max: 20, slide: 'model', intent: 'Stamp about loyalty to the top model family (models.byMessages[0].share).' },
  { key: 'model.sub', max: 80, slide: 'model', intent: 'Sly closing line about the least-used model family.' },
  { key: 'word.sub', max: 80, slide: 'word', intent: 'Line about how often the word of the year opened a prompt (word.shareOfPrompts).' },
  { key: 'word.punch', max: 80, slide: 'word', intent: 'Sly closing line about the word of the year (word.word).' },
  { key: 'swears.sub', max: 80, slide: 'swears', intent: 'Sly closing line about the swear count (swears.total). Tease the habit, no insults.' },
  { key: 'karma.sticker', max: 20, slide: 'karma', intent: 'Stamp for the politeness-vs-swears balance (karma.ratio, karma.ratioLabel).' },
  { key: 'karma.punch', max: 90, slide: 'karma', intent: 'Sly closing line about thanks and kindness (karma.thanks, karma.kind).' },
  { key: 'rmrf.sticker', max: 20, slide: 'rmrf', intent: 'Stamp about the number of rm -rf (rmrf).' },
  { key: 'rmrf.sub', max: 70, slide: 'rmrf', intent: 'Short line right under the rm -rf count.' },
  { key: 'rmrf.punch', max: 80, slide: 'rmrf', intent: 'Sly closing line of the rm -rf slide.' },
  { key: 'battle.sticker', max: 14, slide: 'battle', private: true, intent: 'Stamp for the biggest fight (battle.days, battle.messages). Never the task name.' },
  { key: 'battle.sub', max: 70, slide: 'battle', private: true, intent: 'Sly closing line of the battle slide, from battle.days/compactions/interruptions.' },
  { key: 'weird.pick', max: 2, slide: 'weird', private: true, intent: 'Index, as a string ("0", "7"), of the private.embarrassing candidate that reads funniest out of context. Pick by meaning, not by score.' },
  { key: 'weird.sticker', max: 20, slide: 'weird', private: true, intent: 'Stamp on the embarrassing prompt. Do not quote the prompt.' },
  { key: 'weird.sub', max: 70, slide: 'weird', private: true, intent: 'Sly closing line after the embarrassing prompt. Do not quote it.' },
  { key: 'archetype.voice', max: 130, slide: 'archetype', intent: 'Second person: the number behind the archetype (archetype.counters/person), then a tease of the habit.' },
  { key: 'archetype.punch', max: 70, slide: 'archetype', intent: 'Sly closing line: a small challenge for the user, not an insult.' },
  { key: 'card.brag', max: 90, slide: 'card', intent: 'FIRST person ("yo"), for the share card: one boast with the archetype number.' },
];
const FIELD = new Map(COPY_FIELDS.map((f) => [f.key, f]));
export const COPY_LIMITS = Object.fromEntries(COPY_FIELDS.map((f) => [f.key, f.max]));

// Plain-text table printed by `--copy-schema`: key, max characters, intent.
export function copySchemaText() {
  const w = Math.max(...COPY_FIELDS.map((f) => f.key.length));
  const lines = [
    'copy.json: one JSON object keyed by slide, e.g. {"time": {"sub": "..."}, "card": {"brag": "..."}}',
    'Each value: plain string, trimmed, at most MAX characters, no HTML, no markdown, no line breaks.',
    'A missing, too long or invalid value falls back to the template line. Unknown keys are ignored.',
    '',
    `${'KEY'.padEnd(w)}  MAX  INTENT`,
  ];
  for (const f of COPY_FIELDS) lines.push(`${f.key.padEnd(w)}  ${String(f.max).padStart(3)}  ${f.intent}${f.private ? ' (only with --include-private)' : ''}`);
  return lines.join('\n') + '\n';
}

// Why a value is not acceptable, or null. Never truncates: a line that does not fit is replaced, not cut.
function invalidReason(v, max) {
  if (typeof v !== 'string') return `wrong type (${v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v}, expected string)`;
  const t = v.trim();
  if (!t) return 'empty';
  if (/[\x00-\x1f\x7f\u{2028}\u{2029}]/u.test(t)) return 'contains control characters or line breaks';
  if (t.length > max) return `too long (${t.length} > ${max})`;
  if (/<\/?[a-z!][^>]*>?|<\/|&(#\d+|#x[\da-f]+|[a-z]+);/i.test(t)) return 'looks like HTML';
  if (/(\*\*|__|`|~~)|\*[^*\s][^*]*\*|^\s*(#{1,6}\s|[-+>]\s|\d+\.\s)|\[[^\]]*\]\([^)]*\)/.test(t)) return 'looks like markdown';
  return null;
}

// weird.pick must point at an existing candidate in private.embarrassing.
function invalidPick(v, s) {
  if (typeof v !== 'string' || !/^\d{1,2}$/.test(v.trim())) return 'must be an index as a string, like "3"';
  const n = s.private?.embarrassing?.length || 0;
  return +v < n ? null : `out of range (${v} >= ${n} candidates)`;
}

// Whether a slide is shown for these stats, so a missing key only warns where it matters.
function slideShown(slide, s, includePrivate) {
  switch (slide) {
    case 'time': return (s.hours?.total || 0) >= 1;
    case 'streak': return (s.streak?.longest?.days || 0) >= 1;
    case 'tools': return (s.tools?.top?.length || 0) > 0;
    case 'model': return (s.models?.byMessages?.length || 0) > 0;
    case 'word': return Boolean(s.word?.word) && s.word.count > 0;
    case 'swears': return (s.swears?.total || 0) >= 1;
    case 'karma': return (s.karma?.kind || 0) >= 1;
    case 'rmrf': return (s.rmrf || 0) >= 1;
    case 'battle': return includePrivate && Boolean(s.private?.battle) && (s.battle?.messages || 0) > 0;
    case 'weird': return includePrivate && Boolean(s.private?.embarrassing?.[0]?.text);
    default: return true;
  }
}

// Merges Claude's copy over the template copy, per key. Returns { copy, warnings }: every invalid or missing
// key keeps the template line and adds one warning; unknown keys are ignored; private slides are never merged
// unless includePrivate.
export function mergeCopy(template, raw, stats, { includePrivate = false } = {}) {
  const copy = JSON.parse(JSON.stringify(template));
  const warnings = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { copy, warnings: ['copy: the file is not a JSON object, using the template copy'] };
  }
  for (const f of COPY_FIELDS) {
    if (f.private && !includePrivate) continue;
    const [slide, field] = f.key.split('.');
    const given = raw[slide] && typeof raw[slide] === 'object' && !Array.isArray(raw[slide]) ? raw[slide][field] : undefined;
    const shown = slideShown(f.slide, stats, includePrivate);
    if (given === undefined) {
      if (shown && template[slide]?.[field]) warnings.push(`copy: ${f.key} missing, using the template line`);
      continue;
    }
    const why = f.key === 'weird.pick' ? invalidPick(given, stats) : invalidReason(given, f.max);
    if (why) { warnings.push(`copy: ${f.key} ${why}, using the template line`); continue; }
    copy[slide] = { ...copy[slide], [field]: given.trim() };
  }
  return { copy, warnings };
}
