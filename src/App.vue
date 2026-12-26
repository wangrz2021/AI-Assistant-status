<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import PixelEmployee from './components/PixelEmployee.vue';
import {
  ENGINE_META,
  STATUS_META,
  type AgentState,
  type AgentStatus,
  type EngineId,
  type RoomId,
  type Snapshot,
  type ViewMode,
} from './types';

type GroupMode = 'project' | 'status' | 'engine' | 'role' | 'flat';
type StatusBucket = 'all' | 'attention' | 'active' | 'standby';

interface AgentGroup {
  key: string;
  title: string;
  subtitle?: string;
  accent: string;
  compact?: boolean;
  agents: AgentState[];
}

const UNASSIGNED_PROJECT = '__unassigned__';
const PROJECT_COLORS = ['#38bdf8', '#a78bfa', '#34d399', '#fb923c', '#f472b6', '#facc15', '#2dd4bf'];

const STATUS_ORDER: Record<AgentStatus, number> = {
  error: 0,
  waiting: 1,
  working: 2,
  thinking: 3,
  done: 4,
  idle: 5,
};

const ENGINE_IDS: EngineId[] = ['antigravity', 'claude', 'codex', 'custom'];

const snapshot = ref<Snapshot | null>(null);
const wsConnected = ref(false);
const selectedAgentId = ref<string | null>(null);
const activeTab = ref<'detail' | 'feed'>('detail');
const groupBy = ref<GroupMode>('status');
const statusFilter = ref<StatusBucket>('all');
const projectFilter = ref<string>('all');
const activeEngines = reactive<Record<EngineId, boolean>>({
  antigravity: true,
  claude: true,
  codex: true,
  custom: true,
});

let ws: WebSocket | null = null;
let reconnectTimer: number | undefined;

const allAgents = computed(() => snapshot.value?.agents ?? []);
const nowTs = computed(() => snapshot.value?.timestamp ?? Date.now());

const roomMap = computed(() => {
  const map: Partial<Record<RoomId, { zh: string; badge: string; accent: string }>> = {};
  for (const r of snapshot.value?.rooms ?? []) {
    map[r.id] = r;
  }
  return map;
});

function projectKey(agent: AgentState): string {
  return agent.project?.trim() ? agent.project.trim() : UNASSIGNED_PROJECT;
}

function projectDisplayName(key: string): string {
  return key === UNASSIGNED_PROJECT ? '未归属项目' : key;
}

function projectAccent(key: string): string {
  if (key === UNASSIGNED_PROJECT) return '#64748b';
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  return PROJECT_COLORS[Math.abs(hash) % PROJECT_COLORS.length];
}

const engineCounts = computed<Record<EngineId, number>>(() => {
  const counts: Record<EngineId, number> = { antigravity: 0, claude: 0, codex: 0, custom: 0 };
  for (const a of allAgents.value) {
    counts[a.engine] = (counts[a.engine] ?? 0) + 1;
  }
  return counts;
});

const engineFilteredAgents = computed(() =>
  allAgents.value.filter((a) => activeEngines[a.engine]),
);

const projectOptions = computed(() => {
  const map = new Map<string, { key: string; label: string; count: number; activeCount: number; color: string }>();
  for (const a of engineFilteredAgents.value) {
    const key = projectKey(a);
    let entry = map.get(key);
    if (!entry) {
      entry = { key, label: projectDisplayName(key), count: 0, activeCount: 0, color: projectAccent(key) };
      map.set(key, entry);
    }
    entry.count += 1;
    if (a.status === 'working' || a.status === 'thinking' || a.status === 'waiting') {
      entry.activeCount += 1;
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.key === UNASSIGNED_PROJECT) return 1;
    if (b.key === UNASSIGNED_PROJECT) return -1;
    return (b.activeCount - a.activeCount) || (b.count - a.count) || a.label.localeCompare(b.label);
  });
});

