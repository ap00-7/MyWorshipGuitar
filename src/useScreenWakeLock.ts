import { useEffect } from 'react'

type WakeLockSentinel = {
  released: boolean
  release: () => Promise<void>
}

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinel>
  }
}

export function useScreenWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return

    const wakeLockNavigator = navigator as WakeLockNavigator
    if (!wakeLockNavigator.wakeLock) return

    let active = true
    let sentinel: WakeLockSentinel | null = null

    const releaseWakeLock = async () => {
      const current = sentinel
      sentinel = null
      if (!current || current.released) return
      try {
        await current.release()
      } catch {
        // Wake locks can become unavailable as the page or browser state changes.
      }
    }

    const requestWakeLock = async () => {
      if (!active || document.hidden || sentinel) return
      try {
        const nextSentinel = await wakeLockNavigator.wakeLock!.request('screen')
        if (document.hidden) {
          await nextSentinel.release()
          return
        }
        if (!active) {
          await nextSentinel.release()
          return
        }
        sentinel = nextSentinel
      } catch {
        sentinel = null
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        void releaseWakeLock()
      } else {
        void requestWakeLock()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    void requestWakeLock()

    return () => {
      active = false
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      void releaseWakeLock()
    }
  }, [enabled])
}
