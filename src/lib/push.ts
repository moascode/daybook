import { api } from '@/lib/api'

/**
 * Drop this device's push subscription (server row + browser) before logout,
 * so the next user of a shared browser is not blocked by it (BUG-016) and the
 * previous user's digests stop arriving here. Best-effort: logout must still
 * proceed, so a failure is logged, not thrown.
 */
export async function unsubscribePushForLogout(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (!sub) return
    await api.post('/notifications/unsubscribe', { endpoint: sub.endpoint })
    await sub.unsubscribe()
  } catch (err) {
    console.error('Could not remove push subscription before logout', err)
  }
}

/** This browser's push endpoint, or undefined. Lets the server skip this device when alerting the others. */
export async function currentPushEndpoint(): Promise<string | undefined> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return undefined
    const reg = await navigator.serviceWorker.getRegistration()
    return (await reg?.pushManager.getSubscription())?.endpoint
  } catch (err) {
    console.error('Could not read this device\'s push endpoint', err)
    return undefined
  }
}
