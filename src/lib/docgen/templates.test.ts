// T013: os templates gerados por scripts/build-templates.mjs precisam abrir no
// docxtemplater, ter exatamente as tags esperadas e não conter mais nenhum texto de
// exemplo dos modelos oficiais. Dados abaixo são fictícios.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'

const TEMPLATES_DIR = new URL('../../../templates/', import.meta.url)

const TCE_DATA = {
  concedente_nome: 'Empresa Exemplo Ltda',
  concedente_documento: '11.222.333/0001-44',
  concedente_endereco: 'Rua das Flores, 100 – Centro – Mococa/SP',
  representante_nome: 'Carla Representante',
  representante_cargo: 'Gerente de RH',
  representante_cpf: '111.222.333-44',
  estagiario_nome: 'Fulano de Tal',
  estagiario_rg: '12.345.678-9',
  estagiario_endereco: 'Av. Brasil, 200 – Jd. América',
  estagiario_cidade: 'Mococa',
  curso: 'Análise e Desenvolvimento de Sistemas',
  horario_inicio: '08h00',
  horario_fim: '14h00',
  intervalo_inicio: '11h00',
  intervalo_fim: '11h15',
  jornada_ultimo_dia: '6ª feira',
  horas_semanais: '30 (trinta)',
  vigencia_inicio: '01/02/2027',
  vigencia_fim: '31/07/2027',
  bolsa_valor: '1.200,00',
  bolsa_extenso: 'mil e duzentos reais',
  apolice_numero: 'AP-998877',
  seguradora: 'Seguradora Exemplo S.A.',
  local_assinatura: 'Mococa/SP',
  data_dia: '25',
  data_mes: 'janeiro',
  data_ano: '2027',
  unidade_coordenador_nome: 'Coordenador Exemplo',
  unidade_coordenador_cpf: '000.111.222-33',
  unidade_coordenador_email: 'f120dir@cps.sp.gov.br',
}
const { bolsa_valor: _v, bolsa_extenso: _e, ...TCE_SEM_BOLSA } = TCE_DATA

const PAE_DATA = {
  estagiario_ra: '1200482123099',
  estagiario_nome: 'Fulano de Tal',
  curso: 'Análise e Desenvolvimento de Sistemas',
  semestre: '4º',
  estagiario_endereco: 'Av. Brasil, 200',
  estagiario_bairro: 'Jd. América',
  estagiario_telefone: '(19) 99999-0000',
  estagiario_cep: '13730-000',
  estagiario_cidade: 'Mococa',
  estagiario_uf: 'SP',
  estagiario_email: 'fulano@aluno.cps.sp.gov.br',
  concedente_nome: 'Empresa Exemplo Ltda',
  setor_estagio: 'Tecnologia da Informação',
  concedente_endereco: 'Rua das Flores, 100',
  concedente_bairro: 'Centro',
  concedente_telefone: '(19) 3656-0000',
  concedente_cep: '13730-001',
  concedente_cidade: 'Mococa',
  concedente_uf: 'SP',
  concedente_email: 'contato@exemplo.com.br',
  concedente_site: 'www.exemplo.com.br',
  supervisor_nome: 'Sueli Supervisora',
  supervisor_cargo: 'Analista Sênior',
  supervisor_telefone: '(19) 3656-0001',
  supervisor_email: 'sueli@exemplo.com.br',
  marca_obrigatorio: ' X ',
  marca_nao_obrigatorio: '   ',
  periodo_previsto_inicio: '01/02/2027',
  periodo_previsto_fim: '31/07/2027',
  bolsa_valor: '1.200,00',
  bolsa_extenso: 'mil e duzentos reais',
  periodo_real_inicio: '',
  periodo_real_fim: '',
  horario_inicio: '08h00',
  horario_fim: '14h00',
  intervalo_inicio: '11h00',
  intervalo_fim: '11h15',
  jornada_ultimo_dia: '6ª feira',
  atividades: [
    { atividade: 'Levantamento', descricao: 'Entrevistas com usuários', resultado: 'Requisitos', periodo: 'fev/2027' },
    { atividade: 'Desenvolvimento', descricao: 'Telas do sistema', resultado: 'Protótipo', periodo: 'mar–abr/2027' },
    { atividade: 'Testes', descricao: 'Testes com usuários', resultado: 'Relatório', periodo: 'mai/2027' },
    { atividade: 'Implantação', descricao: 'Treinamento', resultado: 'Sistema em uso', periodo: 'jun/2027' },
    { atividade: 'Documentação', descricao: 'Manual', resultado: 'Manual entregue', periodo: 'jul/2027' },
  ],
  data_definicao_plano: '20/01/2027',
}

