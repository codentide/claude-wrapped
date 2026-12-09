// Low-level parsing: file discovery, streaming JSONL reader and record helpers.
// Claude Code log fields are internal and change between versions, so every accessor
// tolerates missing data and nothing here ever throws on a bad line.
import { createReadStream } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// Top-level record types we know about (anything else is reported by --debug).
export const KNOWN_TYPES = new Set([
  'user', 'assistant', 'system', 'attachment', 'cost-state', 'summary', 'mode', 'permission-mode',
  'session-owner', 'atis-latch', 'last-prompt', 'ai-title', 'custom-title', 'agent-name', 'tools-used',
  'file-history-snapshot', 'file-history-delta', 'queue-operation', 'progress', 'tag', 'pr-link',
]);
const SKIPPED_PREFIX = /^\{"type":\s*"(?:api-request|queue-operation)/;

// Counters for --debug. Cheap enough to always keep; only printed on demand.
export class DebugLog {
  constructor() {
    this.types = new Map();
    this.fields = new Map();
    this.badLines = 0;
    this.skipped = 0;
    this.files = 0;
  }
  bump(map, key) {
    map.set(key, (map.get(key) || 0) + 1);
  }
  report(write = (s) => process.stderr.write(s)) {
    const lines = [`[debug] files=${this.files} badLines=${this.badLines} skippedByDesign=${this.skipped}`];
    for (const [k, v] of [...this.types].sort((a, b) => b[1] - a[1])) lines.push(`[debug] unknown record type: ${k} x${v}`);
    for (const [k, v] of [...this.fields].sort((a, b) => b[1] - a[1])) lines.push(`[debug] unrecognized field: ${k} x${v}`);
    write(lines.join('\n') + '\n');
  }
}

// Stream a .jsonl file record by record. Skips api-request* / queue-operation lines
// before parsing (they carry multi-MB blobs) and counts malformed lines.
export async function* readJsonl(path, debug) {
  if (debug) debug.files++;
  let rl;
  try {
    rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line) continue;
      if (SKIPPED_PREFIX.test(line.slice(0, 60))) {
        if (debug) debug.skipped++;
        continue;
      }
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        if (debug) debug.badLines++;
        continue;
      }
      if (o && typeof o === 'object') yield o;
      else if (debug) debug.badLines++;
    }
  } catch (err) {
    if (debug) debug.bump(debug.fields, `file-read-error:${err.code || err.message}`);
  } finally {
    rl?.close();
  }
}

// Known top-level fields of user/assistant records; anything outside is logged in --debug.
const KNOWN_FIELDS = new Set([
  'parentUuid', 'isSidechain', 'promptId', 'type', 'message', 'uuid', 'timestamp', 'permissionMode', 'origin',
  'promptSource', 'turnOrigin', 'turnPosition', 'userType', 'entrypoint', 'cwd', 'sessionId', 'version', 'gitBranch',
  'isMeta', 'isCompactSummary', 'toolUseResult', 'sourceToolAssistantUUID', 'agentId', 'requestId', 'requestRef',
  'requestedModel', 'promptCacheRequested', 'advisorModel', 'effort', 'perTurnEffort', 'session_id', 'apiBlockIndex',
  'thinkingDurationMs', 'thinkingDisplay', 'toolInputStreamMs', 'wireToolInputs', 'isApiErrorMessage', 'error',
  'subtype', 'content', 'level', 'durationMs', 'slug', 'imagePasteIds', 'isVisibleInTranscriptOnly', 'attachment',
  'logicalParentUuid', 'compactMetadata', 'messageCount', 'isSnapshotUpdate', 'toolUseID', 'hookCount', 'hookInfos',
  'hookErrors', 'preventedContinuation', 'stopReason', 'hasOutput', 'isCompactBoundary', 'planContent', 'mcpMeta',
]);

export function noteRecord(o, debug) {
  if (!debug) return;
  if (!KNOWN_TYPES.has(o.type)) debug.bump(debug.types, String(o.type));
  else if (o.type === 'user' || o.type === 'assistant' || o.type === 'system') {
    for (const k of Object.keys(o)) if (!KNOWN_FIELDS.has(k)) debug.bump(debug.fields, `${o.type}.${k}`);
  }
}

// --- File discovery ------------------------------------------------------------------------
// Follows symlinks (claude profiles often link project dirs into another .claude) with a realpath guard.
async function walk(dir, out, depth = 0, visited = new Set(), follow = true) {
  let entries;
  try {
    const real = await realpath(dir);
    if (visited.has(real)) return;
    visited.add(real);
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    let isDir = e.isDirectory();
    let isFile = e.isFile();
    if (e.isSymbolicLink()) {
      if (!follow) continue;
      try {
        const st = await stat(p);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }
    if (isDir) {
      if (depth < 6) await walk(p, out, depth + 1, visited, follow);
    } else if (isFile && e.name.endsWith('.jsonl')) out.push(p);
  }
}

// Groups files by main session: <root>/projects/<dir>/<id>.jsonl plus everything under
// <root>/projects/<dir>/<id>/subagents/**/agent-*.jsonl (workflow journals are not agents).
export async function discoverSessions(root, { followSymlinks = true } = {}) {
  const projects = join(root, 'projects');
  const all = [];
  await walk(projects, all, 0, new Set(), followSymlinks);
  const sessions = new Map();
  const orphanSubs = [];
  for (const p of all) {
    const rel = p.slice(projects.length + 1).split('/');
    const name = rel[rel.length - 1];
    if (rel.length === 2) {
      sessions.set(`${rel[0]}/${name.slice(0, -6)}`, { main: p, subs: [] });
    } else if (rel.length >= 4 && rel[2] === 'subagents' && /^agent-.+\.jsonl$/.test(name)) {
      const s = sessions.get(`${rel[0]}/${rel[1]}`);
      if (s) s.subs.push(p);
      else orphanSubs.push({ key: `${rel[0]}/${rel[1]}`, p });
    }
  }
  // Sub-agent files whose main transcript was already cleaned up still count.
  for (const { key, p } of orphanSubs) {
    const s = sessions.get(key) || { main: null, subs: [] };
    s.subs.push(p);
    sessions.set(key, s);
  }
  return [...sessions.values()];
}

export async function fileExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

// --- Record helpers ---------------------------------------------------------------------------
export function promptText(o) {
  const c = o?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((b) => (b && b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ');
  return '';
}

// Real human prompts only (not meta, tool results, compaction summaries, or injected messages).
// Text Claude Code injects as a user record: command and bash tags, notices, continuation summaries.
const INJECTED = /^(<|\[(?!Request interrupted)|Caveat: |This session is being continued)/;

export function isHumanPrompt(o) {
  if (o.type !== 'user' || o.isMeta || o.isCompactSummary) return false;
  if ('toolUseResult' in o) return false;
  if ((o.origin?.kind ?? 'human') !== 'human') return false;
  if (o.promptSource === 'typed' || o.promptSource === 'queued') return true;
  if ('promptSource' in o) return false;
  // Older Claude Code versions do not write promptSource: keep plain typed text, drop tool results and injections.
  const c = o.message?.content;
  if (Array.isArray(c) && c.some((b) => b?.type === 'tool_result')) return false;
  const t = promptText(o).trim();
  return Boolean(t) && !INJECTED.test(t);
}

// Local calendar date (YYYY-MM-DD) and hour for an ISO timestamp.
export function localParts(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hour: d.getHours(),
    weekday: (d.getDay() + 6) % 7, // Monday = 0, like Python
    epoch: Math.floor(d.getTime() / 1000),
  };
}
