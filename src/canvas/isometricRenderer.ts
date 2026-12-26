import { ENGINE_META, STATUS_META, type AgentState, type EngineId, type RoomId, type Snapshot } from '../types';

export interface RendererCallbacks {
  onSelectAgent: (agentId: string | null) => void;
  onSelectRoom: (roomId: RoomId | null) => void;
  onHoverAgent: (agent: AgentState | null, x: number, y: number) => void;
}

export interface RenderFilterOptions {
  activeEngines: Record<EngineId, boolean>;
  selectedAgentId: string | null;
  selectedRoomId: RoomId | null;
}

interface RoomLayout {
  id: RoomId;
  gx: number;
  gy: number;
  gw: number;
  gd: number;
  accent: string;
  zh: string;
  badge: string;
}

interface VisualAgent {
  state: AgentState;
  gx: number;
  gy: number;
  tx: number;
  ty: number;
  bobPhase: number;
}

interface HitAgent {
  agent: AgentState;
  x: number;
  y: number;
  r: number;
}

const TILE_W = 46;
const TILE_H = 23;
const WALL_H = 54;

// 3x2 staggered isometric floorplate; back row: ui, coordinator, audit; front row: frontend, backend, lounge
export const ROOM_LAYOUTS: RoomLayout[] = [
  { id: 'ui', gx: 0.4, gy: 0.4, gw: 4.1, gd: 3.6, accent: '#fb7185', zh: 'UI 与设计', badge: 'UI' },
  { id: 'coordinator', gx: 5.0, gy: 0.4, gw: 4.4, gd: 3.6, accent: '#8b5cf6', zh: '指挥与规划', badge: 'HUB' },
  { id: 'audit', gx: 9.9, gy: 0.4, gw: 4.1, gd: 3.6, accent: '#fbbf24', zh: '审计与测试', badge: 'QA' },
  { id: 'frontend', gx: 0.4, gy: 4.6, gw: 4.1, gd: 3.8, accent: '#22d3ee', zh: '前端开发', badge: 'FE' },
  { id: 'backend', gx: 5.0, gy: 4.6, gw: 4.4, gd: 3.8, accent: '#34d399', zh: '后端与数据', badge: 'BE' },
  { id: 'lounge', gx: 9.9, gy: 4.6, gw: 4.1, gd: 3.8, accent: '#94a3b8', zh: '待命与休息', badge: 'IDLE' },
];

export const ROOM_LAYOUT_MAP = Object.fromEntries(ROOM_LAYOUTS.map((r) => [r.id, r])) as Record<RoomId, RoomLayout>;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawPoly(ctx: CanvasRenderingContext2D, pts: [number, number][], fill: string, stroke?: string, lw = 1): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function isoPoint(gx: number, gy: number, gz = 0): [number, number] {
  return [(gx - gy) * (TILE_W * 0.5), (gx + gy) * (TILE_H * 0.5) - gz];
}

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  gw: number,
  gd: number,
  h: number,
  topFill: string,
  leftFill: string,
  rightFill: string,
  stroke?: string,
): void {
  const p0 = isoPoint(gx, gy, h);
  const p1 = isoPoint(gx + gw, gy, h);
  const p2 = isoPoint(gx + gw, gy + gd, h);
  const p3 = isoPoint(gx, gy + gd, h);
  const b1 = isoPoint(gx + gw, gy, 0);
  const b2 = isoPoint(gx + gw, gy + gd, 0);
  const b3 = isoPoint(gx, gy + gd, 0);
  drawPoly(ctx, [p3, p2, b2, b3], leftFill, stroke, 0.8);
  drawPoly(ctx, [p2, p1, b1, b2], rightFill, stroke, 0.8);
  drawPoly(ctx, [p0, p1, p2, p3], topFill, stroke, 0.8);
}

function drawHouseBase(ctx: CanvasRenderingContext2D): void {
  drawIsoBox(ctx, -0.2, -0.2, 14.8, 9.2, -14, '#0c1324', '#080d1a', '#060a14', 'rgba(148,163,184,0.14)');
  const bridges: [number, number, number, number][] = [
    [4.5, 2.1, 0.5, 0.3],
    [9.4, 2.1, 0.5, 0.3],
    [2.3, 4.0, 0.3, 0.6],
    [7.1, 4.0, 0.3, 0.6],
    [11.8, 4.0, 0.3, 0.6],
    [4.5, 6.4, 0.5, 0.3],
    [9.4, 6.4, 0.5, 0.3],
  ];
  for (const [bx, by, bw, bd] of bridges) {
    const p = [isoPoint(bx, by), isoPoint(bx + bw, by), isoPoint(bx + bw, by + bd), isoPoint(bx, by + bd)];
    drawPoly(ctx, p, 'rgba(99, 102, 241, 0.22)', 'rgba(129, 140, 248, 0.45)', 0.9);
  }
}

