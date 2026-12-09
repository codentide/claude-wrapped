// Language helpers: accent folding, word boundaries, stopwords, swear/polite
// dictionaries, censoring and the "embarrassing prompt" picker.
// User-facing words stay Spanish where the data is Spanish.

const FOLD_MAP = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', à: 'a', è: 'e', ì: 'i', ò: 'o', ù: 'u' };

// Lowercase and strip accents, but keep the n-tilde (coño != cono).
export function fold(s) {
  return String(s).toLowerCase().replace(/[áéíóúüàèìòù]/g, (c) => FOLD_MAP[c]);
}

// JS \b is ASCII-only, so we build explicit Unicode-aware boundaries.
const L = '\\p{L}\\p{N}_';
export const wb = (src) => `(?<![${L}])(?:${src})(?![${L}])`;
const re = (src, flags = 'u') => new RegExp(wb(src), flags);
const reg = (src) => re(src, 'gu');

// --- Per-prompt matchers (applied to folded text) -------------------------------------------
export const WHY = reg('por ?que|why');
export const POLITE = reg('porfa|por favor|please|plis');
export const THANKS = reg('gracias|thanks|thank you|thx');
// Prompts that ask for delegation (applied to folded text). Deliberately tight: bare "agente",
// "worker", "workflow" or "parallel" also appear in support, web-worker, CI and CSS talk, so those
// words only count next to a verb or quantifier that makes it an instruction.
const SPAWN = '(?:lanz|usa|use|crea|cre[ae]|invoc|llam|ejecut|corr|dispar|mand|arma|inici|spawn|launch|run|start|dispatch|deleg|call)\\p{L}*';
const COUNT = '(?:varios|muchos|multiples|unos|several|multiple|many|some|\\d+|dos|tres|cuatro|two|three|four)';
export const DELEGATE = re(
  [
    'sub-?agent(?:e|s|es)?',
    `${SPAWN}(?: \\S+){0,3} (?:agent(?:e|s|es)?)(?! sdk)`,
    `${COUNT} (?:agent(?:e|s|es)?|workers?)`,
    `${SPAWN}(?: \\S+){0,2} workers?`,
    'en paralelo|in parallel|paraleliz\\p{L}*|parallelis\\p{L}*|parallelliz\\p{L}*|parallelize\\p{L}*',
    'fan[ -]?out',
    'delega(?:r|lo|la|los|las|me|ndo|te)?|delegate (?:this|it|to|the)',
    'orquesta(?:r|lo|la)?|orchestrate',
    `${SPAWN}(?: \\S+){0,2} workflows?|workflows? (?:tool|script)`,
  ].join('|'),
);
// Pasted logs and files mention these words by accident; real instructions are short.
export const DELEGATE_MAX_CHARS = 1500;
export const isDelegationPrompt = (text) => text.length <= DELEGATE_MAX_CHARS && DELEGATE.test(fold(text));

export const RUBBER = new RegExp(
  '^\\s*' +
    '(?:listo|dale|si|ok|okay|oki|vale|perfecto|bien|continua|sigue|segui|hazlo|hacelo|yes|go|continue|proceed|do it|lgtm)' +
    `(?![${L}])[\\s.,!]*\\S{0,25}\\s*$`,
  'u',
);

// Swear dictionary. severity: 1 (mild) .. 5 (strongest). Patterns run on folded text.
// `display` is the curated censored form when we want a specific look (mock: estúp*do, malp@#%do).
export const SWEARS = [
  { key: 'carajo', pattern: 'carajos?', severity: 1 },
  { key: 'maldito', pattern: 'maldit[oa]s?', severity: 1 },
  { key: 'tarado', pattern: 'tarad[oa]s?', severity: 2 },
  { key: 'joder', pattern: 'joder', severity: 2 },
  { key: 'mierda', pattern: 'mierda', severity: 2 },
  { key: 'wtf', pattern: 'wtf', severity: 2 },
  { key: 'shit', pattern: 'shit', severity: 2 },
  { key: 'idiota', pattern: 'idiota', severity: 3 },
  { key: 'inutil', pattern: 'inutil', severity: 3 },
  { key: 'estupido', pattern: 'estupid[oa]', severity: 3, display: 'estúp*do' },
  { key: 'imbecil', pattern: 'imbecil', severity: 3 },
  { key: 'pendejo', pattern: 'pendej[oa]', severity: 3 },
  { key: 'coño', pattern: 'coño', severity: 3 },
  { key: 'fuck', pattern: 'fuck\\w*', severity: 4 },
  { key: 'puta', pattern: 'put[ao]s?', severity: 4 },
  { key: 'marica', pattern: 'marica|maricon', severity: 4 },
  { key: 'verga', pattern: 'verga', severity: 4 },
  { key: 'gonorrea', pattern: 'gonorrea', severity: 4 },
  { key: 'hijueputa', pattern: 'hijueputa|jueputa', severity: 5 },
  { key: 'malparido', pattern: 'malparid[oa]', severity: 5, display: 'malp@#%do' },
];
const SWEAR_RES = SWEARS.map((s) => ({ ...s, re: reg(s.pattern) }));

const GLYPHS = ['*', '@', '#', '%'];
// Censor a word: keep the start and the last two letters, replace the middle with glyphs.
export function censor(word) {
  const w = String(word);
  const known = SWEARS.find((x) => x.display && re(x.pattern).test(fold(w)));
  if (known) return known.display;
  const chars = [...w];
  if (chars.length <= 3) return chars[0] + '*'.repeat(Math.max(chars.length - 1, 1));
  const tail = 2;
  const keep = Math.max(1, Math.ceil(chars.length * 0.45));
  const mid = Math.max(1, chars.length - keep - tail);
  const glyphs = Array.from({ length: mid }, (_, i) => GLYPHS[i % GLYPHS.length]).join('');
  return chars.slice(0, keep).join('') + glyphs + chars.slice(chars.length - tail).join('');
}