const scopedAgents = computed(() => {
  if (projectFilter.value === 'all') return engineFilteredAgents.value;
  return engineFilteredAgents.value.filter((a) => projectKey(a) === projectFilter.value);
});

const statusCounts = computed(() => {
  let attention = 0;
  let active = 0;
  let standby = 0;
  for (const a of scopedAgents.value) {
    if (a.status === 'waiting' || a.status === 'error') attention += 1;
    else if (a.status === 'working' || a.status === 'thinking') active += 1;
    else standby += 1;
  }
  return {
    total: scopedAgents.value.length,
    attention,
    active,
    standby,
  };
});

function matchesStatusBucket(status: AgentStatus, bucket: StatusBucket): boolean {
  if (bucket === 'all') return true;
  if (bucket === 'attention') return status === 'waiting' || status === 'error';
  if (bucket === 'active') return status === 'working' || status === 'thinking';
  return status === 'done' || status === 'idle';
}

function sortAgents(list: AgentState[]): AgentState[] {
  return [...list].sort((a, b) => {
    const sDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (sDiff !== 0) return sDiff;
    return b.updatedAt - a.updatedAt;
  });
}

const visibleAgents = computed(() =>
  sortAgents(scopedAgents.value.filter((a) => matchesStatusBucket(a.status, statusFilter.value))),
);

const groupedAgents = computed<AgentGroup[]>(() => {
  const list = visibleAgents.value;
  if (list.length === 0) return [];

  if (groupBy.value === 'flat') {
    return [
      {
        key: 'all',
        title: '全部在线员工',
        accent: '#38bdf8',
        agents: list,
      },
    ];
  }

  if (groupBy.value === 'project') {
    const byProj = new Map<string, AgentState[]>();
    for (const a of list) {
      const k = projectKey(a);
      const arr = byProj.get(k);
      if (arr) arr.push(a);
      else byProj.set(k, [a]);
    }
    return Array.from(byProj.entries())
      .map(([key, agents]) => {
        const working = agents.filter((a) => a.status === 'working' || a.status === 'thinking' || a.status === 'waiting').length;
        const done = agents.filter((a) => a.status === 'done').length;
        const subParts: string[] = [];
        if (working > 0) subParts.push(`${working} 工作中`);
        if (done > 0) subParts.push(`${done} 已完成`);
        return {
          key,
          title: projectDisplayName(key),
          subtitle: subParts.join(' · '),
          accent: projectAccent(key),
          compact: working === 0 && done === 0,
          agents,
          _working: working,
        };
      })
      .sort((a, b) => {
        if (a.key === UNASSIGNED_PROJECT) return 1;
        if (b.key === UNASSIGNED_PROJECT) return -1;
        return (b._working - a._working) || (b.agents.length - a.agents.length) || a.title.localeCompare(b.title);
      });
  }

  if (groupBy.value === 'status') {
    const attention = list.filter((a) => a.status === 'waiting' || a.status === 'error');
    const active = list.filter((a) => a.status === 'working' || a.status === 'thinking');
    const done = list.filter((a) => a.status === 'done');
    const idle = list.filter((a) => a.status === 'idle');
    const groups: AgentGroup[] = [];
    if (attention.length > 0) {
      groups.push({ key: 'attention', title: '需关注 · 待确认 / 异常', accent: '#f43f5e', agents: attention });
    }
    if (active.length > 0) {
      groups.push({ key: 'active', title: '工作中 · 正在执行与思考', accent: '#22d3ee', agents: active });
    }
    if (done.length > 0) {
      groups.push({ key: 'done', title: '刚完成 · 本轮任务已结束', accent: '#34d399', agents: done });
    }
    if (idle.length > 0) {
      groups.push({ key: 'idle', title: '历史会话 · 休息待命中', accent: '#94a3b8', compact: true, agents: idle });
    }
    return groups;
  }

  if (groupBy.value === 'engine') {
    return ENGINE_IDS
      .map((id) => ({
        key: id,
        title: ENGINE_META[id].label,
        accent: ENGINE_META[id].color,
        agents: list.filter((a) => a.engine === id),
      }))
      .filter((g) => g.agents.length > 0)
      .sort((a, b) => b.agents.length - a.agents.length);
  }

  const rooms = snapshot.value?.rooms ?? [];
  return rooms
    .map((r) => ({
      key: r.id,
      title: r.zh,
      accent: r.accent,
      compact: r.id === 'lounge',
      agents: list.filter((a) => a.room === r.id),
    }))
    .filter((g) => g.agents.length > 0);
});

