import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import { buildPaeDocument, type PaeDocumentData, type PaeStatus, type ScheduleItem } from './paeDocument.ts'

export const PAE_STATUS_LABEL: Record<PaeStatus, string> = {
  draft: 'Rascunho',
  submitted: 'Em análise',
  changes_requested: 'Correção solicitada',
  approved: 'Aprovado para impressão',
  signed: 'Assinado',
}

export const isEditablePae = (status: PaeStatus | undefined) => !status || status === 'draft' || status === 'changes_requested'

// O semestre/ano vem do processo (internship_cases.student_period), não do PAE.
const PAE_COLS = [
  'department', 'supervisor_name', 'supervisor_role', 'supervisor_phone', 'supervisor_email',
  'plan_defined_on',
] as const

export type PaeRecord = {
  id: string
  case_id: string
  status: PaeStatus
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  signed_on: string | null
  generated_at: string | null
  updated_at: string
  schedule_items: ScheduleItem[]
} & Record<(typeof PAE_COLS)[number], string | null>

/** PAE do processo (null se ainda não foi criado). */
export function usePae(caseId: string | undefined) {
  return useQuery({
    queryKey: ['pae', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('pae_documents')
        .select(`id, case_id, status, review_note, submitted_at, approved_at, signed_on, generated_at, updated_at, schedule_items, ${PAE_COLS.join(', ')}`)
        .eq('case_id', caseId!)
        .maybeSingle()
      if (error) throw error
      return data as unknown as PaeRecord | null
    },
  })
}

// ---------------------------------------------------------------- formulário
const text = z.string().trim()
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const optionalMonth = text.refine((v) => v === '' || MONTH.test(v), 'Mês inválido')

export const scheduleItemSchema = z
  .object({
    activity: text,
    description: text,
    expected_result: text,
    period_start: optionalMonth,
    period_end: optionalMonth,
  })
  .refine((i) => !i.period_start || !i.period_end || i.period_end >= i.period_start, {
    path: ['period_end'],
    message: 'Término antes do início',
  })

/** Formato dos campos; o que falta para enviar fica em paeMissing (como no TCE). */
export const paeFormSchema = z.object({
  department: text,
  supervisor_name: text,
  supervisor_role: text,
  supervisor_phone: text,
  supervisor_email: text.refine((v) => v === '' || z.email().safeParse(v).success, 'E-mail inválido'),
  plan_defined_on: text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida'),
  schedule_items: z.array(scheduleItemSchema).max(20, 'No máximo 20 atividades'),
})

export type PaeForm = z.infer<typeof paeFormSchema>

export const emptyScheduleItem: ScheduleItem = {
  activity: '', description: '', expected_result: '', period_start: '', period_end: '',
}

export const emptyPaeForm: PaeForm = {
  department: '', supervisor_name: '', supervisor_role: '', supervisor_phone: '',
  supervisor_email: '', plan_defined_on: '', schedule_items: [{ ...emptyScheduleItem }],
}

/** Registro do banco → formulário. */
export function toPaeForm(p: PaeRecord | null): PaeForm {
  if (!p) return { ...emptyPaeForm, schedule_items: [{ ...emptyScheduleItem }] }
  const form = { ...emptyPaeForm }
  for (const k of PAE_COLS) form[k] = p[k] ?? ''
  form.schedule_items = p.schedule_items.length ? p.schedule_items.map((i) => ({ ...emptyScheduleItem, ...i })) : [{ ...emptyScheduleItem }]
  return form
}

const nullIfEmpty = (v: string) => (v === '' ? null : v)

export function toPaeRow(f: PaeForm) {
  return {
    ...(Object.fromEntries(PAE_COLS.map((k) => [k, nullIfEmpty(f[k])])) as Record<(typeof PAE_COLS)[number], string | null>),
    // Linha toda em branco não é gravada.
    schedule_items: f.schedule_items.filter((i) => Object.values(i).some((v) => v !== '')),
  }
}

