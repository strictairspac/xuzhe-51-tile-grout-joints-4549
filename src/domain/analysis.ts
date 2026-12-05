import type { Item, Parameters, Result, PlotBlock } from '../core/types'

type Band = { start: number; end: number; edge: number }
const label = (n: number) => Number(n.toFixed(1))

function seams(raw: unknown, span: number): number[] | null {
  const text = String(raw ?? '').trim()
  if (!text || text === '无') return []
  const values = text.split(/[,，]/).map(v => v.trim() ? Number(v) : NaN)
  return values.some(v => !Number.isFinite(v) || v <= 0 || v >= span)
    ? null
    : [...new Set(values)].sort((a, b) => a - b)
}

function digest(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function canonical(values: Parameters): string {
  const span = Number(values.span)
  const entries = Object.keys(values).sort().map(key => {
    const value = values[key]
    if (key === 'seams') {
      const positions = seams(value, Number.isFinite(span) ? span : Number.POSITIVE_INFINITY)
      return [key, positions ? positions.map(label).join(',') : String(value ?? '').trim()]
    }
    return [key, typeof value === 'string' ? value.trim() : value]
  })
  return JSON.stringify(entries)
}

/** 同一轴线的同一组净跨、砖长与基层缝，在同一组参数下视为同一版结论。 */
export function axisVersion(values: Parameters, parameters: Parameters): string {
  return digest(canonical(values) + '|' + canonical(parameters))
}

export function findingFor(result: Result, id: string) {
  return result.findings.find(finding => finding.id === id)
}

function bestEdge(width: number, tile: number, gap: number): number {
  if (width <= tile) return width
  const whole = Math.max(0, Math.ceil((width - 2 * tile - gap) / (tile + gap) - 1e-9))
  return Math.min(tile, Math.max(0, (width - whole * (tile + gap) - gap) / 2))
}

function plan(start: number, end: number, tile: number, gap: number, joint: number, maxSpan: number, minEdge: number) {
  let fallback: Band[] = []
  let fallbackEdge = 0
  const distance = end - start
  for (let segments = Math.max(1, Math.ceil((distance + joint) / (maxSpan + joint) - 1e-9)); segments <= 80; segments++) {
    const width = (distance - (segments - 1) * joint) / segments
    if (width <= 0) break
    const edge = bestEdge(width, tile, gap)
    const bands = Array.from({ length: segments }, (_, i) => ({
      start: start + i * (width + joint), end: start + i * (width + joint) + width, edge,
    }))
    if (edge >= minEdge) return bands
    if (edge > fallbackEdge) {
      fallback = bands
      fallbackEdge = edge
    }
  }
  return fallback
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const gap = Number(parameters.gap)
  const joint = Number(parameters.joint)
  const maxSpan = Number(parameters.maxSpan)
  const minEdge = Number(parameters.edge)
  const settingsReady = [gap, joint, maxSpan, minEdge].every(value => Number.isFinite(value) && value > 0)
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  let needsReview = 0
  let extra = 0
  let narrowest = Infinity
  let layout: Result['plot']['layout']
  for (const item of items) {
    const span = Number(item.values.span)
    const tile = Number(item.values.tile)
    const positions = seams(item.values.seams, span)
    if (!settingsReady || !positions || !Number.isFinite(span) || !Number.isFinite(tile) || tile <= 0 || span <= 0) {
      needsReview++
      findings.push({ id: item.id, title: item.name, detail: '检查正数净跨、砖长、缝规格及落在净跨内的基层缝。', value: '待更正', tone: 'warn' })
      continue
    }
    const boundaries = [0, ...positions, span]
    const bands: Band[] = []
    const added: number[] = []
    let invalid = false
    for (let i = 1; i < boundaries.length; i++) {
      const start = boundaries[i - 1] + (i > 1 ? joint / 2 : 0)
      const end = boundaries[i] - (i < boundaries.length - 1 ? joint / 2 : 0)
      const section = plan(start, end, tile, gap, joint, maxSpan, minEdge)
      if (!section.length) invalid = true
      bands.push(...section)
      added.push(...section.slice(1).map(band => band.start - joint / 2))
    }
    const smallest = bands.length ? Math.min(...bands.map(band => band.edge)) : 0
    const flagged = invalid || smallest < minEdge
    if (flagged) needsReview++
    extra += added.length
    if (bands.length) narrowest = Math.min(narrowest, smallest)
    findings.push({
      id: item.id, title: item.name,
      detail: invalid ? '基层断缝过近或净跨超出试排范围。' : `共 ${bands.length} 段，最大净跨 ${label(Math.max(...bands.map(band => band.end - band.start)))} mm。新增缝中心 ${added.length ? added.map(label).join('、') + ' mm' : '无'}。`,
      value: flagged ? `最小边砖 ${label(smallest)} mm` : `可排 · 最小边砖 ${label(smallest)} mm`, tone: flagged ? 'warn' : 'good',
    })
    marks.push({ label: item.name, limit: minEdge, value: label(smallest), group: item.group })
    if (bands.length && !layout) {
      const blocks: PlotBlock[] = bands.map(band => ({ x: band.start, y: 8, width: band.end - band.start, height: 105, tone: band.edge >= minEdge ? 'good' : 'warn' }))
      layout = { width: span, height: 121, blocks }
    }
  }
  return {
    headline: !items.length ? '待录入轴线净跨' : needsReview ? `${needsReview} 条轴线需改排` : '当前轴线均可排砖',
    summary: `分格净长上限 ${settingsReady ? maxSpan : '—'} mm，保留已有基层缝。`,
    metrics: [
      { label: '可排轴线', value: `${items.length - needsReview} / ${items.length}`, detail: '分格净长和边砖尺寸均达到工单要求' },
      { label: '最小边砖', value: Number.isFinite(narrowest) ? `${label(narrowest)} mm` : '—', detail: '各轴首尾平分后的最窄数值' },
      { label: '新增断缝', value: `${extra} 道`, detail: '计算方案中的附加缝，另保留基层缝' },
    ],
    findings,
    plot: { title: '各轴最窄边砖', unit: 'mm', variant: 'bars', marks, layout },
  }
}
