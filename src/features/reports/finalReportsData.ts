import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import { DOCUMENT_BUCKET, removeDocument, uploadDocument, type CaseDocument } from '../documents/documentsData.ts'
import { ORG_CHART_PICTURE, buildFinalReportDocument, type FinalReportData, type FinalReportStatus } from './finalReportDocument.ts'
import { fmtDate } from '../tce/tceData.ts'
import { addDays, maxHoursInPeriod } from './reportsData.ts'

/** T033/T034: Relatório Final (spec §3.5; decisões em §8, 2026-11-27). */
const TEXT_COLS = [
  'course_coordinator_name', 'company_history', 'main_products', 'company_objectives', 'company_mission',
  'economic_sector', 'area_functions', 'related_courses', 'equipment', 'other_descriptions', 'activities_description',
  'suggestions', 'conclusion',
] as const
type TextCol = (typeof TEXT_COLS)[number]

export type FinalReportRecord = {
  id: string
  case_id: string
  status: FinalReportStatus
  student_period: number | null
  period_end: string | null
  total_hours: number | null
  org_chart_document_id: string | null
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  signed_on: string | null
  updated_at: string
} & Record<TextCol, string | null>

const SELECT = `id, case_id, status, student_period, period_end, total_hours, org_chart_document_id, review_note, submitted_at, approved_at, signed_on, updated_at, ${TEXT_COLS.join(', ')}`

/** Relatório final do processo (no máximo um). */
export function useFinalReport(caseId: string | undefined) {
  return useQuery({
    queryKey: ['final-report', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('final_reports').select(SELECT).eq('case_id', caseId!).maybeSingle()
      if (error) throw error
      return data as unknown as FinalReportRecord | null
    },
  })
}

// ---------------------------------------------------------------- formulário
const text = z.string().trim()

export type FinalReportContext = {
  validStart: string
  tceEnd: string
  weeklyHours: number | null
  periodCount: number
  /** Relatórios parciais aprovados ou assinados: soma das horas e fim do último (RN-RF-02). */
  partialHours: number
  lastPartialEnd: string | null
}

/**
 * Teto de horas do relatório final (mesmo cálculo de final_report_hours_limit no banco): o
 * maior entre o limite do período pelo TCE e (soma dos parciais + o máximo possível depois
 * do último). Sem o segundo termo o aluno podia ficar sem total válido, porque cada parcial
 * arredonda as semanas começadas.
 */
export function finalHoursLimit(ctx: FinalReportContext, periodEnd: string): number | null {
  if (!ctx.weeklyHours) return null
  const cap = maxHoursInPeriod(ctx.weeklyHours, ctx.validStart, periodEnd)
  const after =
    ctx.lastPartialEnd && ctx.lastPartialEnd < periodEnd
      ? maxHoursInPeriod(ctx.weeklyHours, addDays(ctx.lastPartialEnd, 1), periodEnd)
      : 0
  return Math.max(cap, ctx.partialHours + after)
}

/**
 * Impedimentos do envio (o banco os confere em submit_final_report); não bloqueiam salvar o
 * rascunho, porque os parciais podem mudar enquanto o aluno preenche.
 */
export function finalReportBlockers(
  f: Pick<FinalReportForm, 'period_end' | 'total_hours'>,
  ctx: FinalReportContext,
  pendingPartials: number,
): string[] {
  const m: string[] = []
  if (pendingPartials > 0) {
    m.push('Há relatório parcial em análise ou em correção: espere a aprovação antes de enviar o relatório final.')
  }
  if (f.period_end && ctx.lastPartialEnd && f.period_end < ctx.lastPartialEnd) {
    m.push(`O término do estágio não pode ser anterior ao fim do último relatório parcial (${fmtDate(ctx.lastPartialEnd)}).`)
  }
  if (f.total_hours && Number(f.total_hours) < ctx.partialHours) {
    m.push(`O total de horas não pode ser menor que a soma dos relatórios parciais aprovados (${ctx.partialHours} h).`)
  }
  return m
}

export function finalReportSchema(ctx: FinalReportContext) {
  return z
    .object({
      student_period: text,
      period_end: text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida'),
      total_hours: text.refine((v) => v === '' || /^\d{1,5}$/.test(v), 'Horas em número inteiro'),
      ...(Object.fromEntries(TEXT_COLS.map((k) => [k, text])) as Record<TextCol, typeof text>),
    })
    .superRefine((v, c) => {
      const issue = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message })
      const n = Number(v.student_period)
      if (v.student_period && (!Number.isInteger(n) || n < 1 || n > ctx.periodCount)) issue('student_period', 'Período inválido')
      if (v.period_end && v.period_end < ctx.validStart) issue('period_end', 'Antes do início válido do estágio')
      else if (v.period_end && v.period_end > ctx.tceEnd) issue('period_end', 'Passa do fim da vigência do TCE')
      else if (v.period_end && v.total_hours && ctx.weeklyHours) {
        const max = finalHoursLimit(ctx, v.period_end)!
        if (Number(v.total_hours) > max) issue('total_hours', `No máximo ${max} horas no período (${ctx.weeklyHours} h semanais do TCE)`)
      }
      if (v.total_hours === '0') issue('total_hours', 'Informe o total de horas')
    })
}

export type FinalReportForm = z.infer<ReturnType<typeof finalReportSchema>>

