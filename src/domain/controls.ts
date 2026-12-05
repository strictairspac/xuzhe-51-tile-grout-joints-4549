import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  { key: 'gap', label: '普通砖缝', type: 'number', min: 1, max: 15, unit: 'mm' },
  { key: 'joint', label: '断缝预留', type: 'number', min: 3, max: 35, unit: 'mm' },
  { key: 'maxSpan', label: '分格净长上限', type: 'number', min: 400, max: 12000, unit: 'mm' },
  { key: 'edge', label: '最小边砖', type: 'number', min: 20, max: 1200, unit: 'mm' },
]

export const scenarios: Scenario[] = [
  { name: '室内常规分格', description: '本练习工单要求边砖不少于 100 mm。', values: { gap: 3, joint: 10, maxSpan: 3800, edge: 100 } },
  { name: '窄边加严档', description: '临展覆膜下要复核边砖不小于 170 mm。', values: { gap: 3, joint: 10, maxSpan: 3800, edge: 170 } },
  { name: '短跨分段档', description: '模拟改用短区分格并加宽断缝。', values: { gap: 4, joint: 14, maxSpan: 2600, edge: 95 } },
]
