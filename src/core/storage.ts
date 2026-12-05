import { meta } from './workspace'
import { evaluate } from '../domain/analysis'
import type { State } from './types'

const key = meta.slug + ':workspace:v1'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    // 兼容旧版本：补齐唱名与改排字段，并为历史快照重建结构化签表。
    for (const run of data.runs) {
      if (!Array.isArray(run.inputIds)) {
        run.inputIds = run.inputs.map((value: string) => value.split(' · ').at(-1) ?? value)
      }
      if (!run.result?.bracket) {
        const items = data.items.filter((item: { id: string }) => run.inputIds.includes(item.id))
        try {
          run.result = evaluate(items, run.parameters)
        } catch {
          return
        }
      }
    }
    return { ...data, calls: Array.isArray(data.calls) ? data.calls : [], redraft: data.redraft }
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
