import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOMS, classifyRoom, inferStatus, sanitizePath, sanitizeText } from './classifier.mjs';

const TAIL_BYTES = 128 * 1024;
const HEAD_BYTES = 32 * 1024;
const MAX_SESSION_AGE_MS = 45 * 24 * 3600 * 1000;
const EXTERNAL_TTL_MS = 10 * 60 * 1000;

const PROJECT_MARKERS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'README.md'];
const IGNORED_PATH_RE = /(\.gemini|\\appdata\\|\\temp\\|\\tmp\\|\\windows\\|\\program files|\\node_modules\\|\/\.gemini\/)/i;
const GENERIC_DIR_RE = /^(workspace|workplace|projects?|repos?|src|code|dev|temp|tmp|users|desktop|downloads|documents|home|appdata|local|roaming)$/i;
const TRIVIAL_PROMPT_RE = /^(继续|重试|好的|好|ok|okay|continue|retry|yes|y|go|\/compact|\/clear|\/status)[\s.!。！]*$/i;

const fileCache = new Map();
const projectMetaCache = new Map();
const roomMemory = new Map();
const externalAgents = new Map();
let liveEvents = [];
let subagentRegistryCache = { at: 0, bySubId: new Map(), parentWorkspaces: new Map() };

function uriToLocalPath(uri) {
  if (!uri || typeof uri !== 'string') return '';
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return '';
    }
  }
  return uri;
}

function getAgySubagentRegistry(agyDirs, now = Date.now()) {
  if (now - subagentRegistryCache.at < 3000) return subagentRegistryCache;
  const bySubId = new Map();
  const parentWorkspaces = new Map();

  for (const { dir, variant } of agyDirs) {
    if (!fs.existsSync(dir)) continue;
    let convDirs;
    try {
      convDirs = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of convDirs) {
      if (!ent.isDirectory()) continue;
      const parentConvId = ent.name;
      const subDir = path.join(dir, parentConvId, '.system_generated', 'subagents');
      if (!fs.existsSync(subDir)) continue;
      let files;
      try {
        files = fs.readdirSync(subDir);
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        try {
          const raw = fs.readFileSync(path.join(subDir, f), 'utf8');
          const j = JSON.parse(raw);
          const subConvId = String(j.conversationId || path.basename(f, '.json'));
          const workspacePaths = Array.isArray(j.workspaceUris)
            ? j.workspaceUris.map(uriToLocalPath).filter(Boolean)
            : [];
          const role = sanitizeText(String(j.subagentDescriptor?.role || ''), 40);
          const typeName = sanitizeText(String(j.subagentDescriptor?.typeName || ''), 24);
          bySubId.set(subConvId, {
            parentConvId,
            parentAgentId: `agy-${variant}-${parentConvId.slice(0, 8)}`,
            role,
            typeName,
            workspacePaths,
          });
          if (workspacePaths.length > 0 && !parentWorkspaces.has(parentConvId)) {
            parentWorkspaces.set(parentConvId, workspacePaths);
          }
        } catch {}
      }
    }
  }

  subagentRegistryCache = { at: now, bySubId, parentWorkspaces };
  return subagentRegistryCache;
}

function readChunkLines(filePath, fromStart, maxBytes) {
  let fd;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return [];
    const length = Math.min(st.size, maxBytes);
    const offset = fromStart ? 0 : Math.max(0, st.size - length);
    const buf = Buffer.allocUnsafe(length);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, length, offset);
    const text = buf.toString('utf8', 0, bytesRead);
    const lines = text.split(/\r?\n/);
    if (!fromStart && offset > 0 && lines.length > 1) lines.shift();
    if (fromStart && length < st.size && lines.length > 1) lines.pop();
    return lines.filter(Boolean);
  } catch {
    return [];
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function parseJsonSafe(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function parseArgObj(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    const parsed = parseJsonSafe(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  }
  return {};
}

function decodeAgyValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
    const parsed = parseJsonSafe(trimmed);
    if (parsed !== null) return parsed;
  }
  return trimmed;
}

function decodeAgyArgs(raw) {
  const obj = parseArgObj(raw);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = decodeAgyValue(v);
  }
  return out;
}

function cleanPreview(raw, maxLen = 68) {
  if (!raw || typeof raw !== 'string') return '';
  const stripped = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return sanitizeText(stripped, maxLen);
}

