import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { maskMoney, withMask, withUpper } from '../../lib/masks.ts'
import type { TaxIdType } from '../cases/annex.ts'
import { useCase } from '../cases/casesData.ts'
import { AmendmentGuide } from '../guides/AmendmentGuide.tsx'
import { fmtDate, useTce } from '../tce/tceData.ts'
import type { AmendmentFields } from './changesDocument.ts'
import {
  CHANGE_STATUS_LABEL,
  amendmentContext,
  amendmentFormSchema,
  amendmentMissing,
  buildAmendmentBlob,
  discardAmendment,
  downloadAmendment,
  fetchAmendmentData,
  isEditableChange,
  saveAmendment,
  submitAmendment,
  toAmendmentForm,
  useAmendment,
  type AmendmentContext,
  type AmendmentForm,
} from './changesData.ts'

/** T041: Termo Aditivo do aluno — prorrogação da vigência (`aditivos/novo` cria o rascunho). */
export function AmendmentPage() {
  const { id: caseId, amendmentId } = useParams()
  const isNew = amendmentId === 'novo'
  const kase = useCase(caseId)
  const tce = useTce(caseId)
  const amendment = useAmendment(isNew ? undefined : amendmentId)

  if (kase.isPending || tce.isPending || (!isNew && amendment.isPending)) return <p>Carregando…</p>
  if (kase.error || tce.error || amendment.error) return <p role="alert" className="error">Não foi possível carregar o termo aditivo.</p>
  if (!kase.data || !tce.data || (!isNew && !amendment.data)) return <p>Termo aditivo não encontrado.</p>
  if (tce.data.status !== 'signed' || !tce.data.start_date || !tce.data.end_date) {
    return (
      <>
        <h1>Termo Aditivo</h1>
        <p className="notice">O termo aditivo fica disponível depois que o TCE assinado é registrado pela coordenação.</p>
        <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
      </>
    )
  }

  // Assinado, o aditivo já mudou a vigência em vigor: o contexto não vale mais para ele.
  const effectiveEnd = kase.data.current_end_date ?? tce.data.end_date
  const ctx = amendmentContext(tce.data.start_date, effectiveEnd, kase.data.is_pcd_exception, tce.data.annex_type !== 'C')
  return (
    <AmendmentFormView
      key={amendment.data?.id ?? 'novo'}
      caseId={caseId!}
      record={amendment.data ?? null}
      ctx={ctx}
      currentEnd={effectiveEnd}
      taxIdType={tce.data.company_tax_id_type}
    />
  )
}

type ViewProps = {
  caseId: string
  record: AmendmentFields | null
  ctx: AmendmentContext
  /** Término em vigor: enquanto o aditivo não é assinado, é o prazo dele. */
  currentEnd: string
  taxIdType: TaxIdType
}

