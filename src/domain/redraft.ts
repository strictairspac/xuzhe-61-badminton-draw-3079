import type {
  Bracket, BracketMatch, BracketTeam, Item, Parameters, RedraftBlock, Result, Snapshot,
} from '../core/types'
import { clockTime, matchId, nextCapacity, snapshotTeamIds, toTeam } from './bracket'

export type RedraftOutcome = { result: Result; addedIds: string[]; blocks: RedraftBlock[] }

type Slot = BracketTeam | undefined

/**
 * 在已签发裁判单基础上改排：
 * - 已唱名场次（pinned）的对手、场地、开场时间原样保留，不参与重新排列；
 * - 容量只扩不缩：扩容产生的新空签可承接补报队，旧单的种子保护轮空不让位；
 * - 补报队必须拿到签位；若种子补报队的固定保护位被已唱名场次占用，
 *   则在 blocks 中点出卡住的签位，调用方应继续沿用旧裁判单。
 */
export function redraftBracket(
  base: Snapshot,
  items: Item[],
  parameters: Parameters,
  calledMatchIds: Set<string>,
): RedraftOutcome {
  const baseBracket = base.result.bracket
  const blocks: RedraftBlock[] = []
  const oldIds = snapshotTeamIds(base)
  const available = new Map(items.map(item => [item.id, item]))
  const newcomers = items.filter(item => !oldIds.has(item.id)).map(toTeam)
  const allTeams: BracketTeam[] = []
  for (const id of oldIds) {
    const item = available.get(id)
    if (item) allTeams.push(toTeam(item))
  }
  allTeams.push(...newcomers)

  // 容量只扩不缩。先满足二次幂下限；若现有容量里除旧单保护轮空外没有
  // 足够普通空签承接补报队，则继续翻倍扩容，绝不顶替种子保护签。
  let capacity = Math.max(baseBracket.capacity, nextCapacity(allTeams.length))
  const protectedByes = baseBracket.matches.filter(match => match.bye && match.protectedBye).length
  const openSeats = () => capacity - allTeams.length - protectedByes
  while (openSeats() < 0) capacity *= 2
  const slots: Slot[] = Array.from({ length: capacity })
  const seedPositions = [0, capacity - 1, capacity / 2, capacity / 2 - 1]
  const scale = capacity / baseBracket.capacity
  const pinnedBySlot = new Map<number, BracketMatch>()
  const occupiedCells = new Set<string>()
  const reserved = new Set<number>()
  const protectedByeSlots = new Set<number>()
  const placed = new Set<string>()

  const place = (position: number, team: BracketTeam) => {
    slots[position] = team
    placed.add(team.id)
  }

  // 1. 已唱名场次整体平移（扩容时按比例映射配对索引），两个相邻签位不拆散，场地时间完全固定。
  for (const match of baseBracket.matches) {
    if (match.bye || !match.a || !match.b) continue
    if (!calledMatchIds.has(matchId(match.slot))) continue
    const newPair = (match.slot - 1) * scale
    const leftPos = newPair * 2
    const rightPos = leftPos + 1
    if (slots[leftPos] || slots[rightPos]) {
      blocks.push({ slot: match.slot, reason: '已唱名场次在新容量下与其他保护签冲突' })
      continue
    }
    place(leftPos, match.a)
    place(rightPos, match.b)
    pinnedBySlot.set(newPair + 1, match)
    if (match.start !== undefined && match.court !== undefined) {
      occupiedCells.add(`${match.start}@${match.court}`)
    }
  }

  // 2. 旧单的种子保护轮空随扩容平移，保护签标记延续，不被补报队占用。
  for (const match of baseBracket.matches) {
    if (!match.bye || !match.protectedBye || !match.a) continue
    const newPair = (match.slot - 1) * scale
    const teamPos = newPair * 2
    const byePos = teamPos + 1
    if (placed.has(match.a.id)) continue
    if (slots[teamPos]) {
      blocks.push({ team: match.a, slot: newPair + 1, reason: `${match.a.seed} 号种子保护位在新容量下被占用` })
      continue
    }
    place(teamPos, match.a)
    if (!slots[byePos]) {
      reserved.add(byePos)
      protectedByeSlots.add(byePos)
    }
  }

  // 3. 其余种子（含补报种子）就固定端点/四分区；被已唱名场次占住时点出卡位。
  const seedTeams = allTeams.filter(team => team.seed > 0 && !placed.has(team.id))
    .sort((a, b) => a.seed - b.seed)
  for (const team of seedTeams) {
    const position = seedPositions[team.seed - 1]
    if (position === undefined) continue
    if (slots[position]) {
      blocks.push({ team, slot: position / 2 + 1, reason: `${team.seed} 号种子固定位已被已唱名场次占用` })
      continue
    }
    place(position, team)
    const opponent = position ^ 1
    if (!slots[opponent]) {
      reserved.add(opponent)
      protectedByeSlots.add(opponent)
    }
  }

  const avoidClubs = parameters.clubs === '尽量避开'
  const stillRemaining = () => allTeams.filter(team => !placed.has(team.id))
  const freeSlots = () => {
    const free: number[] = []
    for (let index = 0; index < capacity; index++) {
      if (!slots[index] && !reserved.has(index)) free.push(index)
    }
    return free
  }
  const chooseSlot = (team: BracketTeam) => {
    const free = freeSlots()
    if (!free.length) return -1
    if (!avoidClubs) return free[0]
    const score = (index: number) => Number(slots[index ^ 1]?.group === team.group) * 100 + index
    return free.sort((a, b) => score(a) - score(b))[0]
  }

  // 4. 补报队优先落普通空签（保护轮空已排除）。
  for (const team of newcomers) {
    if (placed.has(team.id)) continue
    const position = chooseSlot(team)
    if (position < 0) {
      blocks.push({ team, reason: '没有可承接补报队的空签，种子轮空保护签无法挪动' })
      continue
    }
    place(position, team)
  }

  // 5. 旧单中未唱名的队伍沿用同社避碰搜索顺序填剩余签位。
  const clubSizes = () => {
    const map = new Map<string, number>()
    for (const team of stillRemaining()) map.set(team.group, (map.get(team.group) ?? 0) + 1)
    return map
  }
  const selectTeam = (opponent?: BracketTeam) => {
    const queue = stillRemaining()
    const sizes = clubSizes()
    if (avoidClubs) {
      queue.sort((a, b) =>
        Number(a.group === opponent?.group) - Number(b.group === opponent?.group)
        || (sizes.get(b.group) ?? 0) - (sizes.get(a.group) ?? 0))
    }
    return queue.shift()
  }
  const openings = slots.map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => !entry && !reserved.has(index))
  openings.sort((a, b) => Number(Boolean(slots[b.index ^ 1])) - Number(Boolean(slots[a.index ^ 1])))
  for (const { index } of openings) {
    slots[index] = selectTeam(slots[index ^ 1])
  }

  // 6. 组装签位：唱名场次保留原场地与开场时间，新场次按参数顺延，跳过被占场地单元。
  const courts = Math.max(1, Math.floor(Number(parameters.courts)))
  const interval = Number(parameters.interval)
  const startOffset = Number(parameters.start)
  const matches: BracketMatch[] = []
  let cursor = 0
  const nextCell = () => {
    let cell = cursor++
    while (occupiedCells.has(`${startOffset + Math.floor(cell / courts) * interval}@${cell % courts + 1}`)) cell = cursor++
    return cell
  }
  let scheduled = 0
  let freeCount = 0
  let conflicts = 0
  let sameClub = 0
  for (let pair = 0; pair < capacity / 2; pair++) {
    const slot = pair + 1
    const a = slots[pair * 2]
    const b = slots[pair * 2 + 1]
    if (!a && !b) continue
    const pinnedMatch = pinnedBySlot.get(slot)
    if (pinnedMatch && pinnedMatch.a && pinnedMatch.b) {
      matches.push({
        slot, a: pinnedMatch.a, b: pinnedMatch.b,
        start: pinnedMatch.start, court: pinnedMatch.court, round: 1, pinned: true,
      })
      scheduled++
      continue
    }
    if (!a || !b) {
      const byeIndex = a ? pair * 2 + 1 : pair * 2
      matches.push({ slot, a: a ?? b, bye: true, protectedBye: protectedByeSlots.has(byeIndex), round: 1 })
      freeCount++
      continue
    }
    const cell = nextCell()
    const start = startOffset + Math.floor(cell / courts) * interval
    const court = cell % courts + 1
    scheduled++
    const latest = Math.max(a.ready, b.ready)
    if (latest > start) conflicts++
    if (a.group === b.group) sameClub++
    matches.push({ slot, a, b, start, court, round: 1 })
  }

  const addedIds = newcomers.map(team => team.id).filter(id => placed.has(id))
  const bracket: Bracket = { capacity, matches }
  return { result: assembleResult(bracket, parameters, scheduled, freeCount, conflicts, sameClub), addedIds, blocks }
}

