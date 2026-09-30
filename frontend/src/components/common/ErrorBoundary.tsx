import { Component, ErrorInfo, ReactNode } from "react";

type State = { error: Error | null };

/** Shows the error instead of a blank screen when a render crashes (e.g. inside the Android WebView). */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // console.error reaches the Android app's log (menu ⋮ → Logs).
    console.error("[harness] render crash:", error?.message, error?.stack, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="min-h-screen bg-[#0b0f19] text-slate-200 p-6 flex flex-col gap-4" data-testid="error-boundary">
        <h1 className="text-lg font-semibold">Algo quebrou nesta tela</h1>
        <pre className="text-xs text-rose-300 whitespace-pre-wrap break-words bg-slate-950 border border-slate-800 rounded-lg p-3 max-h-[50vh] overflow-auto">
          {error.message}
          {"\n\n"}
          {(error.stack || "").split("\n").slice(0, 8).join("\n")}
        </pre>
        <div className="flex gap-2">
          <button onClick={() => this.setState({ error: null })} className="px-4 py-2 rounded-lg border border-slate-700 text-sm">Tentar de novo</button>
          <button onClick={() => window.location.reload()} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm">Recarregar</button>
        </div>
      </div>
    );
  }
}
