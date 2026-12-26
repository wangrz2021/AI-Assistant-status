<script setup lang="ts">
import { computed } from 'vue';
import type { AgentStatus, EngineId, RoomId } from '../types';

const props = withDefaults(
  defineProps<{
    seed: string;
    engine: EngineId;
    room: RoomId;
    status: AgentStatus;
    scale?: number;
  }>(),
  {
    scale: 2,
  },
);

const SKIN_TONES = [
  { main: '#f6d0b1', shadow: '#dda882', cheek: '#e89d8b' },
  { main: '#fce0c7', shadow: '#e4bc99', cheek: '#efb0a1' },
  { main: '#e2ad74', shadow: '#c28a52', cheek: '#d48d68' },
  { main: '#c5874d', shadow: '#9e6533', cheek: '#b56e45' },
  { main: '#965c32', shadow: '#73411f', cheek: '#884a2a' },
] as const;

const HAIR_COLORS = [
  { main: '#252a38', hi: '#3f475e' },
  { main: '#5e3422', hi: '#824b33' },
  { main: '#2c1e18', hi: '#4a3329' },
  { main: '#c9933b', hi: '#e3b45b' },
  { main: '#8c352d', hi: '#b54d42' },
  { main: '#64748b', hi: '#94a3b8' },
] as const;