function extractUserRequest(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  const body = m ? m[1] : raw;
  const cleaned = cleanPreview(body, 64);
  if (!cleaned) return '';
  if (
    cleaned.startsWith('The following is the Codex agent history')
    || cleaned.startsWith('AGENTS.md instructions')
    || /\btoolu_[a-zA-Z0-9]+/.test(cleaned)
    || /^\{["']?risk/i.test(cleaned)
  ) {
    return '';
  }
  return cleaned;
}

function isSubstantiveTask(text) {
  return Boolean(text && text.length >= 2 && !TRIVIAL_PROMPT_RE.test(text));
}

function humanizeTool(tool, file, summary = '') {
  const cleanSum = cleanPreview(summary, 58);
  if (cleanSum) return cleanSum;
  const t = (tool || '').toLowerCase();
  const target = file || '';
  if (!t) return '';
  if (t.includes('ask_question') || t.includes('permission')) return target ? `等待确认 · ${target}` : '等待人工确认';
  if (/^(edit|write|apply_patch|replace|multi_replace)/.test(t) || t.includes('edit_file') || t.includes('write_file')) {
    return target ? `修改 ${target}` : `编辑代码 (${tool})`;
  }
  if (/^(read|view_file|cat)/.test(t) || t.includes('read_file')) {
    return target ? `阅读 ${target}` : `读取文件`;
  }
  if (/^(run_command|bash|exec|shell)/.test(t)) {
    return target ? `运行命令 · ${target}` : '执行终端命令';
  }
  if (/^(grep|glob|find|search|list_dir)/.test(t)) {
    return target ? `检索 ${target}` : '检索代码与文件';
  }
  if (t.includes('subagent') || t === 'agent' || t === 'swarm') {
    return '协调子智能体执行';
  }
  if (t.includes('browser') || t.includes('navigate') || t.includes('screenshot')) {
    return '浏览器交互与页面检查';
  }
  return target ? `${tool} · ${target}` : `调用 ${tool}`;
}

function formatActivityBubble({ status, focus, actionDesc, task, lastReply, tool, file }) {
  const workLine = focus || actionDesc || humanizeTool(tool, file);
  if (status === 'waiting') {
    return sanitizeText(`等待确认：${focus || actionDesc || task || '需要人工输入'}`, 76);
  }
  if (status === 'error') {
    return sanitizeText(`执行异常：${actionDesc || task || '请排查日志'}`, 76);
  }
  if (status === 'working') {
    return sanitizeText(workLine || task || '正在执行任务…', 76);
  }
  if (status === 'thinking') {
    return sanitizeText(focus ? `思考中：${focus}` : task ? `思考中：${task}` : '思考规划中…', 76);
  }
  if (status === 'done') {
    const doneDetail = lastReply || focus || task || actionDesc;
    return sanitizeText(doneDetail ? `已完成：${doneDetail}` : '本轮任务已完成', 76);
  }
  const lastDetail = task || focus || lastReply || actionDesc;
  return sanitizeText(lastDetail ? `上次：${lastDetail}` : '空闲待命中', 76);
}

function projectNameFromCwd(cwd) {
  if (!cwd || typeof cwd !== 'string') return '';
  const norm = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = norm.split('/').filter(Boolean);
  return sanitizeText(parts[parts.length - 1] || '', 36);
}

function readGitBranch(rootDir) {
  if (!rootDir) return '';
  try {
    const gitPath = path.join(rootDir, '.git');
    if (!fs.existsSync(gitPath)) return '';
    const st = fs.statSync(gitPath);
    let headFile = path.join(gitPath, 'HEAD');
    if (st.isFile()) {
      const refTxt = fs.readFileSync(gitPath, 'utf8').trim();
      const m = refTxt.match(/^gitdir:\s*(.+)$/i);
      if (!m) return '';
      headFile = path.resolve(rootDir, m[1].trim(), 'HEAD');
    }
    if (!fs.existsSync(headFile)) return '';
    const head = fs.readFileSync(headFile, 'utf8').trim();
    const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    if (refMatch) return sanitizeText(refMatch[1], 28);
    return head ? sanitizeText(head.slice(0, 8), 12) : '';
  } catch {
    return '';
  }
}

function inferProjectFromPath(rawPath, { requireMarker = false } = {}) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const cleaned = rawPath.trim().replace(/^["']|["']$/g, '').replace(/[;,.)]+$/, '');
  if (!cleaned || cleaned.length < 4 || IGNORED_PATH_RE.test(cleaned)) return null;
  if (!/^[A-Za-z]:[\\/]/.test(cleaned) && !cleaned.startsWith('/')) return null;

  const normalized = path.normalize(cleaned);
  const cacheKey = `${requireMarker ? 'm:' : 'a:'}${normalized}`;
  const cached = projectMetaCache.get(cacheKey);
  if (cached !== undefined) return cached;

  let cur = normalized;
  let exists = false;
  try {
    if (fs.existsSync(cur)) {
      exists = true;
      if (fs.statSync(cur).isFile()) cur = path.dirname(cur);
    } else {
      const parent = path.dirname(cur);
      if (parent && parent !== cur && fs.existsSync(parent)) {
        exists = true;
        cur = parent;
      }
    }
  } catch {
    exists = false;
  }

  if (!exists) {
    projectMetaCache.set(cacheKey, null);
    return null;
  }

  let bestRoot = '';
  let probe = cur;
  for (let depth = 0; depth < 7; depth++) {
    const parent = path.dirname(probe);
    if (!probe || parent === probe) break;
    let foundMarker = false;
    for (const marker of PROJECT_MARKERS) {
      try {
        if (fs.existsSync(path.join(probe, marker))) {
          foundMarker = true;
          break;
        }
      } catch {}
    }
    if (foundMarker) {
      bestRoot = probe;
      // Prefer innermost git/package root; stop as soon as .git is found
      if (fs.existsSync(path.join(probe, '.git'))) break;
    }
    probe = parent;
  }

  if (requireMarker && !bestRoot) {
    projectMetaCache.set(cacheKey, null);
    return null;
  }

  const rootDir = bestRoot || cur;
  const name = projectNameFromCwd(rootDir);
  if (!name || /^[A-Za-z]:$/.test(name) || GENERIC_DIR_RE.test(name)) {
    projectMetaCache.set(cacheKey, null);
    return null;
  }

  const result = {
    project: name,
    branch: readGitBranch(rootDir),
  };
  projectMetaCache.set(cacheKey, result);
  if (projectMetaCache.size > 300) {
    const oldest = projectMetaCache.keys().next().value;
    if (oldest) projectMetaCache.delete(oldest);
  }
  return result;
}

function inferProjectFromPaths(paths, options = {}) {
  for (const p of paths) {
    const res = inferProjectFromPath(p, options);
    if (res && res.project) return res;
  }
  return { project: '', branch: '' };
}

function extractWindowsPathsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/[A-Za-z]:\\[^\r\n"'<>|*?\t]+/g) || [];
  const results = [];
  for (const m of matches) {
    const trimmed = m.trim().replace(/[;,.)]+$/, '');
    if (trimmed.length >= 6 && !IGNORED_PATH_RE.test(trimmed)) {
      results.push(trimmed);
    }
  }
  return results;
}

function listRecentFiles(rootDir, matcher, maxDepth, limit) {
  const results = [];
  if (!fs.existsSync(rootDir)) return results;
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === '.git') continue;
        walk(full, depth + 1);
      } else if (ent.isFile() && matcher(ent.name, full)) {
        try {
          const st = fs.statSync(full);
          results.push({ path: full, mtimeMs: st.mtimeMs, size: st.size });
        } catch {}
      }
    }
  }
  walk(rootDir, 0);
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, limit);
}

