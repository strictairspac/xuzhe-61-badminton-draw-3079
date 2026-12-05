import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { redraftBracket } from '../domain/redraft'
import { validateFields } from './validation'
import type { CallRecord, Item, Parameters, RedraftPlan, Role, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords), runs: [], handoffs: [], calls: [], role: 'operator',
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        return commit({
          ...current,
          runs: [{
            id: crypto.randomUUID(),
            at: new Date().toISOString(),
            scenario,
            parameters: { ...parameters },
            inputs: items.map(item => item.name + ' · ' + item.id),
            inputIds: items.map(item => item.id),
            result: evaluate(items, parameters),
          }, ...current.runs],
        })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    /** 唱名/取消唱名：只有复核员可操作，且场次必须属于当前裁判单。 */
    setCalled(runId: string, matchId: string, called: boolean) {
      if (current.role !== 'reviewer') return '请切换到复核员后标记唱名。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份裁判单已经不存在。'
      if (!run.result.bracket.matches.some(match => `match-${match.slot - 1}` === matchId && match.b && !match.bye)) {
        return '该签位不是正式开场场次，无法唱名。'
      }
      const exists = current.calls.some(call => call.runId === runId && call.matchId === matchId)
      if (called && exists) return ''
      if (!called && !exists) return ''
      const calls: CallRecord[] = called
        ? [...current.calls, { runId, matchId, at: new Date().toISOString() }]
        : current.calls.filter(call => !(call.runId === runId && call.matchId === matchId))
      return commit({ ...current, calls })
    },
    /** 从已签发裁判单接着改排：基于当前唱名状态生成预览，旧单保持有效。 */
    prepareRedraft(runId: string, parameters: Parameters) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const base = current.runs.find(run => run.id === runId)
      if (!base) return '这份裁判单已经不存在。'
      const validation = validateFields(controls, parameters)
      if (validation) return validation
      try {
        const called = new Set(current.calls.filter(call => call.runId === runId).map(call => call.matchId))
        const { result, addedIds, blocks } = redraftBracket(base, current.items, { ...parameters }, called)
        const plan: RedraftPlan = {
          baseRunId: runId,
          parameters: { ...parameters },
          result,
          addedIds,
          blocks,
          at: new Date().toISOString(),
        }
        return commit({ ...current, redraft: plan })
      } catch {
        return '改排未完成，请检查补报记录与当前方案。'
      }
    },
    /** 提交换单：再次核对唱名状态，防止两处同时操作时已唱名场次被新单挪走。 */
    commitRedraft() {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const plan = current.redraft
      if (!plan) return '没有待确认的改排单。'
      const base = current.runs.find(run => run.id === plan.baseRunId)
      if (!base) return '原裁判单已经不存在，无法换单。'
      const calledNow = current.calls.filter(call => call.runId === plan.baseRunId)
      const oldMatches = new Map(base.result.bracket.matches.map(match => [`match-${match.slot - 1}`, match]))
      const newPinned = plan.result.bracket.matches.filter(match => match.pinned && match.a && match.b)
      // 逐场核对：每场已唱名对阵的两队、场地、开场时间必须在新单中原样固定，
      // 签位号允许因扩容平移。两处同时唱名/改排时这里会挡住挪动已唱名场次的新单。
      for (const call of calledNow) {
        const old = oldMatches.get(call.matchId)
        if (!old?.a || !old?.b) return '已唱名场次在原裁判单中已失效，请重新核对唱名。'
        const kept = newPinned.find(match =>
          match.a!.id === old.a!.id && match.b!.id === old.b!.id
          && match.start === old.start && match.court === old.court)
        if (!kept) return '唱名状态已变化，已唱名场次不能被新单挪走，请重新生成改排。'
      }
      const runId = crypto.randomUUID()
      const run = {
        id: runId,
        at: new Date().toISOString(),
        scenario: base.scenario + ' · 补报改排',
        parameters: { ...plan.parameters },
        inputs: current.items.map(item => item.name + ' · ' + item.id),
        inputIds: current.items.map(item => item.id),
        baseRunId: plan.baseRunId,
        result: plan.result,
      }
      // 唱名记录迁移到新单：同容量时场次号不变，扩容平移时按两队对阵重新定位场次号。
      const calls = current.calls.map(call => {
        if (call.runId !== plan.baseRunId) return call
        const old = oldMatches.get(call.matchId)
        const moved = old && plan.result.bracket.matches.find(match =>
          match.pinned && match.a?.id === old.a?.id && match.b?.id === old.b?.id)
        return { ...call, runId, matchId: moved ? `match-${moved.slot - 1}` : call.matchId }
      })
      return commit({
        ...current,
        runs: [run, ...current.runs],
        calls,
        redraft: undefined,
      })
    },
    /** 放弃改排：完整保留旧版裁判单与唱名记录。 */
    discardRedraft() {
      if (!current.redraft) return ''
      return commit({ ...current, redraft: undefined })
    },
  }
}

export const workspace = createWorkspace()
