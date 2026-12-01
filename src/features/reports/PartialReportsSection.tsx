import { Link } from 'react-router'
import type { CaseSummary } from '../cases/casesData.ts'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import { REPORT_STATUS_LABEL, nextReportSuggestion, usePartialReports } from './reportsData.ts'
import { useFinalReport } from './finalReportsData.ts'

/** Relatórios parciais do processo + sugestão de novo relatório (RN-RP-01, T032). */
export function PartialReportsSection({ kase }: { kase: CaseSummary }) {
  const reports = usePartialReports(kase.id)
  const final = useFinalReport(kase.id)
  const tce = useTce(kase.id)
  const ongoing = kase.status === 'active' || kase.status === 'extended'
  const canCreate = ongoing && !!kase.valid_start_date
  const suggestion =
    canCreate && reports.data ? nextReportSuggestion(kase.valid_start_date, reports.data, todayIso(), kase.current_end_date ?? tce.data?.end_date ?? null) : null

  return (
    <section className="card">
      <h2>Relatórios de atividades parciais</h2>
      {!canCreate && (
        <p className="muted small">
          Ficam disponíveis com o estágio em andamento (TCE e PAE assinados). Cada relatório cobre até 6 meses.
        </p>
      )}
      {suggestion && (
        <p className={suggestion.overdue ? 'error' : 'notice'} role="status">
          {suggestion.overdue
            ? `Já se passaram 6 meses desde ${fmtDate(suggestion.from)} sem relatório parcial: faça o próximo relatório.`
            : `Até ${fmtDate(suggestion.due)} completam-se 6 meses desde ${fmtDate(suggestion.from)}: prepare o próximo relatório parcial.`}
        </p>
      )}
      {reports.error && <p role="alert" className="error">Não foi possível carregar os relatórios.</p>}
      {reports.data && reports.data.length > 0 && (
        <ul>
          {reports.data.map((r, i) => (
            <li key={r.id}>
              <Link to={`/aluno/processos/${kase.id}/relatorios/${r.id}`}>
                Relatório parcial nº {i + 1}
                {r.period_start && r.period_end && ` — ${fmtDate(r.period_start)} a ${fmtDate(r.period_end)}`}
              </Link>{' '}
              · <strong>{REPORT_STATUS_LABEL[r.status]}</strong>
              {r.status === 'approved' && <span className="small"> — abra para ver como imprimir, assinar e entregar</span>}
            </li>
          ))}
        </ul>
      )}
      {canCreate && (
        <p>
          <Link className="button-link" to={`/aluno/processos/${kase.id}/relatorios/novo`}>
            Novo relatório parcial
          </Link>
        </p>
      )}

      <h2>Relatório final</h2>
      {final.data && (
        <p>
          Situação: <strong>{REPORT_STATUS_LABEL[final.data.status]}</strong>
        </p>
      )}
      {canCreate || final.data ? (
        <p>
          <Link className="button-link" to={`/aluno/processos/${kase.id}/relatorio-final`}>
            {final.data ? 'Ver / editar o relatório final' : 'Preencher o relatório final'}
          </Link>
        </p>
      ) : null}
      <p className="muted small">
        Pode ser preenchido durante o estágio e é enviado depois do término. Exige o PAE aprovado e ao menos um relatório
        parcial aprovado, exceto em estágio de até 6 meses (RN-RF-01).
      </p>
    </section>
  )
}
