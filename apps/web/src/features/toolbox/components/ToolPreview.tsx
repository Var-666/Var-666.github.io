import './tool-preview.css'

export function ToolPreview({ id }: { id: string }) {
  if (id === 'text') {
    return (
      <div className="tool-preview tool-preview-text" aria-hidden="true">
        <div className="tool-preview-text-line tool-preview-text-source">整理{'    '}文件</div>
        <div className="tool-preview-text-line tool-preview-text-result">整理 文件</div>
      </div>
    )
  }

  if (id === 'files') {
    return (
      <div className="tool-preview tool-preview-files" aria-hidden="true">
        <div className="tool-preview-papers">
          <div className="tool-preview-paper tool-preview-paper-source">
            <span className="tool-preview-format">PNG</span>
          </div>
          <div className="tool-preview-paper tool-preview-paper-result">
            <span className="tool-preview-format">WebP</span>
          </div>
        </div>
      </div>
    )
  }

  return null
}
