import Link from 'next/link'
import {
  ArrowUpRight,
  FileText,
  Image,
  LayoutGrid,
  LockKeyhole,
  PenLine,
  Wrench,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LegacyToolRedirect } from '@/features/toolbox/legacy-redirect'

const toolGroups = [
  { icon: FileText, name: '文本整理', detail: '清理、对比、转换与批量处理', href: '/tools/#/text' },
  { icon: Image, name: '文件转换', detail: '图片、办公文档与 PDF 互转', href: '/tools/#/files' },
  {
    icon: LayoutGrid,
    name: '表格工具',
    detail: '合并、筛选、拆分和对比数据',
    href: '/tools/#/table',
  },
  { icon: PenLine, name: 'PDF 页面整理', detail: '重排、合并、加页码与水印', href: '/tools/#/pdf' },
  { icon: Wrench, name: '批量重命名', detail: '统一规则，保留原文件字节', href: '/tools/#/rename' },
]

export default function HomePage() {
  return (
    <main id="main-content" tabIndex={-1} className="site-home">
      <LegacyToolRedirect />
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <p className="home-kicker">VAR / browser workbench</p>
          <h1 id="home-title">把杂乱，整理成可以交付的东西。</h1>
          <p className="home-lede">
            一个安静的个人空间，也是一套在浏览器里完成的文件工具。你的文字、文件和结果都留在当前设备。
          </p>
          <div className="home-actions">
            <Button asChild size="lg">
              <Link href="/tools/">
                打开工具箱 <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
            <Link className="home-text-link" href="#home-tools">
              看看能做什么
            </Link>
          </div>
        </div>
        <div className="home-workbench" aria-label="浏览器本地工作台示意">
          <div className="home-workbench-top">
            <span className="home-window-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>local / ready</span>
          </div>
          <div className="home-dropzone">
            <span className="home-drop-mark" aria-hidden="true">
              +
            </span>
            <strong>拖入文件，或从工具箱开始</strong>
            <span>不上传 · 不注册 · 处理完即可带走</span>
          </div>
          <div className="home-file-stack" aria-hidden="true">
            <span>
              notes.md <b>文本</b>
            </span>
            <span>
              report.pdf <b>PDF</b>
            </span>
            <span>
              data.xlsx <b>表格</b>
            </span>
          </div>
        </div>
      </section>

      <section className="home-trust" aria-label="隐私说明">
        <LockKeyhole size={18} aria-hidden="true" />
        <span>文件只在你的浏览器内存中处理，关闭页面即清空。</span>
        <Link href="/tools/">了解工具箱</Link>
      </section>

      <section id="home-tools" className="home-tools" aria-labelledby="home-tools-title">
        <div className="home-section-heading">
          <div>
            <p className="home-kicker">Five ways in</p>
            <h2 id="home-tools-title">从你手边的文件开始。</h2>
          </div>
          <span className="home-section-note">浏览器本地处理</span>
        </div>
        <div className="home-tool-grid">
          {toolGroups.map(({ icon: Icon, name, detail, href }) => (
            <Link className="home-tool" href={href} key={name}>
              <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              <span className="home-tool-name">{name}</span>
              <span className="home-tool-detail">{detail}</span>
              <ArrowUpRight className="home-tool-arrow" size={18} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </main>
  )
}
