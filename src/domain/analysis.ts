import type { Finding, Item, Parameters, Result } from '../core/types'

type Entry = { item: Item; seed: number; ready: number }
type Pair = [Entry | undefined, Entry | undefined]

function time(offset: number) {
  const minutes = 8 * 60 + offset
  const days = Math.floor(minutes / 1440)
  const clock = [Math.floor(minutes / 60) % 24, minutes % 60].map(value => String(value).padStart(2, '0')).join(':')
  return days ? `第 ${days + 1} 天 ${clock}` : clock
}

function slotPairs(entries: Entry[], avoidClubs: boolean) {
  const capacity = 2 ** Math.ceil(Math.log2(Math.max(2, entries.length)))
  const slots: (Entry | undefined)[] = Array.from({ length: capacity })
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
  let byes = capacity - entries.length
  for (const position of protectedSlots) {
    const opponent = position ^ 1
    if (byes && !slots[opponent]) {
      reserved.add(opponent)
      byes--
    }
  }
  for (let index = capacity - 2; byes && index >= 0; index -= 2) {
    if (slots[index] || slots[index + 1] || reserved.has(index + 1)) continue
    slots[index] = unmatched.shift()
    reserved.add(index + 1)
    byes--
  }

  // Resolve single-team slots before the open pairs. Match the most constrained
  // club balance first so that the remaining open pairs retain more diversity.
  const openings = slots.map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => !entry && !reserved.has(index))
  const select = (opponent?: Entry) => {
    const clubSizes = new Map<string, number>()
    for (const entry of unmatched) {
      const club = entry.item.group
      clubSizes.set(club, (clubSizes.get(club) ?? 0) + 1)
    }
    if (avoidClubs) {
      unmatched.sort((a, b) =>
        Number(a.item.group === opponent?.item.group) - Number(b.item.group === opponent?.item.group)
        || (clubSizes.get(b.item.group) ?? 0) - (clubSizes.get(a.item.group) ?? 0))
    }
    return unmatched.shift()
  }
  openings.sort((a, b) => Number(Boolean(slots[b.index ^ 1])) - Number(Boolean(slots[a.index ^ 1])))
  for (const { index } of openings) slots[index] = select(slots[index ^ 1])
  return Array.from({ length: capacity / 2 }, (_, index): Pair => [slots[index * 2], slots[index * 2 + 1]])
    .filter(([left, right]) => left || right)
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const entries = items.map(item => ({ item, seed: Number(item.values.seed), ready: Number(item.values.ready) }))
  const avoidClubs = parameters.clubs === '尽量避开'
  const pairs = slotPairs(entries, avoidClubs)
  const seedCounts = [1, 2, 3, 4].map(seed => entries.filter(entry => entry.seed === seed).length)
  const duplicateSeeds = seedCounts.flatMap((count, index) => count > 1 ? [index + 1] : [])
  const courts = Math.max(1, Math.floor(Number(parameters.courts)))
  const findings: Finding[] = []
  const marks: Result['plot']['marks'] = []
  let scheduled = 0
  let free = 0
  let conflicts = 0
  let sameClub = 0

  for (const [index, [left, right]] of pairs.entries()) {
    if (!left || !right) {
      const entry = left ?? right
      if (!entry) continue
      free++
      findings.push({
        id: entry.item.id, title: entry.item.name, detail: `第 ${index + 1} 签位 · ${entry.item.group}`,
        value: '首轮轮空', tone: 'neutral',
      })
      continue
    }
    const start = Number(parameters.start) + Math.floor(scheduled / courts) * Number(parameters.interval)
    const court = scheduled % courts + 1
    scheduled++
    const latest = Math.max(left.ready, right.ready)
    const late = latest > start
    const internal = left.item.group === right.item.group
    if (late) conflicts++
    if (internal) sameClub++
    const label = `第 ${index + 1} 签位`
    const extra = internal ? ' · 同社交手' : ''
    findings.push({
      id: `match-${index}`, title: `${left.item.name} / ${right.item.name}`,
      detail: `${label} · ${court} 号场 · 最迟 ${time(latest)} 到齐${extra}`,
      value: late ? `需延后 ${latest - start} 分钟` : `${time(start)} 开场`,
      tone: late || (internal && avoidClubs) ? 'warn' : 'good',
    })
    marks.push({ label, value: start, limit: latest, group: `${court} 号场` })
  }

  for (const seed of duplicateSeeds) findings.unshift({
    id: `seed-${seed}`, title: `${seed} 号种子重复`, detail: '当前先登记的一对占用保护位',
    value: '复核种子序号', tone: 'warn',
  })
  const headline = entries.length < 2 ? '报名对不足以排赛' : conflicts ? `${conflicts} 场到场冲突`
    : duplicateSeeds.length ? '需要核对重复种子'
      : sameClub && avoidClubs ? `${sameClub} 场同社首轮待复核` : '首轮签位可以交接'
  return {
    headline,
    summary: '图中实值表示开场时间，参考线表示这场两队最晚到齐的时间，均以 08:00 为起点。',
    metrics: [
      { label: '正式开场', value: `${scheduled} 场`, detail: `${courts} 片场地并行` },
      { label: '首轮轮空', value: `${free} 对`, detail: '优先给有保护位的种子' },
      { label: '同社对阵', value: `${sameClub} 场`, detail: String(parameters.clubs) },
      { label: '到场冲突', value: `${conflicts} 场`, detail: '至少一队迟于该场开始' },
    ],
    findings,
    plot: { title: '首轮开场与到齐', unit: '分钟', marks, variant: 'bars' },
  }
}
