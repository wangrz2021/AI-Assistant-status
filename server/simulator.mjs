import { ROOMS } from './classifier.mjs';

const NORMAL_TEMPLATES = [
  { id: 'sim-agy-1', name: 'AGY · Orchestrator', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'coordinator', role: 'Lead Planner', status: 'thinking', tool: 'update_steps', file: 'docs/architecture.md', bubble: '拆解 6 部门任务中' },
  { id: 'sim-agy-2', name: 'AGY · UI Polisher', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'ui', role: 'UI Designer', status: 'working', tool: 'edit_file', file: 'src/style.css', bubble: '微调玻璃态配色' },
  { id: 'sim-claude-1', name: 'Claude · Design Token', engine: 'claude', model: 'Claude Sonnet 4.6', room: 'ui', role: 'Design System', status: 'working', tool: 'Edit', file: 'styles/tokens.css', bubble: '同步图标与色板' },
  { id: 'sim-agy-3', name: 'AGY · Canvas 2.5D', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'edit_file', file: 'engine/isometricRenderer.ts', bubble: '渲染等距科技屋' },
  { id: 'sim-claude-2', name: 'Claude · Vue HUD', engine: 'claude', model: 'Claude Opus 4.6', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'Write', file: 'src/App.vue', bubble: '联调右侧抽屉' },
  { id: 'sim-gpt-1', name: 'Codex · WS Collector', engine: 'codex', model: 'GPT-5.3-Codex', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'apply_patch', file: 'server/collectors.mjs', bubble: '增量读取 JSONL' },
  { id: 'sim-claude-3', name: 'Claude · API Guard', engine: 'claude', model: 'Claude Sonnet 4.6', room: 'backend', role: 'Backend Dev', status: 'waiting', tool: 'ask_question', file: 'server/index.mjs', bubble: '需确认开放端口' },
  { id: 'sim-agy-4', name: 'AGY · QA Verifier', engine: 'antigravity', model: 'Gemini Flash', room: 'audit', role: 'Audit & QA', status: 'working', tool: 'run_command', file: 'tests/classifier.spec.ts', bubble: '执行 tsc 与单测' },
  { id: 'sim-gpt-2', name: 'Codex · Diff Reviewer', engine: 'codex', model: 'GPT-5.3-Codex', room: 'lounge', role: 'Code Reviewer', status: 'done', tool: 'git diff', file: 'README.md', bubble: '审查完毕，小憩中' },
  { id: 'sim-claude-4', name: 'Claude · Standby', engine: 'claude', model: 'Claude Haiku 4.5', room: 'lounge', role: 'Standby Helper', status: 'idle', tool: '', file: '', bubble: '待命喝咖啡 ☕' },
];

