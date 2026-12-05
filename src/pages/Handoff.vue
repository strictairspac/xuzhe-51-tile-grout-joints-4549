<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { axisVersion, findingFor } from '../domain/analysis'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import type { Handoff, InputValue, Snapshot, Tone } from '../core/types'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const station = ref('')
const error = ref('')
const notice = ref('')
const picked = ref<string[]>([])
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])

function sizeText(values: Record<string, InputValue>) {
  const seams = String(values.seams ?? '').trim() || '无'
  return `净跨 ${values.span} mm · 砖长 ${values.tile} mm · 基层缝 ${seams}`
}

const rows = computed(() => {
  if (!run.value) return []
  return run.value.axes.map(axis => {
    const item = app.state.items.find(row => row.id === axis.id)
    const live = item ? { id: item.id, name: item.name, group: item.group, values: item.values } : undefined
    const version = live ? axisVersion(live.values, run.value!.parameters) : ''
    const changed = !live || version !== axisVersion(axis.values, run.value!.parameters)
    const signed = live
      ? app.state.handoffs.find(handoff => handoff.axes.some(row => row.id === axis.id && row.version === version))
      : app.state.handoffs.find(handoff => handoff.axes.some(row => row.id === axis.id))
    const state: { label: string; tone: Tone; signable: boolean } = changed
      ? { label: '缝位已改 · 扣下', tone: 'warn', signable: false }
      : signed
        ? { label: '已签发', tone: 'good', signable: false }
        : { label: '待签发', tone: 'neutral', signable: true }
    return { axis, live, changed, signed, state }
  })
})

const signable = computed(() => rows.value.filter(row => row.state.signable).map(row => row.axis.id))
const closed = computed(() => rows.value.filter(row => !row.state.signable && !row.changed).length)
const receipts = computed(() => {
  if (!run.value) return []
  return app.state.handoffs.filter(handoff => handoff.runId === run.value!.id)
})
const activeReceipt = ref('')

function setReceipt(id: string) {
  activeReceipt.value = id
}

function receiptValue(item: Handoff) {
  const parameters = run.value!.parameters
  return item.axes.map(axis => {
    const live = app.state.items.find(row => row.id === axis.id)
    const changed = !live || axisVersion({ ...live.values }, parameters) !== axisVersion(axis.values, parameters)
    return { id: axis.id + item.id, axis, changed, live }
  })
}

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
  notice.value = ''
  picked.value = []
  activeReceipt.value = ''
}

function toggle(id: string) {
  picked.value = picked.value.includes(id) ? picked.value.filter(value => value !== id) : [...picked.value, id]
}

function pickAll() {
  picked.value = picked.value.length === signable.value.length ? [] : [...signable.value]
}

async function submit() {
  if (!run.value) return
  error.value = ''
  notice.value = ''
  const report = await workspace.signAxes({ runId: run.value.id, axisIds: picked.value, note: note.value, station: station.value })
  if (report.error) { error.value = report.error; return }
  const parts: string[] = []
  if (report.signed.length) parts.push(`已签发 ${report.signed.length} 条：${report.signed.join('；')}`)
  if (report.already.length) parts.push(`已签不重复：${report.already.join('；')}`)
  if (report.stale.length) parts.push(`缝位已改、扣下待重算：${report.stale.join('；')}`)
  notice.value = parts.join('。') + '。'
  picked.value = []
  error.value = ''
}