export async function savePae(caseId: string, existing: PaeRecord | null, f: PaeForm) {
  const row = toPaeRow(f)
  const { error } = existing
    ? await supabase!.from('pae_documents').update(row).eq('id', existing.id)
    : await supabase!.from('pae_documents').insert({ ...row, case_id: caseId })
  if (error) throw error
}

// ---------------------------------------------------------------- completude
const REQUIRED: [keyof Omit<PaeForm, 'schedule_items'>, string][] = [
  ['department', 'Divisão ou departamento do estágio'],
  ['supervisor_name', 'Nome do supervisor'],
  ['supervisor_role', 'Cargo do supervisor'],
  ['supervisor_phone', 'Telefone do supervisor'],
  ['supervisor_email', 'E-mail do supervisor'],
  ['plan_defined_on', 'Data em que o plano foi definido'],
]

/**
 * O que falta para enviar o PAE: mesmas regras e rótulos de pae_pending (migrações
 * 20261127030000 e 20261128010000). Períodos das atividades dentro da vigência do TCE;
 * data do plano não anterior ao envio do TCE (`tceSubmittedOn`, AAAA-MM-DD).
 */
export function paeMissing(
  f: PaeForm,
  vigencia: { start: string; end: string } | null,
  tceSubmittedOn: string | null = null,
): string[] {
  const missing = REQUIRED.filter(([k]) => !f[k].trim()).map(([, label]) => label)
  if (f.plan_defined_on && tceSubmittedOn && f.plan_defined_on < tceSubmittedOn) {
    const [y, m, d] = tceSubmittedOn.split('-')
    missing.push(`Data em que o plano foi definido: não pode ser anterior ao envio do TCE (${d}/${m}/${y})`)
  }
  const items = toPaeRow(f).schedule_items
  if (items.length === 0) missing.push('Ao menos uma atividade no cronograma')
  const first = vigencia?.start.slice(0, 7)
  const last = vigencia?.end.slice(0, 7)
  items.forEach((i, idx) => {
    const n = idx + 1
    if (!i.activity.trim() || !i.description.trim() || !i.expected_result.trim()) {
      missing.push(`Atividade ${n}: preencha atividade, descrição e resultado esperado`)
    }
    if (!MONTH.test(i.period_start) || !MONTH.test(i.period_end)) missing.push(`Atividade ${n}: período (mês de início e de término)`)
    else if (i.period_end < i.period_start) missing.push(`Atividade ${n}: o término é antes do início`)
    else if (first && last && (i.period_start < first || i.period_end > last)) {
      missing.push(`Atividade ${n}: período fora da vigência do TCE`)
    }
  })
  return missing
}

// ---------------------------------------------------------------- fluxo
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export const fetchPaeDocumentData = async (caseId: string) =>
  (await rpc('pae_document_data', { p_case: caseId })) as PaeDocumentData

export const submitPae = (caseId: string) => rpc('submit_pae', { p_case: caseId })

export const reviewPae = (caseId: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_pae', { p_case: caseId, p_decision: decision, p_reason: reason ?? null })

export async function buildPaeBlob(data: PaeDocumentData) {
  const doc = buildPaeDocument(data)
  const { fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  return { blob: toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data)), fileName: doc.fileName }
}

/** Baixa o .docx do PAE aprovado (template antes da rpc, como no TCE). */
export async function downloadPae(caseId: string) {
  const { downloadBlob, fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  const template = await loadTemplate('pae-anexo-a1.docx')
  const data = (await rpc('generate_pae', { p_case: caseId })) as PaeDocumentData
  const doc = buildPaeDocument(data)
  downloadBlob(toDocxBlob(fillTemplate(template, doc.data)), doc.fileName)
}

/** Coordenador registra o PAE assinado entregue (depois do TCE assinado; RN-PAE-01). */
export async function registerPaeSigned(caseId: string, signedOn: string) {
  const { error } = await supabase!.rpc('register_pae_signed', { p_case: caseId, p_signed_on: signedOn })
  if (error) throw error
}