const SWARM_TEMPLATES = [
  // Coordinator Hub (1)
  { id: 'sw-hub-1', name: 'Swarm Coordinator', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'coordinator', role: 'Swarm Coordinator', status: 'working', tool: 'swarm', file: 'swarm/board.json', bubble: '调度 18 个并行 Worker' },
  // UI Design (3)
  { id: 'sw-ui-1', name: 'UI · Palette', engine: 'antigravity', model: 'Gemini Flash', room: 'ui', role: 'UI Designer', status: 'working', tool: 'edit_file', file: 'theme/palette.css', bubble: '霓虹描边校准' },
  { id: 'sw-ui-2', name: 'UI · Icons', engine: 'claude', model: 'Claude Sonnet 4.6', room: 'ui', role: 'Visual Designer', status: 'working', tool: 'Write', file: 'assets/badges.svg', bubble: '绘制引擎徽章' },
  { id: 'sw-ui-3', name: 'UI · Motion', engine: 'antigravity', model: 'Gemini Flash', room: 'ui', role: 'Motion Designer', status: 'working', tool: 'edit_file', file: 'styles/glass.css', bubble: '优化呼吸光效' },
  // Frontend Dev (6)
  { id: 'sw-fe-1', name: 'FE · Isometric Map', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'edit_file', file: 'engine/isoGrid.ts', bubble: '剖面墙体与地板' },
  { id: 'sw-fe-2', name: 'FE · Pathfinding', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'edit_file', file: 'engine/agents.ts', bubble: '人物平滑寻路' },
  { id: 'sw-fe-3', name: 'FE · Swarm Pods', engine: 'claude', model: 'Claude Opus 4.6', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'Edit', file: 'engine/podLayout.ts', bubble: '高密度工位扩容' },
  { id: 'sw-fe-4', name: 'FE · Top HUD', engine: 'claude', model: 'Claude Sonnet 4.6', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'Edit', file: 'components/TopBar.vue', bubble: '引擎筛选与进度条' },
  { id: 'sw-fe-5', name: 'FE · Inspector', engine: 'antigravity', model: 'Gemini Flash', room: 'frontend', role: 'Frontend Dev', status: 'working', tool: 'edit_file', file: 'components/Drawer.vue', bubble: '上下文占用监控' },
  { id: 'sw-fe-6', name: 'FE · Conduit FX', engine: 'codex', model: 'GPT-5.3-Codex', room: 'frontend', role: 'Frontend Dev', status: 'thinking', tool: 'apply_patch', file: 'engine/conduits.ts', bubble: '调优任务光束' },
  // Backend Dev (5)
  { id: 'sw-be-1', name: 'BE · AGY Tailer', engine: 'antigravity', model: 'Gemini Neon (High)', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'edit_file', file: 'server/agyCollector.mjs', bubble: '解析 brain 日志' },
  { id: 'sw-be-2', name: 'BE · Claude Tailer', engine: 'claude', model: 'Claude Sonnet 4.6', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'Edit', file: 'server/claudeCollector.mjs', bubble: '识别 Sidechain 分身' },
  { id: 'sw-be-3', name: 'BE · Codex Tailer', engine: 'codex', model: 'GPT-5.3-Codex', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'apply_patch', file: 'server/codexCollector.mjs', bubble: '采集 rollout 事件' },
  { id: 'sw-be-4', name: 'BE · Classifier', engine: 'antigravity', model: 'Gemini Flash', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'edit_file', file: 'server/classifier.mjs', bubble: '防抖分房状态机' },
  { id: 'sw-be-5', name: 'BE · WS Hub', engine: 'antigravity', model: 'Gemini Flash', room: 'backend', role: 'Backend Dev', status: 'working', tool: 'edit_file', file: 'server/index.mjs', bubble: '单进程 WS 广播' },
  // Audit & QA (4)
  { id: 'sw-qa-1', name: 'QA · Typecheck', engine: 'antigravity', model: 'Gemini Flash', room: 'audit', role: 'Audit & QA', status: 'working', tool: 'run_command', file: 'tsconfig.json', bubble: 'tsc 零错误校验' },
  { id: 'sw-qa-2', name: 'QA · Privacy Scan', engine: 'claude', model: 'Claude Opus 4.6', room: 'audit', role: 'Security Audit', status: 'working', tool: 'Grep', file: 'server/collectors.mjs', bubble: '脱敏密钥与提示词' },
  { id: 'sw-qa-3', name: 'QA · Memory Bench', engine: 'codex', model: 'GPT-5.3-Codex', room: 'audit', role: 'Perf Audit', status: 'waiting', tool: 'ask_question', file: 'server/index.mjs', bubble: 'RSS < 45MB 待放行' },
  { id: 'sw-qa-4', name: 'QA · Visual E2E', engine: 'antigravity', model: 'Gemini Flash', room: 'audit', role: 'Audit & QA', status: 'working', tool: 'run_command', file: 'dist/index.html', bubble: '验证 2.5D 渲染帧率' },
];