function findingText(row: Snapshot['axes'][number], current: Snapshot) {
  return findingFor(current.result, row.id)?.value ?? '—'
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="勾选本次交接的轴线逐条签发。缝位改动过的轴线先扣下，其余可先交。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.axes.length }} 条轴线 · {{ row.parameters.maxSpan }} mm 分格上限</small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>逐轴签发</h2><StatusPill :tone="closed === run.axes.length ? 'good' : 'neutral'">{{ closed }}/{{ run.axes.length }} 条已签</StatusPill></div>
          <p class="muted">未勾选的轴线留在本单，下一批再签。缝位在本份演算之后被改动的轴线，旧结论作废，扣下等重算。</p>
          <ul class="axis-list">
            <li v-for="row in rows" :key="row.axis.id" :data-state="row.changed ? 'stale' : row.signed ? 'signed' : 'open'">
              <div class="axis-head">
                <label class="axis-pick">
                  <input type="checkbox" :aria-label="'勾选 ' + row.axis.name" :checked="picked.includes(row.axis.id)"
                    :disabled="!row.state.signable" @change="toggle(row.axis.id)" />
                  <strong>{{ row.axis.name }}</strong><small>{{ row.axis.group }} · {{ row.axis.id }}</small>
                </label>
                <StatusPill :tone="row.state.tone">{{ row.state.label }}</StatusPill>
              </div>
              <p class="axis-size">{{ sizeText(row.axis.values) }}</p>
              <p v-if="row.signed && !row.changed" class="axis-note">
                本轴已签 · 所在凭证 {{ row.signed.station }} · {{ rowTime(row.signed.at) }}<br />
                <small>{{ row.signed.note }}</small>
              </p>
              <p v-if="row.changed" class="axis-hold">
                <span v-if="row.live">现值为 {{ sizeText(row.live.values) }}，与本份演算的尺寸不符。</span>
                <span v-else>该轴线记录已不存在。</span>
                原结论 {{ findingText(row.axis, run) }}，重算前不随本单签出。
              </p>
            </li>
          </ul>
          <div class="actions action-row">
            <AppButton :disabled="!signable.length" @click="pickAll">{{ picked.length === signable.length && signable.length ? '取消全选' : '全选可签轴线' }}</AppButton>
          </div>
          <div class="sign-fields">
            <label class="field"><span>签发席位</span><input v-model="station" placeholder="如：前台复核席 / 隔壁窗口" :disabled="app.state.role !== 'reviewer'" /></label>
            <label class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          </div>
          <div class="actions action-row">
            <AppButton primary :disabled="app.state.role !== 'reviewer' || !picked.length" @click="submit">签发勾选（{{ picked.length }} 条）</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="notice" class="feedback notice" role="status">{{ notice }}</p>
          <p v-if="!signable.length && !rows.length">这份演算没有轴线快照（可能为早期整单记录），请重新演算后逐轴签发。</p>
          <p v-else-if="!signable.length">本份演算的轴线均已签发或需重算。</p>
          <p v-if="app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>
      <div class="result-stack">
        <ResultPanel :result="run.result" />
        <section class="panel"><h2>交接凭证</h2>
          <p class="muted">每张凭证只记本次签出的轴线与当时的尺寸。轴线后来改缝位，旧凭证仍按原尺寸留存。</p>
          <p v-if="!receipts.length" class="muted">本份演算还没有签发记录。</p>
          <ul v-else class="receipt-list">
            <li v-for="handoff in receipts" :key="handoff.id" class="receipt" :data-active="activeReceipt === handoff.id">
              <div class="axis-head">
                <div><strong>{{ handoff.axes.length }} 条轴线</strong><small>{{ handoff.station }} · {{ rowTime(handoff.at) }}</small></div>
                <div class="actions">
                  <AppButton class="small-button" @click="setReceipt(handoff.id)">{{ activeReceipt === handoff.id ? '收起' : '查看明细' }}</AppButton>
                  <AppButton class="small-button" :disabled="app.state.role === 'reader'" @click="exportHandoff(run, handoff)">导出凭证</AppButton>
                </div>
              </div>
              <p v-if="handoff.note" class="receipt-note">{{ handoff.note }}</p>
              <ul v-if="activeReceipt === handoff.id" class="receipt-axes">
                <li v-for="row in receiptValue(handoff)" :key="row.id">
                  <span>{{ row.axis.name }} · {{ row.axis.id }}<b v-if="row.axis.finding" class="receipt-verdict"> · {{ row.axis.finding.value }}</b></span>
                  <small>凭证尺寸 {{ sizeText(row.axis.values) }}</small>
                  <small v-if="row.changed" class="axis-hold">现场已改动<span v-if="row.live">（现值 {{ sizeText(row.live.values) }}）</span>，新尺寸另行复核。</small>
                  <small v-else>与现值一致</small>
                </li>
              </ul>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
