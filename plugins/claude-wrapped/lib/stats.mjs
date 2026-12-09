// Aggregation: turns the Claude Code logs into the stats.json object.
// Everything public is numbers/words; anything that could identify a person goes under `private`.
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { classify, longestStreak } from './archetypes.mjs';
import { isAnthropicSkill, isBuiltinAgentType, isBuiltinCommand } from './builtins.mjs';
import * as lang from './lang.mjs';
import { discoverSessions, fileExists, isHumanPrompt, localParts, noteRecord, promptText, readJsonl } from './parse.mjs';

const GAP_SECONDS = 10 * 60; // gaps up to 10 min count as "active" time
const RM_RF = /\brm\s+-\w*r\w*f|\brm\s+-\w*f\w*r/;
const FORCE_PUSH = /push\s+.*(--force|-f\b)/;
const GIT_COMMIT = /\bgit\s+commit\b/;
const TICKET = /\b[A-Za-z]{2,6}-\d{2,6}\b/;
const DEFAULT_BRANCHES = new Set(['', 'main', 'master', 'develop', 'HEAD']);

// --- Bash command intent (port of lab/features.py) -------------------------------------------
const SEG_SPLIT = /&&|\|\||;|\||\n/;
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=\S*\s*/;
const NAV = new Set(['grep', 'rg', 'cat', 'head', 'tail', 'less', 'find', 'fd', 'ls', 'tree', 'wc', 'jq', 'stat', 'file', 'awk', 'diff', 'du']);
const OPS = new Set(['git', 'gh', 'docker', 'orbctl', 'kubectl', 'ssh', 'scp', 'rsync', 'brew', 'npm', 'pnpm', 'yarn', 'npx', 'pip', 'uv', 'make', 'curl', 'psql', 'mongosh', 'lsof', 'kill', 'pkill', 'open', 'orca']);
const TEST = /^(pytest|jest|vitest|mocha|tsc|eslint|playwright|go test|cargo test|swift test|xcodebuild test)\b|^(npm|pnpm|yarn|bun)( run)? (test|lint|typecheck|check|e2e)\b|^(uv run|python3? -m) pytest\b|^npx (vitest|jest|playwright|tsc|eslint)\b/;
const SKIP_PREFIX = ['cd ', 'echo', 'printf', 'sleep', 'set ', 'export ', 'source ', '#', 'done', 'do ', 'fi', 'then', 'for ', 'if ', 'while '];
const PRIORITY = ['test', 'edit', 'ops', 'nav', 'other'];

