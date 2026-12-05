<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import BracketBoard from '../components/BracketBoard.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const isReviewer = computed(() => app.state.role === 'reviewer')
const callCount = computed(() =>
  run.value ? app.state.calls.filter(call => call.runId === run.value!.id).length : 0)
const pendingRedraft = computed(() => app.state.redraft)
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
function toggleCall(matchId: string, called: boolean) {
  if (!run.value) return
  error.value = workspace.setCalled(run.value.id, matchId, called)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论，唱名标记场次，签发并导出交接凭证。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="!isReviewer" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="!isReviewer" @click="error = workspace.sign(run.id, note)">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && !isReviewer">请切换到复核员签发。</p>
        </section>
        <section v-if="pendingRedraft" class="panel">
          <h2>未完成的改排</h2>
          <p>存在一份尚未换单的改排预览，旧版裁判单完整保留。回到{{ meta.modules[2] }}可接着处理补报队。</p>
          <div class="actions"><RouterLink class="app-link" to="/workbench">继续改排 →</RouterLink></div>
        </section>
      </div>
      <div class="result-stack">
        <section class="panel">
          <div class="actions"><h2>签位唱名</h2><StatusPill :tone="callCount ? 'good' : 'neutral'">{{ callCount }} 场已唱名</StatusPill></div>
          <BracketBoard :bracket="run.result.bracket" :calls="app.state.calls" :run-id="run.id"
            :can-call="isReviewer && Boolean(signed)" @toggle="toggleCall" />
          <p v-if="isReviewer && !signed" class="muted">先签发裁判单，才能标记唱名。</p>
        </section>
        <ResultPanel :result="run.result" />
      </div>
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