function drawRoomProps(ctx: CanvasRenderingContext2D, room: RoomLayout, t: number): void {
  const { gx, gy, accent } = room;
  const pulse = 0.55 + 0.45 * Math.sin(t * 2.6 + gx);
  if (room.id === 'coordinator') {
    drawIsoBox(ctx, gx + 1.5, gy + 1.1, 1.4, 1.2, 12, '#1e293b', '#0f172a', '#162033', hexToRgba(accent, 0.55));
    const [hx, hy] = isoPoint(gx + 2.2, gy + 1.7, 20 + Math.sin(t * 3) * 2.5);
    const grad = ctx.createRadialGradient(hx, hy, 2, hx, hy, 22);
    grad.addColorStop(0, hexToRgba('#22d3ee', 0.75 * pulse));
    grad.addColorStop(1, 'rgba(34,211,238,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, hy, 22, 0, Math.PI * 2);
    ctx.fill();
  } else if (room.id === 'ui') {
    drawIsoBox(ctx, gx + 0.5, gy + 0.4, 1.8, 0.22, 28, '#334155', '#1e293b', '#0f172a', hexToRgba(accent, 0.6));
    drawIsoBox(ctx, gx + 0.7, gy + 1.0, 1.2, 0.7, 10, '#1e293b', '#111827', '#0f172a');
  } else if (room.id === 'frontend') {
    drawIsoBox(ctx, gx + 0.6, gy + 0.45, 1.7, 0.65, 11, '#1e293b', '#0f172a', '#162033', hexToRgba(accent, 0.4));
    drawIsoBox(ctx, gx + 0.85, gy + 0.5, 0.55, 0.14, 21, '#38bdf8', '#0284c7', '#0369a1');
    drawIsoBox(ctx, gx + 1.55, gy + 0.5, 0.55, 0.14, 21, '#38bdf8', '#0284c7', '#0369a1');
  } else if (room.id === 'backend') {
    for (let i = 0; i < 3; i += 1) {
      drawIsoBox(ctx, gx + 0.55 + i * 0.65, gy + 0.35, 0.45, 0.45, 32, '#1e293b', '#0f172a', '#09111f', hexToRgba(accent, 0.5));
      const [lx, ly] = isoPoint(gx + 0.78 + i * 0.65, gy + 0.8, 18 + (i % 2) * 6);
      ctx.fillStyle = hexToRgba(accent, 0.45 + 0.5 * Math.sin(t * 4 + i));
      ctx.fillRect(lx - 2, ly - 1, 4, 2);
    }
  } else if (room.id === 'audit') {
    drawIsoBox(ctx, gx + 0.6, gy + 0.4, 1.6, 0.6, 12, '#1f2937', '#111827', '#0f172a', hexToRgba(accent, 0.5));
    drawIsoBox(ctx, gx + 2.5, gy + 0.4, 0.9, 0.5, 22, '#292524', '#1c1917', '#0c0a09', hexToRgba(accent, 0.45));
  } else {
    drawIsoBox(ctx, gx + 0.55, gy + 0.45, 1.7, 0.75, 10, '#334155', '#1e293b', '#172033');
    drawIsoBox(ctx, gx + 2.5, gy + 0.45, 0.9, 0.6, 14, '#475569', '#1e293b', '#0f172a');
  }
}

function drawRoomShell(ctx: CanvasRenderingContext2D, room: RoomLayout, selected: boolean, count: number, t: number): void {
  const { gx, gy, gw, gd, accent } = room;
  const f0 = isoPoint(gx, gy);
  const f1 = isoPoint(gx + gw, gy);
  const f2 = isoPoint(gx + gw, gy + gd);
  const f3 = isoPoint(gx, gy + gd);
  const floorFill = selected ? hexToRgba(accent, 0.19) : 'rgba(17, 26, 46, 0.92)';
  const floorStroke = selected ? hexToRgba(accent, 0.9) : hexToRgba(accent, count > 0 ? 0.36 : 0.18);
  drawPoly(ctx, [f0, f1, f2, f3], floorFill, floorStroke, selected ? 1.8 : 1);

  const w0 = isoPoint(gx, gy, WALL_H);
  const w1 = isoPoint(gx + gw, gy, WALL_H);
  const w3 = isoPoint(gx, gy + gd, WALL_H);
  drawPoly(ctx, [w0, w1, f1, f0], 'rgba(20, 31, 56, 0.88)', hexToRgba(accent, 0.25), 0.9);
  drawPoly(ctx, [w0, f0, f3, w3], 'rgba(15, 24, 45, 0.92)', hexToRgba(accent, 0.22), 0.9);

  ctx.strokeStyle = hexToRgba(accent, selected ? 0.95 : 0.55);
  ctx.lineWidth = selected ? 2.2 : 1.3;
  ctx.beginPath();
  ctx.moveTo(w3[0], w3[1]);
  ctx.lineTo(w0[0], w0[1]);
  ctx.lineTo(w1[0], w1[1]);
  ctx.stroke();

  drawRoomProps(ctx, room, t);
}

function drawRoomLabel(ctx: CanvasRenderingContext2D, room: RoomLayout, count: number, selected: boolean): void {
  const [lx, ly] = isoPoint(room.gx + room.gw * 0.5, room.gy, WALL_H + 14);
  const text = `${room.badge} · ${room.zh}`;
  ctx.font = '600 11px Inter, Segoe UI, sans-serif';
  const tw = ctx.measureText(text).width;
  const pillW = tw + 36;
  const pillH = 22;
  const x = lx - pillW / 2;
  const y = ly - pillH / 2;

  ctx.fillStyle = selected ? 'rgba(15, 23, 42, 0.95)' : 'rgba(9, 14, 28, 0.85)';
  ctx.strokeStyle = hexToRgba(room.accent, selected ? 0.95 : 0.45);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 9, ly + 0.5);

  ctx.fillStyle = count > 0 ? room.accent : '#475569';
  ctx.font = '700 10px JetBrains Mono, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${count}`, x + pillW - 9, ly + 0.5);
}