const emptyRoles = computed(() => {
  if (groupBy.value !== 'role' || !snapshot.value) return [];
  const present = new Set(visibleAgents.value.map((a) => a.room));
  return snapshot.value.rooms.filter((r) => !present.has(r.id));
});

const activeHandoffs = computed(() =>
  (snapshot.value?.handoffs ?? []).filter((h) => h.active),
);

const selectedAgent = computed(
  () => allAgents.value.find((a) => a.id === selectedAgentId.value) ?? null,
);

const agentNameMap = computed(() => {
  const map = new Map<string, string>();
  for (const a of allAgents.value) map.set(a.id, a.name);
  return map;
});

function parentLabel(parentId: string | null): string {
  if (!parentId) return '';
  return agentNameMap.value.get(parentId) ?? parentId;
}

const projectDistribution = computed(() => {
  const total = Math.max(1, engineFilteredAgents.value.length);
  return projectOptions.value.map((p) => ({
    ...p,
    pct: Math.round((p.count / total) * 100),
    selected: projectFilter.value === p.key,
  }));
});

const roleDistribution = computed(() => {
  const rooms = snapshot.value?.rooms ?? [];
  const total = Math.max(1, scopedAgents.value.length);
  return rooms.map((r) => {
    const count = scopedAgents.value.filter((a) => a.room === r.id).length;
    return {
      ...r,
      count,
      pct: Math.round((count / total) * 100),
    };
  });
});

const engineDistribution = computed(() => {
  const total = Math.max(1, allAgents.value.length);
  return ENGINE_IDS
    .map((id) => ({
      id,
      ...ENGINE_META[id],
      count: engineCounts.value[id],
      pct: Math.round((engineCounts.value[id] / total) * 100),
      active: activeEngines[id],
    }))
    .filter((item) => item.count > 0 || !item.active);
});

async function switchMode(mode: ViewMode): Promise<void> {
  projectFilter.value = 'all';
  await fetch('/api/mode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
}

function toggleEngine(id: EngineId): void {
  activeEngines[id] = !activeEngines[id];
}

function toggleProject(key: string): void {
  projectFilter.value = projectFilter.value === key ? 'all' : key;
}

function setStatusBucket(bucket: StatusBucket): void {
  statusFilter.value = statusFilter.value === bucket && bucket !== 'all' ? 'all' : bucket;
}

function selectAgent(agentId: string | null): void {
  selectedAgentId.value = selectedAgentId.value === agentId ? null : agentId;
  if (selectedAgentId.value) activeTab.value = 'detail';
}

function resetFilters(): void {
  statusFilter.value = 'all';
  projectFilter.value = 'all';
  for (const id of ENGINE_IDS) activeEngines[id] = true;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
}

function formatRelative(ts: number): string {
  const sec = Math.max(0, Math.round((nowTs.value - ts) / 1000));
  if (sec <= 3) return '刚刚';
  if (sec < 60) return `${sec}秒前`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}分钟前`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}小时前`;
  return `${Math.round(hr / 24)}天前`;
}

function roomLabel(roomId: RoomId): string {
  return roomMap.value[roomId]?.zh ?? roomId;
}

