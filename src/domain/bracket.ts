import type { Bracket, BracketMatch, BracketTeam, Item, Parameters } from '../core/types'

export function matchId(slot: number) {
  // 与历史 finding 的场次编号保持一致：slot 为 1 起的签位号
  return `match-${slot - 1}`
}

export function clockTime(offset: number) {
  const minutes = 8 * 60 + offset
  const days = Math.floor(minutes / 1440)
  const clock = [Math.floor(minutes / 60) % 24, minutes % 60].map(value => String(value).padStart(2, '0')).join(':')
  return days ? `第 ${days + 1} 天 ${clock}` : clock
}

export function toTeam(item: Item): BracketTeam {
  return {
    id: item.id,
    name: item.name,
    group: item.group,
    seed: Number(item.values.seed),
    ready: Number(item.values.ready),
  }
}

export function nextCapacity(total: number) {
  return 2 ** Math.ceil(Math.log2(Math.max(2, total)))
}

type Slot = BracketTeam | undefined

/**
 * 首轮签表构建：1、2 号种子固定上下半区端点，3、4 号落在其余两个四分区；
 * 轮空优先保护种子，再搜索剩余签位尽量减少同社首轮对手。
 * 最后按场地并行数与开场间隔，给所有正式对阵分配场地和开场时间。
 */
export function buildBracket(items: Item[], parameters: Parameters): Bracket {
  const entries = items.map(toTeam)
  const avoidClubs = parameters.clubs === '尽量避开'
  const capacity = nextCapacity(entries.length)
  const slots: Slot[] = Array.from({ length: capacity })
  const seedPositions = [0, capacity - 1, capacity / 2, capacity / 2 - 1]
  const unmatched = [...entries]
  const protectedSlots: number[] = []
  for (const [index, position] of seedPositions.entries()) {
    if (slots[position]) continue
    const indexInQueue = unmatched.findIndex(entry => entry.seed === index + 1)
    if (indexInQueue < 0) continue
    slots[position] = unmatched.splice(indexInQueue, 1)[0]
    protectedSlots.push(position)
  }

  const reserved = new Set<number>()
  const seedByeSlots = new Set<number>()
  let byes = capacity - entries.length
  for (const position of protectedSlots) {
    const opponent = position ^ 1
    if (byes && !slots[opponent]) {
      reserved.add(opponent)
      seedByeSlots.add(opponent)
      byes--
    }
  }
  for (let index = capacity - 2; byes && index >= 0; index -= 2) {
    if (slots[index] || slots[index + 1] || reserved.has(index + 1)) continue
    slots[index] = unmatched.shift()
    reserved.add(index + 1)
    byes--
  }

  // 先解决单边签位，把同社约束最强的选择前置，保留更多开放签位的多样性。
  const openings = slots.map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => !entry && !reserved.has(index))
  const select = (opponent?: BracketTeam) => {
    const clubSizes = new Map<string, number>()
    for (const entry of unmatched) {
      clubSizes.set(entry.group, (clubSizes.get(entry.group) ?? 0) + 1)
    }
    if (avoidClubs) {
      unmatched.sort((a, b) =>
        Number(a.group === opponent?.group) - Number(b.group === opponent?.group)
        || (clubSizes.get(b.group) ?? 0) - (clubSizes.get(a.group) ?? 0))
    }
    return unmatched.shift()
  }
  openings.sort((a, b) => Number(Boolean(slots[b.index ^ 1])) - Number(Boolean(slots[a.index ^ 1])))
  for (const { index } of openings) slots[index] = select(slots[index ^ 1])

  const courts = Math.max(1, Math.floor(Number(parameters.courts)))
  const interval = Number(parameters.interval)
  const startOffset = Number(parameters.start)
  const matches: BracketMatch[] = []
  let scheduled = 0
  for (let pair = 0; pair < capacity / 2; pair++) {
    const a = slots[pair * 2]
    const b = slots[pair * 2 + 1]
    if (!a && !b) continue
    const slot = pair + 1
    if (!a || !b) {
      const byeIndex = a ? pair * 2 + 1 : pair * 2
      matches.push({
        slot,
        a: a ?? b,
        bye: true,
        protectedBye: seedByeSlots.has(byeIndex),
        round: 1,
      })
      continue
    }
    const start = startOffset + Math.floor(scheduled / courts) * interval
    const court = scheduled % courts + 1
    scheduled++
    matches.push({ slot, a, b, start, court, round: 1 })
  }
  return { capacity, matches }
}

/** 签位上的队伍 id 集合（轮空队也算占位）。 */
export function bracketTeamIds(bracket: Bracket) {
  const ids = new Set<string>()
  for (const match of bracket.matches) {
    if (match.a) ids.add(match.a.id)
    if (match.b) ids.add(match.b.id)
  }
  return ids
}

export function snapshotTeamIds(run: { inputIds?: string[]; inputs: string[] }) {
  if (run.inputIds?.length) return new Set(run.inputIds)
  // 兼容旧版本快照：inputs 形如 "队名 · D01"
  return new Set(run.inputs.map(value => value.split(' · ').at(-1) ?? value))
}