function cachedParse(fileInfo, parserFn) {
  const hit = fileCache.get(fileInfo.path);
  if (hit && hit.mtimeMs === fileInfo.mtimeMs && hit.size === fileInfo.size) {
    return hit.parsed;
  }
  const parsed = parserFn(fileInfo);
  fileCache.set(fileInfo.path, { mtimeMs: fileInfo.mtimeMs, size: fileInfo.size, parsed });
  if (fileCache.size > 120) {
    const oldestKey = fileCache.keys().next().value;
    if (oldestKey) fileCache.delete(oldestKey);
  }
  return parsed;
}

function parseAntigravityTranscript(fileInfo, variant, registry) {
  const headLines = readChunkLines(fileInfo.path, true, HEAD_BYTES);
  const tailLines = readChunkLines(fileInfo.path, false, TAIL_BYTES);

  const seenSteps = new Set();
  const objs = [];
  for (const line of [...headLines, ...tailLines]) {
    const obj = parseJsonSafe(line);
    if (!obj) continue;
    if (obj.step_index !== undefined) {
      if (seenSteps.has(obj.step_index)) continue;
      seenSteps.add(obj.step_index);
    }
    objs.push(obj);
  }
  objs.sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));

  const convId = path.basename(path.dirname(path.dirname(path.dirname(fileInfo.path))));
  const subMeta = registry?.bySubId?.get(convId) || null;
  const ownParentWorkspaces = registry?.parentWorkspaces?.get(convId) || [];
  let model = 'Gemini';
  let tokens = 0;
  let lastTool = '';
  let lastTarget = '';
  let lastCommand = '';
  let roleHint = subMeta?.role || subMeta?.typeName || '';
  let hasError = false;
  let lastEventType = '';
  let lastTs = fileInfo.mtimeMs;
  let hasSwarmActivity = false;
  let sawUserInput = false;
  let task = '';
  let focus = '';
  let lastActionDesc = '';
  let lastReply = '';
  const tailPaths = [];
  const headPaths = [];
  const tailStepFloor = tailLines.length > 0 ? (parseJsonSafe(tailLines[0])?.step_index ?? 0) : 0;
  const runningTasks = new Map();
  let lastPlannerHadDaemon = false;
  const history = [];

  for (const obj of objs) {
    const ts = obj.created_at ? Date.parse(obj.created_at) || lastTs : lastTs;
    if (ts > lastTs) lastTs = ts;
    const isTail = (obj.step_index ?? 0) >= tailStepFloor;
    const pathBucket = isTail ? tailPaths : headPaths;

    if (obj.type === 'USER_INPUT') {
      sawUserInput = true;
      hasError = false;
      lastEventType = 'thinking';
      const prompt = extractUserRequest(obj.content);
      if (isSubstantiveTask(prompt)) {
        task = prompt;
      } else if (!task && prompt) {
        task = prompt;
      }
      for (const p of extractWindowsPathsFromText(obj.content)) {
        pathBucket.push(p);
      }
    } else if (obj.type === 'SYSTEM_MESSAGE') {
      const contentStr = typeof obj.content === 'string' ? obj.content : '';
      const doneMatch = contentStr.match(/Task id "([^"]+)" (?:finished|was canceled)/i);
      if (doneMatch) {
        runningTasks.delete(doneMatch[1]);
      }
      if (contentStr.includes('All your background tasks have been stopped')) {
        runningTasks.clear();
      }
    } else if (obj.status === 'ERROR' || obj.type === 'ERROR_MESSAGE') {
      hasError = true;
      lastEventType = 'error';
    } else if (obj.type === 'PLANNER_RESPONSE') {
      hasError = false;
      if (obj.model) model = sanitizeText(String(obj.model), 32);
      const stepTokens = (Number(obj.input_tokens) || 0) + (Number(obj.cache_read_tokens) || 0) + (Number(obj.output_tokens) || 0);
      if (stepTokens > tokens) tokens = stepTokens;

      const calls = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
      if (calls.length > 0) {
        let isWaiting = false;
        lastPlannerHadDaemon = false;
        for (const tc of calls) {
          const tName = sanitizeText(String(tc.name || ''), 36);
          if (!tName) continue;
          const args = decodeAgyArgs(tc.args || tc.arguments);

          if (tName === 'update_focus' && typeof args.focus === 'string' && args.focus.trim()) {
            focus = cleanPreview(args.focus, 64);
            history.push({ ts, action: `阶段：${focus}` });
            continue;
          }
          if (tName === 'update_steps' && Array.isArray(args.steps)) {
            const curStep = args.steps.find((s) => s && s.status === 'in_progress');
            if (curStep && curStep.title) {
              focus = cleanPreview(String(curStep.title), 64);
            }
            continue;
          }
          if (tName === 'run_command' && (args.IsDaemon === true || args.IsDaemon === 'true')) {
            lastPlannerHadDaemon = true;
          }

          const rawPath = args.Path || args.path || args.TargetFile || args.AbsolutePath || args.DirectoryPath || args.SearchPath || args.Cwd || args.cwd || '';
          const rawCmd = args.CommandLine || args.command || '';
          const rawSummary = args.toolSummary || args.Description || '';
          const rawRole = args.Role || args.TypeName || '';

          if (typeof rawPath === 'string' && rawPath) {
            pathBucket.push(rawPath);
            lastTarget = sanitizePath(rawPath);
          }
          if (typeof rawCmd === 'string' && rawCmd) {
            for (const p of extractWindowsPathsFromText(rawCmd)) pathBucket.push(p);
            lastCommand = sanitizeText(rawCmd, 64);
          }
          if (typeof rawRole === 'string' && rawRole) roleHint = sanitizeText(rawRole, 32);
          if (tName === 'swarm' || tName === 'invoke_subagent') hasSwarmActivity = true;
          if (tName === 'ask_question') isWaiting = true;

          lastTool = tName;
          lastActionDesc = humanizeTool(tName, lastTarget, typeof rawSummary === 'string' ? rawSummary : '');
          history.push({ ts, action: lastActionDesc || (lastTarget ? `${tName} · ${lastTarget}` : tName) });
        }
        lastEventType = isWaiting ? 'waiting' : 'tool_use';
      } else {
        // If a non-daemon background task is still running, this reply is an interim progress update, NOT task completion!
        const hasLiveBgTask = Array.from(runningTasks.values()).some((startedAt) => ts - startedAt < 15 * 60 * 1000);
        if (hasLiveBgTask) {
          lastEventType = 'tool_use';
          if (typeof obj.content === 'string' && obj.content.trim()) {
            focus = cleanPreview(obj.content, 68);
          }
        } else {
          lastEventType = 'task_complete';
          if (typeof obj.content === 'string' && obj.content.trim()) {
            lastReply = cleanPreview(obj.content, 68);
          }
        }
      }
    } else if (obj.type === 'GENERIC') {
      const contentStr = typeof obj.content === 'string' ? obj.content : '';
      const bgMatch = contentStr.match(/Tool is running as a background task with task id:\s*([^\s\r\n]+)/i);
      if (obj.status === 'RUNNING' && bgMatch && !lastPlannerHadDaemon) {
        runningTasks.set(bgMatch[1], ts);
        lastEventType = 'tool_use';
      } else if (lastEventType === 'tool_use' && runningTasks.size === 0) {
        lastEventType = 'thinking';
      }
    }
  }

  // Resolve project: explicit workspaceUris first; otherwise require a real project root marker from recent tail paths (never generic folders like workplace/Temp)
  const explicitWorkspaces = [...(subMeta?.workspacePaths || []), ...ownParentWorkspaces];
  let projInfo = inferProjectFromPaths(explicitWorkspaces, { requireMarker: false });
  if (!projInfo.project) {
    projInfo = inferProjectFromPaths([...tailPaths].reverse(), { requireMarker: true });
  }
  if (!projInfo.project && objs.length < 40) {
    projInfo = inferProjectFromPaths([...headPaths].reverse(), { requireMarker: true });
  }
  const hasActiveBgTask = Array.from(runningTasks.values()).some((startedAt) => Date.now() - startedAt < 15 * 60 * 1000);
  if (hasActiveBgTask) {
    lastEventType = 'tool_use';
    lastTs = Math.max(lastTs, Date.now() - 5000);
  }
  const isSubagent = Boolean(subMeta) || !sawUserInput;
  if (isSubagent && !roleHint) {
    roleHint = lastTool.includes('browser') || lastReply.toLowerCase().includes('verification')
      ? 'Browser QA'
      : 'Subagent';
  }

  const labelPrefix = variant === 'cli' ? 'CLI' : isSubagent ? 'Sub' : 'App';
  const displayName = subMeta?.role
    ? `AGY · ${sanitizeText(subMeta.role, 26)}`
    : `AGY · ${labelPrefix} #${convId.slice(0, 4)}`;
  return {
    id: `agy-${variant}-${convId.slice(0, 8)}`,
    name: displayName,
    engine: 'antigravity',
    model,
    roleHint,
    tool: lastTool,
    file: lastTarget,
    command: lastCommand,
    task: task || focus || (subMeta?.role ? `${subMeta.role} (${subMeta.typeName || 'subagent'})` : ''),
    focus,
    actionDesc: lastActionDesc,
    lastReply,
    hasError,
    lastEventType,
    lastTs,
    tokens,
    contextPct: Math.min(99, Math.round((tokens / 200_000) * 100)),
    project: projInfo.project,
    branch: projInfo.branch,
    parentId: subMeta?.parentAgentId || null,
    isSwarmLead: hasSwarmActivity,
    history: history.slice(-8).reverse(),
  };
}

