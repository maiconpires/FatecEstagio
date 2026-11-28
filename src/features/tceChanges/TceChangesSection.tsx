import { Link } from 'react-router'
import type { CaseSummary } from '../cases/casesData.ts'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import { CHANGE_STATUS_LABEL, amendmentAlert, isPendingChange, useAmendments, useTermination } from './changesData.ts'

/**
 * T041–T043 na página do processo do aluno: termos aditivos (prorrogação), rescisão e o
 * aviso de 20 dias antes do término sem aditivo (RN-TATCE-01, RF-09).
 */
export function TceChangesSection({ kase }: { kase: CaseSummary }) {
  const tce = useTce(kase.id)
  const amendments = useAmendments(kase.id)
  const termination = useTermination(kase.id)

  if (tce.data?.status !== 'signed') return null
  const list = amendments.data ?? []
  const t = termination.data ?? null
  const ongoing = kase.status === 'active' || kase.status === 'extended'
  const end = kase.current_end_date ?? tce.data.end_date
  const alert = amendments.data && termination.isSuccess ? amendmentAlert(ongoing, end, todayIso(), list, t) : null
  const openAmendment = list.find((a) => a.status !== 'signed')
  const canAmend = ongoing && !openAmendment && !isPendingChange(t?.status)
  const canTerminate = ongoing && !t && !list.some((a) => isPendingChange(a.status))
  if (!ongoing && list.length === 0 && !t) return null

  return (
    <section className="card">
      <h2>Prorrogação e rescisão</h2>
      {end && (
        <p className="small">
          Vigência em vigor até <strong>{fmtDate(end)}</strong>
          {kase.current_end_date && ' (prorrogada por termo aditivo)'}.
        </p>
      )}
      {alert && (
        <p className="error" role="status">
          {alert.daysLeft === 0 ? 'A vigência termina hoje' : `Faltam ${alert.daysLeft} dia(s) para o fim da vigência`}. Se o
          estágio vai continuar, faça o termo aditivo agora: ele precisa estar assinado antes de {fmtDate(alert.end)}.
        </p>
      )}
      {(amendments.error || termination.error) && <p role="alert" className="error">Não foi possível carregar aditivos e rescisão.</p>}

      {list.length > 0 && (
        <ul>
          {list.map((a) => (
            <li key={a.id}>
              <Link to={`/aluno/processos/${kase.id}/aditivos/${a.id}`}>
                Termo aditivo nº {a.sequence}
                {a.new_end_date && ` — até ${fmtDate(a.new_end_date)}`}
              </Link>{' '}
              <span className="muted small">({CHANGE_STATUS_LABEL[a.status]})</span>
            </li>
          ))}
        </ul>
      )}
      {t && (
        <p>
          <Link to={`/aluno/processos/${kase.id}/rescisao`}>
            Rescisão{t.termination_date && ` a partir de ${fmtDate(t.termination_date)}`}
          </Link>{' '}
          <span className="muted small">({CHANGE_STATUS_LABEL[t.status]})</span>
        </p>
      )}

      {ongoing && (
        <div className="actions">
          {canAmend && (
            <Link className="button-link" to={`/aluno/processos/${kase.id}/aditivos/novo`}>
              Prorrogar o estágio (termo aditivo)
            </Link>
          )}
          {canTerminate && (
            <Link className="button-link secondary" to={`/aluno/processos/${kase.id}/rescisao`}>
              Encerrar antes do prazo (rescisão)
            </Link>
          )}
        </div>
      )}
      <p className="muted small">
        O termo aditivo renova a vigência (e, se preciso, a apólice ou a correção da bolsa). A rescisão encerra o estágio
        antes do término, sem relatório final.
      </p>
    </section>
  )
}
