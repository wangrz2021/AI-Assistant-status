export type EngineId = 'antigravity' | 'claude' | 'codex' | 'custom';
export type RoomId = 'coordinator' | 'ui' | 'frontend' | 'backend' | 'audit' | 'lounge';
export type AgentStatus = 'working' | 'thinking' | 'waiting' | 'done' | 'idle' | 'error';
export type ViewMode = 'live' | 'normal' | 'swarm';

export interface RoomDef {
  id: RoomId;
  name: string;
  zh: string;
  badge: string;
  accent: string;
}

export interface AgentHistoryItem {
  ts: number;
  action: string;
  room: RoomId;
}

export interface AgentState {
  id: string;
  name: string;
  engine: EngineId;
  model: string;
  room: RoomId;
  role: string;
  status: AgentStatus;
  tool: string;
  file: string;
  task?: string;
  bubble: string;
  parentId: string | null;
  contextPct: number;
  tokens: number;
  updatedAt: number;
  project: string;
  branch: string;
  history: AgentHistoryItem[];
}

export interface HandoffLink {
  id: string;
  fromRoom: RoomId;
  toRoom: RoomId;
  count: number;
  active: boolean;
}

export interface FeedEvent {
  id: string;
  ts: number;
  engine: EngineId;
  agentName: string;
  fromRoom: RoomId;
  toRoom: RoomId;
  summary: string;
}

export interface SourceStatus {
  detected: boolean;
  sessions: number;
}

export interface ServerStats {
  pid: number;
  rssMb: number;
  heapUsedMb: number;
  uptimeSec: number;
}

export interface Snapshot {
  timestamp: number;
  mode: ViewMode;
  swarmActive: boolean;
  swarmProgress: number;
  rooms: RoomDef[];
  roomCounts: Record<RoomId, number>;
  agents: AgentState[];
  handoffs: HandoffLink[];
  events: FeedEvent[];
  sources: Record<EngineId, SourceStatus>;
  server: ServerStats;
}

export const ENGINE_META: Record<EngineId, { label: string; short: string; color: string; bg: string }> = {
  antigravity: { label: 'Antigravity', short: 'AGY', color: '#818cf8', bg: 'rgba(129, 140, 248, 0.16)' },
  claude: { label: 'Claude Code', short: 'CLD', color: '#fb923c', bg: 'rgba(251, 146, 60, 0.16)' },
  codex: { label: 'ChatGPT / Codex', short: 'GPT', color: '#34d399', bg: 'rgba(52, 211, 153, 0.16)' },
  custom: { label: 'Custom API', short: 'EXT', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.16)' },
};

export const STATUS_META: Record<AgentStatus, { label: string; color: string }> = {
  working: { label: '开发中', color: '#22d3ee' },
  thinking: { label: '思考中', color: '#a78bfa' },
  waiting: { label: '待确认', color: '#f43f5e' },
  done: { label: '已完成', color: '#34d399' },
  idle: { label: '休息中', color: '#94a3b8' },
  error: { label: '异常', color: '#ef4444' },
};
