import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertAgentBrowserPassthroughStaysOnPage } from '../../agent-browser/protocol/agent-browser-passthrough-arguments'
import {
  clearBrowserGuestHttpAuthCredentials,
  setBrowserGuestHttpAuthCredentials
} from './browser-http-auth-credentials'
import { handleBrowserGuestLogin } from './browser-http-auth-prompt'

type FakeGuest = {
  id: number
  getURL: () => string
  isDestroyed: () => boolean
  once: (event: string, listener: () => void) => void
  emitDestroyed: () => void
}

function createFakeGuest(id: number, initialUrl: string): FakeGuest {
  let url = initialUrl
  const destroyedListeners: (() => void)[] = []
  return {
    id,
    getURL: () => url,
    isDestroyed: () => false,
    once: (event: string, listener: () => void) => {
      if (event === 'destroyed') {
        destroyedListeners.push(listener)
      }
    },
    emitDestroyed: () => {
      for (const listener of destroyedListeners.splice(0)) {
        listener()
      }
    }
  }
}

function loginDetails(
  url: string,
  overrides: Partial<Electron.AuthenticationResponseDetails> = {}
): Electron.AuthenticationResponseDetails {
  return {
    url,
    responseHeaders: {},
    firstAuthAttempt: true,
    isRequestForNavigation: true,
    ...overrides
  } as Electron.AuthenticationResponseDetails
}

const AUTH_INFO: Electron.AuthInfo = {
  isProxy: false,
  scheme: 'basic',
  host: 'app.example.test',
  port: 443,
  realm: 'Restricted'
}

afterEach(() => {
  clearBrowserGuestHttpAuthCredentials(101)
  clearBrowserGuestHttpAuthCredentials(102)
})

describe('origin-scoped browser guest HTTP auth credentials', () => {
  it('answers same-origin login challenges and never sends credentials to another origin', () => {
    const guest = createFakeGuest(101, 'https://app.example.test/dashboard')
    const result = setBrowserGuestHttpAuthCredentials(
      guest as unknown as Electron.WebContents,
      'alice',
      'secret'
    )
    expect(result).toEqual({ ok: true, origin: 'https://app.example.test' })

    const sameOriginPreventDefault = vi.fn()
    const sameOriginCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: sameOriginPreventDefault },
      guest as unknown as Electron.WebContents,
      loginDetails('https://app.example.test/api'),
      AUTH_INFO,
      sameOriginCallback
    )
    expect(sameOriginPreventDefault).toHaveBeenCalledTimes(1)
    expect(sameOriginCallback).toHaveBeenCalledWith('alice', 'secret')

    // Cross-origin navigation must not receive the programmed credentials.
    const otherOriginPreventDefault = vi.fn()
    const otherOriginCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: otherOriginPreventDefault },
      guest as unknown as Electron.WebContents,
      loginDetails('https://other.example.test/steal'),
      AUTH_INFO,
      otherOriginCallback
    )
    expect(otherOriginCallback).not.toHaveBeenCalledWith('alice', 'secret')

    // Cross-origin subresource must not receive the programmed credentials.
    const subresourcePreventDefault = vi.fn()
    const subresourceCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: subresourcePreventDefault },
      guest as unknown as Electron.WebContents,
      loginDetails('https://other.example.test/img.png', { isRequestForNavigation: false }),
      AUTH_INFO,
      subresourceCallback
    )
    expect(subresourcePreventDefault).not.toHaveBeenCalled()
    expect(subresourceCallback).not.toHaveBeenCalled()
  })

  it('latches onto the first navigation origin when set on about:blank and stops on retry', () => {
    const guest = createFakeGuest(102, 'about:blank')
    expect(
      setBrowserGuestHttpAuthCredentials(guest as unknown as Electron.WebContents, 'bob', 'pw')
    ).toEqual({ ok: true, origin: null })

    const firstCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: vi.fn() },
      guest as unknown as Electron.WebContents,
      loginDetails('https://first.example.test/login'),
      AUTH_INFO,
      firstCallback
    )
    expect(firstCallback).toHaveBeenCalledWith('bob', 'pw')

    // Retry on the same origin must not loop infinitely.
    const retryCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: vi.fn() },
      guest as unknown as Electron.WebContents,
      loginDetails('https://first.example.test/login', { firstAuthAttempt: false }),
      AUTH_INFO,
      retryCallback
    )
    expect(retryCallback).not.toHaveBeenCalledWith('bob', 'pw')

    // Subsequent different origin after latching must not receive credentials.
    const secondOriginCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: vi.fn() },
      guest as unknown as Electron.WebContents,
      loginDetails('https://second.example.test/'),
      AUTH_INFO,
      secondOriginCallback
    )
    expect(secondOriginCallback).not.toHaveBeenCalledWith('bob', 'pw')

    // Destroyed listener clears stored credentials.
    guest.emitDestroyed()
    const afterDestroyCallback = vi.fn()
    handleBrowserGuestLogin(
      { preventDefault: vi.fn() },
      guest as unknown as Electron.WebContents,
      loginDetails('https://first.example.test/login'),
      AUTH_INFO,
      afterDestroyCallback
    )
    expect(afterDestroyCallback).not.toHaveBeenCalledWith('bob', 'pw')
  })

  it('blocks raw agent-browser passthrough for set credentials', () => {
    expect(() =>
      assertAgentBrowserPassthroughStaysOnPage(['set', 'credentials', 'u', 'p'])
    ).toThrow(/set credentials/)
  })
})
