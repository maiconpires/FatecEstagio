/**
 * T033: dados das rpcs final_report_document_data/generate_final_report → tags de
 * templates/relatorio-final.docx. O organograma (imagem) entra à parte, com
 * replacePicture (src/lib/docgen/image.ts).
 */
import { MONTHS, formatDocDate, officialCourseName, requireValue as req } from '../tce/tceDocument.ts'
import type { ReportStatus } from './partialReportDocument.ts'

type Text = string | null

/** Mesmo fluxo dos documentos assinados em papel: aprovado → assinado (spec §8, 2026-12-02). */
export type FinalReportStatus = ReportStatus | 'signed'

export const ORG_CHART_PICTURE = 'Organograma'

export type FinalReportData = {
  status: FinalReportStatus
  period_kind: 'semester' | 'year'
  student: { ra: string; full_name: string; course: Text } | null
  company_name: Text
  department: Text
  supervisor_name: Text
  supervisor_role: Text
  pae_approved: boolean
  valid_start_date: string
  tce_end_date: string
  org_chart: { storage_path: string; content_type: 'image/png' | 'image/jpeg' } | null
  rf01: { short_internship: boolean; has_approved_partial: boolean }
  hours_check: {
    partial_hours: number
    last_partial_end: Text
    /** Parciais ainda em análise ou em correção (impedem o envio do final). */
    pending_partials: number
    max_total: number | null
    max_after_partials: number
  }
  report: {
    id: string
    case_id: string
    student_period: number | null
    period_end: Text
    total_hours: number | null
    course_coordinator_name: Text
    company_history: Text
    main_products: Text
    company_objectives: Text
    company_mission: Text
    economic_sector: Text
    area_functions: Text
    related_courses: Text
    equipment: Text
    other_descriptions: Text
    activities_description: Text
    suggestions: Text
    conclusion: Text
    generated_at: Text
  }
  pending: string[]
}

/**
 * RN-RF-02 (aviso, não bloqueia): acima das horas dos parciais aprovados + o máximo possível
 * depois do último, o total ainda cabe no limite do TCE mas merece conferência. O total menor
 * que a soma dos parciais é bloqueado no envio (submit_final_report), não é só aviso.
 */
export function hoursWarning(total: number | null, check: FinalReportData['hours_check']): string | null {
  if (total === null) return null
  const min = check.partial_hours
  const max = check.partial_hours + check.max_after_partials
  if (check.partial_hours > 0 && total >= min && total > max) {
    return `O total (${total} h) passa da soma dos relatórios parciais (${min} h) mais o máximo possível depois do último (${check.max_after_partials} h). Confira.`
  }
  return null
}

export type FinalReportDocument = { templateFile: string; fileName: string; data: Record<string, unknown> }

const text = (v: Text, label: string) => req(v, label).trim()

export function buildFinalReportDocument(d: FinalReportData, today: Date): FinalReportDocument {
  const r = d.report
  const s = req(d.student, 'o cadastro do aluno')
  const course = officialCourseName(s.course)
  if (!course) {
    throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  }
  const period = req(r.student_period, 'o semestre ou ano')
  const month = MONTHS[today.getMonth()]

  return {
    templateFile: 'relatorio-final.docx',
    fileName: `Relatorio-Final-${s.ra}.docx`,
    data: {
      curso: course,
      estagiario_nome: text(s.full_name, 'o nome do aluno'),
      estagiario_ra: s.ra,
      semestre: d.period_kind === 'year' ? `${period}º ano` : `${period}º`,
      concedente_nome: text(d.company_name, 'o nome da concedente'),
      setor_estagio: text(d.department, 'o departamento (PAE)'),
      supervisor_nome: text(d.supervisor_name, 'o nome do supervisor (PAE)'),
      supervisor_cargo: text(d.supervisor_role, 'o cargo do supervisor (PAE)'),
      coordenador_curso: text(r.course_coordinator_name, 'o nome do Coordenador de Curso'),
      periodo_inicio: formatDocDate(d.valid_start_date),
      periodo_fim: formatDocDate(req(r.period_end, 'o término do estágio')),
      total_horas: String(req(r.total_hours, 'o total de horas')),
      mes_ano: `${month.toUpperCase()}/${today.getFullYear()}`,
      historico_empresa: text(r.company_history, 'o histórico da empresa'),
      produtos: text(r.main_products, 'os principais produtos'),
      objetivos: text(r.company_objectives, 'os objetivos da empresa'),
      politica_missao: text(r.company_mission, 'a política e missão'),
      setor_economico: text(r.economic_sector, 'o setor econômico'),
      funcoes_area: text(r.area_functions, 'as funções da área'),
      disciplinas: text(r.related_courses, 'as disciplinas relacionadas'),
      equipamentos: text(r.equipment, 'os equipamentos'),
      outras_descricoes: r.other_descriptions?.trim() || '—',
      atividades: text(r.activities_description, 'as atividades desenvolvidas'),
      sugestoes: text(r.suggestions, 'as sugestões'),
      conclusao: text(r.conclusion, 'a conclusão'),
      local_assinatura: 'Mococa/SP',
      data_dia: String(today.getDate()),
      data_mes: month,
      data_ano: String(today.getFullYear()),
    },
  }
}
