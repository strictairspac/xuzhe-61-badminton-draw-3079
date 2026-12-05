import { createServer } from 'vite'
import { createSSRApp, h } from 'vue'
import { strict as assert } from 'node:assert'

const storage: Record<string, string> = {}
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value },
    removeItem: (key: string) => { delete storage[key] },
  },
})

const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
try {
  const { createPinia, setActivePinia } = await server.ssrLoadModule('pinia')
  const { renderToString } = await server.ssrLoadModule('vue/server-renderer')
  const recordsMod = await server.ssrLoadModule('/src/domain/records.ts')
  const controlsMod = await server.ssrLoadModule('/src/domain/controls.ts')

  // 走完整业务流程造出丰富状态（直接用 store 模块导出的单例，与页面同源）
  const storeMod = await server.ssrLoadModule('/src/store.ts')
  const ws = storeMod.workspace
  const pinia = createPinia()
  setActivePinia(pinia)
  storeMod.useWorkspace()
  const params = { ...controlsMod.scenarios[0].values }
  const ids = recordsMod.seedRecords.map((r: { id: string }) => r.id)
  ws.role('operator')
  ws.run(params, '两片场地', ids)
  const runId = ws.state().runs[0].id
  ws.role('reviewer')
  ws.sign(runId, '首轮裁判单')
  const firstMatch = ws.state().runs[0].result.bracket.matches.find((m: { b: unknown }) => m.b)
  ws.setCalled(runId, `match-${firstMatch.slot - 1}`, true)
  ws.role('operator')
  ws.save({ id: '', name: '河湾补报队', group: '河湾球社', values: { seed: 0, ready: 12 }, note: '补报' })
  ws.role('reviewer')
  ws.prepareRedraft(runId, params)

  const Workbench = (await server.ssrLoadModule('/src/pages/Workbench.vue')).default
  const Handoff = (await server.ssrLoadModule('/src/pages/Handoff.vue')).default
  const render = (Page: unknown) => {
    const app = createSSRApp({ render: () => h(Page as never) })
    app.use(pinia)
    app.component('AppButton', { props: ['primary', 'type', 'disabled'], template: '<button><slot /></button>' })
    app.component('StatusPill', { props: ['tone'], template: '<span><slot /></span>' })
    app.component('RouterLink', { props: ['to'], template: '<a><slot /></a>' })
    return renderToString(app)
  }

  // 签位页：默认基准单即已签发单，应直接显示唱名与改排预览
  {
    const html = await render(Workbench)
    assert.ok(html.includes('已唱名'), '签位页应展示已唱名标记')
    assert.ok(html.includes('改排预览'), '签位页应展示改排预览面板')
    assert.ok(html.includes('河湾补报队'), '改排预览应高亮补报队')
    assert.ok(html.includes('确认换单'), '应提供确认换单按钮')
    console.log('OK 签位页', html.length, 'chars，含唱名、改排预览、补报队')
  }
  // 交接页：展示凭证区与签位唱名板
  {
    const html = await render(Handoff)
    assert.ok(html.includes('交接凭证'), '交接页应展示凭证区')
    assert.ok(html.includes('签位唱名'), '交接页应展示签位唱名板')
    console.log('OK 交接页', html.length, 'chars')
  }
  console.log('丰富状态渲染全部通过')
} finally {
  await server.close()
}
