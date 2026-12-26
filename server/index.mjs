import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { ROOMS } from './classifier.mjs';
import { collectLiveSnapshot, ingestExternalEvent } from './collectors.mjs';
import { getSimulatedSnapshot } from './simulator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4789);
const OPEN_APP = process.argv.includes('--open-app');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

let currentMode = 'live'; // 'live' | 'normal' | 'swarm'

function getServerStats() {
  const mem = process.memoryUsage();
  return {
    pid: process.pid,
    rssMb: +(mem.rss / 1048576).toFixed(1),
    heapUsedMb: +(mem.heapUsed / 1048576).toFixed(1),
    uptimeSec: Math.round(process.uptime()),
  };
}

function buildSnapshot(modeOverride) {
  const mode = ['live', 'normal', 'swarm'].includes(modeOverride) ? modeOverride : currentMode;
  const now = Date.now();
  const payload = mode === 'live' ? collectLiveSnapshot(now) : getSimulatedSnapshot(mode, now);

  const roomCounts = Object.fromEntries(ROOMS.map((r) => [r.id, 0]));
  for (const a of payload.agents) {
    if (roomCounts[a.room] !== undefined) roomCounts[a.room] += 1;
  }

  return {
    timestamp: now,
    rooms: ROOMS,
    roomCounts,
    server: getServerStats(),
    ...payload,
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 32 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  const cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  let target = path.resolve(DIST_DIR, rel);

  if (!target.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(target)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend not built yet. Run `npm run build` first.');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, mode: currentMode, ...getServerStats() });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/snapshot') {
    const modeParam = url.searchParams.get('mode');
    sendJson(res, 200, buildSnapshot(modeParam));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/mode') {
    try {
      const body = await readJsonBody(req);
      if (!['live', 'normal', 'swarm'].includes(body.mode)) {
        sendJson(res, 400, { error: 'mode must be live, normal, or swarm' });
        return;
      }
      currentMode = body.mode;
      const snap = buildSnapshot();
      broadcastSnapshot(snap);
      sendJson(res, 200, { ok: true, mode: currentMode, snapshot: snap });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/event') {
    try {
      const body = await readJsonBody(req);
      const agent = ingestExternalEvent(body);
      if (currentMode === 'live') {
        broadcastSnapshot(buildSnapshot('live'));
      }
      sendJson(res, 200, { ok: true, id: agent.id });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (req.method === 'GET') {
    serveStatic(url.pathname, res);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastSnapshot(snapshot) {
  if (wss.clients.size === 0) return;
  const msg = JSON.stringify({ type: 'snapshot', data: snapshot });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'snapshot', data: buildSnapshot() }));
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'set_mode' && ['live', 'normal', 'swarm'].includes(msg.mode)) {
        currentMode = msg.mode;
        broadcastSnapshot(buildSnapshot());
      }
    } catch {}
  });
});

// Event-driven file watchers (aligned with pixel-agents / observability hooks) for ~150ms live push
let watchDebounceTimer = null;
function scheduleLivePush() {
  if (currentMode !== 'live' || wss.clients.size === 0) return;
  if (watchDebounceTimer) return;
  watchDebounceTimer = setTimeout(() => {
    watchDebounceTimer = null;
    if (currentMode === 'live' && wss.clients.size > 0) {
      broadcastSnapshot(buildSnapshot('live'));
    }
  }, 150);
}

function startTranscriptWatchers() {
  const home = os.homedir();
  const watchRoots = [
    path.join(home, '.gemini', 'antigravity', 'brain'),
    path.join(home, '.gemini', 'antigravity-cli', 'brain'),
    path.join(home, '.claude', 'projects'),
    path.join(home, '.codex', 'sessions'),
  ];
  for (const dir of watchRoots) {
    if (!fs.existsSync(dir)) continue;
    try {
      const watcher = fs.watch(dir, { recursive: true }, (_eventType, filename) => {
        if (!filename || /\.(jsonl|json)$/i.test(String(filename))) {
          scheduleLivePush();
        }
      });
      watcher.on('error', () => {});
    } catch {
      // Fallback to 1s heartbeat ticker below
    }
  }
}

startTranscriptWatchers();

// Low-CPU heartbeat ticker: updates relative freshness and fallback state transitions
setInterval(() => {
  if (wss.clients.size === 0) return;
  broadcastSnapshot(buildSnapshot());
}, 1000);

function openStandaloneWindow(targetUrl) {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  const browserExe = candidates.find((p) => fs.existsSync(p));
  if (browserExe) {
    const child = spawn(browserExe, [`--app=${targetUrl}`, '--window-size=1440,900'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return true;
  }
  const child = spawn('cmd', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore' });
  child.unref();
  return false;
}

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  const stats = getServerStats();
  console.log(`[AI Agent House] Listening at ${url} (RSS ${stats.rssMb} MB, mode=${currentMode})`);
  if (OPEN_APP) {
    openStandaloneWindow(url);
  }
});
