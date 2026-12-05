import { createServer } from 'vite'
import { strict as assert } from 'node:assert'

const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
try {
  const storage: Record<string, string> = {}
  const localStorage = {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value },
    removeItem: (key: string) => { delete storage[key] },
    clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  }
  Object.assign(globalThis, { localStorage })

  const stateMod = await server.ssrLoadModule('/src/core/state.ts')
  const recordsMod = await server.ssrLoadModule('/src/domain/records.ts')
  const controlsMod = await server.ssrLoadModule('/src/domain/controls.ts')

  const workspace = stateMod.createWorkspace()
  const params = { ...controlsMod.scenarios[0].values }

  // 录入员生成首轮演算
  workspace.role('operator')
  const ids = recordsMod.seedRecords.map((r: { id: string }) => r.id)
  assert.equal(workspace.run(params, '两片场地', ids), '')
  const runId = workspace.state().runs[0].id

  // 访客不能签发
  workspace.role('reader')
  assert.ok(workspace.sign(runId, 'x').includes('复核员'))
  // 复核员签发裁判单
  workspace.role('reviewer')
  assert.equal(workspace.sign(runId, '首轮裁判单'), '')

  // 在签位页标记第一场唱名
  const firstMatch = workspace.state().runs[0].result.bracket.matches.find((m: { b: unknown }) => m.b)
  const matchId = `match-${firstMatch.slot - 1}`
  assert.equal(workspace.setCalled(runId, matchId, true), '')
  assert.equal(workspace.state().calls.length, 1)
  // 轮空签不能唱名
  const bye = workspace.state().runs[0].result.bracket.matches.find((m: { bye: unknown }) => m.bye)
  assert.ok(workspace.setCalled(runId, `match-${bye.slot - 1}`, true).includes('无法唱名'))

  // 录入员新增补报队
  workspace.role('operator')
  const late = { id: '', name: '河湾补报队', group: '河湾球社', values: { seed: 0, ready: 12 }, note: '开赛后补报' }
  assert.equal(workspace.save(late), '')
  const lateId = workspace.state().items.at(-1).id

  // 生成改排预览（复核员）
  workspace.role('reviewer')
  assert.equal(workspace.prepareRedraft(runId, params), '')
  const plan = workspace.state().redraft
  assert.ok(plan, '改排预览应保存到状态，刷新后可继续')
  assert.deepEqual(plan.addedIds, [lateId])

  // 已唱名场次在改排单中固定，对手/场地/时间不变
  const pinned = plan.result.bracket.matches.find((m: { pinned: unknown }) => m.pinned)
  assert.ok(pinned, '已唱名场次必须带 pinned 标记')
  assert.equal(pinned.a.id, firstMatch.a.id)
  assert.equal(pinned.b.id, firstMatch.b.id)
  assert.equal(pinned.start, firstMatch.start)
  assert.equal(pinned.court, firstMatch.court)

  // 中断：重新从存储载入工作区，旧版裁判单与改排预览都还在
  const reopened = stateMod.createWorkspace()
  assert.equal(reopened.state().runs.length, 1, '旧裁判单完整保留')
  assert.ok(reopened.state().redraft, '改排预览跨刷新保留，可接着处理补报队')
  assert.equal(reopened.state().calls.length, 1)

  // 两处同时操作的保护：换单前再唱一场，旧预览未覆盖该场 → 拒绝换单
  const secondMatch = reopened.state().runs[0].result.bracket.matches
    .find((m: { b: unknown; slot: number }) => m.b && m.slot !== firstMatch.slot)
  if (secondMatch) {
    const secondId = `match-${secondMatch.slot - 1}`
    assert.equal(reopened.setCalled(runId, secondId, true), '')
    const conflict = reopened.commitRedraft()
    assert.ok(conflict.includes('唱名状态已变化'), conflict)
    // 旧单没被替换
    assert.equal(reopened.state().runs.length, 1)
    assert.ok(reopened.state().redraft, '换单被拒后预览仍保留')
    // 重新生成改排后可以换单
    assert.equal(reopened.prepareRedraft(runId, params), '')
  }
  assert.equal(reopened.commitRedraft(), '')

  // 换单后：新单在前，唱名记录迁移到新单且场次不丢，旧单仍在历史里
  const state2 = reopened.state()
  assert.equal(state2.runs.length, 2, '旧版裁判单必须保留')
  assert.equal(state2.redraft, undefined)
  const newRun = state2.runs[0]
  assert.notEqual(newRun.id, runId)
  assert.ok(state2.calls.every(call => call.runId === newRun.id), '唱名应迁移到新单')
  const newPinned = newRun.result.bracket.matches.filter((m: { pinned: unknown }) => m.pinned)
  assert.ok(newPinned.length >= 1)

  // 放弃改排保留旧单
  workspace.role('operator')
  const late2 = { id: '', name: '又一支补报', group: '散团', values: { seed: 0, ready: 20 }, note: '' }
  workspace.save(late2)
  workspace.role('reviewer')
  const runsBefore = workspace.state().runs.length
  workspace.prepareRedraft(workspace.state().runs[0].id, params)
  assert.ok(workspace.state().redraft)
  assert.equal(workspace.discardRedraft(), '')
  assert.equal(workspace.state().redraft, undefined)
  assert.equal(workspace.state().runs.length, runsBefore, '放弃改排不得新增裁判单')

  console.log('状态工作流全部断言通过')
} finally {
  await server.close()
}