const SIM_ACTIONS = {
  coordinator: ['拆解子任务队列', '同步 Swarm 进度', '分发工单至前后端', '汇总架构依赖'],
  ui: ['校准房间霓虹描边', '微调毛玻璃层级', '导出引擎状态图标', '打磨气泡动效'],
  frontend: ['更新等距坐标系', '计算多排紧凑工位', '渲染任务能量连线', '优化 30fps 节流'],
  backend: ['尾部增量读取 96KB', '缓存 mtime 防重扫', '聚合三引擎快照', '校验 Webhook 上报'],
  audit: ['运行 tsc 类型检查', '审查路径脱敏规则', '核对内存 RSS 占用', '检查并发防抖逻辑'],
  lounge: ['待命喝咖啡 ☕', '任务完成休息中', '等待下一波指令'],
};

const stateByMode = {
  normal: { tick: 0, lastAt: 0, agents: [], events: [], progress: 62 },
  swarm: { tick: 0, lastAt: 0, agents: [], events: [], progress: 68 },
};

function initMode(mode, now) {
  const tpl = mode === 'swarm' ? SWARM_TEMPLATES : NORMAL_TEMPLATES;
  const st = stateByMode[mode];
  st.tick = 0;
  st.lastAt = now;
  st.progress = mode === 'swarm' ? 68 : 54;
  st.agents = tpl.map((t, idx) => ({
    id: t.id,
    name: t.name,
    engine: t.engine,
    model: t.model,
    room: t.room,
    role: t.role,
    status: t.status,
    tool: t.tool,
    file: t.file,
    task: t.bubble,
    bubble: t.bubble,
    parentId: mode === 'swarm' && t.room !== 'coordinator' ? 'sw-hub-1' : null,
    contextPct: Math.min(92, 24 + ((idx * 17) % 58)),
    tokens: 18_400 + idx * 9_350,
    updatedAt: now - idx * 1400,
    project: mode === 'normal' && idx % 3 === 2 ? 'piano-flow' : 'AI Assistant status',
    branch: mode === 'normal' && idx % 3 === 2 ? 'feat/midi-sync' : 'main',
    history: [
      { ts: now - 16_000, action: `${t.tool || 'standby'} ${t.file || ''}`.trim(), room: t.room },
      { ts: now - 4_000, action: t.bubble, room: t.room },
    ],
  }));
  st.events = [
    {
      id: `${mode}-init-1`,
      ts: now - 8_000,
      engine: 'antigravity',
      agentName: mode === 'swarm' ? 'Swarm Coordinator' : 'AGY · Orchestrator',
      fromRoom: 'coordinator',
      toRoom: 'frontend',
      summary: mode === 'swarm' ? 'Swarm 集群启动：已派发 18 个并行工单' : '完成 6 部门任务分工',
    },
    {
      id: `${mode}-init-2`,
      ts: now - 3_000,
      engine: 'claude',
      agentName: mode === 'swarm' ? 'FE · Swarm Pods' : 'Claude · Vue HUD',
      fromRoom: 'frontend',
      toRoom: 'audit',
      summary: '提交视图层更新，等待 QA 校验',
    },
  ];
}

