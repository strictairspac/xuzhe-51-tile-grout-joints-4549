import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  { key: 'span', label: '轴线净跨', type: 'number', min: 100, max: 30000, unit: 'mm' },
  { key: 'tile', label: '沿轴线砖长', type: 'number', min: 50, max: 2400, unit: 'mm' },
  { key: 'seams', label: '基层缝中心（逗号分隔或无）', type: 'text' },
]

export const seedRecords: Item[] = [
  { id: 'T-11', name: '活动室东端纵轴', group: '主厅', values: { span: 7740, tile: 600, seams: '3535' }, note: '基层缝从东端净边量起。' },
  { id: 'T-15', name: '活动室横轴', group: '主厅', values: { span: 5030, tile: 600, seams: '无' }, note: '沿直墙至储藏室边。' },
  { id: 'T-26', name: '北侧门厅短轴', group: '入口', values: { span: 1180, tile: 600, seams: '154' }, note: '基层缝落在原地垫边。' },
  { id: 'T-30', name: '连廊纵轴', group: '入口', values: { span: 6630, tile: 300, seams: '2440, 2590' }, note: '净跨含过门带，不含门槛。' },
  { id: 'T-41', name: '展台北侧短轴', group: '展区', values: { span: 1244, tile: 450, seams: '143' }, note: '分界处保留原基层缝。' },
  { id: 'T-47', name: '展台过道', group: '展区', values: { span: 3440, tile: 450, seams: '1645' }, note: '房间中线从靠窗端起量。' },
]
