import { HTTPException } from 'hono/http-exception'

// FEAT-082: a session made by redeeming a recovery code (auth_method
// 'recovery') may do exactly what is listed here and nothing else. Anything
// else answers 403 `enrolment_only`, which the client turns into the passkey
// enrolment screen. An allow-list, never a deny-list: a route added tomorrow is
// refused to these sessions until someone writes it down here.
const ALLOWED = new Set([
  'GET /api/auth/me', // so the client can see it is in an enrolment session
  'POST /api/auth/logout',
  'POST /api/auth/passkeys/register/options',
  'POST /api/auth/passkeys/register/verify',
])

export const ENROLMENT_TTL_MS = 10 * 60 * 1000

export function allowedForEnrolment(method: string, path: string): boolean {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path
  return ALLOWED.has(`${method} ${p}`)
}

export function enrolmentOnlyResponse(): Response {
  return Response.json(
    { error: 'This sign-in is only for adding a new passkey. Add one to finish signing in.', code: 'enrolment_only' },
    { status: 403 },
  )
}

export function enrolmentOnlyError(): HTTPException {
  return new HTTPException(403, { res: enrolmentOnlyResponse() })
}
