import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { api, ApiError } from '@/lib/api'
import { currentPushEndpoint } from '@/lib/push'
import type { AuthUser } from '@/stores/app.store'

// FEAT-080 client side of the WebAuthn ceremonies. The server owns every check;
// this only drives the browser prompt and turns its failures into words a person
// can act on.

export const passkeysSupported = (): boolean => browserSupportsWebAuthn()

export interface PasskeyRow {
  id: string
  name: string
  synced: boolean
  created_at: number
  last_used_at: number | null
}

/** Ask the browser to create a passkey, then have the server verify and store it. */
export async function registerPasskey(name: string): Promise<void> {
  const optionsJSON = await api.post<PublicKeyCredentialCreationOptionsJSON>('/auth/passkeys/register/options')
  const response = await startRegistration({ optionsJSON })
  await api.post('/auth/passkeys/register/verify', { response, name, pushEndpoint: await currentPushEndpoint() })
}

/** Sign in with a discoverable passkey: no username. Resolves to the signed-in user. */
export async function signInWithPasskey(): Promise<AuthUser> {
  const optionsJSON = await api.post<PublicKeyCredentialRequestOptionsJSON>('/auth/passkey/login/options')
  const response = await startAuthentication({ optionsJSON })
  const { user } = await api.post<{ user: AuthUser }>('/auth/passkey/login/verify', { response })
  return user
}

/** What went wrong, in words the person can act on. */
export function passkeyErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.status === 429 ? 'Too many attempts. Wait a minute and try again.' : err.message
  if (err instanceof Error) {
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') return 'The passkey prompt was cancelled or timed out. Try again.'
    if (err.name === 'InvalidStateError') return 'This device already has a Daybook passkey. Use another device or a hardware key.'
    if (err.name === 'NotSupportedError') return 'This browser or device cannot create passkeys.'
  }
  return 'Something went wrong with the passkey. Please try again.'
}