// Each match is the surface word (folded) plus its severity; "putas" and "puta" count separately.
export function swearMatches(text) {
  const f = fold(text);
  const out = [];
  for (const s of SWEAR_RES) {
    s.re.lastIndex = 0;
    for (const m of f.matchAll(s.re)) out.push({ word: m[0], severity: s.severity });
  }
  return out;
}

// --- Stopwords (opener / word of the year) -----------------------------------------------
const STOP_ES = `a al algo algun alguna algunos ante antes aqui asi aun aunque bien cada casi como con contra cual cuando de del desde donde dos el ella ellas ello ellos en entre era eres es esa ese eso esos esta estaba estan estar este esto estos fue ha hace hacer han hasta hay la las le les lo los mas me mi mis mucho muy nada ni no nos nuestro o os otra otro para pero poco por porque pues que quien se sea ser si sin sobre solo son su sus tambien tan tanto te tengo ti tiene todo todos tu tus un una uno unos usted ya yo y e u ahi ahora ver vez voy vamos va`.split(/\s+/);
const STOP_EN = `a about after all also am an and any are as at be because been but by can could did do does for from get got had has have he her him his how i if in into is it its just like me more my no not of on one only or our out she so some than that the their them then there these they this to up us was we what when which who will with would you your`.split(/\s+/);
export const STOPWORDS = new Set([...STOP_ES, ...STOP_EN]);

// First word of a prompt (original lowercase, accents kept).
export function opener(text) {
  const m = /^[^\p{L}\p{N}]*([\p{L}]+)/u.exec(String(text).toLowerCase());
  return m ? m[1] : null;
}

export function isStopword(w) {
  return STOPWORDS.has(fold(w));
}

// Count occurrences of a (lowercase) word in a prompt.
export function countWord(text, word) {
  const f = fold(text);
  const r = new RegExp(wb(fold(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'gu');
  return (f.match(r) || []).length;
}

// Removes the placeholders Claude Code puts in prompts for attachments and big pastes.
export const stripPlaceholders = (t) => String(t).replace(/\[(?:Image|Pasted text|Pasted image)[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim();

// --- Embarrassing-prompt picker ------------------------------------------------------------
// BLOCK drops prompts that look like work (paths, ids, tickets, dev vocabulary) so the pick stays personal.
const BLOCK = new RegExp(
  '(https?://|@|/|\\\\|`|\\.(ts|js|py|md|json|tsx)\\b|\\b[A-Z]{2,5}-\\d+|\\d{4,}|jira|ticket|cliente|customer|factura|invoice|branch|database|db\\b|sql|commit|deploy|api|error|npm|git|pr\\b|backend|front|admin|token|password|\\.env)',
  'i',
);
const INSULT = /estupid|est[uú]pid|malparid|idiota|mierda|hijueput|gonorrea|imbecil|pendej/i;
const FUN = new RegExp(
  wb(
    'ja(?:ja)+|je(?:je)+|xd+|lol|dios|ayuda|auxilio|porfa ?porfa|te amo|te quiero|perd[oó]n|mi mam[aá]|novi[ao]|hambre|comida|sue[nñ]o|cansad|llorar|lloro|jur[oó]|en serio|por qu[eé]|bro|parce|mano|uff+|ay+' +
      // Exasperation at Claude and life outside the screen: lines that sound absurd without context.
      '|te dije|otra vez|no entiendes|me rindo|no puede ser|qu[eé] hiciste|qu[eé] pas[oó]|me muero|me mata|odio|socorro|caf[eé]|cerveza|almuerzo|dormir|mi jefe|viernes|lunes|miedo|p[aá]nico|terapia|coraz[oó]n|alma',
  ),
  'giu',
);
const STRETCH = /([a-záéíóú])\1{2,}/giu;
// Lines addressed to Claude as a person ("claude", "men", "hiciste") read as dialogue, which is
// where the out-of-context laughs are; plain instructions do not.
const TO_CLAUDE = new RegExp(wb('claude|men|hiciste|haces|dijiste|prometiste|me haces|lo hab[ií]amos'), 'iu');

export function embarrassingScore(t) {
  const letters = [...t].filter((c) => /\p{L}/u.test(c));
  const caps = letters.filter((c) => c !== c.toLowerCase() && c === c.toUpperCase()).length / Math.max(1, letters.length);
  const exclam = (t.match(/[?!]/g) || []).length;
  return (
    2 * (t.match(FUN) || []).length +
    (caps > 0.6 && letters.length > 8 ? 3 : 0) +
    (t.match(STRETCH) || []).length * 2 +
    Math.min(3, exclam) +
    (TO_CLAUDE.test(t) ? 2 : 0)
  );
}

// Returns [{score, text}] sorted by score, up to `n`. Skips anything that smells like work data.
// The score only shortlists: the skill picks the funniest candidate by meaning (copy key weird.pick).
export function pickEmbarrassing(prompts, n = 30) {
  const seen = new Set();
  const out = [];
  for (const raw of prompts) {
    const t = String(raw).trim();
    if (t.length < 12 || t.length > 110 || t.startsWith('/') || seen.has(t)) continue;
    seen.add(t);
    if (BLOCK.test(t) || INSULT.test(t)) continue;
    const score = embarrassingScore(t);
    if (score >= 2) out.push({ score, text: t });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, n);
}
