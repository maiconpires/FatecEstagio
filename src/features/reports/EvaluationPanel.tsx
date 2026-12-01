import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CaseSummary } from '../cases/casesData.ts'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import {
  COMPANY_RESULT_LABEL,
  closeInternship,
  downloadEvaluation,
  registerCompanyEvaluation,
  useCompanyEvaluation,
  type CompanyResult,
} from './evaluationData.ts'
import { useFinalReport } from './finalReportsData.ts'

/** Âncora do formulário "Registrar a avaliação recebida" (atalho na tela de análise do relatório final). */
export const EVALUATION_FORM_ID = 'registrar-avaliacao'

/**
 * T035: avaliação de desempenho (documento para o supervisor, resultado da empresa) e
 * encerramento do estágio com o parecer final do coordenador (RN-AVAL-01).
 */
export function EvaluationPanel({ kase, role }: { kase: CaseSummary; role: 'student' | 'coordinator' }) {
  const finalReport = useFinalReport(kase.id).data ?? null
  const evaluation = useCompanyEvaluation(kase.id)
  const queryClient = useQueryClient()
  const [result, setResult] = useState<CompanyResult>('approved')
  const [evaluatedOn, setEvaluatedOn] = useState(todayIso())
  const [note, setNote] = useState('')
  const [decision, setDecision] = useState<CompanyResult>('approved')
  const [reason, setReason] = useState('')

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['company-evaluation', kase.id] })
    queryClient.invalidateQueries({ queryKey: ['case', kase.id] })
    queryClient.invalidateQueries({ queryKey: ['my-cases'] })
  }
  const download = useMutation({ mutationFn: () => downloadEvaluation(finalReport!.id) })
  const register = useMutation({ mutationFn: () => registerCompanyEvaluation(kase.id, result, evaluatedOn, note), onSuccess: refresh })
  const close = useMutation({ mutationFn: () => closeInternship(kase.id, decision, reason), onSuccess: refresh })

  // Avaliação: com o relatório final aprovado (ou já assinado). Encerrar exige o final ASSINADO (spec §8, 2026-12-02).
  const finalApproved = finalReport?.status === 'approved' || finalReport?.status === 'signed'
  const finalSigned = finalReport?.status === 'signed'
  const closed = kase.status === 'completed'
  const ongoing = kase.status === 'active' || kase.status === 'extended'
  const ev = evaluation.data

  return (
    <section className="card">
      <h2>Avaliação de desempenho e encerramento</h2>

      {closed && kase.final_result && kase.final_result !== 'cancelled' && (
        <p className={kase.final_result === 'approved' ? 'success' : 'error'}>
          Estágio encerrado — parecer final do coordenador: <strong>{COMPANY_RESULT_LABEL[kase.final_result]}</strong>
          {kase.final_reason && <> · {kase.final_reason}</>}
        </p>
      )}

      {!finalApproved && !closed && (
        <p className="muted small">
          A avaliação de desempenho é gerada depois do relatório final aprovado. O supervisor preenche à mão, em papel
          timbrado da empresa, e ela acompanha o relatório final.
        </p>
      )}

      {finalApproved && (
        <>
          <p className="small">
            {role === 'student'
              ? 'Baixe a avaliação e entregue ao seu supervisor: ele marca os critérios, as expectativas e o resultado à mão. Ela acompanha o relatório final na entrega.'
              : 'Documento para o supervisor preencher à mão (identificação e termo de encerramento já preenchidos).'}
          </p>
          <button type="button" className="secondary" onClick={() => download.mutate()} disabled={download.isPending}>
            {download.isPending ? 'Gerando…' : 'Baixar a avaliação de desempenho (.docx)'}
          </button>
          {download.error && <p role="alert" className="error">{download.error.message}</p>}
        </>
      )}

      {ev ? (
        <p className="small">
          Resultado da empresa (informativo): <strong>{COMPANY_RESULT_LABEL[ev.company_result]}</strong>, avaliação de{' '}
          {fmtDate(ev.evaluated_on)}
          {ev.note && <> · {ev.note}</>}
        </p>
      ) : (
        finalApproved && <p className="muted small">Avaliação da empresa ainda não registrada.</p>
      )}

      {role === 'coordinator' && ongoing && finalApproved && (
        <>
          <form
            id={EVALUATION_FORM_ID}
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              register.mutate()
            }}
          >
            <h3>{ev ? 'Corrigir o resultado da avaliação' : 'Registrar a avaliação recebida'}</h3>
            <div className="row">
              <label>
                Resultado da empresa
                <select value={result} onChange={(e) => setResult(e.target.value as CompanyResult)}>
                  <option value="approved">Aprovado</option>
                  <option value="rejected">Reprovado</option>
                </select>
              </label>
              <label>
                Data da avaliação
                <input type="date" value={evaluatedOn} max={todayIso()} onChange={(e) => setEvaluatedOn(e.target.value)} />
              </label>
            </div>
            <label>
              Observação (opcional)
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button type="submit" className="secondary" disabled={register.isPending || !evaluatedOn}>
              {register.isPending ? 'Registrando…' : 'Registrar'}
            </button>
            {register.error && <p role="alert" className="error">{register.error.message}</p>}
          </form>

          {ev && !finalSigned && (
            <p className="notice small">
              Para encerrar o estágio, registre antes o relatório final assinado entregue (na tela do relatório final).
            </p>
          )}
          {ev && finalSigned && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                close.mutate()
              }}
            >
              <h3>Encerrar o estágio</h3>
              <p className="muted small">
                O parecer final é seu (RN-AVAL-01); o resultado da empresa é só informativo. Depois de encerrado, o processo
                não muda mais.
              </p>
              <label>
                Parecer final
                <select value={decision} onChange={(e) => setDecision(e.target.value as CompanyResult)}>
                  <option value="approved">Aprovado</option>
                  <option value="rejected">Reprovado</option>
                </select>
              </label>
              <label>
                Motivo {decision === 'rejected' ? '(obrigatório)' : '(opcional)'}
                <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={close.isPending || (decision === 'rejected' && reason.trim() === '')}
              >
                {close.isPending ? 'Encerrando…' : 'Encerrar o estágio'}
              </button>
              {close.error && <p role="alert" className="error">{close.error.message}</p>}
            </form>
          )}
        </>
      )}
    </section>
  )
}
