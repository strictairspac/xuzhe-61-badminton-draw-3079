import { evaluate } from '../src/domain/analysis'
import { redraftBracket, remapCalls } from '../src/domain/redraft'
import { matchId, snapshotTeamIds } from '../src/domain/bracket'
import { seedRecords } from '../src/domain/records'
import type { Item, Parameters, Snapshot } from '../src/core/types'

const params: Parameters = { start: 35, courts: 2, interval: 25, clubs: '尽量避开' }

function snapshot(items: Item[], scenario = '两片场地'): Snapshot {
  const result = evaluate(items, params)
  return {
    id: 'run-base',
    at: new Date().toISOString(),
    scenario,
    parameters: { ...params },
    inputs: items.map(item => item.name + ' · ' + item.id),
    inputIds: items.map(item => item.id),
    result,
  }
}

function lateTeam(id: string, name: string, group: string, seed = 0, ready = 10): Item {
  return { id, name, group, values: { seed, ready }, note: '补报' }
}

function matchOf(bracket: Snapshot['result']['bracket'], idA: string, idB?: string) {
  return bracket.matches.find(m => m.a?.id === idA && (idB === undefined || m.b?.id === idB))
}

export async function test(assert: typeof import('node:assert/strict')) {
  // 1. 基线：6 队 → 容量 8，两个保护轮空，2 场正式对阵（完全空置的配对不进签表）。
  const base = snapshot(seedRecords)
  assert.equal(base.result.bracket.capacity, 8)
  const baseMatches = base.result.bracket.matches.filter(m => m.b && !m.bye)
  assert.equal(baseMatches.length, 2)
  const byes = base.result.bracket.matches.filter(m => m.bye)
  assert.equal(byes.length, 2)
  assert.ok(byes.every(m => m.protectedBye), '演示数据的两个轮空都应是种子保护签')

  // 2. 唱名前两场，记录其对手/场地/时间；改排后必须原样保留。
  const calledSlots = [baseMatches[0].slot, baseMatches[1].slot]
  const calledIds = new Set(calledSlots.map(slot => matchId(slot)))
  const pinnedBefore = calledSlots.map(slot => {
    const m = base.result.bracket.matches.find(row => row.slot === slot)!
    return { a: m.a!.id, b: m.b!.id, start: m.start, court: m.court }
  })

  // 3. 补报 1 支非种子队：保护轮空不能顶替 → 扩容到 16，补报队拿普通空签。
  const items7 = [...seedRecords, lateTeam('D07', '河湾一队', '河湾球社')]
  const plan7 = redraftBracket(base, items7, params, calledIds)
  assert.equal(plan7.blocks.length, 0, '扩容后不应卡位')
  assert.deepEqual(plan7.addedIds, ['D07'])
  assert.equal(plan7.result.bracket.capacity, 16)
  for (const pin of pinnedBefore) {
    const m = matchOf(plan7.result.bracket, pin.a, pin.b)!
    assert.ok(m, '已唱名对阵在新单中消失')
    assert.equal(m.pinned, true)
    assert.equal(m.start, pin.start, '已唱名开场时间被挪动')
    assert.equal(m.court, pin.court, '已唱名场地被挪动')
  }
  const allIds = plan7.result.bracket.matches.flatMap(m => [m.a?.id, m.b?.id].filter(Boolean))
  assert.ok(allIds.includes('D07'), '补报队没有进入签表')
  assert.equal(plan7.result.bracket.matches.filter(m => m.pinned).length, 2)
  // 旧的两个种子保护轮空必须延续，且不被 D07 顶替。
  const protectedByes7 = plan7.result.bracket.matches.filter(m => m.protectedBye)
  assert.equal(protectedByes7.length, 2)
  assert.ok(protectedByes7.every(m => m.a && m.a.seed > 0 && m.a.id !== 'D07'))

  // 4. 再补报第 2 支队：容量仍为 16，已唱名场次依旧固定。
  const items8 = [...items7, lateTeam('D08', '河湾二队', '河湾球社', 0, 15)]
  const plan8 = redraftBracket(base, items8, params, calledIds)
  assert.equal(plan8.result.bracket.capacity, 16)
  for (const pin of pinnedBefore) {
    const m = matchOf(plan8.result.bracket, pin.a, pin.b)!
    assert.equal(m.pinned, true)
    assert.equal(m.start, pin.start)
    assert.equal(m.court, pin.court)
  }
  assert.ok(plan8.addedIds.includes('D08'))

  // 5. 新场次不得与唱名场占用同一场地时间单元。
  const cells = new Set(plan8.result.bracket.matches.filter(m => m.pinned).map(m => `${m.start}@${m.court}`))
  for (const m of plan8.result.bracket.matches) {
    if (m.pinned || m.bye || !m.b) continue
    assert.ok(!cells.has(`${m.start}@${m.court}`), '新场次与唱名场撞了场地时间')
  }

  // 6. 种子卡位：让一场已唱名比赛占住 3 号种子的固定位（容量 16 的位置 4）。
  //    构造一个容量 16、签位 3（位置 4、5）为正式对阵并唱名的基准单。
  const big: Item[] = [
    { id: 'S1', name: '种子一', group: '甲社', values: { seed: 1, ready: 0 }, note: '' },
    { id: 'S2', name: '种子二', group: '乙社', values: { seed: 2, ready: 0 }, note: '' },
    { id: 'S3', name: '种子三', group: '丙社', values: { seed: 3, ready: 0 }, note: '' },
    { id: 'S4', name: '种子四', group: '丁社', values: { seed: 4, ready: 0 }, note: '' },
  ]
  for (let i = 5; i <= 16; i++) {
    big.push({ id: 'N' + i, name: '普通队' + i, group: '戊社', values: { seed: 0, ready: 10 }, note: '' })
  }
  const bigRun = snapshot(big)
  assert.equal(bigRun.result.bracket.capacity, 16)
  const slot3 = bigRun.result.bracket.matches.find(m => m.slot === 3 && m.b && !m.bye)
  assert.ok(slot3, '前置数据：签位 3 应为正式对阵')
  const blockedCall = new Set([matchId(slot3!.slot)])
  const withSeed3 = [...big, lateTeam('X1', '迟到三号种子', '丙社', 3, 0)]
  const planBlock = redraftBracket(bigRun, withSeed3, params, blockedCall)
  const seedBlock = planBlock.blocks.find(b => b.team?.seed === 3)
  assert.ok(seedBlock, '种子固定位被唱名场占住时必须点出卡位')
  assert.ok(seedBlock!.reason.includes('固定位'))

  // 7. 换单时唱名记录迁移到新单，场次 id 保持对应。
  const calls = [...calledIds].map(id => ({ matchId: id, runId: 'run-base', at: new Date().toISOString() }))
  const remapped = remapCalls(calls, 'run-base', 'run-new')
  assert.ok(remapped.every(call => call.runId === 'run-new'))
  assert.deepEqual(remapped.map(c => c.matchId).sort(), [...calledIds].sort())

  // 8. 旧快照兼容：没有 inputIds 时从 inputs 反解。
  const legacy = { inputs: ['桥东 A 组 · D01', '松岸双打 · D02'] }
  assert.deepEqual([...snapshotTeamIds(legacy)].sort(), ['D01', 'D02'])

  // 9. 改排不修改基准单（旧版完整保留，无 pinned 标记）。
  assert.equal(base.result.bracket.matches.length, baseMatches.length + byes.length)
  assert.ok(!base.result.bracket.matches.some(m => m.pinned))

  // 10. 没有唱名场次时改排等价于一次完整重排，所有队都在签表内。
  const freePlan = redraftBracket(base, items8, params, new Set())
  const ids = new Set(freePlan.result.bracket.matches.flatMap(m => [m.a?.id, m.b?.id].filter(Boolean)))
  for (const item of items8) assert.ok(ids.has(item.id), item.id + ' 未落签')
  assert.equal(freePlan.blocks.length, 0)
}