function assembleResult(
  bracket: Bracket,
  parameters: Parameters,
  scheduled: number,
  free: number,
  conflicts: number,
  sameClub: number,
): Result {
  const avoidClubs = parameters.clubs === '尽量避开'
  const courts = Math.max(1, Math.floor(Number(parameters.courts)))
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  for (const match of bracket.matches) {
    const { slot, a: left, b: right } = match
    if (match.bye || !left || !right) {
      const entry = left ?? right
      if (!entry) continue
      findings.push({
        id: entry.id, title: entry.name, detail: `第 ${slot} 签位 · ${entry.group}`,
        value: match.protectedBye ? '种子轮空（保护签）' : '首轮轮空', tone: 'neutral',
      })
      continue
    }
    const start = match.start ?? 0
    const court = match.court ?? 1
    const latest = Math.max(left.ready, right.ready)
    const late = latest > start
    const internal = left.group === right.group
    const label = `第 ${slot} 签位`
    const pinText = match.pinned ? ' · 已唱名固定' : ''
    const extra = internal ? ' · 同社交手' : ''
    findings.push({
      id: matchId(slot), title: `${left.name} / ${right.name}`,
      detail: `${label} · ${court} 号场 · 最迟 ${clockTime(latest)} 到齐${pinText}${extra}`,
      value: late ? `需延后 ${latest - start} 分钟` : `${clockTime(start)} 开场`,
      tone: late || (internal && avoidClubs) ? 'warn' : 'good',
    })
    marks.push({ label, value: start, limit: latest, group: `${court} 号场` })
  }
  const headline = conflicts ? `${conflicts} 场到场冲突`
    : sameClub && avoidClubs ? `${sameClub} 场同社首轮待复核`
      : '改排签位可以换单'
  return {
    headline,
    summary: '已唱名场次保留原对手、场地和开场时间；其余场次按当前方案顺延，均以 08:00 为起点。',
    metrics: [
      { label: '正式开场', value: `${scheduled} 场`, detail: `${courts} 片场地并行` },
      { label: '首轮轮空', value: `${free} 对`, detail: '种子保护签优先' },
      { label: '同社对阵', value: `${sameClub} 场`, detail: String(parameters.clubs) },
      { label: '到场冲突', value: `${conflicts} 场`, detail: '至少一队迟于该场开始' },
    ],
    findings,
    plot: { title: '改排后开场与到齐', unit: '分钟', marks, variant: 'bars' },
    bracket,
  }
}

/** 换单时把旧单上的唱名记录迁移到新单：按场次 id（签位序号）对应。 */
export function remapCalls(calls: { matchId: string; runId: string; at: string }[], oldRunId: string, newRunId: string) {
  return calls.map(call => call.runId === oldRunId ? { ...call, runId: newRunId } : call)
}
