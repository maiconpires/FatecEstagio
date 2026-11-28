import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { formatMoney, parseMoney } from '../../lib/br.ts'
import { supabase } from '../../lib/supabaseClient.ts'
import { addDays, addMonths, daysBetween } from '../reports/reportsData.ts'
import {
  buildAmendmentDocument,
  buildTerminationDocument,
  type AmendmentData,
  type AmendmentFields,
  type ChangeStatus,
  type TerminationData,
  type TerminationFields,
  type TerminationReason,
} from './changesDocument.ts'

/**
 * T040–T044: Termo Aditivo (TATCE) e Rescisão (RTCE) — spec §3.7, §3.8 e §8 ("Aditivo e
 * rescisão", 2026-11-27). Mesmo fluxo do TCE; as regras são do banco
 * (migração 20261127090000), aqui só antecipamos as mesmas mensagens.
 */
export const CHANGE_STATUS_LABEL: Record<ChangeStatus, string> = {
  draft: 'Rascunho',
  submitted: 'Em análise',
  changes_requested: 'Correção solicitada',
  approved: 'Aprovado para impressão',
  signed: 'Assinado',
}

export const isEditableChange = (status: ChangeStatus | undefined) =>
  !status || status === 'draft' || status === 'changes_requested'

/** Em análise ou aprovado: impede o outro documento (aditivo × rescisão). */
export const isPendingChange = (status: ChangeStatus | undefined) => status === 'submitted' || status === 'approved'

const AMENDMENT_SELECT =
  'id, case_id, sequence, status, new_start_date, new_end_date, insurance_policy_number, insurance_company, corrected_stipend, corrected_transport_aid, review_note, submitted_at, approved_at, signed_on, generated_at, updated_at'
const TERMINATION_SELECT =
  'id, case_id, status, termination_date, reason, review_note, submitted_at, approved_at, signed_on, generated_at, updated_at'

export function useAmendments(caseId: string | undefined) {
  return useQuery({
    queryKey: ['tce-amendments', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('tce_amendments')
        .select(AMENDMENT_SELECT)
        .eq('case_id', caseId!)
        .order('sequence', { ascending: true })
      if (error) throw error
      return data as unknown as AmendmentFields[]
    },
  })
}

export function useAmendment(id: string | undefined) {
  return useQuery({
    queryKey: ['tce-amendment', id],
    enabled: !!id && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('tce_amendments').select(AMENDMENT_SELECT).eq('id', id!).maybeSingle()
      if (error) throw error
      return data as unknown as AmendmentFields | null
    },
  })
}

export function useTermination(caseId: string | undefined) {
  return useQuery({
    queryKey: ['tce-termination', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('tce_terminations').select(TERMINATION_SELECT).eq('case_id', caseId!).maybeSingle()
      if (error) throw error
      return data as unknown as TerminationFields | null
    },
  })
}

// ---------------------------------------------------------------- formulários
const text = z.string().trim()
const date = text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida')
const money = text.refine((v) => v === '' || parseMoney(v) !== null, 'Valor como 1.200,00')

export type AmendmentContext = {
  /** Dia seguinte ao término em vigor: a nova vigência começa aqui. */
  newStart: string
  /** RN-TCE-04: início do TCE + 2 anos (null na exceção PCD). */
  maxEnd: string | null
  /** Anexo A/B: tem bolsa a retificar. */
  paid: boolean
}

export function amendmentContext(tceStart: string, effectiveEnd: string, pcd: boolean, paid: boolean): AmendmentContext {
  return { newStart: addDays(effectiveEnd, 1), maxEnd: pcd ? null : addMonths(tceStart, 24), paid }
}

