import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, signLockKey, writeState } from './storage'
import { axisVersion, evaluate, findingFor } from '../domain/analysis'
import { validateFields } from './validation'
import type { Handoff, Item, Parameters, Role, SignResult, Snapshot, SnapshotAxis, State } from './types'

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function axisOf(item: Item): SnapshotAxis {
  return { id: item.id, name: item.name, group: item.group, values: structuredClone(item.values) }
}

function sameAxis(signed: Handoff['axes'][number], axis: SnapshotAxis, version: string) {
  return signed.id === axis.id && signed.version === version
}

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function publish(next: State) {
    current = next
    for (const refresh of observers) refresh()
  }

  function readLatest(): State {
    // 别的窗口可能已经写入；改动前重新读取，避免覆盖对方刚存下的记录或凭证。
    const latest = readState()
    if (latest) current = latest
    return current
  }

  /** 以最近一次持久化状态为底做一次同步提交。 */
  function merge(update: (base: State) => State) {
    const base = readLatest()
    const next = update(base)
    if (next === base) return ''
    const error = writeState(next)
    if (error) return error
    publish(next)
    return ''
  }

  /**
   * 同一站点上的两个窗口同时签发时串行处理。
   * 优先用 Web Locks（浏览器保证跨窗口互斥）；旧环境退回存储锁，靠提交前的版本复核兜底。
   */
  async function withSignLock<T>(task: () => Promise<T> | T): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    if (locks) {
      try {
        return await locks.request(signLockKey, { mode: 'exclusive' }, task)
      } catch {
        // 锁接口不可用时继续按存储锁执行。
      }
    }
    const token = String(Date.now()) + ':' + Math.random().toString(36).slice(2)
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      let held = ''
      try { held = localStorage.getItem(signLockKey) ?? '' } catch { return task() }
      const takenAt = Number(held.split(':')[0])
      if (!held || !Number.isFinite(takenAt) || Date.now() - takenAt > 4000) break
      await wait(40 + Math.random() * 50)
    }
    try { localStorage.setItem(signLockKey, token) } catch {
      return task()
    }
    try {
      await wait(20)
      const held = localStorage.getItem(signLockKey)
      if (held !== token) return task()
      return await task()
    } finally {
      try {
        if (localStorage.getItem(signLockKey) === token) localStorage.removeItem(signLockKey)
      } catch { /* 存储不可用时锁本就未生效 */ }
    }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    sync() {
      const latest = readState()
      if (latest && latest !== current) publish(latest)
    },
    role(role: Role) {
      return merge(base => ({ ...base, role }))
    },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) {
        const id = crypto.randomUUID()
        return merge(base => ({ ...base, items: [...base.items, { ...item, id }] }))
      }
      return merge(base => ({ ...base, items: base.items.map(existing => existing.id === item.id ? item : existing) }))
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return merge(base => ({ ...base, items: base.items.filter(item => item.id !== id) }))
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const error = validateFields(controls, parameters)
      if (error) return error
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      try {
        const result = evaluate(items, parameters)
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          axes: items.map(axisOf),
          result,
          inputs: items.map(item => item.name + ' · ' + item.id),
        }
        return merge(base => ({ ...base, runs: [run, ...base.runs] }))
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    /**
     * 按轴线签发：只签复核员勾选的轴线，未勾选的留在本单等下一批。
     * 缝位在本份演算之后被改动的轴线版本已过期，扣下并保留旧凭证，不随新单签出。
     */
    async signAxes(input: { runId: string; axisIds: string[]; note: string; station: string }): Promise<SignResult> {
      const report: SignResult = { error: '', signed: [], already: [], stale: [], missing: [] }
      if (current.role !== 'reviewer') return { ...report, error: '请切换到复核员后签发。' }
      if (!input.note.trim()) return { ...report, error: '请填写交接说明。' }
      if (!input.station.trim()) return { ...report, error: '请填写签发席位。' }
      if (!input.axisIds.length) return { ...report, error: '请至少勾选一条轴线。' }
      await withSignLock(() => {
        // 重新读取后复核：先到的窗口已签的同一版轴线，本窗口不再重复签。
        const base = readLatest()
        if (base.role !== 'reviewer') { report.error = '请切换到复核员后签发。'; return }
        const run = base.runs.find(row => row.id === input.runId)
        if (!run) { report.error = '这份演算记录已经不存在。'; return }
        const fresh: Handoff['axes'] = []
        for (const id of input.axisIds) {
          const axis = run.axes.find(row => row.id === id)
          const item = base.items.find(row => row.id === id)
          if (!axis || !item) { report.missing.push(id); continue }
          const live = axisOf(item)
          const expected = axisVersion(axis.values, run.parameters)
          const version = axisVersion(live.values, run.parameters)
          if (version !== expected) { report.stale.push(live.name + ' · ' + live.id); continue }
          if (base.handoffs.some(handoff => handoff.axes.some(row => sameAxis(row, live, version)))) {
            report.already.push(live.name + ' · ' + live.id)
            continue
          }
          fresh.push({ ...live, version, finding: findingFor(run.result, id) })
        }
        if (!fresh.length) {
          report.error = report.stale.length
            ? '勾选的轴线缝位已改动，旧结论作废，请先重算再签发。'
            : report.already.length ? '勾选的轴线都已按当前版本签发。' : '勾选的轴线不在本份演算中。'
          return
        }
        const handoff: Handoff = {
          id: crypto.randomUUID(),
          runId: run.id,
          at: new Date().toISOString(),
          note: input.note.trim(),
          station: input.station.trim(),
          axes: fresh,
        }
        const next: State = { ...base, handoffs: [handoff, ...base.handoffs] }
        const error = writeState(next)
        if (error) { report.error = error; return }
        // 写后复核：极端情况下别的窗口覆盖了这次写入，同一版也不能留下两张凭证。
        const check = readLatest()
        if (!check.handoffs.some(row => row.id === handoff.id)) {
          const signedElsewhere = fresh.every(axis => check.handoffs.some(row => row.axes.some(signed => sameAxis(signed, axis, axis.version))))
          report.signed = []
          report.already = fresh.map(axis => axis.name + ' · ' + axis.id)
          report.error = signedElsewhere ? '勾选的轴线已由另一窗口签发，本窗口未重复签。' : '签发未落盘，请重试。'
          publish(check)
          return
        }
        publish(check)
        report.signed = fresh.map(axis => axis.name + ' · ' + axis.id)
        report.handoffId = handoff.id
      })
      return report
    },
    /** 该轴线在当前版本上是否已有签发凭证。 */
    signedAxes(runId: string, axisId: string) {
      const run = current.runs.find(row => row.id === runId)
      const item = current.items.find(row => row.id === axisId)
      if (!run || !item) return undefined
      const version = axisVersion(axisOf(item).values, run.parameters)
      return current.handoffs.find(handoff => handoff.axes.some(row => sameAxis(row, axisOf(item), version)))
    },
  }
}

export const workspace = createWorkspace()
