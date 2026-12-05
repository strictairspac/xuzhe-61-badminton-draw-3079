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
  const { createPinia } = await server.ssrLoadModule('pinia')
  const { renderToString } = await server.ssrLoadModule('vue/server-renderer')
  const pages = [
    ['/src/pages/Overview.vue', '概览'],
    ['/src/pages/Records.vue', '报名'],
    ['/src/pages/Workbench.vue', '签位'],
    ['/src/pages/Handoff.vue', '交接'],
  ]
  for (const [path, label] of pages) {
    const mod = await server.ssrLoadModule(path)
    const app = createSSRApp({ render: () => h(mod.default) })
    app.use(createPinia())
    // Element Plus 全局组件在 library.ts 注册；这里给最小桩件，验证业务模板本身可渲染。
    app.component('AppButton', { props: ['primary', 'type', 'disabled'], template: '<button><slot /></button>' })
    app.component('StatusPill', { props: ['tone'], template: '<span><slot /></span>' })
    app.component('RouterLink', { props: ['to'], template: '<a><slot /></a>' })
    const html = await renderToString(app)
    assert.ok(html.length > 0, label + ' 应产出 HTML')
    console.log('OK', label, html.length, 'chars')
  }
  console.log('四个页面 SSR 渲染全部通过')
} finally {
  await server.close()
}