function AmendmentFormView({ caseId, record, ctx, currentEnd, taxIdType }: ViewProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const schema = useMemo(() => amendmentFormSchema(ctx), [ctx])
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<AmendmentForm>({ resolver: zodResolver(schema), defaultValues: toAmendmentForm(record), mode: 'onTouched' })
  const values = useWatch({ control }) as AmendmentForm

  useEffect(() => {
    if (record) reset(toAmendmentForm(record))
  }, [record, reset])
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tce-amendments', caseId] })
    queryClient.invalidateQueries({ queryKey: ['tce-amendment', record?.id] })
  }
  const save = useMutation({
    mutationFn: (f: AmendmentForm) => saveAmendment(caseId, record, f),
    onSuccess: (id) => {
      refresh()
      if (!record) navigate(`/aluno/processos/${caseId}/aditivos/${id}`, { replace: true })
    },
  })
  const submit = useMutation({ mutationFn: () => submitAmendment(record!.id), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadAmendment(record!.id), onSettled: refresh })
  const discard = useMutation({
    mutationFn: () => discardAmendment(record!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tce-amendments', caseId] })
      navigate(`/aluno/processos/${caseId}`)
    },
  })

  const status = record?.status
  const editable = isEditableChange(status)
  const missing = amendmentMissing(values)
  const ready = !!record && missing.length === 0
  const start = record && !editable ? (record.new_start_date ?? ctx.newStart) : ctx.newStart
  const err = (msg?: string) => msg && <span className="error">{msg}</span>

  return (
    <div className="tce-layout">
      {status === 'approved' && record && (
        <AmendmentGuide
          caseId={caseId}
          deadline={currentEnd}
          newPolicy={!!record.insurance_policy_number}
          taxIdType={taxIdType}
        />
      )}
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Termo Aditivo{record ? ` nº ${record.sequence}` : ''}</h1>
        <p className="muted">
          Prorroga o estágio além do término do TCE. A nova vigência começa em {fmtDate(start)} e o aditivo precisa ser
          assinado antes do término atual.
        </p>
        {status === 'changes_requested' && record?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{record.review_note}</p>
          </div>
        )}
        {status === 'submitted' && <p className="notice">Enviado para análise em {fmtDate(record!.submitted_at!)}.</p>}
        {status === 'approved' && <p className="success">Termo aditivo aprovado pelo coordenador de estágio: já pode imprimir. Siga o passo a passo acima.</p>}
        {status === 'signed' && (
          <p className="success">
            Termo aditivo assinado em {fmtDate(record!.signed_on!)}: o estágio vai até {fmtDate(record!.new_end_date!)}.
          </p>
        )}

        <fieldset disabled={!editable}>
          <legend>Nova vigência</legend>
          <div className="row">
            <label>
              Início
              <input type="date" value={start} readOnly disabled />
            </label>
            <label>
              Novo término
              <input type="date" min={ctx.newStart} max={ctx.maxEnd ?? undefined} {...register('new_end_date')} />
              {err(errors.new_end_date?.message)}
            </label>
          </div>
          {ctx.maxEnd && <p className="muted small">Limite de 2 anos na mesma concedente: até {fmtDate(ctx.maxEnd)}.</p>}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Nova apólice de seguro (opcional)</legend>
          <p className="muted small">Preencha só se a apólice mudou ou não cobre a nova vigência.</p>
          <div className="row">
            <label>
              Número da apólice
              <input {...withUpper(register('insurance_policy_number'))} />
              {err(errors.insurance_policy_number?.message)}
            </label>
            <label className="grow">
              Seguradora
              <input {...withUpper(register('insurance_company'))} />
              {err(errors.insurance_company?.message)}
            </label>
          </div>
        </fieldset>

        {ctx.paid && (
          <fieldset disabled={!editable}>
            <legend>Correção de valores (opcional)</legend>
            <label className="choice">
              <input type="checkbox" {...register('fix_values')} />
              O TCE saiu com o valor da bolsa (ou do auxílio-transporte) errado e precisa ser corrigido
            </label>
            {values.fix_values && (
              <>
                <p className="muted small">
                  O aditivo declara o valor correto “desde o início”, como correção de erro de digitação. Não serve para
                  reajuste.
                </p>
                <div className="row">
                  <label>
                    Bolsa-auxílio correta (R$)
                    <input {...withMask(register('corrected_stipend'), maskMoney)} inputMode="numeric" placeholder="1.200,00" />
                    {err(errors.corrected_stipend?.message)}
                  </label>
                  <label>
                    Auxílio-transporte (R$, opcional)
                    <input {...withMask(register('corrected_transport_aid'), maskMoney)} inputMode="numeric" placeholder="150,00" />
                    {err(errors.corrected_transport_aid?.message)}
                  </label>
                </div>
              </>
            )}
          </fieldset>
        )}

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
              Descartar rascunho
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
        {discard.error && <p role="alert" className="error">{discard.error.message}</p>}
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do termo aditivo</h2>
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
              {download.isPending ? 'Gerando…' : 'Baixar o termo aditivo para imprimir (.docx)'}
            </button>
            {download.error && <p role="alert" className="error">Não foi possível gerar: {download.error.message}</p>}
            {status === 'approved' && (
              <p className="muted small">
                Imprima 3 vias, assine, colha a assinatura e o carimbo da empresa e entregue na Secretaria Acadêmica antes
                do término atual da vigência (passo a passo acima).
              </p>
            )}
          </>
        )}
        {record && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do termo aditivo'}
          </button>
        )}
      </aside>

      {showMirror && record && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho do termo aditivo</h2>
          <DocxMirror
            queryKey={['amendment-mirror', record.id, record.updated_at]}
            fetchData={() => fetchAmendmentData(record.id)}
            buildBlob={buildAmendmentBlob}
            label="Espelho do termo aditivo"
          />
        </section>
      )}
    </div>
  )
}
