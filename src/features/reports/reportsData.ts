import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import {
  buildPartialReportDocument,
  type PartialReportData,
  type PartialReportStatus,
  type ReportActivity,
} from './partialReportDocument.ts'

/**
 * T030–T032: Relatório de Atividades Parcial (spec §3.4; decisões em §8, 2026-11-27).
 * As regras de período e horas são do banco (trigger partial_reports_guard); aqui só
 * antecipamos as mesmas mensagens.
 */
export const REPORT_STATUS_LABEL: Record<PartialReportStatus, string> = {
  draft: 'Rascunho',
  submitted: 'Em análise',
  changes_requested: 'Correção solicitada',
  approved: 'Aprovado para impressão',
  delivered: 'Entregue',
}

export const isEditableReport = (status: PartialReportStatus | undefined) =>
  !status || status === 'draft' || status === 'changes_requested'

const TEXT_COLS = [
  'hiring', 'schedule_progress', 'preparation', 'difficulties', 'course_knowledge', 'new_tools', 'other_comments',
] as const

export type PartialReportRecord = {
  id: string
  case_id: string
  status: PartialReportStatus
  student_period: number | null
  period_start: string | null
  period_end: string | null
  hours_logged: number | null
  activities: ReportActivity[]
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  delivered_on: string | null
  updated_at: string
} & Record<(typeof TEXT_COLS)[number], string | null>

const REPORT_SELECT = `id, case_id, status, student_period, period_start, period_end, hours_logged, activities, review_note, submitted_at, approved_at, delivered_on, updated_at, ${TEXT_COLS.join(', ')}`

/** Relatórios do processo, em ordem de período (o nº do relatório é a posição). */
export function usePartialReports(caseId: string | undefined) {
  return useQuery({
    queryKey: ['partial-reports', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('partial_reports')
        .select(REPORT_SELECT)
        .eq('case_id', caseId!)
        .order('period_start', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
      if (error) throw error
      return data as unknown as PartialReportRecord[]
    },
  })
}

export function usePartialReport(reportId: string | undefined) {
  return useQuery({
    queryKey: ['partial-report', reportId],
    enabled: !!reportId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('partial_reports').select(REPORT_SELECT).eq('id', reportId!).maybeSingle()
      if (error) throw error
      return data as unknown as PartialReportRecord | null
    },
  })
}

// ---------------------------------------------------------------- datas
/** "2027-02-10" + n meses (dia limitado ao fim do mês). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export function addDays(iso: string, days: number): string {
  const t = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + days * 86400000
  return new Date(t).toISOString().slice(0, 10)
}

export const daysBetween = (a: string, b: string) =>
  Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000)

/** Igual a max_hours_in_period: horas semanais × semanas começadas do período. */
export const maxHoursInPeriod = (weekly: number, start: string, end: string) =>
  weekly * Math.ceil((daysBetween(start, end) + 1) / 7)

// ---------------------------------------------------------------- formulário
const text = z.string().trim()
const date = text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida')

export type ReportContext = {
  validStart: string
  today: string
  tceEnd: string | null
  weeklyHours: number | null
  periodCount: number
}

/** Formato e regras de período/horas (as mesmas do banco); pendências em reportMissing. */
export function reportFormSchema(ctx: ReportContext) {
  return z
    .object({
      student_period: text,
      period_start: date,
      period_end: date,
      hours_logged: text.refine((v) => v === '' || /^\d{1,4}$/.test(v), 'Horas em número inteiro'),
      hiring: text,
      schedule_progress: text,
      preparation: text,
      activities: z.array(z.object({ activity: text, comment: text })).max(30, 'No máximo 30 atividades'),
      difficulties: text,
      course_knowledge: text,
      new_tools: text,
      other_comments: text,
    })
    .superRefine((v, c) => {
      const issue = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message })
      const n = Number(v.student_period)
      if (v.student_period && (!Number.isInteger(n) || n < 1 || n > ctx.periodCount)) issue('student_period', 'Período inválido')
      const s = v.period_start
      const e = v.period_end
      if (s && s < ctx.validStart) issue('period_start', `Começa antes do início válido do estágio`)
      if (e && e > ctx.today) issue('period_end', 'Não pode terminar depois de hoje')
      if (e && ctx.tceEnd && e > ctx.tceEnd) issue('period_end', 'Passa do fim da vigência do TCE')
      if (s && e && e < s) issue('period_end', 'Término antes do início')
      else if (s && e && e >= addMonths(s, 6)) issue('period_end', 'O período tem no máximo 6 meses')
      else if (s && e && v.hours_logged && ctx.weeklyHours) {
        const max = maxHoursInPeriod(ctx.weeklyHours, s, e)
        if (Number(v.hours_logged) > max) issue('hours_logged', `No máximo ${max} horas neste período (${ctx.weeklyHours} h semanais do TCE)`)
      }
      if (v.hours_logged === '0') issue('hours_logged', 'Informe as horas estagiadas')
    })
}

export type ReportForm = z.infer<ReturnType<typeof reportFormSchema>>

export const emptyActivity: ReportActivity = { activity: '', comment: '' }