function parseClaudeSession(fileInfo) {
  const headLines = readChunkLines(fileInfo.path, true, 16 * 1024);
  const tailLines = readChunkLines(fileInfo.path, false, TAIL_BYTES);
  const slugDir = path.basename(path.dirname(fileInfo.path));
  const sessionShort = path.basename(fileInfo.path, '.jsonl').slice(0, 8);

  let model = 'Claude Code';
  let tokens = 0;
  let lastTool = '';
  let lastTarget = '';
  let lastCommand = '';
  let roleHint = '';
  let hasError = false;
  let lastEventType = '';
  let lastTs = fileInfo.mtimeMs;
  let cwd = '';
  let branch = '';
  let isSidechain = false;
  let parentId = null;
  let task = '';
  let lastActionDesc = '';
  let lastReply = '';
  const history = [];

  for (const line of headLines) {
    const obj = parseJsonSafe(line);
    if (!obj) continue;
    if (obj.cwd) cwd = obj.cwd;
    if (obj.gitBranch) branch = sanitizeText(String(obj.gitBranch), 28);
    if (obj.isSidechain) isSidechain = true;
    if (obj.type === 'user' && typeof obj.message?.content === 'string') {
      const prompt = extractUserRequest(obj.message.content);
      if (isSubstantiveTask(prompt) && !task) task = prompt;
    }
  }

  for (const line of tailLines) {
    const obj = parseJsonSafe(line);
    if (!obj) continue;
    const ts = obj.timestamp ? Date.parse(obj.timestamp) || lastTs : lastTs;
    if (ts > lastTs) lastTs = ts;
    if (obj.cwd) cwd = obj.cwd;
    if (obj.gitBranch) branch = sanitizeText(String(obj.gitBranch), 28);
    if (obj.isSidechain) isSidechain = true;
    if (obj.requestedModel) model = sanitizeText(String(obj.requestedModel), 32);
    if (obj.isApiErrorMessage || obj.error) {
      hasError = true;
      lastEventType = 'error';
    }

    if (obj.type === 'user') {
      hasError = false;
      lastEventType = 'thinking';
      if (typeof obj.message?.content === 'string') {
        const prompt = extractUserRequest(obj.message.content);
        if (isSubstantiveTask(prompt)) task = prompt;
      }
    } else if (obj.type === 'system' && ['turn_duration', 'stop_hook_summary', 'away_summary'].includes(obj.subtype)) {
      hasError = false;
      lastEventType = 'task_complete';
    } else if (obj.type === 'assistant' && obj.message) {
      hasError = false;
      if (obj.message.model) model = sanitizeText(String(obj.message.model), 32);
      const u = obj.message.usage;
      if (u) {
        const cur = (Number(u.input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.output_tokens) || 0);
        if (cur > tokens) tokens = cur;
      }
      const blocks = Array.isArray(obj.message.content) ? obj.message.content : [];
      let foundTool = false;
      let isWaiting = false;
      for (const b of blocks) {
        if (b && b.type === 'tool_use') {
          foundTool = true;
          const tName = sanitizeText(String(b.name || ''), 36);
          const inp = b.input && typeof b.input === 'object' ? b.input : {};
          lastTool = tName;
          const rawPath = inp.file_path || inp.path || inp.pattern || '';
          const rawCmd = inp.command || '';
          const rawDesc = inp.description || '';
          const rawRole = inp.subagent_type || '';
          if (rawPath) lastTarget = sanitizePath(String(rawPath));
          if (rawCmd) lastCommand = sanitizeText(String(rawCmd), 64);
          if (rawRole) roleHint = sanitizeText(String(rawRole), 32);
          if (tName.toLowerCase().includes('ask') || tName.toLowerCase().includes('permission')) isWaiting = true;
          lastActionDesc = humanizeTool(tName, lastTarget, typeof rawDesc === 'string' ? rawDesc : '');
          history.push({ ts, action: lastActionDesc || (lastTarget ? `${tName} · ${lastTarget}` : tName) });
        } else if (b && b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          lastReply = cleanPreview(b.text, 68);
        }
      }
      if (foundTool) {
        lastEventType = isWaiting ? 'waiting' : 'tool_use';
      } else if (obj.message.stop_reason === 'end_turn' || lastReply) {
        lastEventType = 'task_complete';
      } else {
        lastEventType = 'thinking';
      }
    }
  }

  const inferred = cwd ? inferProjectFromPath(cwd) : null;
  const project = inferred?.project || projectNameFromCwd(cwd) || sanitizeText(slugDir.slice(-24), 24);
  const resolvedBranch = branch || inferred?.branch || '';

  return {
    id: `claude-${sessionShort}`,
    name: isSidechain ? `Claude Sub · ${sessionShort.slice(0, 4)}` : `Claude · ${project || sessionShort.slice(0, 4)}`,
    engine: 'claude',
    model,
    roleHint: isSidechain ? (roleHint || 'subagent') : roleHint,
    tool: lastTool,
    file: lastTarget,
    command: lastCommand,
    task,
    focus: '',
    actionDesc: lastActionDesc,
    lastReply,
    hasError,
    lastEventType,
    lastTs,
    tokens,
    contextPct: Math.min(99, Math.round((tokens / 200_000) * 100)),
    project,
    branch: resolvedBranch,
    isSidechain,
    parentId,
    history: history.slice(-8).reverse(),
  };
}