function segKind(seg) {
  seg = seg.trim().replace(/^[({ ]+/, '');
  while (ASSIGN.test(seg)) seg = seg.replace(ASSIGN, '');
  if (!seg || SKIP_PREFIX.some((p) => seg.startsWith(p))) return null;
  if (TEST.test(seg)) return 'test';
  const w = seg.split(/\s+/)[0].split('/').pop().replace(/^["']+|["']+$/g, '');
  if (w === 'sed') return seg.includes(' -i') ? 'edit' : 'nav';
  if (w === 'perl' && seg.includes(' -pi')) return 'edit';
  if (/^(cat|tee)\b.*(>|<<)/.test(seg) && seg.includes('>')) return 'edit';
  if (NAV.has(w)) return 'nav';
  if (OPS.has(w)) return 'ops';
  return 'other';
}
export function bashKind(cmd) {
  const kinds = new Set(cmd.split(SEG_SPLIT).map(segKind).filter(Boolean));
  return PRIORITY.find((k) => kinds.has(k)) || 'other';
}

const inc = (obj, k, n = 1) => { obj[k] = (obj[k] || 0) + n; };
const family = (model) => {
  const m = String(model || '').toLowerCase();
  if (m.includes('opus')) return 'Opus';
  if (m.includes('sonnet')) return 'Sonnet';
  if (m.includes('haiku')) return 'Haiku';
  return 'Other';
};
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
const pct = (x, total) => (total ? Math.round((x / total) * 1000) / 10 : 0);

function newSession() {
  return {
    prompts: 0, chars: 0, rubber: 0, why: 0, polite: 0, thanks: 0, swears: 0, slash: 0, interruptions: 0, turnMs: 0,
    compactions: 0, toolErrors: 0, rmrf: 0, forcePush: 0, commits: 0, subagents: 0, longestPrompt: 0,
    agentsAuto: 0, agentsCustom: 0, workflowRuns: 0, delegationPrompts: 0,
    tools: {}, act: {}, hist: new Array(24).fill(0), histN: 0, days: new Set(), promptDays: new Set(), ua: [],
    customTitle: null, aiTitle: null, cwd: null, branch: null, cost: null, id: null,
  };
}

// --- Core pass over the session logs ----------------------------------------------------------
async function collectSessions(root, opts, debug) {
  const { since, until } = opts;
  const inWindow = (date) => (!since || date >= since) && (!until || date <= until);
  const G = {
    sessions: [], usage: new Map(), toolsMain: {}, toolsAll: {}, skills: {}, commands: {}, dayPrompts: {}, hourPrompts: new Array(24).fill(0),
    weekdayPrompts: new Array(7).fill(0), anyDays: new Set(), allUa: [], firstDate: null, lastDate: null, subagentFiles: 0,
    sessionPrompts: [], files: 0,
  };
  const groups = await discoverSessions(root, { followSymlinks: opts.followSymlinks !== false });

  async function scan(path, sess, isMain) {
    const seenTools = new Set();
    let sawRecord = false;
    for await (const o of readJsonl(path, debug)) {
      noteRecord(o, debug);
      const t = o.type;
      if (isMain) {
        if (t === 'cost-state') { sess.cost = o; continue; }
        if (t === 'custom-title' && typeof o.customTitle === 'string') { sess.customTitle = o.customTitle; continue; }
        if (t === 'ai-title' && typeof o.aiTitle === 'string') { sess.aiTitle = o.aiTitle; continue; }
      }
      const parts = typeof o.timestamp === 'string' ? localParts(o.timestamp) : null;
      if (parts && !inWindow(parts.date)) continue;
      if (parts) sawRecord = true;
      if (isMain && parts) {
        sess.hist[parts.hour]++; sess.histN++; sess.days.add(parts.date); G.anyDays.add(parts.date);
        if (!G.firstDate || parts.date < G.firstDate) G.firstDate = parts.date;
        if (!G.lastDate || parts.date > G.lastDate) G.lastDate = parts.date;
        if (t === 'user' || t === 'assistant') sess.ua.push(parts.epoch);
        if (!sess.cwd && typeof o.cwd === 'string') sess.cwd = o.cwd;
        if (sess.branch == null && typeof o.gitBranch === 'string') sess.branch = o.gitBranch;
        if (!sess.id && typeof o.sessionId === 'string') sess.id = o.sessionId;
      }
      // Sub-agent records fill the gaps while the main session waits on them, so the user's active time
      // is the union of both timelines (one sorted list per session, so nothing is counted twice).
      if (!isMain && parts && (t === 'user' || t === 'assistant')) sess.ua.push(parts.epoch);

      // Slash commands are logged as plain user records without promptSource.
      if (t === 'user' && isMain && !o.isMeta && !('toolUseResult' in o)) {
        const head = promptText(o);
        if (head.startsWith('<command-name>')) {
          sess.slash++;
          const m = /<command-name>\/?([^<\s]+)/.exec(head);
          if (m) inc(G.commands, m[1]);
          continue;
        }
      }

      if (t === 'user' && isMain && isHumanPrompt(o)) {
        const txt = promptText(o);
        if (txt.startsWith('<local-command')) { sess.slash++; continue; }
        if (txt.includes('Request interrupted by user')) { sess.interruptions++; continue; }
        const f = lang.fold(txt);
        sess.prompts++;
        sess.chars += txt.length;
        sess.longestPrompt = Math.max(sess.longestPrompt, txt.length);
        if (f.length <= 40 && lang.RUBBER.test(f)) sess.rubber++;
        sess.why += (f.match(lang.WHY) || []).length;
        sess.polite += (f.match(lang.POLITE) || []).length;
        sess.thanks += (f.match(lang.THANKS) || []).length;
        sess.swears += lang.swearMatches(txt).length;
        if (lang.isDelegationPrompt(txt)) sess.delegationPrompts++;
        if (parts) {
          sess.promptDays.add(parts.date);
          G.dayPrompts[parts.date] = (G.dayPrompts[parts.date] || 0) + 1;
          G.hourPrompts[parts.hour]++;
          G.weekdayPrompts[parts.weekday]++;
        }
        if (opts.collectSessionPrompts) G.sessionPrompts.push({ text: txt.slice(0, 2000), epochMs: Date.parse(o.timestamp) });
      } else if (t === 'user') {
        const c = o.message?.content;
        if (Array.isArray(c)) sess.toolErrors += c.filter((b) => b && b.type === 'tool_result' && b.is_error).length;
        if (isMain && promptText(o).includes('Request interrupted by user')) sess.interruptions++;
      } else if (t === 'assistant') {
        const msg = o.message || {};
        const mid = msg.id;
        if (mid && msg.usage && msg.model && msg.model !== '<synthetic>') {
          const u = msg.usage;
          const prev = G.usage.get(mid);
          const cur = { sess, fam: family(msg.model), in: num(u.input_tokens), out: num(u.output_tokens), cr: num(u.cache_read_input_tokens), cc: num(u.cache_creation_input_tokens) };
          if (!prev) G.usage.set(mid, cur);
          else for (const k of ['in', 'out', 'cr', 'cc']) prev[k] = Math.max(prev[k], cur[k]); // streamed copies: keep the largest
        }
        for (const b of Array.isArray(msg.content) ? msg.content : []) {
          if (!b || b.type !== 'tool_use' || seenTools.has(b.id)) continue;
          if (b.id) seenTools.add(b.id);
          const n = String(b.name || '');
          const key = n.startsWith('mcp__') ? 'mcp' : n;
          inc(sess.tools, key);
          if (isMain) inc(G.toolsMain, key);
          inc(G.toolsAll, key);
          if (n === 'Read' || n === 'Grep' || n === 'Glob' || n === 'LS') inc(sess.act, 'nav');
          else if (n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit') inc(sess.act, 'edit');
          else if (n === 'Write') inc(sess.act, 'create');
          else if (n === 'WebSearch' || n === 'WebFetch' || n.startsWith('mcp__')) inc(sess.act, 'look');
          // Launches are counted from the user's own session only: what a sub-agent launches in turn is not the user's call.
          if (isMain && (n === 'Agent' || n === 'Task')) inc(sess, isBuiltinAgentType(b.input?.subagent_type) ? 'agentsAuto' : 'agentsCustom');
          else if (isMain && n === 'Workflow') sess.workflowRuns++;
          if (n === 'Skill' && typeof b.input?.skill === 'string') inc(G.skills, b.input.skill);
          if (n === 'Bash') {
            const cmd = typeof b.input?.command === 'string' ? b.input.command : '';
            inc(sess.act, bashKind(cmd));
            if (RM_RF.test(cmd)) sess.rmrf++;
            if (FORCE_PUSH.test(cmd)) sess.forcePush++;
            if (GIT_COMMIT.test(cmd)) sess.commits++;
          }
        }
      } else if (t === 'system' && isMain) {
        if (o.subtype === 'compact_boundary') sess.compactions++;
        else if (o.subtype === 'turn_duration') sess.turnMs += num(o.durationMs);
      }
    }
    return sawRecord;
  }

  for (const g of groups) {
    const sess = newSession();
    G.files++;
    if (g.main) await scan(g.main, sess, true);
    for (const s of g.subs) {
      G.files++;
      if (await scan(s, sess, false)) { sess.subagents++; G.subagentFiles++; }
    }
    sess.ua.sort((a, b) => a - b);
    sess.activeSeconds = 0;
    for (let i = 1; i < sess.ua.length; i++) {
      const gap = sess.ua[i] - sess.ua[i - 1];
      if (gap <= GAP_SECONDS) sess.activeSeconds += gap;
    }
    for (const e of sess.ua) G.allUa.push(e);
    sess.ua = null;
    if (sess.histN || sess.subagents || sess.cost) G.sessions.push(sess);
  }
  return G;
}

// --- history.jsonl (prompt-only, longer history) ----------------------------------------------
async function readHistory(root, opts, debug) {
  const path = join(root, 'history.jsonl');
  if (!(await fileExists(path))) return null;
  const prompts = [];
  const entries = []; // { key, epoch, date } for the hours estimate of sessions whose transcript is gone
  for await (const o of readJsonl(path, debug)) {
    if (typeof o.display !== 'string' || !o.display.trim()) continue;
    const ms = num(o.timestamp);
    if (ms) {
      const parts = localParts(ms);
      if (parts && ((opts.since && parts.date < opts.since) || (opts.until && parts.date > opts.until))) continue;
      if (parts) entries.push({ key: typeof o.sessionId === 'string' ? o.sessionId : `p:${o.project || ''}`, epoch: parts.epoch, date: parts.date });
    }
    prompts.push(o.display.slice(0, 2000));
  }
  prompts.entries = entries;
  return prompts;
}

// Active hours for sessions that only survive in history.jsonl (Claude Code deletes transcripts after
// cleanupPeriodDays). Prompts alone miss Claude's working time, so the gaps between prompts use a longer
// threshold and the sum is scaled by a factor calibrated on the sessions that have both sources.
const HISTORY_GAP_SECONDS = 30 * 60;
const HISTORY_FACTOR_DEFAULT = 1.5;
const promptGapSeconds = (epochs) => {
  let s = 0;
  for (let i = 1; i < epochs.length; i++) if (epochs[i] - epochs[i - 1] <= HISTORY_GAP_SECONDS) s += epochs[i] - epochs[i - 1];
  return s;
};

export function historyHours(entries, sessions) {
  const bySession = new Map();
  for (const e of entries || []) {
    if (!bySession.has(e.key)) bySession.set(e.key, []);
    bySession.get(e.key).push(e);
  }
  const known = new Map(sessions.filter((s) => s.id).map((s) => [s.id, s.activeSeconds]));
  let estOverlap = 0, realOverlap = 0, overlapN = 0, missingRaw = 0;
  const days = new Set();
  for (const [key, list] of bySession) {
    const epochs = list.map((e) => e.epoch).sort((a, b) => a - b);
    const est = promptGapSeconds(epochs);
    if (known.has(key)) {
      if (est > 0) { estOverlap += est; realOverlap += known.get(key); overlapN++; }
    } else if (!key.startsWith('p:')) {
      missingRaw += est;
      for (const e of list) days.add(e.date);
    }
  }
  const factor = overlapN >= 5 && estOverlap > 0 ? Math.min(3, Math.max(1, realOverlap / estOverlap)) : HISTORY_FACTOR_DEFAULT;
  return { hours: (missingRaw * factor) / 3600, days, factor, first: days.size ? [...days].sort()[0] : null };
}

function analyzeLanguage(prompts) {
  const swears = {};
  const sev = {};
  const openers = {};
  let polite = 0, thanks = 0;
  const politeBy = {};
  for (const text of prompts) {
    for (const m of lang.swearMatches(text)) { inc(swears, m.word); sev[m.word] = m.severity; }
    const f = lang.fold(text);
    for (const m of f.matchAll(lang.POLITE)) { polite++; inc(politeBy, m[0]); }
    for (const m of f.matchAll(lang.THANKS)) { thanks++; inc(politeBy, m[0]); }
    if (!text.startsWith('/')) {
      const w = lang.opener(text);
      if (w && w.length >= 3 && !lang.isStopword(w)) inc(openers, w);
    }
  }
  const [word, asOpener] = top(openers, 1)[0] || [null, 0];
  let occurrences = 0;
  if (word) for (const text of prompts) occurrences += lang.countWord(text, word);
  const swearTotal = Object.values(swears).reduce((a, b) => a + b, 0);
  let favorite = null, strongest = null;
  for (const [k, n] of Object.entries(swears)) {
    const sv = sev[k];
    if (!favorite || n > favorite.count || (n === favorite.count && sv > favorite.severity)) favorite = { key: k, count: n, severity: sv };
    if (!strongest || sv > strongest.severity || (sv === strongest.severity && n > strongest.count)) strongest = { key: k, count: n, severity: sv };
  }
  const shape = (s) => s && { word: s.key, censored: lang.censor(s.key), count: s.count, severity: s.severity };
  return {
    prompts: prompts.length,
    word: word && { word, count: occurrences, asOpener, shareOfPrompts: pct(asOpener, prompts.length) },
    swears: { total: swearTotal, favorite: shape(favorite), strongest: shape(strongest), distinct: Object.keys(swears).length },
    karma: {
      polite, thanks, kind: polite + thanks, swears: swearTotal,
      ratio: swearTotal ? Math.round(((polite + thanks) / swearTotal) * 100) / 100 : null,
      ratioLabel: swearTotal ? `${Math.round((polite + thanks) / swearTotal)}:1` : null,
      breakdown: politeBy,
    },
  };
}

function wallClockHours(epochs) {
  const a = Float64Array.from(epochs).sort();
  let s = 0;
  for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] <= GAP_SECONDS) s += a[i] - a[i - 1];
  return s / 3600;
}

// Public view of a name->count map: allowlisted names get a top list, everything else is aggregate only.
const customOnly = (counts, isAllowed) => Object.fromEntries(Object.entries(counts).filter(([k]) => !isAllowed(k)));

function publicNames(counts, isAllowed) {
  const known = {}, custom = {};
  for (const [k, v] of Object.entries(counts)) (isAllowed(k) ? known : custom)[k] = v;
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    top: top(known, 5).map(([name, count]) => ({ name, count })),
    total: sum(counts),
    custom: { invocations: sum(custom), distinct: Object.keys(custom).length },
  };
}

const humanize = (s) => String(s || '').replace(/[-_]+/g, ' ').trim();

function pickBattle(sessions) {
  const groups = new Map();
  for (const s of sessions) {
    if (!s.prompts) continue;
    const text = [s.customTitle, s.branch, s.cwd].filter(Boolean).join(' ');
    const tk = TICKET.exec(text)?.[0]?.toUpperCase();
    const key = tk || (s.branch && !DEFAULT_BRANCHES.has(s.branch) ? `branch:${s.branch}` : null);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { key, ticket: tk || null, sessions: [] });
    groups.get(key).sessions.push(s);
  }
  let best = null;
  for (const g of groups.values()) {
    g.messages = g.sessions.reduce((a, s) => a + s.prompts, 0);
    if (!best || g.messages > best.messages) best = g;
  }
  if (!best) return null;
  const lead = [...best.sessions].sort((a, b) => b.prompts - a.prompts)[0];
  return {
    public: {
      messages: best.messages,
      days: new Set(best.sessions.flatMap((s) => [...s.promptDays])).size,
      sessions: best.sessions.length,
      compactions: best.sessions.reduce((a, s) => a + s.compactions, 0),
      interruptions: best.sessions.reduce((a, s) => a + s.interruptions, 0),
    },
    private: { label: humanize(lead.aiTitle || lead.customTitle || lead.branch), ticket: best.ticket, branch: lead.branch || null },
  };
}

function buildPerson(sessions, subagentFiles) {
  const ss = sessions.filter((s) => s.prompts > 0);
  const p = { tools: {}, act: {}, sessions: ss.length, subagents: 0, hours: 0 };
  for (const k of ['prompts', 'chars', 'rubber', 'why', 'polite', 'thanks', 'swears', 'slash', 'interruptions', 'rmrf', 'forcePush', 'commits', 'turnMs', 'subagents', 'compactions', 'toolErrors', 'agentsAuto', 'agentsCustom', 'workflowRuns', 'delegationPrompts']) {
    p[k] = ss.reduce((a, s) => a + s[k], 0);
  }
  let w = 0, night = 0, dawn = 0;
  const days = new Set();
  for (const s of ss) {
    const n = s.histN || 1;
    const weight = Math.max(s.prompts, 1);
    night += ((s.hist[0] + s.hist[1] + s.hist[2] + s.hist[3] + s.hist[4]) / n) * weight;
    dawn += ((s.hist[5] + s.hist[6] + s.hist[7]) / n) * weight;
    w += weight;
    for (const d of s.days) days.add(d);
    for (const [k, v] of Object.entries(s.tools)) inc(p.tools, k, v);
    for (const [k, v] of Object.entries(s.act)) inc(p.act, k, v);
  }
  const uniq = [...days].sort();
  const wd = uniq.map((d) => (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7);
  p.night = w ? night / w : 0;
  p.dawn = w ? dawn / w : 0;
  p.activeDays = uniq.length || 1;
  p.weekend = wd.filter((x) => x >= 5).length / p.activeDays;
  p.fri = wd.filter((x) => x === 4).length / p.activeDays;
  p.longestStreak = longestStreak(uniq).days;
  p.hours = p.turnMs / 3.6e6;
  return p;
}

const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

export async function buildStats(opts) {
  const { root, debug, includePrivate = false } = opts;
  const history = await readHistory(root, opts, debug);
  const G = await collectSessions(root, { ...opts, collectSessionPrompts: history === null }, debug);
  const sessions = G.sessions;
  const langSource = history !== null ? 'history' : 'sessions';
  // Placeholders like "[Image #1]" or "[Pasted text #2 +40 lines]" are not words the user typed.
  const promptsForLang = (history !== null ? history : G.sessionPrompts.map((p) => p.text)).map(lang.stripPlaceholders).filter(Boolean);
  const L = analyzeLanguage(promptsForLang);

  const promptsTotal = sessions.reduce((a, s) => a + s.prompts, 0);
  const first = G.firstDate, last = G.lastDate;
  const daysCovered = first ? dayDiff(first, last) + 1 : 0;

  // Streak and the per-day strip: a day is active when it has at least one human prompt.
  const promptDays = Object.keys(G.dayPrompts).sort();
  const longest = longestStreak(promptDays);
  const record = promptDays.reduce((b, d) => (G.dayPrompts[d] > (b?.count ?? 0) ? { date: d, count: G.dayPrompts[d] } : b), null);
  const counts = [];
  if (first) for (let i = 0; i < daysCovered; i++) counts.push(G.dayPrompts[new Date(Date.parse(first + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10)] || 0);

  const toolTotal = Object.values(G.toolsMain).reduce((a, b) => a + b, 0);
  const topTools = top(G.toolsMain, 5).map(([name, count]) => ({ name: name === 'mcp' ? 'MCP' : name, count }));

  // Model shares by distinct assistant messages (deduped by message.id), plus by output tokens.
  const fam = {};
  const tok = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
  const perSessionTokens = new Map();
  for (const u of G.usage.values()) {
    fam[u.fam] ||= { messages: 0, output: 0 };
    fam[u.fam].messages++;
    fam[u.fam].output += u.out;
    tok.input += u.in; tok.output += u.out; tok.cacheRead += u.cr; tok.cacheCreation += u.cc;
    perSessionTokens.set(u.sess, (perSessionTokens.get(u.sess) || 0) + u.in + u.out + u.cr + u.cc);
  }
  const msgTotal = Object.values(fam).reduce((a, f) => a + f.messages, 0);
  const outTotal = Object.values(fam).reduce((a, f) => a + f.output, 0);
  const models = Object.entries(fam).sort((a, b) => b[1].messages - a[1].messages)
    .map(([family, f]) => ({ family, messages: f.messages, share: pct(f.messages, msgTotal), outputTokens: f.output, outputShare: pct(f.output, outTotal) }));

  // Cost + token cross-check against the last cost-state of each session.
  let cost = 0;
  const costByModel = {};
  let csTokens = 0, dedupedTokens = 0, both = 0;
  for (const s of sessions) {
    if (!s.cost) continue;
    cost += num(s.cost.totalCostUSD);
    let st = 0;
    for (const [m, u] of Object.entries(s.cost.modelUsage || {})) {
      st += num(u.inputTokens) + num(u.outputTokens) + num(u.cacheReadInputTokens) + num(u.cacheCreationInputTokens);
      inc(costByModel, family(m), num(u.costUSD));
    }
    if (perSessionTokens.has(s)) { both++; csTokens += st; dedupedTokens += perSessionTokens.get(s); }
  }
  const windowed = Boolean(opts.since || opts.until);

  const person = buildPerson(sessions, G.subagentFiles);
  const arch = classify(person);
  const battle = pickBattle(sessions);
  const sum = (k) => sessions.reduce((a, s) => a + s[k], 0);
  const lookups = (G.toolsMain.WebSearch || 0) + (G.toolsMain.WebFetch || 0) + (G.toolsMain.mcp || 0);
  const transcriptHours = sessions.reduce((a, s) => a + s.activeSeconds, 0) / 3600;
  const fromHistory = historyHours(history?.entries, sessions);
  const totalGap = transcriptHours + fromHistory.hours;
  // Per day means per day worked: days with a prompt in a transcript or in a history-only session.
  const workedDays = new Set([...promptDays, ...fromHistory.days]).size;
  const peak = G.hourPrompts.indexOf(Math.max(...G.hourPrompts));

  const stats = {
    schema: 1,
    period: { first, last, daysCovered, activeDays: promptDays.length, since: opts.since || null, until: opts.until || null },
    volume: { prompts: promptsTotal, sessions: sessions.filter((s) => s.prompts > 0).length, slashCommands: sum('slash'), interruptions: sum('interruptions'), compactions: sum('compactions'), commits: sum('commits') },
    hours: {
      total: Math.round(totalGap * 10) / 10,
      perDay: workedDays ? Math.round((totalGap / workedDays) * 10) / 10 : 0,
      fromTranscripts: Math.round(transcriptHours * 10) / 10,
      fromHistory: Math.round(fromHistory.hours * 10) / 10,
      historyFactor: Math.round(fromHistory.factor * 100) / 100,
      workedDays,
      coversFrom: [first, fromHistory.first].filter(Boolean).sort()[0] || null,
      wallClock: Math.round(wallClockHours(G.allUa) * 10) / 10,
      method: 'sum over sessions of gaps <= 10 min between consecutive user/assistant records, main and sub-agent timelines merged per session (parallel sessions add up), plus an estimate for sessions whose transcript is gone, from history.jsonl prompt gaps <= 30 min scaled by historyFactor; perDay divides by workedDays; wallClock merges transcript sessions into one timeline',
      turnDurationHours: Math.round((sum('turnMs') / 3.6e6) * 10) / 10,
    },
    peak: { hour: peak, hourly: G.hourPrompts, weekday: G.weekdayPrompts },
    streak: {
      longest, record,
      perDay: { start: first, counts },
    },
    tools: { method: 'main-session tool_use blocks only, deduped by tool_use id; every mcp__* tool is grouped as MCP; sub-agent calls are excluded (see totalAllAgents)', top: topTools, total: toolTotal, bashShare: pct(G.toolsMain.Bash || 0, toolTotal), totalAllAgents: Object.values(G.toolsAll).reduce((a, b) => a + b, 0) },
    models: { byMessages: models },
    subagents: { count: G.subagentFiles, perSession: sessions.filter((s) => s.prompts > 0).length ? Math.round((G.subagentFiles / sessions.filter((s) => s.prompts > 0).length) * 10) / 10 : 0 },
    skills: publicNames(G.skills, isAnthropicSkill),
    commands: publicNames(G.commands, isBuiltinCommand),
    tokens: {
      input: tok.input, output: tok.output, cacheRead: tok.cacheRead, cacheCreation: tok.cacheCreation,
      total: tok.input + tok.output + tok.cacheRead + tok.cacheCreation, uniqueMessages: msgTotal,
      crossCheck: { sessionsCompared: both, dedupedTotal: dedupedTokens, costStateTotal: csTokens, diffPct: csTokens ? Math.round(((dedupedTokens - csTokens) / csTokens) * 10000) / 100 : null, windowed },
    },
    cost: { totalUSD: Math.round(cost * 100) / 100, byModel: Object.fromEntries(Object.entries(costByModel).map(([k, v]) => [k, Math.round(v * 100) / 100])), sessionsWithCost: sessions.filter((s) => s.cost).length },
    word: L.word,
    swears: L.swears,
    karma: L.karma,
    rmrf: sum('rmrf'),
    forcePush: sum('forcePush'),
    battle: battle ? battle.public : null,
    archetype: {
      ...arch,
      counters: { commits: sum('commits'), why: sum('why'), interruptions: sum('interruptions'), rubberPrompts: sum('rubber'), rmrf: sum('rmrf'), subagents: G.subagentFiles, agentsAuto: sum('agentsAuto'), agentsCustom: sum('agentsCustom'), workflowRuns: sum('workflowRuns'), delegationPrompts: sum('delegationPrompts'), longestPromptChars: Math.max(0, ...sessions.map((s) => s.longestPrompt)), lookups },
      person: Object.fromEntries(Object.entries(person).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
    },
    meta: { langSource, langPrompts: L.prompts, sessionFiles: G.files, ...(opts.meta || {}) },
  };
  if (includePrivate) {
    stats.private = {
      note: 'Contains personal text. Never share or send this section.',
      battle: battle ? battle.private : null,
      embarrassing: lang.pickEmbarrassing(promptsForLang, 30),
      commands: top(customOnly(G.commands, isBuiltinCommand), 50).map(([name, count]) => ({ name, count })),
      skills: top(customOnly(G.skills, isAnthropicSkill), 50).map(([name, count]) => ({ name, count })),
    };
  }
  return stats;
}

// Debug path for --calibrate: one "person" per main session with at least `minPrompts` prompts.
// Returns feature objects only (numbers), never names or text.
export async function calibrationPersons(opts, minPrompts = 15) {
  const G = await collectSessions(opts.root, opts, opts.debug);
  return G.sessions.filter((s) => s.prompts >= minPrompts).map((s) => buildPerson([s], G.subagentFiles));
}

// Claude Code deletes transcripts older than cleanupPeriodDays, and the default when it is unset is 30.
export const CLEANUP_DEFAULT_DAYS = 30;

export async function readCleanupDays(root) {
  try {
    const s = JSON.parse(await readFile(join(root, 'settings.json'), 'utf8'));
    return typeof s.cleanupPeriodDays === 'number' ? s.cleanupPeriodDays : CLEANUP_DEFAULT_DAYS;
  } catch {
    return CLEANUP_DEFAULT_DAYS;
  }
}
