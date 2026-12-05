import { meta } from './workspace'
import type { Handoff, Parameters, Role, Snapshot, State } from './types'

export const storageKey = meta.slug + ':workspace:v1'
export const signLockKey = meta.slug + ':sign-lock'

type Raw = Record<string, unknown>

function record(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null ? value as Raw : undefined
}

function normalizeRun(value: unknown): Snapshot | undefined {
  const row = record(value)
  if (!row || typeof row.id !== 'string' || typeof row.at !== 'string' || !record(row.result)) return
  return {
    id: row.id,
    at: row.at,
    scenario: typeof row.scenario === 'string' ? row.scenario : '',
    parameters: (record(row.parameters) ?? {}) as Parameters,
    axes: Array.isArray(row.axes) ? row.axes as Snapshot['axes'] : [],
    result: row.result as Snapshot['result'],
    inputs: Array.isArray(row.inputs) ? row.inputs as string[] : [],
  }
}

function normalizeHandoff(value: unknown, index: number): Handoff | undefined {
  const row = record(value)
  if (!row || typeof row.runId !== 'string' || typeof row.at !== 'string') return
  return {
    id: typeof row.id === 'string' ? row.id : 'legacy-' + index,
    runId: row.runId,
    at: row.at,
    note: typeof row.note === 'string' ? row.note : '',
    station: typeof row.station === 'string' ? row.station : '早期整单',
    axes: Array.isArray(row.axes) ? row.axes as Handoff['axes'] : [],
  }
}

export function readState(): State | undefined {
  try {
    const data = record(JSON.parse(localStorage.getItem(storageKey) ?? 'null'))
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(String(data.role))) return
    return {
      items: data.items as State['items'],
      runs: data.runs.map(normalizeRun).filter((run): run is Snapshot => !!run),
      handoffs: data.handoffs.map(normalizeHandoff).filter((handoff): handoff is Handoff => !!handoff),
      role: data.role as Role,
    }
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
