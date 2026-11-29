import { useEffect, useMemo, useRef, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { withUpper } from '../../lib/masks.ts'
import { periodLabel, useCase, useCourseRule, type CourseRule } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments, useCaseDocuments, type DocumentKind } from '../documents/documentsData.ts'
import { useOwnRoster } from '../student/studentData.ts'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import type { BondType, EquivalenceRequest } from './equivalenceDocument.ts'
import {
  BOND_GUIDE,
  BOND_LABEL,
  CANCEL_REASON_LABEL,
  DECISION_LABEL,
  EQUIVALENCE_STATUS_LABEL,
  EQ_KIND_LABEL,
  EQ_UPLOAD_KINDS,
  REQUIRED_KINDS,
  buildFichaBlob,
  declarationMissing,
  downloadDeclaration,
  downloadFicha,
  equivalenceFormSchema,
  equivalenceMissing,
  fetchEquivalenceData,
  isEditableEquivalence,
  saveEquivalence,
  submitEquivalence,
  toEquivalenceForm,
  useEquivalence,
  type EquivalenceForm,
} from './equivalenceData.ts'

const UPLOADS: DocumentKind[] = [...EQ_UPLOAD_KINDS, 'other']

/** T051–T052: pedido de equivalência do aluno (ficha, declaração de vínculo e anexos). */
export function EquivalencePage() {
  const { id: caseId } = useParams()
  const { profile } = useAuth()
  const kase = useCase(caseId)
  const request = useEquivalence(caseId)
  const roster = useOwnRoster(profile?.ra)
  const rule = useCourseRule(roster.isPending ? undefined : (roster.data?.course ?? null))

  if (kase.isPending || request.isPending || rule.isPending) return <p>Carregando…</p>
  if (kase.error || request.error || rule.error) return <p role="alert" className="error">Não foi possível carregar o pedido.</p>
  if (!kase.data || kase.data.modality !== 'equivalence') return <p>Processo não encontrado.</p>
  return (
    <EquivalenceFormView
      key={request.data?.id ?? 'novo'}
      caseId={caseId!}
      caseStatus={kase.data.status}
      record={request.data ?? null}
      rule={rule.data}
    />
  )
}