function extractCodexText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  for (const item of content) {
    if (item && typeof item.text === 'string' && item.text.trim()) return item.text;
  }
  return '';
}

function parseCodexSession(fileInfo) {
  const headLines = readChunkLines(fileInfo.path, true, HEAD_BYTES);
  const tailLines = readChunkLines(fileInfo.path, false, TAIL_BYTES);
  const baseShort = path.basename(fileInfo.path, '.jsonl').slice(-8);

  let sessionId = baseShort;
  let model = 'Codex CLI';
  let tokens = 0;
  let contextWin = 200_000;
  let lastTool = '';
  let lastTarget = '';
  let lastCommand = '';
  let hasError = false;
  let lastEventType = '';
  let lastTs = fileInfo.mtimeMs;
  let cwd = '';
  let branch = '';
  let parentThreadId = null;
  let task = '';
  let lastActionDesc = '';
  let lastReply = '';
  const history = [];

  for (const line of headLines) {
    const obj = parseJsonSafe(line);
    if (!obj || !obj.payload) continue;
    if (obj.type === 'session_meta') {
      if (obj.payload.session_id) sessionId = String(obj.payload.session_id).slice(0, 8);
      if (obj.payload.cwd) cwd = obj.payload.cwd;
      if (obj.payload.git?.branch) branch = sanitizeText(String(obj.payload.git.branch), 28);
      if (obj.payload.parent_thread_id) parentThreadId = `codex-${String(obj.payload.parent_thread_id).slice(0, 8)}`;
      if (obj.payload.context_window) contextWin = Number(obj.payload.context_window) || contextWin;
    }
  }

  for (const line of tailLines) {
    const obj = parseJsonSafe(line);
    if (!obj) continue;
    const ts = obj.timestamp ? Date.parse(obj.timestamp) || lastTs : lastTs;
    if (ts > lastTs) lastTs = ts;
    const p = obj.payload || {};

    if (obj.type === 'turn_context') {
      if (p.model) model = sanitizeText(String(p.model), 32);
      if (p.cwd) cwd = p.cwd;
    } else if (obj.type === 'token_usage_record') {
      if (p.model) model = sanitizeText(String(p.model), 32);
      const u = p.thread_token_usage || p.turn_token_usage || p.usage || {};
      const total = Number(u.total_tokens) || (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0);
      if (total > tokens) tokens = total;
    } else if (obj.type === 'event_msg') {
      if (p.type === 'task_started') lastEventType = 'task_started';
      else if (p.type === 'task_complete') {
        lastEventType = 'task_complete';
        hasError = false;
      } else if (p.type === 'item_completed') {
        if (lastEventType !== 'task_complete') lastEventType = 'tool_use';
      } else if (p.type === 'user_message' && p.message) {
        const prompt = extractUserRequest(String(p.message));
        if (isSubstantiveTask(prompt)) task = prompt;
        lastEventType = 'thinking';
      } else if (p.type === 'agent_message' && p.message) {
        lastReply = cleanPreview(String(p.message), 68);
      }
    } else if (obj.type === 'response_item') {
      if (p.type === 'function_call' || p.type === 'custom_tool_call') {
        lastEventType = 'tool_use';
        hasError = false;
        const tName = sanitizeText(String(p.name || p.tool_name || 'tool_call'), 36);
        const args = parseArgObj(p.arguments || p.input);
        lastTool = tName;
        const rawPath = args.path || args.file_path || args.workdir || '';
        const rawCmd = args.cmd || args.command || '';
        if (rawPath) lastTarget = sanitizePath(String(rawPath));
        if (rawCmd) lastCommand = sanitizeText(String(rawCmd), 64);
        lastActionDesc = humanizeTool(tName, lastTarget);
        history.push({ ts, action: lastActionDesc || (lastTarget ? `${tName} · ${lastTarget}` : tName) });
      } else if (p.type === 'message') {
        const txt = extractCodexText(p.content);
        if (p.role === 'user') {
          const prompt = extractUserRequest(txt);
          if (isSubstantiveTask(prompt)) task = prompt;
        } else if (p.role === 'assistant' && txt) {
          const preview = cleanPreview(txt, 68);
          if (preview && !/^\{["']?risk/i.test(preview)) lastReply = preview;
          lastEventType = 'task_complete';
          hasError = false;
        }
      } else if (p.type === 'reasoning') {
        if (lastEventType !== 'task_complete') lastEventType = 'thinking';
      }
    }
  }

  const inferred = cwd ? inferProjectFromPath(cwd) : null;
  const project = inferred?.project || projectNameFromCwd(cwd) || '';
  const resolvedBranch = branch || inferred?.branch || '';

  const suffix = baseShort.slice(-4);
  return {
    id: `codex-${baseShort}`,
    name: project ? `Codex · ${project} #${suffix}` : `Codex · #${suffix}`,
    engine: 'codex',
    model,
    roleHint: parentThreadId ? 'worker' : '',
    tool: lastTool,
    file: lastTarget,
    command: lastCommand,
    task,
    focus: '',
    actionDesc: lastActionDesc,
    lastReply,
    hasError,
    lastEventType,
    lastTs,
    tokens,
    contextPct: Math.min(99, Math.round((tokens / contextWin) * 100)),
    project,
    branch: resolvedBranch,
    parentId: parentThreadId,
    history: history.slice(-8).reverse(),
  };
}

export function ingestExternalEvent(payload = {}) {
  const now = Date.now();
  const id = sanitizeText(String(payload.id || `ext-${now}`), 48);
  const engine = ['antigravity', 'claude', 'codex', 'custom'].includes(payload.engine)
    ? payload.engine
    : 'custom';

  const prev = externalAgents.get(id);
  const record = {
    id,
    name: sanitizeText(String(payload.name || prev?.name || `Agent ${id.slice(0, 6)}`), 36),
    engine,
    model: sanitizeText(String(payload.model || prev?.model || 'Custom API'), 32),
    roleHint: sanitizeText(String(payload.role || payload.room || prev?.roleHint || ''), 32),
    explicitRoom: payload.room && ROOMS.some((r) => r.id === payload.room) ? payload.room : null,
    statusOverride: ['working', 'thinking', 'waiting', 'done', 'idle', 'error'].includes(payload.status) ? payload.status : null,
    tool: sanitizeText(String(payload.tool || prev?.tool || ''), 36),
    file: sanitizePath(String(payload.file || prev?.file || '')),
    command: sanitizeText(String(payload.command || ''), 64),
    task: sanitizeText(String(payload.task || prev?.task || ''), 64),
    bubble: sanitizeText(String(payload.bubble || ''), 76),
    tokens: Number(payload.tokens) || prev?.tokens || 0,
    contextPct: Math.min(99, Math.max(0, Number(payload.contextPct) || prev?.contextPct || 0)),
    parentId: payload.parentId ? sanitizeText(String(payload.parentId), 48) : prev?.parentId || null,
    project: sanitizeText(String(payload.project || prev?.project || 'Webhook'), 36),
    branch: sanitizeText(String(payload.branch || prev?.branch || ''), 28),
    lastTs: now,
    history: [
      { ts: now, action: sanitizeText(String(payload.bubble || payload.tool || 'status update'), 64) },
      ...(prev?.history || []),
    ].slice(0, 8),
  };

  externalAgents.set(id, record);
  return record;
}

export function collectLiveSnapshot(now = Date.now()) {
  const home = os.homedir();
  const agyDesktopDir = path.join(home, '.gemini', 'antigravity', 'brain');
  const agyCliDir = path.join(home, '.gemini', 'antigravity-cli', 'brain');
  const claudeDir = path.join(home, '.claude', 'projects');
  const codexDir = path.join(home, '.codex', 'sessions');

  const agyRegistry = getAgySubagentRegistry([
    { dir: agyDesktopDir, variant: 'app' },
    { dir: agyCliDir, variant: 'cli' },
  ], now);

  const agyFiles = [
    ...listRecentFiles(agyDesktopDir, (n) => n === 'transcript.jsonl', 4, 12).map((f) => ({ ...f, variant: 'app' })),
    ...listRecentFiles(agyCliDir, (n) => n === 'transcript.jsonl', 4, 6).map((f) => ({ ...f, variant: 'cli' })),
  ].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 14);

  const claudeFiles = listRecentFiles(claudeDir, (n) => n.endsWith('.jsonl'), 3, 6);
  const codexFiles = listRecentFiles(codexDir, (n) => n.endsWith('.jsonl'), 4, 4);

  // Prune expired external agents
  for (const [id, rec] of externalAgents.entries()) {
    if (now - rec.lastTs > EXTERNAL_TTL_MS) externalAgents.delete(id);
  }

  const rawItems = [
    ...agyFiles.map((f) => cachedParse(f, (fi) => parseAntigravityTranscript(fi, f.variant, agyRegistry))),
    ...claudeFiles.map((f) => cachedParse(f, parseClaudeSession)),
    ...codexFiles.map((f) => cachedParse(f, parseCodexSession)),
    ...Array.from(externalAgents.values()),
  ].filter((item) => item && now - item.lastTs <= MAX_SESSION_AGE_MS);

  // Second pass: inherit project & branch from parent agent for any subagent still missing workspace metadata
  const rawById = new Map(rawItems.map((it) => [it.id, it]));
  for (const item of rawItems) {
    if (item.parentId && (!item.project || !item.branch)) {
      const parent = rawById.get(item.parentId);
      if (parent) {
        if (!item.project && parent.project) item.project = parent.project;
        if (!item.branch && parent.branch) item.branch = parent.branch;
      }
    }
  }

  const agents = rawItems.map((item) => {
    const ageMs = Math.max(0, now - item.lastTs);
    const status = item.statusOverride || inferStatus({
      ageMs,
      lastEventType: item.lastEventType,
      lastToolName: item.tool,
      hasError: item.hasError,
    });

    const mem = roomMemory.get(item.id) || { room: null, changedAt: 0 };
    let room;
    let changed = false;

    if (item.explicitRoom && status !== 'idle' && status !== 'done') {
      room = item.explicitRoom;
      changed = room !== mem.room;
    } else {
      const res = classifyRoom({
        status,
        roleHint: item.roleHint,
        toolName: item.tool,
        targetPath: item.file,
        command: item.command,
        previousRoom: mem.room,
        previousRoomAt: mem.changedAt,
        now,
      });
      room = res.room;
      changed = res.changed;
    }

    const bubble = item.bubble || formatActivityBubble({
      status,
      focus: item.focus,
      actionDesc: item.actionDesc,
      task: item.task,
      lastReply: item.lastReply,
      tool: item.tool,
      file: item.file,
    });

    if (changed || !mem.room) {
      if (mem.room && mem.room !== room) {
        const zh = ROOMS.find((r) => r.id === room)?.zh || room;
        liveEvents.unshift({
          id: `live-${now}-${item.id}`,
          ts: now,
          engine: item.engine,
          agentName: item.name,
          fromRoom: mem.room,
          toRoom: room,
          summary: `进入 ${zh}：${bubble}`,
        });
        if (liveEvents.length > 30) liveEvents = liveEvents.slice(0, 30);
      }
      roomMemory.set(item.id, { room, changedAt: now });
    }

    return {
      id: item.id,
      name: item.name,
      engine: item.engine,
      model: item.model,
      room,
      role: item.roleHint || ROOMS.find((r) => r.id === room)?.zh || 'Agent',
      status,
      tool: item.tool || '',
      file: item.file || '',
      task: item.task || '',
      bubble,
      parentId: item.parentId || null,
      contextPct: item.contextPct || 0,
      tokens: item.tokens || 0,
      updatedAt: item.lastTs,
      project: item.project || '',
      branch: item.branch || '',
      history: (item.history || []).map((h) => ({ ...h, room })),
    };
  });

  const statusWeight = { waiting: 0, error: 1, working: 2, thinking: 3, done: 4, idle: 5 };
  agents.sort((a, b) => (statusWeight[a.status] - statusWeight[b.status]) || (b.updatedAt - a.updatedAt));

  const activeAgents = agents.filter((a) => a.status === 'working' || a.status === 'thinking' || a.status === 'waiting');
  const hasSwarmLead = rawItems.some((r) => r.isSwarmLead && now - r.lastTs < 120_000);
  const swarmActive = activeAgents.length >= 4 || (hasSwarmLead && activeAgents.length >= 2);

  const handoffCounts = new Map();
  for (const a of activeAgents) {
    if (a.room !== 'coordinator' && a.room !== 'lounge') {
      handoffCounts.set(a.room, (handoffCounts.get(a.room) || 0) + 1);
    }
  }
  const handoffs = Array.from(handoffCounts.entries()).map(([toRoom, count]) => ({
    id: `live-h-${toRoom}`,
    fromRoom: 'coordinator',
    toRoom,
    count,
    active: swarmActive || count > 0,
  }));

  const doneRatio = agents.length
    ? Math.round((agents.filter((a) => a.status === 'done' || a.status === 'idle').length / agents.length) * 100)
    : 0;

  return {
    mode: 'live',
    swarmActive,
    swarmProgress: swarmActive ? Math.max(15, 100 - doneRatio) : doneRatio,
    agents,
    handoffs,
    events: liveEvents.slice(0, 20),
    sources: {
      antigravity: {
        detected: fs.existsSync(agyDesktopDir) || fs.existsSync(agyCliDir),
        sessions: agents.filter((a) => a.engine === 'antigravity').length,
      },
      claude: {
        detected: fs.existsSync(claudeDir),
        sessions: agents.filter((a) => a.engine === 'claude').length,
      },
      codex: {
        detected: fs.existsSync(codexDir),
        sessions: agents.filter((a) => a.engine === 'codex').length,
      },
      custom: {
        detected: externalAgents.size > 0,
        sessions: agents.filter((a) => a.engine === 'custom').length,
      },
    },
  };
}
