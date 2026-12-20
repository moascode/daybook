// FEAT-080 stateless WebAuthn challenges (design 3.2). The challenge and what it
// is for travel in an HMAC-signed, five-minute cookie, so the unauthenticated
// options routes never write to D1. Keyed by SESSION_SECRET; the previous key
// also verifies, so rotating the secret does not invalidate an in-flight ceremony.

export type ChallengePurpose = 'register' | 'login' | 'step-up'

export interface ChallengeClaims {
  purpose: ChallengePurpose
  /** The signed-in user a registration ceremony belongs to; null for login. */
  userId: string | null
  /** base64url challenge, as WebAuthn echoes it in clientDataJSON. */
  challenge: string
  /** Epoch ms. */
  exp: number
  /** Random id, consumed on verify so a challenge works once. */
  jti: string
}

export const CHALLENGE_COOKIE = '__Host-daybook_pk'
export const CHALLENGE_TTL_MS = 5 * 60 * 1000

// Domain separation: a MAC made here can never be mistaken for a session cookie's.
const DOMAIN = 'daybook-passkey-challenge-v1|'

const b64u = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const unb64u = (s: string): Uint8Array => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')
  return Uint8Array.from(atob(pad), (ch) => ch.charCodeAt(0))
}

async function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage])
}

const macInput = (payload: string): Uint8Array => new TextEncoder().encode(DOMAIN + payload)

/** `payload.mac`, both base64url. */
export async function sealChallenge(claims: ChallengeClaims, secret: string): Promise<string> {
  const payload = b64u(new TextEncoder().encode(JSON.stringify(claims)))
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), macInput(payload))
  return `${payload}.${b64u(new Uint8Array(mac))}`
}

/**
 * The claims if `token` was signed by any of `secrets` and has not expired,
 * otherwise null. MAC comparison is constant-time (subtle.verify).
 */
export async function openChallenge(token: string, secrets: string[], now: number): Promise<ChallengeClaims | null> {
  const [payload, mac, ...extra] = token.split('.')
  if (!payload || !mac || extra.length) return null
  let macBytes: Uint8Array
  try {
    macBytes = unb64u(mac)
  } catch {
    return null
  }
  for (const secret of secrets) {
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), macBytes, macInput(payload)))) continue
    try {
      const c = JSON.parse(new TextDecoder().decode(unb64u(payload))) as Partial<ChallengeClaims>
      if (typeof c.challenge !== 'string' || typeof c.exp !== 'number' || typeof c.jti !== 'string' || !c.jti || (c.purpose !== 'register' && c.purpose !== 'login' && c.purpose !== 'step-up')) return null
      if (c.exp < now) return null
      return { purpose: c.purpose, userId: typeof c.userId === 'string' ? c.userId : null, challenge: c.challenge, exp: c.exp, jti: c.jti }
    } catch {
      return null
    }
  }
  return null
}