export function amendmentFormSchema(ctx: AmendmentContext) {
  return z
    .object({
      new_end_date: date,
      insurance_policy_number: text,
      insurance_company: text,
      fix_values: z.boolean(),
      corrected_stipend: money,
      corrected_transport_aid: money,
    })
    .superRefine((v, c) => {
      const issue = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message })
      const e = v.new_end_date
      if (e && e <= ctx.newStart) issue('new_end_date', `Termina depois de ${fmtIso(ctx.newStart)}, início da nova vigência`)
      if (e && ctx.maxEnd && e > ctx.maxEnd) issue('new_end_date', `O estágio vai até ${fmtIso(ctx.maxEnd)} (2 anos na mesma concedente)`)
      if (v.insurance_policy_number && !v.insurance_company) issue('insurance_company', 'Informe a seguradora da nova apólice')
      if (!v.insurance_policy_number && v.insurance_company) issue('insurance_policy_number', 'Informe o número da nova apólice')
      if (v.fix_values && !v.corrected_stipend) issue('corrected_stipend', 'Informe o valor correto da bolsa')
      if (v.fix_values && v.corrected_stipend && parseMoney(v.corrected_stipend) === 0) issue('corrected_stipend', 'Informe o valor correto da bolsa')
      if (v.fix_values && v.corrected_transport_aid && parseMoney(v.corrected_transport_aid) === 0) {
        issue('corrected_transport_aid', 'Deixe em branco se não há auxílio-transporte')
      }
    })
}

export type AmendmentForm = z.infer<ReturnType<typeof amendmentFormSchema>>

const fmtIso = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const moneyText = (v: number | string | null) => (v === null ? '' : formatMoney(Number(v)))

export function toAmendmentForm(a: AmendmentFields | null): AmendmentForm {
  return {
    new_end_date: a?.new_end_date ?? '',
    insurance_policy_number: a?.insurance_policy_number ?? '',
    insurance_company: a?.insurance_company ?? '',
    fix_values: a?.corrected_stipend != null,
    corrected_stipend: moneyText(a?.corrected_stipend ?? null),
    corrected_transport_aid: moneyText(a?.corrected_transport_aid ?? null),
  }
}

const nullIfEmpty = (v: string) => (v === '' ? null : v)

export function toAmendmentRow(f: AmendmentForm) {
  return {
    new_end_date: nullIfEmpty(f.new_end_date),
    insurance_policy_number: nullIfEmpty(f.insurance_policy_number),
    insurance_company: nullIfEmpty(f.insurance_company),
    corrected_stipend: f.fix_values && f.corrected_stipend ? parseMoney(f.corrected_stipend) : null,
    corrected_transport_aid: f.fix_values && f.corrected_transport_aid ? parseMoney(f.corrected_transport_aid) : null,
  }
}

/** Mesmos rótulos de tce_amendment_pending (sem os do cadastro, que só o banco vê). */
export function amendmentMissing(f: AmendmentForm): string[] {
  return f.new_end_date ? [] : ['Novo término da vigência']
}

export type TerminationContext = { tceStart: string; effectiveEnd: string }

export function terminationFormSchema(ctx: TerminationContext) {
  return z
    .object({
      termination_date: date,
      reason: z.union([z.literal(''), z.enum(['clt_hired', 'company_initiative', 'enrollment_irregular', 'student_initiative'])]),
    })
    .superRefine((v, c) => {
      const d = v.termination_date
      if (d && d < ctx.tceStart) {
        c.addIssue({ code: 'custom', path: ['termination_date'], message: `Antes do início da vigência (${fmtIso(ctx.tceStart)})` })
      }
      if (d && d >= ctx.effectiveEnd) {
        c.addIssue({
          code: 'custom',
          path: ['termination_date'],
          message: `A vigência termina em ${fmtIso(ctx.effectiveEnd)}: rescisão é para encerrar antes disso`,
        })
      }
    })
}

export type TerminationForm = z.infer<ReturnType<typeof terminationFormSchema>>

export const toTerminationForm = (t: TerminationFields | null): TerminationForm => ({
  termination_date: t?.termination_date ?? '',
  reason: t?.reason ?? '',
})

export const toTerminationRow = (f: TerminationForm) => ({
  termination_date: nullIfEmpty(f.termination_date),
  reason: (f.reason || null) as TerminationReason | null,
})

/** Mesmos rótulos de tce_termination_pending. */
export function terminationMissing(f: TerminationForm): string[] {
  const m: string[] = []
  if (!f.termination_date) m.push('Data da rescisão')
  if (!f.reason) m.push('Motivo da rescisão')
  return m
}

