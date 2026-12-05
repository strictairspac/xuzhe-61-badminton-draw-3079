import type { Finding, Item, Parameters, Result } from '../core/types'
import { buildBracket, clockTime } from './bracket'

export function evaluate(items: Item[], parameters: Parameters): Result {
  const entries = items.map(item => ({ item, seed: Number(item.values.seed), ready: Number(item.values.ready) }))
  const avoidClubs = parameters.clubs === '尽量避开'
  const bracket = buildBracket(items, parameters)
  const seedCounts = [1, 2, 3, 4].map(seed => entries.filter(entry => entry.seed === seed).length)
  const duplicateSeeds = seedCounts.flatMap((count, index) => count > 1 ? [index + 1] : [])
  const courts = Math.max(1, Math.floor(Number(parameters.courts)))
  const findings: Finding[] = []
  const marks: Result['plot']['marks'] = []
  let scheduled = 0
  let free = 0
  let conflicts = 0
  let sameClub = 0

  for (const match of bracket.matches) {
    const { slot, a: left, b: right } = match
    if (match.bye || !left || !right) {
      const entry = left ?? right
      if (!entry) continue
      free++
      findings.push({
        id: entry.id, title: entry.name, detail: `第 ${slot} 签位 · ${entry.group}`,
        value: '首轮轮空', tone: 'neutral',
      })
      continue
    }
    const start = match.start ?? 0
    const court = match.court ?? 1
    scheduled++
    const latest = Math.max(left.ready, right.ready)
    const late = latest > start
    const internal = left.group === right.group
    if (late) conflicts++
    if (internal) sameClub++
    const label = `第 ${slot} 签位`
    const extra = internal ? ' · 同社交手' : ''
    findings.push({
      id: `match-${slot - 1}`, title: `${left.name} / ${right.name}`,
      detail: `${label} · ${court} 号场 · 最迟 ${clockTime(latest)} 到齐${extra}`,
      value: late ? `需延后 ${latest - start} 分钟` : `${clockTime(start)} 开场`,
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
    bracket,
  }
}
