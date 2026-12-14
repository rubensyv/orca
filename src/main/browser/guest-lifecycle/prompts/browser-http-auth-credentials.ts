import { browserPagePromptOrigin } from './browser-page-prompts'

export type ProgrammedGuestHttpAuth = {
  origin: string | null
  username: string
  password: string
}

const programmedCredentialsByGuestId = new Map<number, ProgrammedGuestHttpAuth>()
const programmedCleanupAttachedGuestIds = new Set<number>()

export function setBrowserGuestHttpAuthCredentials(
  guest: Electron.WebContents,
  username: string,
  password: string
): { ok: true; origin: string | null } {
  const origin = browserPagePromptOrigin(guest.getURL())
  programmedCredentialsByGuestId.set(guest.id, { origin, username, password })
  if (!programmedCleanupAttachedGuestIds.has(guest.id)) {
    programmedCleanupAttachedGuestIds.add(guest.id)
    guest.once('destroyed', () => {
      clearBrowserGuestHttpAuthCredentials(guest.id)
    })
  }
  return { ok: true, origin }
}

export function getBrowserGuestHttpAuthCredentials(
  guestWebContentsId: number
): ProgrammedGuestHttpAuth | undefined {
  return programmedCredentialsByGuestId.get(guestWebContentsId)
}

export function clearBrowserGuestHttpAuthCredentials(guestWebContentsId: number): void {
  programmedCredentialsByGuestId.delete(guestWebContentsId)
  programmedCleanupAttachedGuestIds.delete(guestWebContentsId)
}