export function toReportForm(r: PartialReportRecord | null, defaultPeriod: number | null): ReportForm {
  const s = (v: string | null | undefined) => v ?? ''
  return {
    student_period: r?.student_period ? String(r.student_period) : defaultPeriod ? String(defaultPeriod) : '',
    period_start: s(r?.period_start),
    period_end: s(r?.period_end),
    hours_logged: r?.hours_logged ? String(r.hours_logged) : '',
    hiring: s(r?.hiring),
    schedule_progress: s(r?.schedule_progress),
    preparation: s(r?.preparation),
    activities: r?.activities.length ? r.activities.map((a) => ({ ...emptyActivity, ...a })) : [{ ...emptyActivity }],
    difficulties: s(r?.difficulties),
    course_knowledge: s(r?.course_knowledge),
    new_tools: s(r?.new_tools),
    other_comments: s(r?.other_comments),
  }
}

const nullIfEmpty = (v: string) => (v === '' ? null : v)

export function toReportRow(f: ReportForm) {
  return {
    student_period: f.student_period ? Number(f.student_period) : null,
    period_start: nullIfEmpty(f.period_start),
    period_end: nullIfEmpty(f.period_end),
    hours_logged: f.hours_logged ? Number(f.hours_logged) : null,
    ...(Object.fromEntries(TEXT_COLS.map((k) => [k, nullIfEmpty(f[k])])) as Record<(typeof TEXT_COLS)[number], string | null>),
    // Linha toda em branco não é gravada.
    activities: f.activities.filter((a) => a.activity !== '' || a.comment !== ''),
  }
}

/** Cria (devolve o id) ou atualiza o rascunho. */
export async function saveReport(caseId: string, existing: PartialReportRecord | null, f: ReportForm): Promise<string> {
  const row = toReportRow(f)
  if (existing) {
    const { error } = await supabase!.from('partial_reports').update(row).eq('id', existing.id)
    if (error) throw error
    return existing.id
  }
  const { data, error } = await supabase!.from('partial_reports').insert({ ...row, case_id: caseId }).select('id').single()
  if (error) throw error
  return data.id as string
}

export async function discardReport(id: string) {
  const { data, error } = await supabase!.from('partial_reports').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Só rascunhos nunca enviados podem ser descartados.')
}

/** Mesmos rótulos de partial_report_pending (migração 20261127050000). */
export function reportMissing(f: ReportForm): string[] {
  const m: string[] = []
  if (!f.student_period) m.push('Semestre ou ano que você está cursando')
  if (!f.period_start || !f.period_end) m.push('Período do relatório')
  if (!f.hours_logged) m.push('Horas estagiadas no período')
  if (!f.hiring.trim()) m.push('Como aconteceu a contratação')
  if (!f.schedule_progress.trim()) m.push('Desenvolvimento do cronograma')
  if (!f.preparation.trim()) m.push('Preparação para o início do estágio')
  const acts = toReportRow(f).activities
  if (acts.length === 0) m.push('Ao menos uma atividade desenvolvida')
  acts.forEach((a, i) => {
    if (!a.activity.trim() || !a.comment.trim()) m.push(`Atividade ${i + 1}: preencha a atividade e o comentário`)
  })
  if (!f.difficulties.trim()) m.push('Dificuldades e soluções')
  if (!f.course_knowledge.trim()) m.push('Aplicação dos conhecimentos do curso')
  if (!f.new_tools.trim()) m.push('Novas ferramentas, técnicas ou métodos')
  return m
}

// ---------------------------------------------------------------- RN-RP-01
/**
 * Sugestão (não bloqueia) de novo relatório parcial: 6 meses depois do fim do último
 * período relatado (ou do início válido), avisando a partir de 30 dias antes. Sem
 * sugestão se a vigência termina antes: aí vem o relatório final.
 */
export function nextReportSuggestion(
  validStart: string | null,
  reports: Pick<PartialReportRecord, 'period_end'>[],
  today: string,
  tceEnd: string | null,
): { from: string; due: string; overdue: boolean } | null {
  if (!validStart) return null
  const ends = reports.map((r) => r.period_end).filter((e): e is string => !!e).sort()
  const from = ends.length ? addDays(ends[ends.length - 1], 1) : validStart
  const due = addMonths(from, 6)
  if (tceEnd && tceEnd < due) return null
  if (today < addDays(due, -30)) return null
  return { from, due, overdue: today >= due }
}

// ---------------------------------------------------------------- fluxo
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export const fetchReportDocumentData = async (reportId: string) =>
  (await rpc('partial_report_document_data', { p_report: reportId })) as PartialReportData

export const submitReport = (reportId: string) => rpc('submit_partial_report', { p_report: reportId })

export const reviewReport = (reportId: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_partial_report', { p_report: reportId, p_decision: decision, p_reason: reason ?? null })

/** Coordenador registra o relatório assinado entregue na Secretaria (spec §8, 2026-12-01). */
export const registerReportDelivered = (reportId: string, deliveredOn: string) =>
  rpc('register_partial_report_delivered', { p_report: reportId, p_delivered_on: deliveredOn })

export async function buildReportBlob(data: PartialReportData) {
  const doc = buildPartialReportDocument(data)
  const { fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  return { blob: toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data)), fileName: doc.fileName }
}

export async function downloadReport(reportId: string) {
  const { downloadBlob, fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  const template = await loadTemplate('relatorio-parcial.docx')
  const data = (await rpc('generate_partial_report', { p_report: reportId })) as PartialReportData
  const doc = buildPartialReportDocument(data)
  downloadBlob(toDocxBlob(fillTemplate(template, doc.data)), doc.fileName)
}
