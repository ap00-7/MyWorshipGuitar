import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = {
  children: ReactNode
}

type State = {
  hasError: boolean
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render failed.', error, info)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <main className="app-runtime-error" role="alert">
        <div className="app-runtime-error-card">
          <h1>Worship Guitar could not display this page</h1>
          <p>Something unexpected happened while opening the app. Try reloading; your saved data is not affected.</p>
          <div className="app-runtime-error-actions">
            <button type="button" className="primary-button" onClick={() => window.location.reload()}>
              Reload app
            </button>
            <button type="button" className="secondary-button" onClick={() => { window.location.href = '/' }}>
              Go to Home
            </button>
          </div>
        </div>
      </main>
    )
  }
}