function applySnapshot(next: unknown): void {
  if (!next || typeof next !== 'object') return;
  const snap = next as Snapshot;
  if (!Array.isArray(snap.agents) || !Array.isArray(snap.rooms) || !Array.isArray(snap.handoffs)) return;
  snapshot.value = snap;
  if (selectedAgentId.value && !snap.agents.some((a) => a.id === selectedAgentId.value)) {
    selectedAgentId.value = null;
  }
  if (projectFilter.value !== 'all' && !snap.agents.some((a) => projectKey(a) === projectFilter.value)) {
    projectFilter.value = 'all';
  }
}

function connectWs(): void {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);
  ws.onopen = () => { wsConnected.value = true; };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as { type?: string; data?: unknown } | null;
      if (!msg || typeof msg !== 'object') return;
      const snap = msg.type === 'snapshot' ? msg.data : msg;
      applySnapshot(snap);
    } catch { /* ignore malformed frame */ }
  };
  ws.onclose = () => {
    wsConnected.value = false;
    reconnectTimer = window.setTimeout(connectWs, 1500);
  };
}

onMounted(async () => {
  try {
    const res = await fetch('/api/snapshot');
    if (res.ok) {
      applySnapshot(await res.json());
    }
  } catch { /* wait for ws */ }
  connectWs();
});

onBeforeUnmount(() => {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  ws?.close();
});
</script>

