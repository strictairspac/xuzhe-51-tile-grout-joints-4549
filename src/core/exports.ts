import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff: Handoff) {
  const text = JSON.stringify({
    workspace: meta.title,
    run: { id: run.id, at: run.at, scenario: run.scenario, parameters: run.parameters },
    handoff: {
      id: handoff.id,
      at: handoff.at,
      station: handoff.station,
      note: handoff.note,
      runAt: run.at,
      parameters: run.parameters,
      axes: handoff.axes,
    },
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + handoff.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
