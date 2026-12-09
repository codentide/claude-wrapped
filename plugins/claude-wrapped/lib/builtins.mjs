// Allowlist for the public `commands` / `skills` sections of stats.json.
// Only names shipped with Claude Code / by Anthropic may appear in the default output.
// Anything else (custom skills, plugin skills like "x:y", user commands in ~/.claude/commands)
// can leak an employer or client name, so it is counted in aggregate and listed only under `private`.
// To extend: add the exact name here (lowercase, no leading slash). Plugin-qualified names are
// never public, except the Anthropic `anthropic-skills:<name>` form of a name already listed.

export const BUILTIN_COMMANDS = new Set([
  'add-dir', 'agents', 'bashes', 'bug', 'clear', 'compact', 'config', 'context', 'cost', 'doctor', 'effort', 'exit', 'export',
  'fast', 'help', 'hooks', 'ide', 'init', 'install-github-app', 'keybindings', 'login', 'logout', 'mcp', 'memory', 'model',
  'output-style', 'permissions', 'plan', 'plugin', 'pr-comments', 'privacy-settings', 'release-notes', 'rename', 'resume',
  'review', 'rewind', 'security-review', 'status', 'statusline', 'tasks', 'terminal-setup', 'theme', 'todos', 'upgrade',
  'usage', 'vim', 'quit', 'reload-plugins', 'skills', 'remote-control', 'sandbox', 'stats', 'copy', 'diff',
]);

export const ANTHROPIC_SKILLS = new Set([
  'update-config', 'keybindings-help', 'code-review', 'simplify', 'ship-local', 'ship', 'steward', 'fewer-permission-prompts',
  'loop', 'schedule', 'claude-api', 'workflow-authoring', 'run', 'plugin-authoring', 'init', 'security-review', 'claude-approvals',
  'skill-creator', 'docx', 'pdf', 'pptx', 'xlsx', 'docs', 'deep-research', 'google-workspace', 'import-memory', 'morning',
  'built-in-browser', 'chrome-browser', 'computer-use',
]);

const strip = (n) => String(n).replace(/^anthropic-skills:/, '');
export const isBuiltinCommand = (n) => BUILTIN_COMMANDS.has(String(n));
export const isAnthropicSkill = (n) => ANTHROPIC_SKILLS.has(strip(n));

// Sub-agent types that ship with Claude Code (or with the harness itself), compared lowercase.
// Claude spawns these on its own (Explore searches to save context, Plan, general-purpose for
// side research), so launching one says nothing about the user's habits: it counts as `agentsAuto`.
// Any other type without a namespace (a name from ~/.claude/agents or .claude/agents) was
// configured by the user, counts as `agentsCustom`, and is never printed in the default output.
// An Agent call without `subagent_type` runs general-purpose, so it is built-in too.
// Source: Claude Code docs ("Sub-agents", built-in sub-agents) plus the types seen in real logs.
// To extend: add the exact lowercase name here.
export const BUILTIN_AGENT_TYPES = new Set([
  'general-purpose', 'explore', 'plan', 'claude-code-guide', 'statusline-setup', 'output-style-setup',
  'bash', 'web-fetch', 'claude',
]);

// Plugin agents (`plugin:agent`) are launched by the plugin's own skills, not by a choice of the user,
// so they count as automatic too. Only agents the user defined (no namespace) count as deliberate.
export const isBuiltinAgentType = (t) => t == null || t === '' || String(t).includes(':') || BUILTIN_AGENT_TYPES.has(String(t).toLowerCase());
