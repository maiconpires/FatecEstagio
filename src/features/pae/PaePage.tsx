import { useEffect, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { useOwnRoster } from '../student/studentData.ts'
import { fmtDate, useTce } from '../tce/tceData.ts'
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
 * T017: Plano de Atividades de Estágio. Só com o TCE aprovado; concedente, horário,
 * bolsa e vigência vêm do TCE. Mesmo fluxo do TCE: rascunho → análise → aprovado.
 */
export function PaePage() {
  const { id: caseId } = useParams()
  const { profile } = useAuth()
  const tce = useTce(caseId)
  const pae = usePae(caseId)
  const roster = useOwnRoster(profile?.ra)
  const queryClient = useQueryClient()
  const [showMirror, setShowMirror] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<PaeForm>({ resolver: zodResolver(paeFormSchema), defaultValues: emptyPaeForm })
  const items = useFieldArray({ control, name: 'schedule_items' })

  useEffect(() => {
    // Sem cadastro (erro), o semestre só não vem pré-preenchido.
    if (pae.isSuccess && !roster.isPending) reset(toPaeForm(pae.data, roster.data?.semester))
  }, [pae.isSuccess, pae.data, roster.isPending, roster.data, reset])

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

  const tceOk = tce.data?.status === 'approved' || tce.data?.status === 'signed'
  if (!tceOk && !pae.data) {
    return (
      <>
        <h1>Plano de Atividades de Estágio</h1>
        <p className="notice">O PAE fica disponível depois que o coordenador de estágio aprovar o seu TCE.</p>
        <p>
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </p>
      </>
    )
  }

  const status = pae.data?.status
  const editable = isEditablePae(status)
  const vigencia = tce.data?.start_date && tce.data.end_date ? { start: tce.data.start_date, end: tce.data.end_date } : null
  const missing = paeMissing(values, vigencia)
  const ready = !!pae.data && tceOk && missing.length === 0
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
        {!tceOk && (
          <p className="notice">
            O TCE foi reaberto para correção. O PAE pode ser editado, mas só pode ser enviado quando o TCE for aprovado de
            novo.
          </p>
        )}
        {status === 'changes_requested' && pae.data?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{pae.data.review_note}</p>
          </div>
        )}
        {status === 'submitted' && (
          <p className="notice">Enviado para análise em {fmtDate(pae.data!.submitted_at!)}. Aguarde o coordenador.</p>
        )}
        {status === 'approved' && <p className="success">PAE aprovado pelo coordenador de estágio: já pode imprimir.</p>}

        <fieldset disabled={!editable}>
          <legend>Estágio</legend>
          <div className="row">
            <label>
              Semestre que você está cursando
              <input {...register('student_semester')} placeholder="Ex.: 4º" />
            </label>
            <label className="grow">
              Divisão ou departamento do estágio
              <input {...register('department')} />
            </label>
          </div>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Supervisor na concedente</legend>
          <div className="row">
            <label className="grow">
              Nome
              <input {...register('supervisor_name')} />
            </label>
            <label className="grow">
              Cargo
              <input {...register('supervisor_role')} />
            </label>
          </div>
          <div className="row">
            <label className="grow">
              Telefone
              <input {...register('supervisor_phone')} type="tel" />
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
            <input type="date" {...register('plan_defined_on')} />
          </label>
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

        {status === 'approved' && (
          <>
            <button type="button" className="primary" onClick={() => download.mutate()} disabled={download.isPending}>
              {download.isPending ? 'Gerando…' : 'Baixar o PAE para imprimir (.docx)'}
            </button>
            {download.error && (
              <p role="alert" className="error">
                Não foi possível gerar: {download.error.message}
              </p>
            )}
            <p className="muted small">
              Imprima em papel timbrado da concedente, colha os carimbos e as assinaturas e protocole junto com o TCE. O
              período real de execução sai em branco, para preencher à mão.
            </p>
          </>
        )}

        {pae.data && tceOk && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do PAE'}
          </button>
        )}
      </aside>

      {showMirror && pae.data && (
        <section className="mirror-section">
          <h2>Espelho do PAE</h2>
          <PaeMirror caseId={caseId!} version={pae.data.updated_at} />
        </section>
      )}
    </div>
  )
}