<template>
  <div class="app-shell">
    <header class="top-hud">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 10 10" shape-rendering="crispEdges">
            <rect x="2" y="1" width="6" height="2" fill="#e0e7ff" />
            <rect x="2" y="3" width="6" height="3" fill="#f6d0b1" />
            <rect x="3" y="4" width="1" height="1" fill="#0f172a" />
            <rect x="6" y="4" width="1" height="1" fill="#0f172a" />
            <rect x="1" y="6" width="8" height="3" fill="#38bdf8" />
          </svg>
        </div>
        <h1 class="brand-title">AI Agent House</h1>
        <span v-if="snapshot?.swarmActive" class="swarm-inline">
          Swarm 进度 {{ snapshot.swarmProgress }}%
        </span>
      </div>

      <div class="segmented" role="tablist" aria-label="监控模式">
        <button
          class="seg-btn"
          :class="{ active: snapshot?.mode === 'live' }"
          @click="switchMode('live')"
        >真实监控</button>
        <button
          class="seg-btn"
          :class="{ active: snapshot?.mode === 'normal' }"
          @click="switchMode('normal')"
        >普通演示</button>
        <button
          class="seg-btn"
          :class="{ active: snapshot?.mode === 'swarm' }"
          @click="switchMode('swarm')"
        >Swarm 蜂群</button>
      </div>

      <div class="hud-meta">
        <span class="conn-indicator" :class="{ offline: !wsConnected }">
          <span class="conn-dot" />
          <span>{{ wsConnected ? '实时监听同步' : '已断开' }}</span>
        </span>
        <span v-if="snapshot?.server" class="mem-text">{{ snapshot.server.rssMb }} MB</span>
      </div>
    </header>

    <main class="workspace">
      <section class="floor-stage">
        <!-- Headcount & Filter Control Bar -->
        <div class="control-strip">
          <div class="headcount-group" role="group" aria-label="员工状态统计">
            <button
              class="metric-tab"
              :class="{ active: statusFilter === 'all' }"
              @click="setStatusBucket('all')"
            >
              <span class="metric-label">总员工</span>
              <strong class="metric-num">{{ statusCounts.total }}</strong>
            </button>
            <button
              class="metric-tab"
              :class="{ active: statusFilter === 'active' }"
              @click="setStatusBucket('active')"
            >
              <span class="status-dot" style="background: #22d3ee" />
              <span class="metric-label">工作中</span>
              <strong class="metric-num">{{ statusCounts.active }}</strong>
            </button>
            <button
              class="metric-tab"
              :class="{ active: statusFilter === 'attention', alert: statusCounts.attention > 0 }"
              @click="setStatusBucket('attention')"
            >
              <span class="status-dot" style="background: #f43f5e" />
              <span class="metric-label">待确认</span>
              <strong class="metric-num">{{ statusCounts.attention }}</strong>
            </button>
            <button
              class="metric-tab"
              :class="{ active: statusFilter === 'standby' }"
              @click="setStatusBucket('standby')"
            >
              <span class="status-dot" style="background: #34d399" />
              <span class="metric-label">完成 / 待命</span>
              <strong class="metric-num">{{ statusCounts.standby }}</strong>
            </button>
          </div>

          <div class="filter-controls">
            <select
              v-if="projectOptions.length > 1"
              v-model="projectFilter"
              class="project-select"
              aria-label="按项目筛选"
            >
              <option value="all">全部项目 ({{ engineFilteredAgents.length }})</option>
              <option v-for="p in projectOptions" :key="p.key" :value="p.key">
                {{ p.label }} ({{ p.count }})
              </option>
            </select>

            <div class="engine-bar" role="group" aria-label="引擎筛选">
              <button
                v-for="id in ENGINE_IDS"
                :key="id"
                v-show="engineCounts[id] > 0 || !activeEngines[id]"
                class="engine-toggle"
                :class="{ active: activeEngines[id] }"
                :style="{ '--eng-color': ENGINE_META[id].color }"
                @click="toggleEngine(id)"
              >
                <span class="eng-swatch" />
                <span>{{ ENGINE_META[id].short }}</span>
                <strong class="eng-num">{{ engineCounts[id] }}</strong>
              </button>
            </div>

            <div class="segmented compact" role="tablist" aria-label="分组方式">
              <button class="seg-btn" :class="{ active: groupBy === 'status' }" @click="groupBy = 'status'">按状态</button>
              <button class="seg-btn" :class="{ active: groupBy === 'project' }" @click="groupBy = 'project'">按项目</button>
              <button class="seg-btn" :class="{ active: groupBy === 'engine' }" @click="groupBy = 'engine'">按引擎</button>
              <button class="seg-btn" :class="{ active: groupBy === 'role' }" @click="groupBy = 'role'">按职能</button>
              <button class="seg-btn" :class="{ active: groupBy === 'flat' }" @click="groupBy = 'flat'">平铺</button>
            </div>
          </div>
        </div>

        <!-- Optional Active Handoff Flow Line -->
        <div v-if="activeHandoffs.length > 0" class="handoff-strip">
          <span class="handoff-title">当前协作流向</span>
          <div class="handoff-items">
            <span v-for="link in activeHandoffs" :key="link.id" class="handoff-item">
              {{ roomLabel(link.fromRoom) }} → {{ roomLabel(link.toRoom) }}
              <strong>({{ link.count }})</strong>
            </span>
          </div>
        </div>

        <!-- Scrollable Zero-Overlap Pixel Employee Floor -->
        <div class="floor-scroll">
          <template v-if="groupedAgents.length > 0">
            <section v-for="group in groupedAgents" :key="group.key" class="floor-section">
              <header class="section-head">
                <span class="section-bar" :style="{ background: group.accent }" />
                <h2 class="section-title">{{ group.title }}</h2>
                <span class="section-count">{{ group.agents.length }} 人</span>
                <span v-if="group.subtitle" class="section-sub">{{ group.subtitle }}</span>
              </header>

              <div class="employee-grid" :class="{ 'is-compact': group.compact }">
                <article
                  v-for="agent in group.agents"
                  :key="agent.id"
                  class="desk-card"
                  :class="[
                    `state-${agent.status}`,
                    { selected: agent.id === selectedAgentId },
                  ]"
                  :style="{ '--eng-color': ENGINE_META[agent.engine].color }"
                  tabindex="0"
                  @click="selectAgent(agent.id)"
                  @keydown.enter="selectAgent(agent.id)"
                >
                  <div class="desk-main">
                    <PixelEmployee
                      :seed="`${agent.id}-${agent.name}`"
                      :engine="agent.engine"
                      :room="agent.room"
                      :status="agent.status"
                      :scale="2"
                    />

                    <div class="desk-info">
                      <div class="desk-top">
                        <h3 class="emp-name" :title="agent.name">{{ agent.name }}</h3>
                        <span class="emp-status" :style="{ color: STATUS_META[agent.status].color }">
                          <span class="status-dot" :style="{ background: STATUS_META[agent.status].color }" />
                          {{ STATUS_META[agent.status].label }}
                        </span>
                      </div>

                      <div class="emp-project-row">
                        <span
                          class="project-tag"
                          :class="{ unassigned: !agent.project }"
                          :style="{ '--proj-color': projectAccent(projectKey(agent)) }"
                          :title="agent.project ? `项目：${agent.project}` : '未检测到本地项目路径'"
                        >
                          <span class="project-dot" />
                          <span class="project-tag-name">{{ agent.project || '未归属项目' }}</span>
                        </span>
                        <span v-if="agent.parentId" class="sub-tag" :title="`子代理 · 隶属于 ${parentLabel(agent.parentId)}`">
                          子代理
                        </span>
                        <span v-if="agent.branch" class="branch-tag mono" :title="agent.branch">
                          {{ agent.branch }}
                        </span>
                      </div>

                      <div class="emp-identity">
                        <span class="emp-engine" :style="{ color: ENGINE_META[agent.engine].color }">
                          {{ ENGINE_META[agent.engine].short }}
                        </span>
                        <span class="meta-sep">·</span>
                        <span class="emp-role">{{ roomLabel(agent.room) }}</span>
                        <span class="meta-sep">·</span>
                        <span class="emp-model" :title="agent.model">{{ agent.model }}</span>
                      </div>

                      <p class="emp-activity" :title="agent.bubble || agent.task || agent.role">
                        {{ agent.bubble || agent.task || agent.role }}
                      </p>
                    </div>
                  </div>

                  <div class="desk-footer">
                    <span class="emp-target mono" :title="agent.file || agent.tool">
                      <template v-if="agent.tool && agent.file">{{ agent.tool }} · {{ agent.file }}</template>
                      <template v-else-if="agent.file">{{ agent.file }}</template>
                      <template v-else-if="agent.tool">{{ agent.tool }}</template>
                      <template v-else>无工具调用</template>
                    </span>
                    <span class="desk-footer-right">
                      <span class="emp-fresh" :title="formatTime(agent.updatedAt)">{{ formatRelative(agent.updatedAt) }}</span>
                      <span class="emp-ctx" :class="{ warn: agent.contextPct > 80 }">{{ agent.contextPct }}%</span>
                    </span>
                  </div>

                  <div class="desk-meter">
                    <div
                      class="desk-meter-fill"
                      :class="{ warn: agent.contextPct > 80 }"
                      :style="{ width: `${Math.min(100, agent.contextPct)}%` }"
                    />
                  </div>
                </article>
              </div>
            </section>

            <div v-if="emptyRoles.length > 0" class="empty-roles-note">
              当前无成员职能：{{ emptyRoles.map((r) => `${r.zh} (0)`).join(' · ') }}
            </div>
          </template>

          <div v-else class="empty-floor">
            <p v-if="allAgents.length === 0">当前模式下暂无在线智能体。</p>
            <template v-else>
              <p>当前筛选条件下没有匹配的员工（共检测到 {{ allAgents.length }} 名在线智能体）。</p>
              <button class="reset-btn" @click="resetFilters">重置筛选条件</button>
            </template>
          </div>
        </div>
      </section>

      <!-- Right Inspector Panel -->
      <aside class="inspector">
        <div class="inspector-tabs">
          <button class="tab-btn" :class="{ active: activeTab === 'detail' }" @click="activeTab = 'detail'">
            {{ selectedAgent ? '员工详情' : '团队总览' }}
          </button>
          <button class="tab-btn" :class="{ active: activeTab === 'feed' }" @click="activeTab = 'feed'">
            实时动态 ({{ snapshot?.events?.length ?? 0 }})
          </button>
        </div>

        <div class="inspector-body">
          <template v-if="activeTab === 'detail'">
            <div v-if="selectedAgent" class="detail-pane">
              <div class="detail-hero">
                <PixelEmployee
                  :seed="`${selectedAgent.id}-${selectedAgent.name}`"
                  :engine="selectedAgent.engine"
                  :room="selectedAgent.room"
                  :status="selectedAgent.status"
                  :scale="3"
                />
                <div class="detail-hero-text">
                  <div class="detail-name-row">
                    <h2>{{ selectedAgent.name }}</h2>
                    <button class="text-action" @click="selectedAgentId = null">总览</button>
                  </div>
                  <div class="detail-status-line" :style="{ color: STATUS_META[selectedAgent.status].color }">
                    <span class="status-dot" :style="{ background: STATUS_META[selectedAgent.status].color }" />
                    <span>{{ STATUS_META[selectedAgent.status].label }}</span>
                    <span class="meta-sep">·</span>
                    <span class="detail-role">{{ roomLabel(selectedAgent.room) }}</span>
                  </div>
                  <div class="detail-engine-line">
                    <span :style="{ color: ENGINE_META[selectedAgent.engine].color }">
                      {{ ENGINE_META[selectedAgent.engine].label }}
                    </span>
                    <span class="meta-sep">·</span>
                    <span class="mono">{{ selectedAgent.model }}</span>
                  </div>
                </div>
              </div>

              <div class="detail-bubble">
                <div v-if="selectedAgent.task && selectedAgent.task !== selectedAgent.bubble" class="detail-task-line">
                  <span class="detail-task-label">任务主题</span>
                  <span>{{ selectedAgent.task }}</span>
                </div>
                <div>{{ selectedAgent.bubble || selectedAgent.role }}</div>
              </div>

              <div class="kv-grid">
                <div class="kv-item">
                  <span class="kv-label">归属项目</span>
                  <span class="kv-val" :title="selectedAgent.project || '未归属项目'">
                    {{ selectedAgent.project || '未归属项目' }}
                  </span>
                </div>
                <div class="kv-item">
                  <span class="kv-label">Git 分支</span>
                  <span class="kv-val mono" :title="selectedAgent.branch">{{ selectedAgent.branch || '无' }}</span>
                </div>
                <div class="kv-item">
                  <span class="kv-label">当前工具</span>
                  <span class="kv-val mono">{{ selectedAgent.tool || '无' }}</span>
                </div>
                <div class="kv-item">
                  <span class="kv-label">工作文件</span>
                  <span class="kv-val mono" :title="selectedAgent.file">{{ selectedAgent.file || '无' }}</span>
                </div>
                <div v-if="selectedAgent.parentId" class="kv-item kv-span-2">
                  <span class="kv-label">上级智能体</span>
                  <span class="kv-val">{{ parentLabel(selectedAgent.parentId) }}</span>
                </div>
                <div class="kv-item kv-span-2">
                  <span class="kv-label">最后活跃</span>
                  <span class="kv-val">{{ formatRelative(selectedAgent.updatedAt) }}（{{ formatTime(selectedAgent.updatedAt) }}）</span>
                </div>
              </div>

              <div class="meter-block">
                <div class="meter-head">
                  <span>上下文占用</span>
                  <strong>{{ selectedAgent.contextPct }}% · {{ selectedAgent.tokens.toLocaleString() }} tok</strong>
                </div>
                <div class="meter-track">
                  <div
                    class="meter-fill"
                    :class="{ warn: selectedAgent.contextPct > 80 }"
                    :style="{ width: `${Math.min(100, selectedAgent.contextPct)}%` }"
                  />
                </div>
              </div>

              <div v-if="selectedAgent.history?.length" class="history-block">
                <h3>最近操作记录</h3>
                <ul class="history-list">
                  <li v-for="(h, idx) in selectedAgent.history.slice(0, 8)" :key="`${h.ts}-${idx}`" class="history-row">
                    <span class="history-time">{{ formatTime(h.ts) }}</span>
                    <span class="history-action">{{ h.action }}</span>
                  </li>
                </ul>
              </div>
            </div>

            <!-- Team Distribution Overview when no individual agent is selected -->
            <div v-else class="overview-pane">
              <div class="overview-section">
                <div class="overview-head">
                  <h2>按项目分布</h2>
                  <button v-if="projectFilter !== 'all'" class="text-action" @click="projectFilter = 'all'">查看全部</button>
                  <span v-else>共 {{ projectDistribution.length }} 个项目</span>
                </div>
                <div class="dist-list">
                  <button
                    v-for="p in projectDistribution"
                    :key="p.key"
                    class="dist-row"
                    :class="{ selected: p.selected, muted: projectFilter !== 'all' && !p.selected }"
                    @click="toggleProject(p.key)"
                  >
                    <div class="dist-label-row">
                      <span class="dist-name">
                        <span class="status-dot" :style="{ background: p.color }" />
                        <span class="dist-ellipsis">{{ p.label }}</span>
                      </span>
                      <strong class="dist-count">
                        <span v-if="p.activeCount > 0" class="dist-active">{{ p.activeCount }} 活跃 · </span>{{ p.count }} 人
                      </strong>
                    </div>
                    <div class="dist-track">
                      <div class="dist-bar" :style="{ width: `${p.pct}%`, background: p.color }" />
                    </div>
                  </button>
                </div>
              </div>

              <div class="overview-section">
                <div class="overview-head">
                  <h2>按引擎分布</h2>
                  <span>共 {{ allAgents.length }} 人</span>
                </div>
                <div class="dist-list">
                  <button
                    v-for="item in engineDistribution"
                    :key="item.id"
                    class="dist-row"
                    :class="{ muted: !item.active }"
                    @click="toggleEngine(item.id)"
                  >
                    <div class="dist-label-row">
                      <span class="dist-name">
                        <span class="status-dot" :style="{ background: item.color }" />
                        {{ item.label }}
                      </span>
                      <strong class="dist-count">{{ item.count }} 人</strong>
                    </div>
                    <div class="dist-track">
                      <div class="dist-bar" :style="{ width: `${item.pct}%`, background: item.color }" />
                    </div>
                  </button>
                </div>
              </div>

              <div class="overview-section">
                <div class="overview-head">
                  <h2>按职能分布</h2>
                  <span>当前筛选 {{ scopedAgents.length }} 人</span>
                </div>
                <div class="dist-list">
                  <div v-for="r in roleDistribution" :key="r.id" class="dist-row static">
                    <div class="dist-label-row">
                      <span class="dist-name">
                        <span class="status-dot" :style="{ background: r.accent }" />
                        {{ r.zh }}
                      </span>
                      <strong class="dist-count">{{ r.count }} 人</strong>
                    </div>
                    <div class="dist-track">
                      <div class="dist-bar" :style="{ width: `${r.pct}%`, background: r.accent }" />
                    </div>
                  </div>
                </div>
              </div>

              <p class="overview-hint">
                点击左侧任意员工工位，查看放大像素形象、任务详情与操作记录；点击上方项目行可快速筛选该项目成员。
              </p>
            </div>
          </template>

          <template v-else>
            <div v-if="snapshot?.events?.length" class="feed-list">
              <div v-for="ev in snapshot.events.slice(0, 30)" :key="ev.id" class="feed-item">
                <div class="feed-meta">
                  <span class="feed-agent" :style="{ color: ENGINE_META[ev.engine].color }">{{ ev.agentName }}</span>
                  <span class="feed-time">{{ formatTime(ev.ts) }}</span>
                </div>
                <p class="feed-text">{{ ev.summary }}</p>
              </div>
            </div>
            <p v-else class="overview-hint">暂无事件流记录</p>
          </template>
        </div>
      </aside>
    </main>
  </div>
</template>
