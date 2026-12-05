import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { workspace } from './core/state'

export const useWorkspace = defineStore('workspace', () => {
  const state = shallowRef(workspace.state())
  workspace.subscribe(() => { state.value = workspace.state() })
  return { state }
})

// 同一站点的其它窗口改动了记录或签发后，本窗口随存储事件刷新。
if (typeof window !== 'undefined') {
  window.addEventListener('storage', () => workspace.sync())
  window.addEventListener('focus', () => workspace.sync())
}

export { workspace }
