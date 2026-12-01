/**
 * T031: dados das rpcs partial_report_document_data/generate_partial_report → tags do
 * template templates/relatorio-parcial.docx (templates/README.md).
 */
import { formatDocDate, officialCourseName, requireValue as req } from '../tce/tceDocument.ts'

export type ReportStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved'
/** O relatório parcial tem ainda o registro do assinado (entregue em papel), feito pelo coordenador. */
export type PartialReportStatus = ReportStatus | 'signed'
export type ReportActivity = { activity: string; comment: string }

type Text = string | null

export type PartialReportData = {
  status: PartialReportStatus
  period_kind: 'semester' | 'year'
  student: { ra: string; full_name: string; course: Text } | null
  company_name: Text
  /** Horas semanais do TCE × semanas do período (null sem período). */
  max_hours: number | null
  report: {
    id: string
    case_id: string
    student_period: number | null
    period_start: Text
    period_end: Text
    hours_logged: number | null
    hiring: Text
    schedule_progress: Text
    preparation: Text
    activities: ReportActivity[]
    difficulties: Text
    course_knowledge: Text
    new_tools: Text
    other_comments: Text
    generated_at: Text
  }
  pending: string[]
}

export type PartialReportDocument = { templateFile: string; fileName: string; data: Record<string, unknown> }

const text = (v: Text, label: string) => req(v, label).trim()

export function buildPartialReportDocument(d: PartialReportData): PartialReportDocument {
  const { report: r } = d
  const s = req(d.student, 'o cadastro do aluno')
  const course = officialCourseName(s.course)
  if (!course) {
    throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  }
  if (r.activities.length === 0) throw new Error('Falta ao menos uma atividade para gerar o relatório.')
  const period = req(r.student_period, 'o semestre ou ano')
  const start = req(r.period_start, 'o início do período')

  return {
    templateFile: 'relatorio-parcial.docx',
    fileName: `Relatorio-Parcial-${s.ra}-${start}.docx`,
    data: {
      estagiario_nome: text(s.full_name, 'o nome do aluno'),
      estagiario_ra: s.ra,
      curso: course,
      semestre: d.period_kind === 'year' ? `${period}º ano` : `${period}º`,
      horas: String(req(r.hours_logged, 'as horas estagiadas')),
      periodo_inicio: formatDocDate(start),
      periodo_fim: formatDocDate(req(r.period_end, 'o fim do período')),
      contratacao: text(r.hiring, 'a forma de contratação'),
      cronograma: text(r.schedule_progress, 'o desenvolvimento do cronograma'),
      preparacao: text(r.preparation, 'a preparação para o estágio'),
      atividades: r.activities.map((a, i) => ({
        numero: String(i + 1),
        atividade: text(a.activity, 'a atividade'),
        comentario: text(a.comment, 'o comentário da atividade'),
      })),
      dificuldades: text(r.difficulties, 'as dificuldades e soluções'),
      conhecimentos: text(r.course_knowledge, 'a aplicação dos conhecimentos do curso'),
      novas_ferramentas: text(r.new_tools, 'as novas ferramentas, técnicas ou métodos'),
      outros_comentarios: r.other_comments?.trim() || '—',
      concedente_nome: text(d.company_name, 'o nome da concedente'),
    },
  }
}
