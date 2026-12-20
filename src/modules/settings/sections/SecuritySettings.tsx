import { PasskeysCard } from '../PasskeysCard'
import { RecoveryCodesCard } from '../RecoveryCodesCard'
import { SessionsCard } from '../SessionsCard'
import { RecentActivityCard } from '../RecentActivityCard'

/** Settings → Security (FEAT-078): where you can see and end every sign-in. */
export function SecuritySettings() {
  return (
    <div className="mx-auto max-w-lg md:mx-0 md:max-w-xl">
      <h1 className="page-title mb-6">Security</h1>
      <div className="space-y-5">
        <PasskeysCard />
        <RecoveryCodesCard />
        <SessionsCard />
        <RecentActivityCard />
      </div>
    </div>
  )
}
