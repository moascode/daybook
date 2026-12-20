/**
 * Thin REST client for the Daybook backend (Phase 4).
 *
 * All requests go through Vite's `/api` proxy → the Node server. `credentials:
 * 'include'` is set ahead of the Phase 4 auth stage, where the server issues a
 * session cookie.
 */

const BASE = '/api'

class ApiError extends Error {
  readonly status: number
  readonly code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

// App registers a handler so that a 401 on any data request (i.e. the session
// expired mid-use) re-gates to the login screen instead of failing silently.
// Auth endpoints are excluded — their 401s are expected and handled locally.
let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn
}

// FEAT-082: a session made by a recovery code is enrolment-only; any other route
// answers 403 `enrolment_only`. The app registers a handler that switches to the
// "add a passkey" screen, so a stale tab never shows a bare failure.
let onEnrolmentOnly: (() => void) | null = null
export function setEnrolmentOnlyHandler(fn: (() => void) | null): void {
  onEnrolmentOnly = fn
}

// Cloudflare Access (FEAT-073). Once its session expires, an /api call gets a
// redirect to the Access login (or its HTML), never JSON. Without detection
// that surfaces as a parse error or a bare "Failed to fetch". The app registers
// a listener that shows a banner with a reload into the login. The Worker never
// redirects /api, so any redirect or HTML body here is the edge, not the app.
export const ACCESS_EXPIRED_MESSAGE =
  'Your Cloudflare Access session has expired. Reload to sign in again — nothing was saved.'
let onAccessExpired: (() => void) | null = null
export function setAccessExpiredHandler(fn: (() => void) | null): void {
  onAccessExpired = fn
}
// FEAT-081: a guarded route answers 403 `step_up_required` once the session's
// last re-authentication is older than five minutes. The app registers a handler
// that shows the confirm prompt; true means re-authenticated, so the request is
// retried once, transparently. The caller never sees the detour.
export type StepUpMethod = 'passkey' | 'password'
let onStepUp: ((method: StepUpMethod) => Promise<boolean>) | null = null
export function setStepUpHandler(fn: ((method: StepUpMethod) => Promise<boolean>) | null): void {
  onStepUp = fn
}

function accessExpired(): ApiError {
  onAccessExpired?.()
  return new ApiError(0, ACCESS_EXPIRED_MESSAGE)
}
function looksLikeHtml(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')
}

async function request<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'include',
      // Surface the Access redirect as an opaque response instead of following
      // it cross-origin into a CORS failure we couldn't tell from being offline.
      redirect: 'manual',
    })
  } catch {
    // fetch() rejects (rather than returning a response) when the request never
    // reached the server at all — offline, DNS, a dropped connection. Without
    // this it surfaces as a bare "Failed to fetch" TypeError, which every
    // caller's catch block then shows the user verbatim. Status 0 marks
    // "never reached the server", which is a materially different thing from
    // any HTTP error: for a write, it means nothing was saved.
    // Online yet unreachable: probe once. If the probe is bounced to the Access
    // login the session expired; otherwise it is an ordinary connection failure.
    if (navigator.onLine) {
      try {
        const probe = await fetch(`${BASE}/health`, { credentials: 'include', redirect: 'manual' })
        if (probe.type === 'opaqueredirect' || looksLikeHtml(probe)) throw accessExpired()
      } catch (e) {
        if (e instanceof ApiError) throw e
      }
    }
    // A read saved nothing to begin with, so don't tell the user it wasn't saved (BUG-036).
    const read = method === 'GET'
    throw new ApiError(
      0,
      navigator.onLine
        ? `Couldn't reach Daybook. Check your connection and try again${read ? '.' : ' — nothing was saved.'}`
        : read ? "You're offline. This will load once you reconnect." : "You're offline, so this wasn't saved. It will work once you reconnect.",
    )
  }

  if (res.type === 'opaqueredirect' || looksLikeHtml(res)) throw accessExpired()

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth')) {
      onUnauthorized?.()
    }
    // C12's error middleware returns `{error: string}`; surface that message
    // when present, falling back to a generic one for non-JSON failures.
    let message = `API ${method} ${path} failed: ${res.status}`
    let code: string | undefined
    let method_: unknown
    try {
      const body: unknown = await res.json()
      if (body && typeof body === 'object') {
        if ('error' in body && typeof body.error === 'string') message = body.error
        if ('code' in body && typeof body.code === 'string') code = body.code
        if ('method' in body) method_ = body.method
      }
    } catch {
      // response body wasn't JSON — keep the generic message
    }
    if (res.status === 403 && code === 'enrolment_only') onEnrolmentOnly?.()
    if (res.status === 403 && code === 'step_up_required' && onStepUp && !retried) {
      if (await onStepUp(method_ === 'passkey' ? 'passkey' : 'password')) return request<T>(method, path, body, true)
      throw new ApiError(403, 'Not confirmed, so nothing was changed.', code)
    }
    throw new ApiError(res.status, message, code)
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
}

export { ApiError }