/** Textos de exemplo/instrução dos modelos que não podem sobrar no template. */
const SOBRAS = ['Clique ou toque aqui', 'Escolher um item', 'NOME DA', 'ENDEREÇO COMPLETO', '00h00', '0000', 'tantos reais', '202_', 'Adriano']

function render(file: string, data: Record<string, unknown>) {
  const zip = new PizZip(readFileSync(new URL(file, TEMPLATES_DIR)))
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    // Tag sem valor = erro: o docgen nunca deve gerar documento com campo faltando.
    nullGetter: (part) => {
      if (!part.module) throw new Error(`tag sem valor: ${part.value}`)
      return ''
    },
  })
  // Antes de preencher, o texto ainda tem as tags: {nome}, {#loop}, {/loop}.
  const template = doc.getFullText()
  const tags = [...new Set([...template.matchAll(/\{[#/]?([a-z_]+)\}/g)].map((m) => m[1]))].sort()
  doc.render(data)
  return { text: doc.getFullText(), tags, template }
}

/** Chaves que o template deve consumir: as do objeto + as dos itens de listas (loops). */
const expectedTags = (data: Record<string, unknown>) =>
  [
    ...new Set([
      ...Object.keys(data),
      ...Object.values(data).flatMap((v) => (Array.isArray(v) && v[0] ? Object.keys(v[0]) : [])),
    ]),
  ].sort()

const CASES: [string, Record<string, unknown>, string][] = [
  ['tce-anexo-a.docx', TCE_DATA, 'NÃO OBRIGATÓRIO (REMUNERADO)'],
  ['tce-anexo-b.docx', TCE_DATA, 'OBRIGATÓRIO REMUNERADO'],
  ['tce-anexo-c-cnpj.docx', TCE_SEM_BOLSA, 'inscrita no CNPJ sob o nº 11.222.333/0001-44'],
  ['tce-anexo-c-cpf.docx', TCE_SEM_BOLSA, 'inscrita no CPF sob o nº 11.222.333/0001-44'],
  ['tce-anexo-c-crea.docx', TCE_SEM_BOLSA, 'inscrita no CREA sob o nº 11.222.333/0001-44'],
  ['pae-anexo-a1.docx', PAE_DATA, 'Plano de Atividades de Estágio (PAE)'],
]

describe.each(CASES)('template %s', (file, data, marker) => {
  const { text, tags, template } = render(file, data)

  it('tem exatamente as tags que o docgen fornece', () => {
    expect(tags).toEqual(expectedTags(data))
  })

  it('preenche os campos e mantém o texto oficial', () => {
    expect(text).toContain(marker)
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string' && value.trim().length > 3) expect(text, key).toContain(value)
    }
    expect(text).not.toContain('{')
  })

  it('não sobra texto de exemplo do modelo oficial', () => {
    for (const s of SOBRAS) expect(template).not.toContain(s)
  })
})

it('PAE repete a linha do cronograma para cada atividade', () => {
  const { text } = render('pae-anexo-a1.docx', PAE_DATA)
  for (const a of PAE_DATA.atividades) expect(text).toContain(`${a.atividade}${a.descricao}${a.resultado}${a.periodo}`)
})

it('TCE A/B citam bolsa e auxílio transporte; C cita a carga horária do curso', () => {
  expect(render('tce-anexo-a.docx', TCE_DATA).text).toContain('R$ 1.200,00 (mil e duzentos reais) e auxílio transporte')
  expect(render('tce-anexo-c-cnpj.docx', TCE_SEM_BOLSA).text).toContain('vinculada à carga horária de Estágio do Projeto Pedagógico')
})