// ---------------------------------------------------------------- gravação
export async function saveAmendment(caseId: string, existing: AmendmentFields | null, f: AmendmentForm): Promise<string> {
  const row = toAmendmentRow(f)
  if (existing) {
    const { error } = await supabase!.from('tce_amendments').update(row).eq('id', existing.id)
    if (error) throw error
    return existing.id
  }
  const { data, error } = await supabase!.from('tce_amendments').insert({ ...row, case_id: caseId }).select('id').single()
  if (error) throw error
  return data.id as string
}

export async function saveTermination(caseId: string, existing: TerminationFields | null, f: TerminationForm) {
  const row = toTerminationRow(f)
  const { error } = existing
    ? await supabase!.from('tce_terminations').update(row).eq('id', existing.id)
    : await supabase!.from('tce_terminations').insert({ ...row, case_id: caseId })
  if (error) throw error
}

async function discard(table: 'tce_amendments' | 'tce_terminations', id: string) {
  const { data, error } = await supabase!.from(table).delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Só rascunhos nunca enviados podem ser descartados.')
}
export const discardAmendment = (id: string) => discard('tce_amendments', id)
export const discardTermination = (id: string) => discard('tce_terminations', id)

// ---------------------------------------------------------------- fluxo
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export const fetchAmendmentData = async (id: string) =>
  (await rpc('tce_amendment_document_data', { p_amendment: id })) as AmendmentData
export const submitAmendment = (id: string) => rpc('submit_tce_amendment', { p_amendment: id })
export const reviewAmendment = (id: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_tce_amendment', { p_amendment: id, p_decision: decision, p_reason: reason ?? null })
export const registerAmendmentSigned = (id: string, signedOn: string) =>
  rpc('register_tce_amendment_signed', { p_amendment: id, p_signed_on: signedOn })

export const fetchTerminationData = async (caseId: string) =>
  (await rpc('tce_termination_document_data', { p_case: caseId })) as TerminationData
export const submitTermination = (caseId: string) => rpc('submit_tce_termination', { p_case: caseId })
export const reviewTermination = (caseId: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_tce_termination', { p_case: caseId, p_decision: decision, p_reason: reason ?? null })
export const registerTerminationSigned = (caseId: string, signedOn: string) =>
  rpc('register_tce_termination_signed', { p_case: caseId, p_signed_on: signedOn })

async function render(doc: { templateFile: string; data: Record<string, unknown> }) {
  const { fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  return toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data))
}

export const buildAmendmentBlob = (d: AmendmentData) => render(buildAmendmentDocument(d, new Date()))
export const buildTerminationBlob = (d: TerminationData) => render(buildTerminationDocument(d, new Date()))

export async function downloadAmendment(id: string) {
  const { downloadBlob } = await import('../../lib/docgen/render.ts')
  const doc = buildAmendmentDocument((await rpc('generate_tce_amendment', { p_amendment: id })) as AmendmentData, new Date())
  downloadBlob(await render(doc), doc.fileName)
}

export async function downloadTermination(caseId: string) {
  const { downloadBlob } = await import('../../lib/docgen/render.ts')
  const doc = buildTerminationDocument((await rpc('generate_tce_termination', { p_case: caseId })) as TerminationData, new Date())
  downloadBlob(await render(doc), doc.fileName)
}

// ---------------------------------------------------------------- RN-TATCE-01
/** RF-09 / RN-TATCE-01: prazo para o aditivo. */
export const AMENDMENT_ALERT_DAYS = 20

/**
 * Aviso quando a vigência em vigor termina em até 20 dias e não há aditivo em
 * andamento (nem rescisão): o aditivo precisa ser assinado antes do término.
 */
export function amendmentAlert(
  ongoing: boolean,
  effectiveEnd: string | null,
  today: string,
  amendments: Pick<AmendmentFields, 'status'>[],
  termination: Pick<TerminationFields, 'status'> | null,
): { daysLeft: number; end: string } | null {
  if (!ongoing || !effectiveEnd) return null
  if (amendments.some((a) => a.status !== 'signed')) return null
  if (termination && termination.status !== 'draft') return null
  const daysLeft = daysBetween(today, effectiveEnd)
  return daysLeft >= 0 && daysLeft <= AMENDMENT_ALERT_DAYS ? { daysLeft, end: effectiveEnd } : null
}