function advanceMode(mode, now) {
  const st = stateByMode[mode];
  if (st.agents.length === 0) {
    initMode(mode, now);
    return;
  }
  if (now - st.lastAt < 1800) return;

  st.lastAt = now;
  st.tick += 1;

  // Update 2-3 agents gently each tick
  const count = mode === 'swarm' ? 3 : 2;
  for (let i = 0; i < count; i++) {
    const idx = (st.tick * 3 + i * 5) % st.agents.length;
    const a = st.agents[idx];
    const pool = SIM_ACTIONS[a.room] || SIM_ACTIONS.coordinator;
    const nextBubble = pool[(st.tick + idx) % pool.length];
    a.bubble = nextBubble;
    a.updatedAt = now;
    if (a.status === 'working' || a.status === 'thinking') {
      a.tokens += 420 + ((idx * 131) % 850);
      a.contextPct = Math.min(96, +(a.contextPct + 0.4).toFixed(1));
    }
    a.history = [{ ts: now, action: nextBubble, room: a.room }, ...a.history].slice(0, 8);
  }

  // In normal mode, occasionally move one agent between rooms to show live walking!
  if (mode === 'normal' && st.tick % 4 === 0) {
    const walker = st.agents[8]; // Codex Diff Reviewer
    const cycle = ['audit', 'frontend', 'backend', 'lounge'];
    const nextRoom = cycle[(Math.floor(st.tick / 4)) % cycle.length];
    const prevRoom = walker.room;
    walker.room = nextRoom;
    walker.status = nextRoom === 'lounge' ? 'done' : 'working';
    walker.tool = nextRoom === 'audit' ? 'git diff' : nextRoom === 'lounge' ? '' : 'edit_file';
    walker.bubble = (SIM_ACTIONS[nextRoom] || ['巡检中'])[0];
    walker.updatedAt = now;
    st.events = [
      {
        id: `ev-${now}-${st.tick}`,
        ts: now,
        engine: walker.engine,
        agentName: walker.name,
        fromRoom: prevRoom,
        toRoom: nextRoom,
        summary: `移步至 ${ROOMS.find((r) => r.id === nextRoom)?.zh || nextRoom}：${walker.bubble}`,
      },
      ...st.events,
    ].slice(0, 24);
  }

  // In swarm mode, pulse progress & emit coordinator handoffs
  if (mode === 'swarm') {
    st.progress = st.progress >= 98 ? 42 : +(st.progress + 1.2).toFixed(1);
    const targets = ['ui', 'frontend', 'backend', 'audit'];
    const targetRoom = targets[st.tick % targets.length];
    const targetAgent = st.agents.find((a) => a.room === targetRoom);
    if (targetAgent) {
      st.events = [
        {
          id: `sw-ev-${now}-${st.tick}`,
          ts: now,
          engine: targetAgent.engine,
          agentName: targetAgent.name,
          fromRoom: 'coordinator',
          toRoom: targetRoom,
          summary: `中枢派单 → ${targetAgent.name}：${targetAgent.bubble}`,
        },
        ...st.events,
      ].slice(0, 28);
    }
  }
}

export function getSimulatedSnapshot(mode, now = Date.now()) {
  const safeMode = mode === 'swarm' ? 'swarm' : 'normal';
  advanceMode(safeMode, now);
  const st = stateByMode[safeMode];

  const handoffs = safeMode === 'swarm'
    ? [
        { id: 'h-ui', fromRoom: 'coordinator', toRoom: 'ui', count: 3, active: true },
        { id: 'h-fe', fromRoom: 'coordinator', toRoom: 'frontend', count: 6, active: true },
        { id: 'h-be', fromRoom: 'coordinator', toRoom: 'backend', count: 5, active: true },
        { id: 'h-qa', fromRoom: 'coordinator', toRoom: 'audit', count: 4, active: true },
      ]
    : [
        { id: 'h-n-fe', fromRoom: 'coordinator', toRoom: 'frontend', count: 2, active: true },
        { id: 'h-n-be', fromRoom: 'coordinator', toRoom: 'backend', count: 2, active: true },
      ];

  return {
    mode: safeMode,
    swarmActive: safeMode === 'swarm',
    swarmProgress: st.progress,
    agents: st.agents.map((a) => ({ ...a })),
    handoffs,
    events: st.events.slice(0, 20),
    sources: {
      antigravity: { detected: true, sessions: st.agents.filter((a) => a.engine === 'antigravity').length },
      claude: { detected: true, sessions: st.agents.filter((a) => a.engine === 'claude').length },
      codex: { detected: true, sessions: st.agents.filter((a) => a.engine === 'codex').length },
      custom: { detected: false, sessions: 0 },
    },
  };
}
