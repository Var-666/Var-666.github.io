import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  FileStack,
  FileText,
  Files,
  LayoutGrid,
  LockKeyhole,
  PenLine,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LegacyToolRedirect } from '@/features/toolbox/legacy-redirect'

const toolGroups = [
  {
    icon: FileText,
    name: '文本整理',
    detail: '清理重复与空格，核对修改前后。',
    href: '/tools/#/text',
  },
  {
    icon: Files,
    name: '文件转换',
    detail: '图片、办公文档与数据，换个格式继续用。',
    href: '/tools/#/files',
  },
  {
    icon: LayoutGrid,
    name: '表格工具',
    detail: '合并多份数据，或找出两张表的差异。',
    href: '/tools/#/table',
  },
  {
    icon: FileStack,
    name: 'PDF 页面整理',
    detail: '把页面排好，再合成一份。',
    href: '/tools/#/pdf',
  },
  {
    icon: PenLine,
    name: '批量重命名',
    detail: '统一文件名，原文件内容保持不变。',
    href: '/tools/#/rename',
  },
]

export default function HomePage() {
  return (
    <main id="main-content" tabIndex={-1} className="site-home">
      <LegacyToolRedirect />
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <p className="home-kicker">你好，这里是 VAR。</p>
          <h1 id="home-title">把杂乱，整理成可以交付的东西。</h1>
          <p className="home-lede">
            一个安静的个人空间，收着一些自己也会用的工具。整理文字、转换文件、核对表格，让手边的事简单一点。
          </p>
          <div className="home-actions">
            <Button asChild size="lg">
              <Link href="/tools/">
                打开工具箱 <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
            <Link className="home-text-link" href="#home-tools">
              看看能做什么 <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <p className="home-local-note">
            <LockKeyhole size={14} aria-hidden="true" />
            <span>无需注册，文件不上传；刷新或关闭页面即清空。</span>
          </p>
        </div>

        <figure className="home-workbench">
          <div className="home-paper-scene" aria-hidden="true">
            <span className="home-scene-brand">VAR</span>
            <div className="home-paper home-paper-sheet">
              <span className="home-paper-type">XLSX</span>
              <LayoutGrid size={30} strokeWidth={1.4} />
              <div className="home-paper-cells">
                {Array.from({ length: 12 }, (_, index) => (
                  <i key={index} />
                ))}
              </div>
            </div>
            <div className="home-paper home-paper-pdf">
              <span className="home-paper-type">PDF</span>
              <FileStack size={30} strokeWidth={1.4} />
              <span className="home-paper-line" />
              <span className="home-paper-line" />
              <span className="home-paper-line is-short" />
            </div>
            <div className="home-paper home-paper-text">
              <FileText size={32} strokeWidth={1.4} />
              <strong>
                让文件
                <br />
                各就各位。
              </strong>
              <span className="home-paper-line" />
              <span className="home-paper-line is-short" />
              <span className="home-paper-done">
                <Check size={14} />
                整理妥当
              </span>
            </div>
          </div>
          <figcaption className="home-workbench-caption">
            <span>留在本地，打理日常。</span>
            <span>文字 / 文件 / 表格</span>
          </figcaption>
        </figure>
      </section>

      <section id="home-tools" className="home-tools" aria-labelledby="home-tools-title">
        <div className="home-section-heading">
          <h2 id="home-tools-title">
            日常小事，
            <br />
            顺手处理。
          </h2>
          <p>需要的时候，随时来用。</p>
        </div>
        <div className="home-tool-grid">
          {toolGroups.map(({ icon: Icon, name, detail, href }) => (
            <Link className="home-tool" href={href} key={name}>
              <span className="home-tool-icon">
                <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              </span>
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
