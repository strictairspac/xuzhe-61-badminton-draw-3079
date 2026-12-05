export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type BracketTeam = { id: string; name: string; group: string; seed: number; ready: number }
export type BracketMatch = {
  slot: number
  a?: BracketTeam
  b?: BracketTeam
  bye?: boolean
  protectedBye?: boolean
  start?: number
  court?: number
  round: number
  pinned?: boolean
}
export type Bracket = { capacity: number; matches: BracketMatch[] }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot; bracket: Bracket }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  inputIds: string[]
  baseRunId?: string
  result: Result
}
export type Handoff = { runId: string; at: string; note: string }
// 唱名（开赛点名）记录：按场次 id 固定在某个裁判单版本上
export type CallRecord = { matchId: string; runId: string; at: string }
// 改排单的阻塞提示：种子轮空/容量等原因导致补报队落不进签位
export type RedraftBlock = { team?: BracketTeam; slot?: number; reason: string }
// 改排预览：尚未换单，确认前旧裁判单继续有效
export type RedraftPlan = {
  baseRunId: string
  parameters: Parameters
  result: Result
  addedIds: string[]
  blocks: RedraftBlock[]
  at: string
}
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  calls: CallRecord[]
  redraft?: RedraftPlan
  role: Role
}