function drawConduits(ctx: CanvasRenderingContext2D, snapshot: Snapshot, t: number): void {
  for (const link of snapshot.handoffs) {
    const fromRoom = ROOM_LAYOUT_MAP[link.fromRoom];
    const toRoom = ROOM_LAYOUT_MAP[link.toRoom];
    if (!fromRoom || !toRoom) continue;

    const [x1, y1] = isoPoint(fromRoom.gx + fromRoom.gw * 0.5, fromRoom.gy + fromRoom.gd * 0.5, 16);
    const [x2, y2] = isoPoint(toRoom.gx + toRoom.gw * 0.5, toRoom.gy + toRoom.gd * 0.5, 16);
    const cx = (x1 + x2) * 0.5;
    const cy = Math.min(y1, y2) - 42 - Math.abs(x2 - x1) * 0.08;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.strokeStyle = link.active ? hexToRgba(toRoom.accent, 0.55) : 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = link.active ? 2 : 1;
    if (link.active) ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -t * 36;
    ctx.stroke();
    ctx.restore();

    if (link.active) {
      const u = (t * 0.75 + link.count * 0.17) % 1;
      const mu = 1 - u;
      const px = mu * mu * x1 + 2 * mu * u * cx + u * u * x2;
      const py = mu * mu * y1 + 2 * mu * u * cy + u * u * y2;
      ctx.fillStyle = toRoom.accent;
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function computeAgentSlot(roomId: RoomId, index: number, total: number): [number, number] {
  const room = ROOM_LAYOUT_MAP[roomId];
  const cols = total <= 2 ? 2 : total <= 6 ? 3 : 4;
  const col = index % cols;
  const row = Math.floor(index / cols);
  const rows = Math.max(1, Math.ceil(Math.min(total, 8) / cols));
  const xStart = room.gx + 0.75;
  const xSpan = Math.max(1.2, room.gw - 1.5);
  const yStart = room.gy + 1.85;
  const ySpan = Math.max(0.8, room.gd - 2.35);
  const gx = xStart + (col / (cols - 1)) * xSpan;
  const gy = rows === 1 ? yStart + ySpan * 0.45 : yStart + (row / (rows - 1)) * ySpan;
  return [gx, gy];
}

function drawAgent(
  ctx: CanvasRenderingContext2D,
  va: VisualAgent,
  selected: boolean,
  compact: boolean,
  t: number,
): { x: number; y: number; r: number } {
  const { state, gx, gy } = va;
  const eng = ENGINE_META[state.engine];
  const st = STATUS_META[state.status];
  const moving = Math.hypot(va.tx - gx, va.ty - gy) > 0.03;
  const bob = moving
    ? Math.abs(Math.sin(t * 11 + va.bobPhase)) * 4
    : state.status === 'working'
      ? Math.sin(t * 5 + va.bobPhase) * 1.4
      : 0;
  const scale = compact ? 0.84 : 1;
  const [sx, sy] = isoPoint(gx, gy, 0);

  // Engine floor ring
  ctx.beginPath();
  ctx.ellipse(sx, sy, 13 * scale, 6.5 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = hexToRgba(eng.color, selected ? 0.35 : 0.16);
  ctx.fill();
  ctx.strokeStyle = selected ? '#f8fafc' : hexToRgba(eng.color, 0.85);
  ctx.lineWidth = selected ? 2 : 1.3;
  ctx.stroke();

  // Body & head
  const bodyY = sy - 10 * scale - bob;
  ctx.fillStyle = eng.color;
  ctx.beginPath();
  ctx.roundRect(sx - 6.5 * scale, bodyY - 5 * scale, 13 * scale, 14 * scale, 5 * scale);
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(sx, bodyY - 10 * scale, 5.8 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Status dot above head
  ctx.fillStyle = st.color;
  ctx.beginPath();
  ctx.arc(sx + 6.5 * scale, bodyY - 14 * scale, 3 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Compact nameplate
  const label = state.name.length > 12 ? `${state.name.slice(0, 11)}…` : state.name;
  ctx.font = '600 9.5px Inter, Segoe UI, sans-serif';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = selected ? 'rgba(30, 41, 59, 0.95)' : 'rgba(9, 14, 28, 0.82)';
  ctx.beginPath();
  ctx.roundRect(sx - tw / 2 - 5, sy + 6, tw + 10, 15, 5);
  ctx.fill();
  ctx.fillStyle = '#f1f5f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, sx, sy + 13.5);

  return { x: sx, y: bodyY - 4 * scale, r: 16 * scale };
}

export class IsometricHouseRenderer {
  private ctx: CanvasRenderingContext2D;
  private snapshot: Snapshot | null = null;
  private options: RenderFilterOptions = {
    activeEngines: { antigravity: true, claude: true, codex: true, custom: true },
    selectedAgentId: null,
    selectedRoomId: null,
  };
  private visualAgents = new Map<string, VisualAgent>();
  private hitAgents: HitAgent[] = [];
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private dragging = false;
  private dragMoved = false;
  private lastPtr = { x: 0, y: 0 };
  private rafId = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement, private callbacks: RendererCallbacks) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;
    this.resize();
    this.bindEvents();
    this.loop();
  }

  public setSnapshot(snap: Snapshot): void {
    this.snapshot = snap;
    const byRoom = new Map<RoomId, AgentState[]>();
    for (const a of snap.agents) {
      if (!this.options.activeEngines[a.engine]) continue;
      const list = byRoom.get(a.room) || [];
      list.push(a);
      byRoom.set(a.room, list);
    }
    const seen = new Set<string>();
    for (const [roomId, list] of byRoom) {
      list.slice(0, 8).forEach((agent, idx) => {
        seen.add(agent.id);
        const [tx, ty] = computeAgentSlot(roomId, idx, list.length);
        const existing = this.visualAgents.get(agent.id);
        if (existing) {
          existing.state = agent;
          existing.tx = tx;
          existing.ty = ty;
        } else {
          this.visualAgents.set(agent.id, { state: agent, gx: tx, gy: ty, tx, ty, bobPhase: idx * 1.1 });
        }
      });
    }
    for (const id of this.visualAgents.keys()) if (!seen.has(id)) this.visualAgents.delete(id);
  }

  public setOptions(opts: RenderFilterOptions): void {
    this.options = opts;
    if (this.snapshot) this.setSnapshot(this.snapshot);
  }

  public resetView(): void { this.zoom = 1; this.panX = 0; this.panY = 0; }

  public focusRoom(roomId: RoomId): void {
    const r = ROOM_LAYOUT_MAP[roomId];
    if (!r) return;
    const [ix, iy] = isoPoint(r.gx + r.gw * 0.5, r.gy + r.gd * 0.5, 0);
    const [cx, cy] = isoPoint(7.2, 4.4, 0);
    this.zoom = 1.25;
    this.panX = (cx - ix) * this.baseScale() * this.zoom;
    this.panY = (cy - iy) * this.baseScale() * this.zoom;
  }

  public resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, this.canvas.clientWidth);
    this.height = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  private baseScale(): number {
    return Math.min(this.width / 820, this.height / 500, 1.45);
  }

  private screenToWorld(sx: number, sy: number): [number, number] {
    const s = this.baseScale() * this.zoom;
    const [cx, cy] = isoPoint(7.2, 4.4, 0);
    return [(sx - this.width * 0.5 - this.panX) / s + cx, (sy - this.height * 0.52 - this.panY) / s + cy];
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private onResize = (): void => this.resize();
  private onDown = (e: MouseEvent): void => {
    this.dragging = true;
    this.dragMoved = false;
    this.lastPtr = { x: e.clientX, y: e.clientY };
  };
  private hitTest(wx: number, wy: number): HitAgent | undefined {
    for (let i = this.hitAgents.length - 1; i >= 0; i -= 1) {
      const h = this.hitAgents[i];
      if (Math.hypot(wx - h.x, wy - h.y) <= h.r) return h;
    }
    return undefined;
  }

  private onMove = (e: MouseEvent): void => {
    if (this.dragging) {
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
      this.panX += dx;
      this.panY += dy;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const [wx, wy] = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = this.hitTest(wx, wy);
    this.canvas.style.cursor = hit ? 'pointer' : 'grab';
    this.callbacks.onHoverAgent(hit ? hit.agent : null, e.clientX, e.clientY);
  };
  private onUp = (e: MouseEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.dragMoved) return;
    const rect = this.canvas.getBoundingClientRect();
    const [wx, wy] = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = this.hitTest(wx, wy);
    if (hit) {
      this.callbacks.onSelectAgent(hit.agent.id);
      return;
    }
    for (const room of [...ROOM_LAYOUTS].reverse()) {
      const [rx, ry] = isoPoint(room.gx + room.gw * 0.5, room.gy + room.gd * 0.5, 0);
      if (Math.hypot(wx - rx, (wy - ry) * 1.6) < 88) {
        this.callbacks.onSelectRoom(room.id);
        return;
      }
    }
    this.callbacks.onSelectAgent(null);
    this.callbacks.onSelectRoom(null);
  };
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoom = Math.max(0.65, Math.min(2.1, this.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
  };

  private loop = (): void => {
    this.render(performance.now() * 0.001);
    this.rafId = requestAnimationFrame(this.loop);
  };

  private render(t: number): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const scale = this.baseScale() * this.zoom;
    const [cx, cy] = isoPoint(7.2, 4.4, 0);
    ctx.save();
    ctx.translate(this.width * 0.5 + this.panX, this.height * 0.52 + this.panY);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    drawHouseBase(ctx);
    const counts: Record<string, number> = {};
    for (const va of this.visualAgents.values()) counts[va.state.room] = (counts[va.state.room] || 0) + 1;

    const sortedRooms = [...ROOM_LAYOUTS].sort((a, b) => a.gx + a.gy - (b.gx + b.gy));
    for (const room of sortedRooms) {
      drawRoomShell(ctx, room, this.options.selectedRoomId === room.id, counts[room.id] || 0, t);
    }
    if (this.snapshot) drawConduits(ctx, this.snapshot, t);

    this.hitAgents = [];
    const sortedAgents = [...this.visualAgents.values()].sort((a, b) => a.gx + a.gy - (b.gx + b.gy));
    for (const va of sortedAgents) {
      va.gx += (va.tx - va.gx) * 0.14;
      va.gy += (va.ty - va.gy) * 0.14;
      const compact = (counts[va.state.room] || 0) > 4;
      const hit = drawAgent(ctx, va, this.options.selectedAgentId === va.state.id, compact, t);
      this.hitAgents.push({ agent: va.state, ...hit });
    }
    for (const room of sortedRooms) {
      drawRoomLabel(ctx, room, counts[room.id] || 0, this.options.selectedRoomId === room.id);
    }
    ctx.restore();
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }
}
