// FEAT-082 recovery code primitives. A code is 20 characters from a 32-letter
// alphabet (5 bits each = 100 bits of entropy), shown as XXXXX-XXXXX-XXXXX-XXXXX.
// The alphabet drops 0, 1, I and O so a code read off paper cannot be misread.
// Only SHA-256(normalised code) is stored. 100 random bits cannot be guessed or
// brute-forced from a hash, so no slow KDF is needed (same reasoning as capture
// tokens), and the equality happens on the hash inside one SQL statement, so no
// attacker-controlled prefix of a secret is ever compared.

export const CODE_COUNT = 10
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 32 symbols: a byte & 31 is unbiased
const CODE_LEN = 20

/** One fresh code, formatted for people. */
export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LEN))
  const raw = [...bytes].map((b) => ALPHABET[b & 31]).join('')
  return raw.match(/.{5}/g)!.join('-')
}

/** Canonical form of what a person typed, or null if it cannot be a code. */
export function normaliseCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 64) return null
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length !== CODE_LEN) return null
  for (const ch of s) if (!ALPHABET.includes(ch)) return null
  return s
}

export async function hashCode(normalised: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`daybook-recovery-code-v1|${normalised}`))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Today's date in Malaysia ('YYYY-MM-DD'), the day the global redemption cap resets. */
export function malaysiaDay(now: number = Date.now()): string {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10)
}
