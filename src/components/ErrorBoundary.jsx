import { Component } from "react";

/**
 * Catches render errors so a bug in one page never leaves a blank screen.
 * React only supports error boundaries as class components.
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Keep the details in the console for debugging; users get a calm page.
    console.error("Unhandled UI error", error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="scan-page">
        <main className="scan-main">
          <section className="scan-hero">
            <p className="scan-eyebrow">Something went wrong</p>
            <h1 className="scan-title">This page hit an unexpected error.</h1>
            <p className="scan-lede">
              Reloading usually fixes it. Nothing you entered was sent anywhere.
            </p>
            <p>
              <button
                className="scan-go"
                type="button"
                onClick={() => window.location.reload()}
              >
                Reload the page
              </button>
            </p>
          </section>
        </main>
      </div>
    );
  }
}