function EquivalenceFormView(props: { caseId: string; caseStatus: string; record: EquivalenceRequest | null; rule: CourseRule }) {
  const { caseId, record, rule } = props
  const queryClient = useQueryClient()
  const today = todayIso()
  const schema = useMemo(() => equivalenceFormSchema(today), [today])
  const docs = useCaseDocuments(caseId)
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<EquivalenceForm>({ resolver: zodResolver(schema), defaultValues: toEquivalenceForm(record), mode: 'onTouched' })
  const acts = useFieldArray({ control, name: 'activities' })
  const values = useWatch({ control }) as EquivalenceForm

  useEffect(() => {
    if (record) reset(toEquivalenceForm(record))
  }, [record, reset])
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['equivalence', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
  }
  const save = useMutation({ mutationFn: (f: EquivalenceForm) => saveEquivalence(caseId, record, f), onSuccess: refresh })
  const submit = useMutation({ mutationFn: () => submitEquivalence(caseId), onSuccess: refresh })
  const declaration = useMutation({ mutationFn: () => downloadDeclaration(caseId) })
  const ficha = useMutation({ mutationFn: () => downloadFicha(caseId), onSettled: refresh })

  const status = record?.status
  const editable = isEditableEquivalence(status)
  const attached = (docs.data ?? []).map((d) => d.kind as string)
  const missing = equivalenceMissing(values, attached)
  const declarationReady = !!record && declarationMissing(values).length === 0 && !isDirty
  const ready = !!record && missing.length === 0
  const bond = (values.bond_type || null) as BondType | null
  const err = (msg?: string) => msg && <span className="error">{msg}</span>

  return (
    <div className="tce-layout">
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Estágio por equivalência</h1>
        <p className="muted">
          Peça para a sua experiência profissional valer como o estágio obrigatório. Preencha os dados e anexe as cópias
          simples dos documentos do seu vínculo (ainda sem assinatura, carimbo ou autenticação) e envie para a
          pré-análise do coordenador de estágio. Com a prévia aprovada, você imprime, colhe as assinaturas e protocola tudo
          na Secretaria Acadêmica para a análise final.
        </p>
        {status === 'changes_requested' && record?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{record.review_note}</p>
          </div>
        )}
        {status === 'submitted' && <p className="notice">Enviado para pré-análise em {fmtDate(record!.submitted_at!)}.</p>}
        {(status === 'pre_approved' || status === 'returned') && (
          <div className={status === 'returned' ? 'notice' : 'success'} role="status">
            {status === 'returned' ? (
              <>
                <strong>O coordenador de estágio devolveu os documentos para correção:</strong>
                <p>{record!.review_note}</p>
                <p className="small">Corrija o que foi apontado e protocole os documentos de novo na Secretaria Acadêmica.</p>
              </>
            ) : (
              <strong>Prévia aprovada pelo coordenador de estágio. Agora:</strong>
            )}
            <ol className="small">
              <li>Baixe a declaração e imprima no papel timbrado de quem assina.</li>
              <li>Colha as assinaturas e rubricas, o carimbo e o reconhecimento de firma.</li>
              <li>Autentique em cartório as cópias que pedem autenticação.</li>
              <li>
                <strong>Protocole tudo na Secretaria Acadêmica</strong> (obrigatório). Anexar aqui os digitalizados é
                opcional.
              </li>
            </ol>
          </div>
        )}
        {status === 'cancelled' && record?.cancel_reason && (
          <div className="notice" role="status">
            <strong>Processo encerrado pela coordenação de estágio, sem parecer de equivalência.</strong>
            <p>
              Motivo: {CANCEL_REASON_LABEL[record.cancel_reason]}
              {record.cancel_note && <> — {record.cancel_note}</>}
            </p>
          </div>
        )}
        {status === 'received' && (
          <p className="notice">
            O coordenador de estágio recebeu os seus documentos em {fmtDate(record!.received_on!)} e está fazendo a análise
            final.
          </p>
        )}
        {(status === 'decided' || status === 'signed') && record?.decision && (
          <div className={record.decision === 'not_equivalent' ? 'notice' : 'success'} role="status">
            <strong>Decisão do coordenador de estágio: {DECISION_LABEL[record.decision]}</strong>
            {record.decision === 'partial_equivalence' && (
              <p>Você ainda precisa cumprir {record.remaining_hours} horas de estágio (abra um processo convencional quando for cumprir).</p>
            )}
            {record.decision === 'not_equivalent' && record.decision_reason && <p>Motivo: {record.decision_reason}</p>}
            {status === 'decided' && (
              <p className="small">
                Baixe a ficha, assine e entregue na Secretaria Acadêmica: o coordenador de curso
                assina a ficha e o processo é encerrado quando a coordenação de estágio registrar a entrega.
              </p>
            )}
            {status === 'signed' && <p className="small">Ficha assinada entregue em {fmtDate(record.signed_on!)}. Processo encerrado.</p>}
          </div>
        )}

        <fieldset disabled={!editable}>
          <legend>Vínculo</legend>
          <div role="radiogroup" aria-label="Tipo de vínculo" className="form">
            {(Object.keys(BOND_LABEL) as BondType[]).map((b) => (
              <label key={b} className="choice">
                <input type="radio" value={b} {...register('bond_type')} />
                {BOND_LABEL[b]}
              </label>
            ))}
          </div>
          {bond && (
            <div className="notice small">
              <p>
                A declaração é assinada por <strong>{BOND_GUIDE[bond].signer}</strong>.
              </p>
              <ul>
                {BOND_GUIDE[bond].notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <p>
                Anexos obrigatórios: {REQUIRED_KINDS[bond].map((k) => EQ_KIND_LABEL[k]).join('; ')}. Registro de autônomo,
                recibo RPA e relatório final podem ser anexados se fizerem parte do seu caso.
              </p>
            </div>
          )}
          <label>
            {rule.period_kind === 'year' ? 'Ano' : 'Semestre'} que você está cursando
            <select {...register('student_period')}>
              <option value="">—</option>
              {Array.from({ length: rule.period_count }, (_, k) => k + 1).map((n) => (
                <option key={n} value={n}>
                  {periodLabel(n, rule.period_kind)}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Declaração de vínculo</legend>
          <div className="row">
            <label className="grow">
              Cargo ou função
              <input {...withUpper(register('job_title'))} />
            </label>
            <label>
              {bond === 'clt' ? 'Data de admissão' : 'Início do vínculo'}
              <input type="date" max={today} {...register('admission_date')} />
              {err(errors.admission_date?.message)}
            </label>
          </div>
          <div className="row">
            <label>
              Atividades de
              <input type="date" max={today} {...register('period_start')} />
              {err(errors.period_start?.message)}
            </label>
            <label>
              Até
              <input type="date" max={today} {...register('period_end')} />
              {err(errors.period_end?.message)}
            </label>
          </div>
          <p className="muted small">Período em que as atividades descritas foram exercidas (conta para as horas práticas).</p>
          <label>
            Nome de quem assina a declaração{bond ? ` (${BOND_GUIDE[bond].signer})` : ''}
            <input {...withUpper(register('declarant_name'))} />
          </label>
          <p className="small">Atividades exercidas (de 2 a 20, ligadas à parte específica do curso)</p>
          {acts.fields.map((field, idx) => (
            <div key={field.id} className="row">
              <label className="grow">
                Atividade {idx + 1}
                <textarea rows={2} {...register(`activities.${idx}.text`)} />
              </label>
              {acts.fields.length > 2 && (
                <button type="button" className="secondary" onClick={() => acts.remove(idx)}>
                  Remover
                </button>
              )}
            </div>
          ))}
          {acts.fields.length < 20 && (
            <button type="button" className="secondary" onClick={() => acts.append({ text: '' })}>
              Adicionar atividade
            </button>
          )}
          {err(errors.activities?.message)}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Observações (opcional)</legend>
          <label>
            Observações para a ficha
            <textarea rows={3} {...register('student_notes')} />
            {err(errors.student_notes?.message)}
          </label>
        </fieldset>

        {save.error && <p role="alert" className="error">Não foi possível salvar: {save.error.message}</p>}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!record)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do pedido</h2>
        <p className="small">
          <strong>{EQUIVALENCE_STATUS_LABEL[status ?? 'draft']}</strong>
        </p>
        {editable && !record && <p className="muted small">Salve o rascunho para começar.</p>}
        {editable && record && (
          <>
            <button type="button" className="secondary" onClick={() => declaration.mutate()} disabled={!declarationReady || declaration.isPending}>
              {declaration.isPending ? 'Gerando…' : '1. Conferir a declaração gerada (.docx)'}
            </button>
            {!declarationReady && (
              <p className="muted small">
                {isDirty ? 'Salve o rascunho para gerar a declaração.' : 'Preencha os dados da declaração para gerá-la.'}
              </p>
            )}
            {declaration.error && <p role="alert" className="error">{declaration.error.message}</p>}
            <p className="muted small">
              2. Anexe abaixo as cópias simples dos documentos do vínculo. Não precisa assinar nem autenticar ainda: isso é
              depois da prévia aprovada.
            </p>
          </>
        )}
        {(status === 'pre_approved' || status === 'returned') && (
          <>
            <button type="button" className="primary" onClick={() => declaration.mutate()} disabled={declaration.isPending}>
              {declaration.isPending ? 'Gerando…' : 'Baixar a declaração para imprimir e assinar (.docx)'}
            </button>
            {declaration.error && <p role="alert" className="error">{declaration.error.message}</p>}
          </>
        )}
        {editable && missing.length > 0 && (
          <>
            <p className="muted small">Falta para enviar:</p>
            <ul>
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </>
        )}
        {editable && ready && (
          <>
            {isDirty ? (
              <p className="notice small">Salve o rascunho antes de enviar.</p>
            ) : (
              <p className="success small">Tudo pronto. Confira o espelho da ficha e envie para a pré-análise.</p>
            )}
            <button type="button" className="primary" onClick={() => submit.mutate()} disabled={isDirty || submit.isPending}>
              {submit.isPending ? 'Enviando…' : '3. Enviar para a pré-análise'}
            </button>
            {submit.error && <p role="alert" className="error">Não foi possível enviar: {submit.error.message}</p>}
          </>
        )}
        {(status === 'decided' || status === 'signed') && (
          <>
            <button type="button" className="primary" onClick={() => ficha.mutate()} disabled={ficha.isPending}>
              {ficha.isPending ? 'Gerando…' : 'Baixar a ficha com a decisão (.docx)'}
            </button>
            {ficha.error && <p role="alert" className="error">Não foi possível gerar: {ficha.error.message}</p>}
          </>
        )}
        {record && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho da ficha'}
          </button>
        )}
      </aside>

      {showMirror && record && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho da ficha de equivalência</h2>
          <DocxMirror
            queryKey={['equivalence-mirror', caseId, record.updated_at, attached.join()]}
            fetchData={() => fetchEquivalenceData(caseId)}
            buildBlob={buildFichaBlob}
            label="Espelho da ficha de equivalência"
          />
        </section>
      )}
      <div className="mirror-section">
        <CaseDocuments
          caseId={caseId}
          canUpload={caseAcceptsDocuments(props.caseStatus)}
          kinds={UPLOADS}
          lockedKinds={editable ? [] : EQ_UPLOAD_KINDS}
          description="Antes do envio, anexe as cópias simples dos documentos do seu vínculo (PDF, JPG ou PNG). Com a prévia aprovada, anexar os digitalizados assinados é opcional: o que vale é a entrega na Secretaria. Depois do envio, só o coordenador libera a troca."
        />
      </div>
    </div>
  )
}
