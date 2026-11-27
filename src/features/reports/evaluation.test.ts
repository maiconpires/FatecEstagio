// Dados fictícios. Avaliação de desempenho gerada do relatório final aprovado.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildEvaluationDocument } from './evaluationData.ts'
import type { FinalReportData } from './finalReportDocument.ts'

const TEMPLATE = readFileSync(new URL('../../../templates/avaliacao-desempenho.docx', import.meta.url))

const data = {
  status: 'approved',
  period_kind: 'year',
  student: { ra: '1200482123099', full_name: 'Fulano de Tal', course: 'ADS AMS' },
  company_name: 'Empresa Exemplo Ltda',
  department: 'Tecnologia da Informação',
  supervisor_name: 'Sueli Supervisora',
  supervisor_role: 'Analista',
  valid_start_date: '2027-02-01',
  report: { student_period: 2, period_end: '2027-12-15', total_hours: 1000 },
} as unknown as FinalReportData

describe('avaliação de desempenho', () => {
  it('template tem só as tags do docgen e nenhum texto de exemplo', () => {
    const template = new Docxtemplater(new PizZip(TEMPLATE), { paragraphLoop: true, linebreaks: true }).getFullText()
    const tags = [...new Set([...template.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]))].sort()
    expect(tags).toEqual(Object.keys(buildEvaluationDocument(data).data).sort())
    for (const s of ['LETRA', 'Clique ou toque aqui', 'Escolher um item', 'número RA', 'Data inicial', 'NOME DO ESTAGIÁRIO']) {
      expect(template).not.toContain(s)
    }
  })

  it('preenche identificação e termo de encerramento; critérios ficam para o supervisor', () => {
    const doc = buildEvaluationDocument(data)
    const text = fillTemplate(TEMPLATE, doc.data).getFullText()
    expect(doc.fileName).toBe('Avaliacao-Desempenho-1200482123099.docx')
    expect(text).toContain('Matrícula: 1200482123099')
    expect(text).toContain('Análise e Desenvolvimento de Sistemas')
    expect(text).toContain('2º ano')
    expect(text).toContain('Nome do supervisor: Sueli Supervisora')
    expect(text).toContain(
      'Declaramos, para os devidos fins, que o aluno Fulano de Tal exerceu todas as atividades de estágio determinadas a ele, no(s) departamento(s) Tecnologia da Informação, durante o período compreendido entre 01/02/2027 e 15/12/2027, totalizando 1000 horas, tendo sido o estágio ____________ (aprovado / reprovado) por esta empresa.',
    )
    expect(text).toContain('Empresa Exemplo Ltda')
  })

  it('só depois do relatório final aprovado', () => {
    expect(() => buildEvaluationDocument({ ...data, status: 'submitted' })).toThrow(/aprovado/)
  })
})
