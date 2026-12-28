import { useEffect, useState } from 'react'

const DISMISSED_KEY = 'worship-app-guitar:pwa-announcement-dismissed'
const INSTALLED_KEY = 'worship-app-guitar:pwa-installed'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type InstallNavigator = Navigator & {
  standalone?: boolean
  getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (navigator as InstallNavigator).standalone === true
}

function isIos() {
  const userAgent = navigator.userAgent || navigator.vendor
  return /iPad|iPhone|iPod/.test(userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function PwaInstallAnnouncement({ isOwner }: { isOwner: boolean }) {
  const [visible, setVisible] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showIosInstructions, setShowIosInstructions] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')

  const rememberDismissed = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // Storage can be unavailable in privacy modes; the current session will still close the announcement.
    }
  }

  const rememberInstalled = () => {
    try {
      localStorage.setItem(INSTALLED_KEY, '1')
      localStorage.removeItem(DISMISSED_KEY)
    } catch {
      // Installation state is also detected from browser standalone APIs.
    }
  }

  const dismiss = () => {
    rememberDismissed()
    setVisible(false)
  }

  useEffect(() => {
    if (isOwner || isStandalone()) return

    try {
      if (localStorage.getItem(DISMISSED_KEY) === '1' || localStorage.getItem(INSTALLED_KEY) === '1') return
    } catch {
      // Continue with browser-based detection if storage is unavailable.
    }

    let active = true
    const checkInstalledApps = async () => {
      const getInstalledRelatedApps = (navigator as InstallNavigator).getInstalledRelatedApps
      if (getInstalledRelatedApps) {
        try {
          const relatedApps = await getInstalledRelatedApps.call(navigator)
          if (active && relatedApps.length > 0) {
            rememberInstalled()
            return
          }
        } catch {
          // Browsers may reject this optional capability; continue without it.
        }
      }
      if (active) setVisible(true)
    }
    void checkInstalledApps()

    return () => {
      active = false
    }
  }, [isOwner])

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const handleAppInstalled = () => {
      rememberInstalled()
      setVisible(false)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const install = async () => {
    if (isIos()) {
      setShowIosInstructions(true)
      setStatusMessage('')
      return
    }
    if (!installPrompt) {
      setStatusMessage('Installation is not available in this browser right now. You can use your browser menu to look for an Install or Add to Home Screen option.')
      return
    }
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    setInstallPrompt(null)
    if (choice.outcome === 'accepted') {
      rememberInstalled()
      setVisible(false)
    } else {
      dismiss()
    }
  }

  if (isOwner || !visible) return null

  return (
    <aside className="pwa-announcement" aria-labelledby="pwa-announcement-title">
      <button className="pwa-announcement-close" type="button" onClick={dismiss} aria-label="Dismiss installation announcement">&times;</button>
      <div className="pwa-announcement-logo" aria-hidden="true">
        <img src="/branding/worship-guitar-logo.png" alt="" />
      </div>
      <div className="pwa-announcement-copy">
        <h2 id="pwa-announcement-title">Install Worship App Guitar</h2>
        <p>Add Worship App Guitar to your home screen for quicker access to your worship chord sheets.</p>
        {showIosInstructions && (
          <p className="pwa-announcement-instructions" role="status">Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>
        )}
        {statusMessage && <p className="pwa-announcement-status" role="status">{statusMessage}</p>}
      </div>
      <div className="pwa-announcement-actions">
        <button className="pwa-announcement-primary" type="button" onClick={() => void install()}>Install App</button>
        <button className="pwa-announcement-secondary" type="button" onClick={dismiss}>Not Now</button>
      </div>
    </aside>
  )
}
