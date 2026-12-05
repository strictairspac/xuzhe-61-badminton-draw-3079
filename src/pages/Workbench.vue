<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta, rowTime } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { snapshotTeamIds } from '../domain/bracket'
import { useWorkspace, workspace } from '../store'
import type { Snapshot } from '../core/types'
import FieldInput from '../components/FieldInput.vue'
import ResultPanel from '../components/ResultPanel.vue'
import ScenarioPicker from '../components/ScenarioPicker.vue'
import SectionHead from '../components/SectionHead.vue'
import BracketBoard from '../components/BracketBoard.vue'

const app = useWorkspace()
const scenarioIndex = ref(0)
const values = ref({ ...scenarios[0].values })
const excluded = ref<string[]>([])
const error = ref('')
const notice = ref('')
const run = computed(() => app.state.runs[0])
// 改排与唱名只能基于已签发的裁判单
const baseRun = computed<Snapshot | undefined>(() => {
  const signedIds = new Set(app.state.handoffs.map(handoff => handoff.runId))
  return app.state.runs.find(row => signedIds.has(row.id))
})
const redraft = computed(() => app.state.redraft)
const baseIds = computed(() => baseRun.value ? snapshotTeamIds(baseRun.value) : new Set<string>())
const lateTeams = computed(() => app.state.items.filter(item => !baseIds.value.has(item.id)))
const isReviewer = computed(() => app.state.role === 'reviewer')
const baseCallCount = computed(() =>
  baseRun.value ? app.state.calls.filter(call => call.runId === baseRun.value!.id).length : 0)

function choose(index: number) {
  scenarioIndex.value = index
  values.value = { ...scenarios[index].values }
  error.value = ''
}
function toggle(id: string) {
  excluded.value = excluded.value.includes(id) ? excluded.value.filter(value => value !== id) : [...excluded.value, id]
}
function submit() {
  const selected = app.state.items.filter(item => !excluded.value.includes(item.id)).map(item => item.id)
  error.value = workspace.run(values.value, scenarios[scenarioIndex.value].name, selected)
  notice.value = ''
}
function toggleCall(matchId: string, called: boolean) {
  if (!baseRun.value) return
  error.value = workspace.setCalled(baseRun.value.id, matchId, called)
}
function startRedraft() {
  if (!baseRun.value) return
  notice.value = ''
  error.value = workspace.prepareRedraft(baseRun.value.id, values.value)
}
function confirmRedraft() {
  error.value = workspace.commitRedraft()
  if (!error.value) notice.value = '新裁判单已生成，旧版完整保留在演算历史中，可继续处理补报队。'
}
function cancelRedraft() {
  workspace.discardRedraft()
  notice.value = '已保留完整旧版裁判单，可重新打开改排继续处理补报队。'
  error.value = ''
}
const shownResult = computed(() => redraft.value?.result ?? run.value?.result)
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[2]" hint="已唱名场次固定对手、场地与开场时间；补报队从已签发裁判单接着改排。" />
    <div class="work-grid">
      <form class="panel" novalidate @submit.prevent="submit">
        <h2>演算方案</h2><ScenarioPicker :active="scenarioIndex" @choose="choose" />
        <div class="form-grid compact">
          <FieldInput v-for="field in controls" :key="field.key" :field="field" :value="values[field.key] ?? ''"
            @change="values[field.key] = $event" />
        </div>
        <fieldset class="checklist"><legend>输入记录</legend>
          <label v-for="item in app.state.items" :key="item.id">
            <input type="checkbox" :checked="!excluded.includes(item.id)" @change="toggle(item.id)" />
            {{ item.name }}
            <small v-if="baseIds.has(item.id)" class="muted">在裁判单</small>
            <small v-else class="late-tag">补报</small>
          </label>
        </fieldset>
        <div class="actions">
          <AppButton primary type="submit" :disabled="app.state.role === 'reader'">{{ meta.action }}</AppButton>
          <RouterLink v-if="run" class="app-link" to="/handoff">转到{{ meta.modules[3] }}</RouterLink>
        </div>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      </form>

      <div class="result-stack">
        <section v-if="baseRun" class="panel">
          <div class="actions">
            <h2>裁判单签位</h2>
            <StatusPill :tone="baseCallCount ? 'good' : 'neutral'">{{ baseCallCount }} 场已唱名</StatusPill>
          </div>
          <p class="sheet-meta">
            基准单：{{ baseRun.scenario }} · {{ rowTime(baseRun.at) }}
            <template v-if="baseRun.baseRunId"> · 改排版本</template>
          </p>
          <BracketBoard :bracket="baseRun.result.bracket" :calls="app.state.calls" :run-id="baseRun.id"
            :can-call="isReviewer" @toggle="toggleCall" />
          <div class="actions action-row">
            <AppButton primary :disabled="!isReviewer || !lateTeams.length || Boolean(redraft)" @click="startRedraft">
              改排补报队（{{ lateTeams.length }}）
            </AppButton>
            <small v-if="!isReviewer">请切换到复核员执行唱名与改排。</small>
            <small v-else-if="!lateTeams.length">当前没有补报队，无需改排。</small>
          </div>
        </section>
        <section v-else class="panel">
          <h2>裁判单签位</h2>
          <p class="empty">还没有已签发的裁判单。请先在左侧生成演算，再到{{ meta.modules[3] }}签发。</p>
        </section>

        <section v-if="redraft" class="panel redraft-panel">
          <div class="actions"><h2>改排预览（旧单继续有效）</h2>
            <StatusPill :tone="redraft.blocks.length ? 'warn' : 'good'">
              {{ redraft.blocks.length ? '存在卡位' : '可以换单' }}
            </StatusPill>
          </div>
          <ul v-if="redraft.blocks.length" class="block-list">
            <li v-for="(block, index) in redraft.blocks" :key="index" class="feedback">
              <strong v-if="block.team">{{ block.team.name }}</strong>
              <template v-else>改排</template> 卡在
              <template v-if="block.slot">第 {{ block.slot }} 签：</template>
              <template v-else>：</template>{{ block.reason }}。旧裁判单继续使用。
            </li>
          </ul>
          <p v-else class="feedback good-note">补报队已拿到签位，已唱名场次原样保留。</p>
          <BracketBoard :bracket="redraft.result.bracket" :calls="app.state.calls" :run-id="redraft.baseRunId"
            :highlight-ids="redraft.addedIds" />
          <div class="actions action-row">
            <AppButton primary :disabled="!isReviewer || Boolean(redraft.blocks.length)" @click="confirmRedraft">确认换单</AppButton>
            <AppButton :disabled="!isReviewer" @click="cancelRedraft">放弃，保留旧单</AppButton>
          </div>
        </section>

        <ResultPanel v-if="shownResult" :result="shownResult" />
        <section v-else class="panel"><h2>等待演算</h2><p>{{ meta.method }}</p></section>
      </div>
    </div>
  </main>
</template>
