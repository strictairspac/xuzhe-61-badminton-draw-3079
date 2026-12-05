<script setup lang="ts">
import { computed } from 'vue'
import type { Bracket, CallRecord } from '../core/types'
import { clockTime, matchId } from '../domain/bracket'

const props = defineProps<{
  bracket: Bracket
  calls?: CallRecord[]
  runId?: string
  canCall?: boolean
  highlightIds?: string[]
}>()
const emit = defineEmits<{ toggle: [matchId: string, called: boolean] }>()

const calledSet = computed(() => {
  if (!props.runId) return new Set<string>()
  return new Set((props.calls ?? []).filter(call => call.runId === props.runId).map(call => call.matchId))
})
const highlights = computed(() => new Set(props.highlightIds ?? []))

function isCalled(slot: number) {
  return calledSet.value.has(matchId(slot))
}
function onToggle(slot: number, event: Event) {
  emit('toggle', matchId(slot), (event.target as HTMLInputElement).checked)
}
</script>

<template>
  <div class="table-scroll bracket-scroll">
    <table class="bracket-table" aria-label="首轮签位">
      <thead><tr>
        <th scope="col">签位</th><th scope="col">对阵 / 轮空</th><th scope="col">分组</th>
        <th scope="col">场地</th><th scope="col">开场时间</th><th scope="col">状态</th>
        <th v-if="canCall" scope="col">唱名</th>
      </tr></thead>
      <tbody>
        <tr v-for="match in bracket.matches" :key="match.slot" :class="{ pinned: match.pinned || isCalled(match.slot) }">
          <th scope="row">第 {{ match.slot }} 签</th>
          <td>
            <span v-if="match.bye || !match.b" class="bye-cell">
              {{ match.a?.name ?? '空签' }}
              <small v-if="match.protectedBye">（种子轮空保护签）</small>
              <small v-else>（首轮轮空）</small>
            </span>
            <template v-else>
              <span :class="{ 'new-team': match.a && highlights.has(match.a.id) }">{{ match.a?.name }}</span>
              <span class="vs">/</span>
              <span :class="{ 'new-team': match.b && highlights.has(match.b.id) }">{{ match.b?.name }}</span>
            </template>
          </td>
          <td>
            <template v-if="!match.bye && match.b">{{ match.a?.group }} · {{ match.b.group }}</template>
            <small v-else>{{ match.a?.group ?? '—' }}</small>
          </td>
          <td>{{ match.b && !match.bye ? match.court + ' 号场' : '—' }}</td>
          <td>{{ match.b && !match.bye && match.start !== undefined ? clockTime(match.start) : '—' }}</td>
          <td>
            <StatusPill v-if="isCalled(match.slot) || match.pinned" tone="good">已唱名</StatusPill>
            <StatusPill v-else-if="match.protectedBye" tone="neutral">保护轮空</StatusPill>
            <StatusPill v-else-if="match.bye" tone="neutral">轮空</StatusPill>
            <StatusPill v-else tone="neutral">待唱名</StatusPill>
          </td>
          <td v-if="canCall">
            <input v-if="match.b && !match.bye" type="checkbox" :checked="isCalled(match.slot)"
              :aria-label="'第 ' + match.slot + ' 签唱名'" @change="onToggle(match.slot, $event)" />
            <small v-else>—</small>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
