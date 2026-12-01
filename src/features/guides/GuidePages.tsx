import { useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { AmendmentGuide } from './AmendmentGuide.tsx'
import { DeliveryGuide } from './DeliveryGuide.tsx'
import { FinalReportGuide } from './FinalReportGuide.tsx'
import { PartialReportGuide } from './PartialReportGuide.tsx'
import { GUIDES, guideBySlug, guideUrl, isLocalUrl, type Guide } from './guides.ts'

/** Conteúdo de cada guia público (sem dados de aluno ou de processo). */
const GUIDE_CONTENT: Record<string, ReactNode> = {
  'entrega-tce-pae': <DeliveryGuide tce pae heading={false} />,
  'entrega-relatorio-parcial': <PartialReportGuide heading={false} />,
  'entrega-termo-aditivo': <AmendmentGuide heading={false} />,
  'entrega-relatorio-final': <FinalReportGuide heading={false} />,
}

/** #/orientacoes — lista pública; o coordenador vê o botão de copiar o link de cada guia. */
export function GuideIndexPage() {
  const canShare = useCanShare()
  return (
    <>
      <h1>Orientações</h1>
      <p className="muted">Passo a passo do estágio na Fatec Mococa. Estas páginas podem ser abertas sem entrar no sistema.</p>
      {canShare && <ShareHint />}
      <ul className="guide-list">
        {GUIDES.map((g) => (
          <li key={g.slug} className="card">
            <h2>
              <Link to={`/orientacoes/${g.slug}`}>{g.title}</Link>
            </h2>
            <p className="small">{g.summary}</p>
            {canShare && <CopyLink guide={g} />}
          </li>
        ))}
      </ul>
    </>
  )
}

/** #/orientacoes/:slug — página pública de um guia. */
export function GuidePage() {
  const { slug } = useParams()
  const guide = guideBySlug(slug)
  const canShare = useCanShare()
  const { session } = useAuth()
  if (!guide || !GUIDE_CONTENT[guide.slug]) return <Navigate to="/orientacoes" replace />
  return (
    <>
      <p className="small">
        <Link to="/orientacoes">← Todas as orientações</Link>
      </p>
      <h1>{guide.title}</h1>
      {canShare && <CopyLink guide={guide} />}
      {GUIDE_CONTENT[guide.slug]}
      {!session && (
        <p className="muted small">
          Para acompanhar o seu processo e baixar os documentos, <Link to="/login">entre no sistema</Link>.
        </p>
      )}
    </>
  )
}

const useCanShare = () => useAuth().profile?.role === 'internship_coordinator'

function ShareHint() {
  return (
    <p className="notice small">
      Ao responder uma dúvida, use “Copiar link” e cole na mensagem (WhatsApp, e-mail…). Quem receber abre a página sem
      precisar de login.
    </p>
  )
}

function CopyLink({ guide }: { guide: Guide }) {
  const url = guideUrl(guide.slug)
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
    setTimeout(() => setCopied(null), 4000)
  }
  return (
    <div className="copy-link">
      <div className="actions">
        <button type="button" onClick={copy}>
          Copiar link
        </button>
        {copied === 'ok' && (
          <span className="success small" role="status">
            Link copiado. É só colar na mensagem.
          </span>
        )}
        {copied === 'fail' && (
          <span className="error small" role="status">
            Não foi possível copiar: selecione o link abaixo e copie.
          </span>
        )}
      </div>
      <input readOnly value={url} aria-label={`Link de “${guide.title}”`} onFocus={(e) => e.currentTarget.select()} />
      {isLocalUrl(url) && (
        <p className="error small">
          Você está usando o sistema neste computador (localhost): esse link só abre aqui. Ele passa a funcionar para os
          alunos quando o sistema estiver publicado (ou com a variável VITE_PUBLIC_URL configurada).
        </p>
      )}
    </div>
  )
}
