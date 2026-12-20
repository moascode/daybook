import { create } from 'zustand'
import type { StepUpMethod } from '@/lib/api'

// FEAT-081: which confirm prompt is open. api.ts awaits `ask()`; the modal
// settles it. Concurrent guarded requests share one prompt.
interface StepUpState {
  method: StepUpMethod | null
  ask: (method: StepUpMethod) => Promise<boolean>
  settle: (ok: boolean) => void
}

let pending: { promise: Promise<boolean>; resolve: (ok: boolean) => void } | null = null

export const useStepUpStore = create<StepUpState>((set) => ({
  method: null,
  ask: (method) => {
    if (!pending) {
      let resolve!: (ok: boolean) => void
      const promise = new Promise<boolean>((r) => (resolve = r))
      pending = { promise, resolve }
      set({ method })
    }
    return pending.promise
  },
  settle: (ok) => {
    pending?.resolve(ok)
    pending = null
    set({ method: null })
  },
}))