const ENGINE_UNIFORMS: Record<EngineId, { main: string; shadow: string; collar: string; badge: string; glow: string }> = {
  antigravity: { main: '#5b61eb', shadow: '#3d41b8', collar: '#c7d2fe', badge: '#38bdf8', glow: '#818cf8' },
  claude: { main: '#df6b27', shadow: '#a84714', collar: '#fed7aa', badge: '#fde047', glow: '#fb923c' },
  codex: { main: '#16a374', shadow: '#0e7452', collar: '#bbf7d0', badge: '#67e8f9', glow: '#34d399' },
  custom: { main: '#64748b', shadow: '#475569', collar: '#e2e8f0', badge: '#cbd5e1', glow: '#94a3b8' },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const traits = computed(() => {
  const h = hashSeed(props.seed);
  return {
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hairColor: HAIR_COLORS[(h >>> 4) % HAIR_COLORS.length],
    hairStyle: (h >>> 8) % 5, // 0: neat, 1: side-part, 2: long bob, 3: spiky, 4: bun
    hasGlasses: ((h >>> 12) % 3 === 0) || props.room === 'backend' || props.room === 'audit',
  };
});

const uniform = computed(() => ENGINE_UNIFORMS[props.engine]);

const screenPalette = computed(() => {
  switch (props.status) {
    case 'working':
      return { bg: '#0c2338', line1: '#38bdf8', line2: '#34d399', line3: '#a5b4fc', active: true };
    case 'thinking':
      return { bg: '#1b1636', line1: '#c4b5fd', line2: '#818cf8', line3: '#38bdf8', active: true };
    case 'waiting':
      return { bg: '#33121e', line1: '#fb7185', line2: '#fbbf24', line3: '#fda4af', active: true };
    case 'error':
      return { bg: '#3b1114', line1: '#f87171', line2: '#ef4444', line3: '#fca5a5', active: true };
    case 'done':
      return { bg: '#0e2922', line1: '#34d399', line2: '#6ee7b7', line3: '#10b981', active: false };
    default:
      return { bg: '#131922', line1: '#334155', line2: '#1e293b', line3: '#334155', active: false };
  }
});

const roomBgTint = computed(() => {
  switch (props.room) {
    case 'coordinator': return '#1c1833';
    case 'ui': return '#2a1624';
    case 'frontend': return '#102431';
    case 'backend': return '#102621';
    case 'audit': return '#292112';
    default: return '#171c26';
  }
});

const widthPx = computed(() => 36 * props.scale);
const heightPx = computed(() => 32 * props.scale);
</script>

<template>
  <svg
    class="pixel-employee"
    :class="[`status-${status}`, `room-${room}`]"
    :width="widthPx"
    :height="heightPx"
    viewBox="0 0 36 32"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <!-- Studio cubicle backdrop -->
    <rect x="0" y="0" width="36" height="25" :fill="roomBgTint" />
    <rect x="0" y="25" width="36" height="7" fill="#0d1117" />
    <!-- Subtle wall panel seam -->
    <rect x="0" y="22" width="36" height="1" fill="#ffffff" fill-opacity="0.06" />

    <!-- Active monitor ambient glow on wall -->
    <rect
      v-if="screenPalette.active"
      x="1"
      y="10"
      width="12"
      height="12"
      :fill="uniform.glow"
      fill-opacity="0.14"
    />

    <!-- Chair back behind employee -->
    <rect x="13" y="13" width="11" height="10" fill="#1e2633" />
    <rect x="14" y="12" width="9" height="1" fill="#2b3648" />

    <!-- Back hair layer for long bob / bun -->
    <g v-if="traits.hairStyle === 2">
      <rect x="13" y="8" width="11" height="10" :fill="traits.hairColor.main" />
    </g>
    <g v-else-if="traits.hairStyle === 4">
      <rect x="16" y="2" width="5" height="3" :fill="traits.hairColor.main" />
      <rect x="17" y="2" width="2" height="1" :fill="traits.hairColor.hi" />
    </g>

    <!-- Employee Torso & Engine Uniform -->
    <rect x="14" y="16" width="9" height="7" :fill="uniform.main" />
    <rect x="13" y="17" width="1" height="6" :fill="uniform.shadow" />
    <rect x="23" y="17" width="1" height="6" :fill="uniform.shadow" />
    <rect x="14" y="21" width="9" height="2" :fill="uniform.shadow" />
    <!-- Shirt collar / inner tee -->
    <rect x="16" y="16" width="5" height="2" :fill="uniform.collar" />
    <rect x="17" y="18" width="3" height="1" :fill="uniform.collar" />
    <!-- Engine chest pin -->
    <rect x="20" y="18" width="2" height="2" :fill="uniform.badge" />

    <!-- Neck -->
    <rect x="17" y="15" width="3" height="2" :fill="traits.skin.shadow" />

    <!-- Ears -->
    <rect x="13" y="10" width="1" height="3" :fill="traits.skin.shadow" />
    <rect x="23" y="10" width="1" height="3" :fill="traits.skin.shadow" />

    <!-- Head / Face -->
    <rect x="14" y="7" width="9" height="8" :fill="traits.skin.main" />
    <rect x="14" y="14" width="9" height="1" :fill="traits.skin.shadow" />
    <rect x="15" y="15" width="7" height="1" :fill="traits.skin.shadow" />

    <!-- Cheek tint -->
    <rect x="14" y="12" width="1" height="1" :fill="traits.skin.cheek" fill-opacity="0.7" />
    <rect x="22" y="12" width="1" height="1" :fill="traits.skin.cheek" fill-opacity="0.7" />

    <!-- Eyes & Expression by status -->
    <g v-if="status === 'idle'">
      <!-- Calm resting eyes -->
      <rect x="15" y="11" width="2" height="1" fill="#1e2430" />
      <rect x="20" y="11" width="2" height="1" fill="#1e2430" />
      <rect x="18" y="13" width="2" height="1" :fill="traits.skin.shadow" />
    </g>
    <g v-else-if="status === 'done'">
      <!-- Happy eyes -->
      <rect x="15" y="11" width="2" height="1" fill="#1e2430" />
      <rect x="16" y="10" width="1" height="1" fill="#1e2430" />
      <rect x="20" y="11" width="2" height="1" fill="#1e2430" />
      <rect x="20" y="10" width="1" height="1" fill="#1e2430" />
      <rect x="17" y="13" width="3" height="1" fill="#9a4b43" />
    </g>
    <g v-else-if="status === 'error'">
      <!-- Worried / alert eyes -->
      <rect x="15" y="10" width="2" height="2" fill="#1e2430" />
      <rect x="20" y="10" width="2" height="2" fill="#1e2430" />
      <rect x="15" y="10" width="1" height="1" fill="#fca5a5" />
      <rect x="20" y="10" width="1" height="1" fill="#fca5a5" />
      <rect x="17" y="13" width="3" height="1" fill="#7f1d1d" />
    </g>
    <g v-else>
      <!-- Focused / attentive eyes -->
      <rect x="15" y="10" width="2" height="2" fill="#161b22" />
      <rect x="20" y="10" width="2" height="2" fill="#161b22" />
      <rect x="15" y="10" width="1" height="1" fill="#ffffff" />
      <rect x="20" y="10" width="1" height="1" fill="#ffffff" />
      <rect x="18" y="13" width="2" height="1" fill="#b46a5a" />
    </g>

    <!-- Eyewear (Glasses / QA Amber Visor) -->
    <g v-if="room === 'audit'">
      <rect x="14" y="10" width="4" height="2" fill="#fbbf24" fill-opacity="0.38" />
      <rect x="19" y="10" width="4" height="2" fill="#fbbf24" fill-opacity="0.38" />
      <rect x="14" y="9" width="9" height="1" fill="#f59e0b" />
    </g>
    <g v-else-if="traits.hasGlasses">
      <rect x="14" y="10" width="4" height="2" fill="#93c5fd" fill-opacity="0.18" />
      <rect x="19" y="10" width="4" height="2" fill="#93c5fd" fill-opacity="0.18" />
      <rect x="14" y="9" width="4" height="1" fill="#475569" />
      <rect x="19" y="9" width="4" height="1" fill="#475569" />
      <rect x="18" y="10" width="1" height="1" fill="#475569" />
    </g>

    <!-- Hair Styles (distinct per employee) -->
    <g v-if="traits.hairStyle === 0">
      <!-- Neat studio cut -->
      <rect x="14" y="5" width="9" height="3" :fill="traits.hairColor.main" />
      <rect x="13" y="6" width="1" height="4" :fill="traits.hairColor.main" />
      <rect x="23" y="6" width="1" height="4" :fill="traits.hairColor.main" />
      <rect x="15" y="5" width="4" height="1" :fill="traits.hairColor.hi" />
    </g>
    <g v-else-if="traits.hairStyle === 1">
      <!-- Side-swept bangs -->
      <rect x="14" y="5" width="9" height="3" :fill="traits.hairColor.main" />
      <rect x="13" y="6" width="2" height="4" :fill="traits.hairColor.main" />
      <rect x="23" y="6" width="1" height="3" :fill="traits.hairColor.main" />
      <rect x="15" y="8" width="5" height="1" :fill="traits.hairColor.main" />
      <rect x="16" y="5" width="5" height="1" :fill="traits.hairColor.hi" />
    </g>
    <g v-else-if="traits.hairStyle === 2">
      <!-- Long bob framing face -->
      <rect x="14" y="5" width="9" height="3" :fill="traits.hairColor.main" />
      <rect x="13" y="6" width="2" height="8" :fill="traits.hairColor.main" />
      <rect x="22" y="6" width="2" height="8" :fill="traits.hairColor.main" />
      <rect x="15" y="5" width="5" height="1" :fill="traits.hairColor.hi" />
    </g>
    <g v-else-if="traits.hairStyle === 3">
      <!-- Spiky / tousled -->
      <rect x="14" y="5" width="9" height="3" :fill="traits.hairColor.main" />
      <rect x="14" y="4" width="2" height="1" :fill="traits.hairColor.main" />
      <rect x="17" y="3" width="3" height="2" :fill="traits.hairColor.main" />
      <rect x="21" y="4" width="2" height="1" :fill="traits.hairColor.main" />
      <rect x="13" y="7" width="1" height="3" :fill="traits.hairColor.main" />
      <rect x="23" y="7" width="1" height="3" :fill="traits.hairColor.main" />
      <rect x="18" y="4" width="2" height="1" :fill="traits.hairColor.hi" />
    </g>
    <g v-else>
      <!-- Top bun + clean bangs -->
      <rect x="14" y="5" width="9" height="3" :fill="traits.hairColor.main" />
      <rect x="13" y="7" width="1" height="3" :fill="traits.hairColor.main" />
      <rect x="23" y="7" width="1" height="3" :fill="traits.hairColor.main" />
      <rect x="16" y="5" width="4" height="1" :fill="traits.hairColor.hi" />
    </g>

    <!-- Role Headgear -->
    <!-- UI Designer: Rose Beret -->
    <g v-if="room === 'ui'">
      <rect x="13" y="3" width="9" height="3" fill="#e11d48" />
      <rect x="14" y="2" width="6" height="1" fill="#fb7185" />
      <rect x="16" y="1" width="2" height="1" fill="#fda4af" />
    </g>
    <!-- Frontend Dev: Cyan Studio Headphones -->
    <g v-else-if="room === 'frontend'">
      <rect x="14" y="4" width="9" height="1" fill="#334155" />
      <rect x="12" y="8" width="2" height="5" fill="#0891b2" />
      <rect x="12" y="9" width="1" height="3" fill="#22d3ee" />
      <rect x="23" y="8" width="2" height="5" fill="#0891b2" />
      <rect x="24" y="9" width="1" height="3" fill="#22d3ee" />
    </g>
    <!-- Coordinator: Comms Headset + Mic -->
    <g v-else-if="room === 'coordinator'">
      <rect x="14" y="4" width="9" height="1" fill="#7c3aed" />
      <rect x="12" y="9" width="2" height="4" fill="#8b5cf6" />
      <rect x="13" y="13" width="4" height="1" fill="#c4b5fd" />
      <rect x="17" y="13" width="1" height="1" fill="#38bdf8" />
    </g>

    <!-- Employee Hands / Pose -->
    <g v-if="status === 'waiting'" class="hand-raise">
      <!-- Raised hand signaling user -->
      <rect x="24" y="14" width="2" height="5" :fill="uniform.main" />
      <rect x="24" y="12" width="2" height="2" :fill="traits.skin.main" />
      <rect x="12" y="21" width="3" height="2" :fill="traits.skin.main" />
    </g>
    <g v-else-if="status === 'thinking'">
      <!-- Hand to chin -->
      <rect x="20" y="15" width="2" height="3" :fill="traits.skin.main" />
      <rect x="12" y="21" width="3" height="2" :fill="traits.skin.main" />
    </g>
    <g v-else class="hands-typing">
      <!-- Hands at desk / keyboard -->
      <rect x="12" y="21" width="3" height="2" :fill="traits.skin.main" />
      <rect x="21" y="21" width="3" height="2" :fill="traits.skin.main" />
    </g>

    <!-- Desk Surface -->
    <rect x="1" y="23" width="34" height="3" fill="#3d352e" />
    <rect x="1" y="23" width="34" height="1" fill="#54493f" />
    <rect x="1" y="26" width="34" height="2" fill="#25201c" />
    <!-- Desk legs -->
    <rect x="3" y="28" width="2" height="4" fill="#1e2430" />
    <rect x="31" y="28" width="2" height="4" fill="#1e2430" />

    <!-- Keyboard in front of employee -->
    <rect x="13" y="23" width="10" height="2" fill="#1f2937" />
    <rect x="14" y="23" width="8" height="1" fill="#475569" />

    <!-- Left-side Computer Monitor (unobstructed view of screen & employee) -->
    <rect x="2" y="14" width="10" height="8" fill="#1e293b" />
    <rect x="3" y="15" width="8" height="6" :fill="screenPalette.bg" />
    <!-- Monitor stand -->
    <rect x="6" y="22" width="2" height="2" fill="#334155" />
    <rect x="4" y="23" width="6" height="1" fill="#475569" />
    <!-- Monitor screen content -->
    <g :class="{ 'screen-pulse': status === 'working' || status === 'thinking' }">
      <rect x="4" y="16" width="5" height="1" :fill="screenPalette.line1" />
      <rect x="4" y="18" width="6" height="1" :fill="screenPalette.line2" />
      <rect x="4" y="20" width="4" height="1" :fill="screenPalette.line3" />
    </g>

    <!-- Right-side Role Desk Prop -->
    <!-- Backend: Mini Server Rack with blinking LEDs -->
    <g v-if="room === 'backend'">
      <rect x="27" y="15" width="6" height="9" fill="#1e293b" />
      <rect x="28" y="16" width="4" height="2" fill="#0f172a" />
      <rect x="28" y="19" width="4" height="2" fill="#0f172a" />
      <rect x="28" y="22" width="4" height="1" fill="#0f172a" />
      <rect x="29" y="16" width="1" height="1" fill="#34d399" class="led-blink" />
      <rect x="31" y="16" width="1" height="1" fill="#22d3ee" />
      <rect x="29" y="19" width="1" height="1" fill="#34d399" />
      <rect x="31" y="19" width="1" height="1" fill="#fbbf24" class="led-blink" />
    </g>
    <!-- UI: Color Swatch Palette & Stylus -->
    <g v-else-if="room === 'ui'">
      <rect x="27" y="18" width="6" height="5" fill="#334155" />
      <rect x="28" y="19" width="2" height="1" fill="#fb7185" />
      <rect x="31" y="19" width="1" height="1" fill="#fbbf24" />
      <rect x="28" y="21" width="1" height="1" fill="#38bdf8" />
      <rect x="30" y="21" width="2" height="1" fill="#a78bfa" />
    </g>
    <!-- Audit / QA: Shield / Checklist Clipboard -->
    <g v-else-if="room === 'audit'">
      <rect x="27" y="17" width="6" height="6" fill="#44403c" />
      <rect x="28" y="18" width="4" height="4" fill="#fef3c7" />
      <rect x="29" y="19" width="2" height="1" fill="#10b981" />
      <rect x="29" y="21" width="2" height="1" fill="#f59e0b" />
    </g>
    <!-- Coordinator: Strategy Radar / Flag Tablet -->
    <g v-else-if="room === 'coordinator'">
      <rect x="27" y="17" width="6" height="6" fill="#312e81" />
      <rect x="28" y="18" width="4" height="4" fill="#1e1b4b" />
      <rect x="29" y="19" width="2" height="2" fill="#a78bfa" />
      <rect x="30" y="19" width="1" height="1" fill="#38bdf8" />
    </g>
    <!-- Frontend: Secondary Mini Preview Screen -->
    <g v-else-if="room === 'frontend'">
      <rect x="27" y="17" width="6" height="6" fill="#1e293b" />
      <rect x="28" y="18" width="4" height="4" fill="#083344" />
      <rect x="28" y="18" width="4" height="1" fill="#22d3ee" />
      <rect x="29" y="20" width="2" height="1" fill="#67e8f9" />
    </g>
    <!-- Lounge / Idle: Warm Steaming Coffee Mug -->
    <g v-else>
      <rect x="28" y="20" width="4" height="4" fill="#e2e8f0" />
      <rect x="32" y="21" width="1" height="2" fill="#cbd5e1" />
      <rect x="29" y="20" width="2" height="1" fill="#78350f" />
      <rect x="29" y="18" width="1" height="1" fill="#cbd5e1" fill-opacity="0.6" />
      <rect x="31" y="17" width="1" height="1" fill="#cbd5e1" fill-opacity="0.45" />
    </g>

    <!-- Status Floating Pixel Indicator (Top-Right) -->
    <g v-if="status === 'waiting'" class="alert-pulse">
      <rect x="27" y="2" width="7" height="7" fill="#f43f5e" />
      <rect x="28" y="3" width="5" height="5" fill="#fff1f2" />
      <rect x="30" y="3" width="1" height="3" fill="#e11d48" />
      <rect x="30" y="7" width="1" height="1" fill="#e11d48" />
    </g>
    <g v-else-if="status === 'error'" class="alert-pulse">
      <rect x="27" y="2" width="7" height="7" fill="#dc2626" />
      <rect x="30" y="3" width="1" height="3" fill="#ffffff" />
      <rect x="30" y="7" width="1" height="1" fill="#ffffff" />
    </g>
    <g v-else-if="status === 'thinking'" class="think-dots">
      <rect x="26" y="4" width="2" height="2" fill="#a78bfa" />
      <rect x="29" y="4" width="2" height="2" fill="#c4b5fd" />
      <rect x="32" y="4" width="2" height="2" fill="#818cf8" />
    </g>
    <g v-else-if="status === 'done'">
      <rect x="28" y="3" width="6" height="6" fill="#065f46" />
      <rect x="29" y="6" width="1" height="1" fill="#34d399" />
      <rect x="30" y="7" width="1" height="1" fill="#34d399" />
      <rect x="31" y="6" width="1" height="1" fill="#34d399" />
      <rect x="32" y="5" width="1" height="1" fill="#34d399" />
    </g>
    <g v-else-if="status === 'idle'">
      <!-- Subtle Zz -->
      <rect x="28" y="5" width="3" height="1" fill="#64748b" />
      <rect x="29" y="6" width="1" height="1" fill="#64748b" />
      <rect x="28" y="7" width="3" height="1" fill="#64748b" />
      <rect x="32" y="3" width="2" height="1" fill="#94a3b8" />
      <rect x="32" y="4" width="2" height="1" fill="#94a3b8" />
    </g>
  </svg>
</template>

<style scoped>
.pixel-employee {
  display: block;
  image-rendering: pixelated;
  border-radius: 6px;
  flex-shrink: 0;
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.status-working .hands-typing {
  animation: pixel-type 0.55s steps(2, end) infinite;
}

.status-working .screen-pulse,
.status-thinking .screen-pulse {
  animation: pixel-screen 1.6s steps(2, end) infinite;
}

.status-thinking .think-dots {
  animation: pixel-blink 1.2s steps(2, end) infinite;
}

.alert-pulse {
  animation: pixel-blink 0.9s steps(2, end) infinite;
}

.led-blink {
  animation: pixel-blink 1.4s steps(2, end) infinite;
}

@keyframes pixel-type {
  0% { transform: translateY(0); }
  100% { transform: translateY(-1px); }
}

@keyframes pixel-screen {
  0% { opacity: 1; }
  100% { opacity: 0.72; }
}

@keyframes pixel-blink {
  0% { opacity: 1; }
  100% { opacity: 0.4; }
}

@media (prefers-reduced-motion: reduce) {
  .status-working .hands-typing,
  .status-working .screen-pulse,
  .status-thinking .screen-pulse,
  .status-thinking .think-dots,
  .alert-pulse,
  .led-blink {
    animation: none;
  }
}
</style>
