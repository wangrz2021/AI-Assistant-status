export const ROOMS = [
  { id: 'coordinator', name: 'Coordinator Hub', zh: '指挥与规划', badge: 'HUB', accent: '#8b5cf6' },
  { id: 'ui', name: 'UI Design', zh: 'UI 与设计', badge: 'UI', accent: '#fb7185' },
  { id: 'frontend', name: 'Frontend Dev', zh: '前端开发', badge: 'FE', accent: '#22d3ee' },
  { id: 'backend', name: 'Backend Dev', zh: '后端与数据', badge: 'BE', accent: '#34d399' },
  { id: 'audit', name: 'Audit & QA', zh: '审计与测试', badge: 'QA', accent: '#fbbf24' },
  { id: 'lounge', name: 'Lounge', zh: '待命与休息', badge: 'IDLE', accent: '#94a3b8' },
];

export const ROOM_MAP = Object.fromEntries(ROOMS.map((r) => [r.id, r]));

const SECRET_RE = /(sk-[a-zA-Z0-9_-]{10,}|ghp_[a-zA-Z0-9]{10,}|Bearer\s+[a-zA-Z0-9._-]{10,}|(?:api[_-]?key|token|password|secret)\s*[:=]\s*\S+)/gi;

export function sanitizeText(raw, maxLen = 72) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/\s+/g, ' ').replace(SECRET_RE, '[REDACTED]').trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function sanitizePath(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const norm = raw.replace(/\\/g, '/').replace(/^["']|["']$/g, '').trim();
  if (!norm) return '';
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 2) return sanitizeText(parts.join('/'), 56);
  return sanitizeText(parts.slice(-2).join('/'), 56);
}

function matchRoleHint(roleHint) {
  const s = (roleHint || '').toLowerCase();
  if (!s) return null;
  if (/(coord|plan|architect|manager|lead|orchestr|swarm|boss|research|product|\bpm\b)/.test(s)) {
    return { room: 'coordinator', confidence: 'high', reason: 'role' };
  }
  if (/(\bui\b|\bux\b|design|figma|visual|style|theme|brand|illustr|image)/.test(s)) {
    return { room: 'ui', confidence: 'high', reason: 'role' };
  }
  if (/(audit|review|security|\bqa\b|test|lint|verify|check|debug|perf|a11y)/.test(s)) {
    return { room: 'audit', confidence: 'high', reason: 'role' };
  }
  if (/(front|vue|react|next|svelte|astro|web|client|canvas|css|html|page|component)/.test(s)) {
    return { room: 'frontend', confidence: 'high', reason: 'role' };
  }
  if (/(back|server|api|db|sql|data|infra|devops|docker|deploy|auth|collector|worker|node|python)/.test(s)) {
    return { room: 'backend', confidence: 'high', reason: 'role' };
  }
  return null;
}

function matchToolAndTarget(toolName, targetPath, command) {
  const tool = (toolName || '').toLowerCase();
  const file = (targetPath || '').replace(/\\/g, '/').toLowerCase();
  const cmd = (command || '').toLowerCase();

  // High-signal orchestration tools
  if (/^(swarm|invoke_subagent|define_subagent|send_message|update_steps|ask_question|agent|task|todowrite|search_web|read_url|notion)/.test(tool)) {
    return { room: 'coordinator', confidence: 'high', reason: `tool:${toolName}` };
  }

  // High-signal UI / Design tools
  if (/(figma|image-generator|generate_image|shader|screenshot|lighthouse|a11y)/.test(tool)) {
    return { room: tool.includes('lighthouse') || tool.includes('a11y') ? 'audit' : 'ui', confidence: 'high', reason: `tool:${toolName}` };
  }

  // High-signal DB / Supabase tools
  if (/(supabase|sql|postgres|migration|database)/.test(tool)) {
    return { room: 'backend', confidence: 'high', reason: `tool:${toolName}` };
  }

  // Command inspection (run_command / bash / exec)
  if (cmd) {
    if (/(vitest|jest|pytest|playwright|cypress|eslint|tsc\b|typecheck|lint|audit|git\s+(diff|status|log)|--check|test\b)/.test(cmd)) {
      return { room: 'audit', confidence: 'high', reason: 'cmd:qa' };
    }
    if (/(vite|vue-tsc|next\s+dev|npm\s+run\s+(dev|build)|storybook|tailwind)/.test(cmd)) {
      return { room: 'frontend', confidence: 'medium', reason: 'cmd:fe' };
    }
    if (/(node\s+server|uvicorn|fastapi|flask|docker|psql|prisma|drizzle|curl|invoke-restmethod|python|cargo|go\s+run)/.test(cmd)) {
      return { room: 'backend', confidence: 'high', reason: 'cmd:be' };
    }
  }

  // File path / extension heuristics
  if (file) {
    const isWrite = /(edit|write|apply|create|patch|replace)/.test(tool);
    const conf = isWrite ? 'high' : 'medium';

    if (/(\.test\.|\.spec\.|__tests__|\/tests\/|\/e2e\/|eslint|tsconfig|security|audit)/.test(file)) {
      return { room: 'audit', confidence: conf, reason: 'path:audit' };
    }
    if (/(\.(css|scss|sass|less|svg|fig|png|jpg|jpeg|webp)$|\/(styles|design|theme|tokens|assets|icons)\/)/.test(file)) {
      return { room: 'ui', confidence: conf, reason: 'path:ui' };
    }
    if (/(\.(vue|tsx|jsx|svelte|astro|html)$|\/(components|views|pages|frontend|webview|engine|hooks|composables)\/|app\.(ts|js|vue)|main\.(ts|js))/.test(file)) {
      return { room: 'frontend', confidence: conf, reason: 'path:fe' };
    }
    if (/(\/(server|backend|api|db|database|migrations|routes|controllers|services|scripts|collectors)\/|\.(sql|py|go|rs|java|mjs|cjs|sh|ps1|cmd|dockerfile)$|package\.json|docker-compose)/.test(file)) {
      return { room: 'backend', confidence: conf, reason: 'path:be' };
    }
    if (/(\.md$|readme|plan|spec|prd|docs\/)/.test(file)) {
      return { room: 'coordinator', confidence: 'low', reason: 'path:docs' };
    }
  }

  // Generic read/search tools are low-confidence
  if (/(read|grep|glob|search|list|find|outline)/.test(tool)) {
    return { room: 'audit', confidence: 'low', reason: `tool:${toolName}` };
  }
  return null;
}

const HYSTERESIS_MS = 12_000;

export function classifyRoom({
  status,
  roleHint = '',
  toolName = '',
  targetPath = '',
  command = '',
  previousRoom = null,
  previousRoomAt = 0,
  now = Date.now(),
}) {
  // Idle or Done agents walk to Lounge; Waiting stays at desk with pulsing red alert!
  if (status === 'idle' || status === 'done') {
    return { room: 'lounge', changed: previousRoom !== 'lounge', reason: `status:${status}` };
  }

  const fromRole = matchRoleHint(roleHint);
  const fromTool = matchToolAndTarget(toolName, targetPath, command);
  const candidate = fromRole || fromTool;

  const hasValidPrev = previousRoom && previousRoom !== 'lounge' && ROOM_MAP[previousRoom];
  const withinCooldown = hasValidPrev && now - previousRoomAt < HYSTERESIS_MS;

  if (!candidate) {
    const fallback = hasValidPrev ? previousRoom : 'coordinator';
    return { room: fallback, changed: fallback !== previousRoom, reason: 'sticky-fallback' };
  }

  // Anti-jitter: don't bounce rooms on weak signals during cooldown
  if (withinCooldown && candidate.room !== previousRoom && candidate.confidence !== 'high') {
    return { room: previousRoom, changed: false, reason: 'hysteresis-hold' };
  }

  return {
    room: candidate.room,
    changed: candidate.room !== previousRoom,
    reason: candidate.reason,
  };
}

export function inferStatus({ ageMs, lastEventType = '', lastToolName = '', hasError = false }) {
  const tool = (lastToolName || '').toLowerCase();
  if (hasError && ageMs < 180_000) return 'error';
  if ((tool.includes('ask_question') || tool.includes('permission') || lastEventType === 'waiting') && ageMs < 300_000) {
    return 'waiting';
  }
  if (lastEventType === 'task_complete') {
    return ageMs < 180_000 ? 'done' : 'idle';
  }
  if (lastEventType === 'tool_use' || lastEventType === 'task_started') {
    if (ageMs < 75_000) return 'working';
    if (ageMs < 120_000) return 'thinking';
    return ageMs < 240_000 ? 'done' : 'idle';
  }
  if (lastEventType === 'thinking') {
    if (ageMs < 45_000) return 'thinking';
    return ageMs < 180_000 ? 'done' : 'idle';
  }
  if (ageMs < 20_000) return tool ? 'working' : 'thinking';
  if (ageMs < 180_000) return 'done';
  return 'idle';
}
