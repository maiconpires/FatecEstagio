import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { useCase } from '../cases/casesData.ts'
import { fmtDate, useTce } from '../tce/tceData.ts'
import { TERMINATION_REASONS, type TerminationFields } from './changesDocument.ts'
import {
  CHANGE_STATUS_LABEL,
  buildTerminationBlob,
  discardTermination,
  downloadTermination,
  fetchTerminationData,
  isEditableChange,
  saveTermination,
  submitTermination,
  terminationFormSchema,
  terminationMissing,
  toTerminationForm,
  useTermination,
  type TerminationContext,
  type TerminationForm,
} from './changesData.ts'

/** T043: Rescisão do TCE pelo aluno — encerramento antes do término (RN-RTCE-01). */
export function TerminationPage() {
  const { id: caseId } = useParams()
  const kase = useCase(caseId)
  const tce = useTce(caseId)
  const termination = useTermination(caseId)

  if (kase.isPending || tce.isPending || termination.isPending) return <p>Carregando…</p>
  if (kase.error || tce.error || termination.error) return <p role="alert" className="error">Não foi possível carregar a rescisão.</p>
  if (!kase.data || !tce.data) return <p>Processo não encontrado.</p>
  if (tce.data.status !== 'signed' || !tce.data.start_date || !tce.data.end_date) {
    return (
      <>
        <h1>Rescisão do TCE</h1>
        <p className="notice">A rescisão fica disponível depois que o TCE assinado é registrado pela coordenação.</p>
        <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
      </>
    )
  }
  const ctx: TerminationContext = { tceStart: tce.data.start_date, effectiveEnd: kase.data.current_end_date ?? tce.data.end_date }
  return <TerminationFormView key={termination.data?.id ?? 'novo'} caseId={caseId!} record={termination.data ?? null} ctx={ctx} />
}

function TerminationFormView({ caseId, record, ctx }: { caseId: string; record: TerminationFields | null; ctx: TerminationContext }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const schema = useMemo(() => terminationFormSchema(ctx), [ctx])
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<TerminationForm>({ resolver: zodResolver(schema), defaultValues: toTerminationForm(record), mode: 'onTouched' })
  const values = useWatch({ control }) as TerminationForm

  useEffect(() => {
    if (record) reset(toTerminationForm(record))
  }, [record, reset])
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tce-termination', caseId] })
  const save = useMutation({ mutationFn: (f: TerminationForm) => saveTermination(caseId, record, f), onSuccess: refresh })
  const submit = useMutation({ mutationFn: () => submitTermination(caseId), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadTermination(caseId), onSettled: refresh })
  const discard = useMutation({
    mutationFn: () => discardTermination(record!.id),
    onSuccess: () => {
      refresh()
      navigate(`/aluno/processos/${caseId}`)
    },
  })

  const status = record?.status
  const editable = isEditableChange(status)
  const missing = terminationMissing(values)
  const ready = !!record && missing.length === 0
  const err = (msg?: string) => msg && <span className="error">{msg}</span>

  return (
    <div className="tce-layout">
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Rescisão do Termo de Compromisso de Estágio</h1>
        <p className="muted">
          Para encerrar o estágio antes de {fmtDate(ctx.effectiveEnd)}. Com a rescisão assinada, o processo é encerrado sem
          relatório final, e nenhum documento dele pode mais ser alterado.
        </p>
        {status === 'changes_requested' && record?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{record.review_note}</p>
          </div>
        )}
        {status === 'submitted' && <p className="notice">Enviada para análise em {fmtDate(record!.submitted_at!)}.</p>}
        {status === 'approved' && <p className="success">Rescisão aprovada pelo coordenador de estágio: já pode imprimir.</p>}
        {status === 'signed' && <p className="success">Rescisão assinada em {fmtDate(record!.signed_on!)}: estágio encerrado.</p>}

        <fieldset disabled={!editable}>
          <legend>Rescisão</legend>
          <label>
            Rescindido a partir de
            <input type="date" min={ctx.tceStart} {...register('termination_date')} />
            {err(errors.termination_date?.message)}
          </label>
          <div role="radiogroup" aria-label="Motivo da rescisão" className="form">
            <span>Motivo</span>
            {TERMINATION_REASONS.map((r) => (
              <label key={r.value} className="choice">
                <input type="radio" value={r.value} {...register('reason')} />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>

        {save.error && <p role="alert" className="error">Não foi possível salvar: {save.error.message}</p>}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!record)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          {record && status === 'draft' && !record.submitted_at && (
            <button type="button" className="secondary" onClick={() => discard.mutate()} disabled={discard.isPending}>
              Desistir da rescisão
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
        {discard.error && <p role="alert" className="error">{discard.error.message}</p>}
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação da rescisão</h2>
        <p className="small">
          <strong>{CHANGE_STATUS_LABEL[status ?? 'draft']}</strong>
        </p>
        {editable && missing.length > 0 && (
          <>
            <p className="muted small">Falta preencher:</p>
            <ul>
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </>
        )}
        {editable && !record && <p className="muted small">Salve o rascunho para começar.</p>}
        {editable && ready && (
          <>
            {isDirty ? (
              <p className="notice small">Salve o rascunho antes de enviar.</p>
            ) : (
              <p className="success small">Tudo preenchido. Confira o espelho e envie para análise.</p>
            )}
            <button type="button" className="primary" onClick={() => submit.mutate()} disabled={isDirty || submit.isPending}>
              {submit.isPending ? 'Enviando…' : 'Enviar para análise'}
            </button>
            {submit.error && <p role="alert" className="error">Não foi possível enviar: {submit.error.message}</p>}
          </>
        )}
        {(status === 'approved' || status === 'signed') && (
          <>
            <button type="button" className="primary" onClick={() => download.mutate()} disabled={download.isPending}>
              {download.isPending ? 'Gerando…' : 'Baixar a rescisão para imprimir (.docx)'}
            </button>
            {download.error && <p role="alert" className="error">Não foi possível gerar: {download.error.message}</p>}
            {status === 'approved' && (
              <p className="muted small">
                Imprima em 3 vias, colha as assinaturas da Fatec, da concedente e a sua e entregue à coordenação de
                estágio.
              </p>
            )}
          </>
        )}
        {record && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho da rescisão'}
          </button>
        )}
      </aside>

      {showMirror && record && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho da rescisão</h2>
          <DocxMirror
            queryKey={['termination-mirror', record.id, record.updated_at]}
            fetchData={() => fetchTerminationData(caseId)}
            buildBlob={buildTerminationBlob}
            label="Espelho da rescisão"
          />
        </section>
      )}
    </div>
  )
}