export function toFinalForm(r: FinalReportRecord | null, defaultPeriod: number | null): FinalReportForm {
  return {
    student_period: r?.student_period ? String(r.student_period) : defaultPeriod ? String(defaultPeriod) : '',
    period_end: r?.period_end ?? '',
    total_hours: r?.total_hours ? String(r.total_hours) : '',
    ...(Object.fromEntries(TEXT_COLS.map((k) => [k, r?.[k] ?? ''])) as Record<TextCol, string>),
  }
}

export function toFinalRow(f: FinalReportForm) {
  return {
    student_period: f.student_period ? Number(f.student_period) : null,
    period_end: f.period_end || null,
    total_hours: f.total_hours ? Number(f.total_hours) : null,
    ...(Object.fromEntries(TEXT_COLS.map((k) => [k, f[k] || null])) as Record<TextCol, string | null>),
  }
}

export async function saveFinalReport(caseId: string, existing: FinalReportRecord | null, f: FinalReportForm) {
  const row = toFinalRow(f)
  const { error } = existing
    ? await supabase!.from('final_reports').update(row).eq('id', existing.id)
    : await supabase!.from('final_reports').insert({ ...row, case_id: caseId })
  if (error) throw error
}

const REQUIRED: [keyof FinalReportForm, string][] = [
  ['student_period', 'Semestre ou ano que você está cursando'],
  ['period_end', 'Término do período do estágio'],
  ['total_hours', 'Total de horas do estágio'],
  ['course_coordinator_name', 'Nome do Coordenador de Curso'],
  ['company_history', 'Histórico da empresa'],
  ['main_products', 'Principais produtos'],
  ['company_objectives', 'Objetivos da empresa'],
  ['company_mission', 'Política e missão da empresa'],
  ['economic_sector', 'Setor econômico'],
  ['area_functions', 'Principais funções da área'],
  ['related_courses', 'Disciplinas relacionadas ao estágio'],
  ['equipment', 'Equipamentos e seu manejo'],
  ['activities_description', 'Atividades desenvolvidas no estágio'],
  ['suggestions', 'Sugestões'],
  ['conclusion', 'Conclusão'],
]

/** Mesmos rótulos de final_report_pending (migração 20261127060000). */
export function finalReportMissing(f: FinalReportForm, hasOrgChart: boolean): string[] {
  const m: string[] = []
  for (const [k, label] of REQUIRED) {
    if (!f[k].trim()) m.push(label)
    // Na ordem do documento (e de final_report_pending): logo depois do setor econômico.
    if (k === 'economic_sector' && !hasOrgChart) m.push('Organograma da área (imagem)')
  }
  return m
}

// ---------------------------------------------------------------- organograma
/**
 * Organograma: imagem anexada ao processo (documents, kind 'org_chart') e ligada ao
 * relatório. Trocar remove a anterior.
 */
export async function setOrgChart(report: FinalReportRecord, file: File, previous: CaseDocument | null) {
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') throw new Error('O organograma tem de ser uma imagem JPG ou PNG.')
  await uploadDocument(report.case_id, 'org_chart', file, 'Organograma do relatório final')
  const { data, error } = await supabase!
    .from('documents')
    .select('id')
    .eq('case_id', report.case_id)
    .eq('kind', 'org_chart')
    .order('uploaded_at', { ascending: false })
    .limit(1)
    .single()
  if (error) throw error
  const { error: upErr } = await supabase!.from('final_reports').update({ org_chart_document_id: data.id }).eq('id', report.id)
  if (upErr) throw upErr
  if (previous && previous.id !== data.id) await removeDocument(previous).catch(() => undefined)
}

async function orgChartBytes(data: FinalReportData) {
  if (!data.org_chart) return null
  const { data: blob, error } = await supabase!.storage.from(DOCUMENT_BUCKET).download(data.org_chart.storage_path)
  if (error) throw error
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type: data.org_chart.content_type }
}

// ---------------------------------------------------------------- fluxo
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export const fetchFinalReportData = async (reportId: string) =>
  (await rpc('final_report_document_data', { p_report: reportId })) as FinalReportData

export const submitFinalReport = (reportId: string) => rpc('submit_final_report', { p_report: reportId })

export const registerFinalReportSigned = (reportId: string, signedOn: string) =>
  rpc('register_final_report_signed', { p_report: reportId, p_signed_on: signedOn })

export const reviewFinalReport = (reportId: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_final_report', { p_report: reportId, p_decision: decision, p_reason: reason ?? null })

/** Preenche o template e troca a imagem do organograma pela enviada. */
export async function buildFinalReportBlob(data: FinalReportData, today = new Date()) {
  const doc = buildFinalReportDocument(data, today)
  const [{ fillTemplate, loadTemplate, toDocxBlob }, { replacePicture }, image] = await Promise.all([
    import('../../lib/docgen/render.ts'),
    import('../../lib/docgen/image.ts'),
    orgChartBytes(data),
  ])
  const filled = fillTemplate(await loadTemplate(doc.templateFile), doc.data)
  if (!image) throw new Error('Falta o organograma da área.')
  replacePicture(filled.getZip(), ORG_CHART_PICTURE, image.bytes, image.type)
  return { blob: toDocxBlob(filled), fileName: doc.fileName }
}

export async function downloadFinalReport(reportId: string) {
  const { downloadBlob } = await import('../../lib/docgen/render.ts')
  const data = (await rpc('generate_final_report', { p_report: reportId })) as FinalReportData
  const { blob, fileName } = await buildFinalReportBlob(data)
  downloadBlob(blob, fileName)
}
