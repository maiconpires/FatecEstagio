import { useEffect, useRef, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { useOwnRoster } from '../student/studentData.ts'
import { maskPhone, withMask, withUpper } from '../../lib/masks.ts'
import { periodLabel, useCase, useCourseRule } from '../cases/casesData.ts'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import { PaeMirror } from './PaeMirror.tsx'
import {
  PAE_STATUS_LABEL,
  downloadPae,
  emptyScheduleItem,
  emptyPaeForm,
  isEditablePae,
  paeFormSchema,
  paeMissing,
  savePae,
  submitPae,
  toPaeForm,
  usePae,
  type PaeForm,
} from './paeData.ts'

/**
 * T017: Plano de Atividades de Estágio. Pode ser preenchido desde que o TCE esteja
 * salvo; concedente, horário, bolsa e vigência vêm sempre do TCE (os atuais, enquanto o
 * TCE é editável). Envio exige o TCE enviado; aprovação, o TCE aprovado.
 */
export function PaePage() {
  const { id: caseId } = useParams()
  const { profile } = useAuth()
  const tce = useTce(caseId)
  const pae = usePae(caseId)
  const roster = useOwnRoster(profile?.ra)
  const kase = useCase(caseId)
  const rule = useCourseRule(roster.isPending ? undefined : (roster.data?.course ?? null))
  const mirrorRef = useRef<HTMLElement>(null)
  const queryClient = useQueryClient()
  const [showMirror, setShowMirror] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<PaeForm>({ resolver: zodResolver(paeFormSchema), defaultValues: emptyPaeForm, mode: 'onTouched' })
  const items = useFieldArray({ control, name: 'schedule_items' })

  useEffect(() => {
    if (pae.isSuccess) reset(toPaeForm(pae.data))
  }, [pae.isSuccess, pae.data, reset])

  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['pae', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['my-cases'] })
  }
  const save = useMutation({ mutationFn: (f: PaeForm) => savePae(caseId!, pae.data ?? null, f), onSuccess: refresh })
  const submit = useMutation({ mutationFn: () => submitPae(caseId!), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadPae(caseId!), onSettled: refresh })

  const values = useWatch({ control }) as PaeForm

  if (tce.isPending || pae.isPending) return <p>Carregando…</p>
  if (tce.error || pae.error) return <p role="alert" className="error">Não foi possível carregar o PAE.</p>

  // O coordenador recebe TCE e PAE juntos: o PAE só é enviado com o TCE já enviado.
  const tceSent = ['submitted', 'approved', 'signed'].includes(tce.data?.status ?? '')
  if (!tce.data) {
    return (
      <>
        <h1>Plano de Atividades de Estágio</h1>
        <p className="notice">
          Salve o TCE antes de começar o PAE: o PAE usa a concedente, o horário e a vigência informados no TCE.
        </p>
        <p>
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </p>
      </>
    )
  }

  const status = pae.data?.status
  const editable = isEditablePae(status)
  const vigencia = tce.data?.start_date && tce.data.end_date ? { start: tce.data.start_date, end: tce.data.end_date } : null
  // Data (São Paulo) do envio do TCE: o plano não pode ser definido antes (spec §8, 2026-11-28).
  const tceSubmittedOn = tce.data.submitted_at ? todayIso(new Date(tce.data.submitted_at)) : null
  const missing = paeMissing(values, vigencia, tceSubmittedOn)
  const ready = !!pae.data && tceSent && missing.length === 0
  const period = kase.data?.student_period
  const periodText = period && rule.data ? periodLabel(period, rule.data.period_kind) : null
  const err = (msg?: string) => msg && <span className="error">{msg}</span>
  const monthMin = vigencia?.start.slice(0, 7)
  const monthMax = vigencia?.end.slice(0, 7)

  return (
    <div className="tce-layout">
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Plano de Atividades de Estágio (PAE)</h1>
        {vigencia && (
          <p className="muted">
            Período previsto (vigência do TCE): {fmtDate(vigencia.start)} a {fmtDate(vigencia.end)}. Concedente, horário e
            bolsa vêm do TCE aprovado.
          </p>
        )}
        {!tceSent && editable && (
          <p className="notice">
            Você pode preencher o PAE agora; ele é enviado para análise depois do TCE (o coordenador analisa os dois
            juntos). Mudanças no TCE aparecem no PAE automaticamente.
          </p>
        )}
        {status === 'changes_requested' && pae.data?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{pae.data.review_note}</p>
            <p className="small">
              Se ele pediu algum documento, <Link to={`/aluno/processos/${caseId}`}>anexe na página do processo</Link>.
            </p>
          </div>
        )}
        {status === 'submitted' && (
          <p className="notice">Enviado para análise em {fmtDate(pae.data!.submitted_at!)}. Aguarde o coordenador.</p>
        )}
        {status === 'approved' && <p className="success">PAE aprovado pelo coordenador de estágio: já pode imprimir.</p>}
        {status === 'signed' && (
          <p className="success">PAE assinado entregue{pae.data?.signed_on ? ` em ${fmtDate(pae.data.signed_on)}` : ''}.</p>
        )}

        <fieldset disabled={!editable}>
          <legend>Estágio</legend>
          <p className="small">
            Semestre/ano: <strong>{periodText ?? '—'}</strong>{' '}
            <span className="muted">(informado na abertura do processo)</span>
          </p>
          <label>
            Divisão ou departamento do estágio
            <input {...withUpper(register('department'))} />
          </label>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Supervisor na concedente</legend>
          <div className="row">
            <label className="grow">
              Nome
              <input {...withUpper(register('supervisor_name'))} />
            </label>
            <label className="grow">
              Cargo
              <input {...withUpper(register('supervisor_role'))} />
            </label>
          </div>
          <div className="row">
            <label className="grow">
              Telefone
              <input {...withMask(register('supervisor_phone'), maskPhone)} type="tel" placeholder="(19) 3656-0000" />
            </label>
            <label className="grow">
              E-mail
              <input {...register('supervisor_email')} type="email" />
              {err(errors.supervisor_email?.message)}
            </label>
          </div>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Cronograma de atividades</legend>
          {items.fields.map((field, idx) => (
            <div key={field.id} className="card">
              <div className="row">
                <label className="grow">
                  Atividade {idx + 1}
                  <input {...register(`schedule_items.${idx}.activity`)} />
                </label>
                <label>
                  De (mês)
                  <input type="month" min={monthMin} max={monthMax} {...register(`schedule_items.${idx}.period_start`)} />
                </label>
                <label>
                  Até (mês)
                  <input type="month" min={monthMin} max={monthMax} {...register(`schedule_items.${idx}.period_end`)} />
                  {err(errors.schedule_items?.[idx]?.period_end?.message)}
                </label>
              </div>
              <label>
                Descrição da atividade
                <textarea rows={2} {...register(`schedule_items.${idx}.description`)} />
              </label>
              <label>
                Objetivo ou resultado esperado
                <textarea rows={2} {...register(`schedule_items.${idx}.expected_result`)} />
              </label>
              {items.fields.length > 1 && (
                <button type="button" className="secondary" onClick={() => items.remove(idx)}>
                  Remover atividade {idx + 1}
                </button>
              )}
            </div>
          ))}
          {items.fields.length < 20 && (
            <button type="button" className="secondary" onClick={() => items.append({ ...emptyScheduleItem })}>
              Adicionar atividade
            </button>
          )}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Declaração da empresa</legend>
          <label>
            Plano definido em
            <input type="date" min={tceSubmittedOn ?? undefined} {...register('plan_defined_on')} />
          </label>
          {tceSubmittedOn && (
            <p className="muted small">Não pode ser anterior ao envio do TCE para análise ({fmtDate(tceSubmittedOn)}).</p>
          )}
        </fieldset>

        {save.error && (
          <p role="alert" className="error">
            Não foi possível salvar: {save.error.message}
          </p>
        )}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!pae.data)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do PAE</h2>
        <p className="small">
          <strong>{PAE_STATUS_LABEL[status ?? 'draft']}</strong>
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
        {editable && !pae.data && <p className="muted small">Salve o rascunho para começar.</p>}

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
            {submit.error && (
              <p role="alert" className="error">
                Não foi possível enviar: {submit.error.message}
              </p>
            )}
          </>
        )}

        {(status === 'approved' || status === 'signed') && (
          <>
            <button type="button" className="primary" onClick={() => download.mutate()} disabled={download.isPending}>
              {download.isPending ? 'Gerando…' : 'Baixar o PAE para imprimir (.docx)'}
            </button>
            {download.error && (
              <p role="alert" className="error">
                Não foi possível gerar: {download.error.message}
              </p>
            )}
            {status === 'approved' && (
              <p className="muted small">
                Imprima 3 vias no papel timbrado da empresa, assine e rubrique as páginas (menos a das assinaturas),
                colha a assinatura, a rubrica e os carimbos do supervisor e entregue na Secretaria Acadêmica junto com o TCE. O período real de execução sai em branco, para
                preencher à mão. <Link to={`/aluno/processos/${caseId}`}>Veja o passo a passo na página do processo</Link>.
              </p>
            )}
          </>
        )}

        {pae.data && (!editable || (missing.length === 0 && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do PAE'}
          </button>
        )}
      </aside>

      {showMirror && pae.data && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho do PAE</h2>
          <PaeMirror caseId={caseId!} version={`${pae.data.updated_at}|${tce.data.updated_at}`} />
        </section>
      )}
    </div>
  )
}
