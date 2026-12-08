export function ToolPlaceholder({ label }: { label: string }) {
  return (
    <main
      className="main-content tool-placeholder"
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      <div className="tool-placeholder-message">
        <p>{label}…</p>
        <p>首次打开可能稍慢。可以返回全部工具，已填写的内容会保留。</p>
        <a href="#/">返回全部工具</a>
      </div>
      <div className="tool-placeholder-shapes" aria-hidden="true">
        <div className="tool-placeholder-title" />
        <div className="tool-placeholder-panel" />
      </div>
    </main>
  )
}
