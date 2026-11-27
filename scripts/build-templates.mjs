// T013. Gera os templates do docgen (templates/*.docx) a partir dos modelos oficiais
// em SDD/Documentação Oficial…/, trocando cada content control (w:sdt) do Word por uma
// tag do docxtemplater, na ordem do documento.
//
// Uso: npm run build:templates
//
// Cada campo é conferido pelo texto de exemplo do modelo ("NOME DA EMPRESA CONCEDENTE",
// "00h00"…): se a Fatec trocar o modelo e a ordem/quantidade de campos mudar, o script
// falha em vez de gerar um template com tags no lugar errado. O resto do documento
// (cláusulas, formatação, proteção de formulário) fica idêntico ao oficial.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'
import PizZip from 'pizzip'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'SDD', 'Documentação Oficial de estágio da fatec mococa', 'Convencional')
const OUT = join(ROOT, 'templates')
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REMOVE_ROW = '§REMOVER-LINHA§'
// Campo de imagem do Word: o content control sai, o desenho de exemplo fica, com
// docPr name="Organograma"; o docgen troca a imagem pela enviada (T033).
const PICTURE = '§IMAGEM§'
export const PICTURE_NAME = 'Organograma'

// ---------------------------------------------------------------- campos
// [texto de exemplo no modelo oficial, conteúdo que substitui o campo]
const TCE_INICIO = [
  ['NOME DA EMPRESA CONCEDENTE', '{concedente_nome}'],
  [null, '{concedente_documento}'], // CNPJ, CPF ou CREA: conferido por variante
  ['ENDEREÇO COMPLETO DA EMPRESA', '{concedente_endereco}'],
  ['NOME DO REPRESENTANTE', '{representante_nome}'],
  ['CARGO OU FUNÇÃO DO REPRESENTANTE', '{representante_cargo}'],
  ['000.000.000-00', '{representante_cpf}'],
  ['NOME DO ESTAGIÁRIO', '{estagiario_nome}'],
  ['00.000.000-0', '{estagiario_rg}'],
  ['ENDEREÇO COMPLETO DO ESTAGIÁRIO', '{estagiario_endereco}'],
  ['MOCOCA', '{estagiario_cidade}'],
  ['Escolher um item.', '{curso}'],
  ['00h00', '{horario_inicio}'],
  ['00h00', '{horario_fim}'],
  ['00h00', '{intervalo_inicio}'],
  ['00h00', '{intervalo_fim}'],
  ['6ª feira (ou sábado)', '{jornada_ultimo_dia}'],
  ['30 (trinta)', '{horas_semanais}'],
  ['__/___/___', '{vigencia_inicio}'],
  ['__/___/___', '{vigencia_fim}'],
]
const TCE_BOLSA = [
  ['0000,00', '{bolsa_valor}'],
  ['tantos reais) e auxílio transporte', '{bolsa_extenso}) e auxílio transporte'],
]
const TCE_FIM = [
  ['0000000000000', '{apolice_numero}'],
  ['NOME DA SEGURADORA', '{seguradora}'],
  ['Mococa/SP', '{local_assinatura}'],
  ['00', '{data_dia}'],
  ['janeiro', '{data_mes}'],
  ['202_', '{data_ano}'],
  ['NOME DO ESTAGIÁRIO', '{estagiario_nome}'],
  ['CONCEDENTE DE ESTÁGIO (nome completo/ carimbo e assinatura)', '{concedente_nome}'],
]
// Bloco de assinatura da instituição: texto fixo no modelo, parametrizado para não
// precisar refazer o template quando o Coordenador de Unidade mudar.
const UNIDADE = [
  ['Adriano Dias de Carvalho', '{unidade_coordenador_nome}'],
  ['024.263.626-85', '{unidade_coordenador_cpf}'],
  ['f120dir@cps.sp.gov.br', '{unidade_coordenador_email}'],
]

const tce = (docExample, withStipend) => {
  const fields = [...TCE_INICIO, ...(withStipend ? TCE_BOLSA : []), ...TCE_FIM]
  fields[1] = [docExample, '{concedente_documento}']
  return { fields, paragraphs: UNIDADE }
}

const X = '__/___/___'
const CLIQUE = 'Clique ou toque aqui para inserir o texto.'
const ESCOLHER = 'Escolher um item.'

const PAE = {
  fields: [
    [CLIQUE, '{estagiario_ra}'],
    [CLIQUE, '{estagiario_nome}'],
    [ESCOLHER, '{curso}'],
    [ESCOLHER, '{semestre}'],
    [CLIQUE, '{estagiario_endereco}'],
    [CLIQUE, '{estagiario_bairro}'],
    [CLIQUE, '{estagiario_telefone}'],
    [CLIQUE, '{estagiario_cep}'],
    [CLIQUE, '{estagiario_cidade}'],
    [ESCOLHER, '{estagiario_uf}'],
    [CLIQUE, '{estagiario_email}'],
    [CLIQUE, '{concedente_nome}'],
    [CLIQUE, '{setor_estagio}'],
    [CLIQUE, '{concedente_endereco}'],
    [CLIQUE, '{concedente_bairro}'],
    [CLIQUE, '{concedente_telefone}'],
    [CLIQUE, '{concedente_cep}'],
    [CLIQUE, '{concedente_cidade}'],
    [ESCOLHER, '{concedente_uf}'],
    [CLIQUE, '{concedente_email}'],
    [CLIQUE, '{concedente_site}'],
    [CLIQUE, '{supervisor_nome}'],
    [CLIQUE, '{supervisor_cargo}'],
    [CLIQUE, '{supervisor_telefone}'],
    [CLIQUE, '{supervisor_email}'],
    ['   ', '{marca_obrigatorio}'],
    ['   ', '{marca_nao_obrigatorio}'],
    [X, '{periodo_previsto_inicio}'],
    [X, '{periodo_previsto_fim}'],
    [CLIQUE, '{bolsa_valor}'],
    ['tantos reais', '{bolsa_extenso}'],
    [X, '{periodo_real_inicio}'],
    [X, '{periodo_real_fim}'],
    [CLIQUE, '{horario_inicio}'],
    [CLIQUE, '{horario_fim}'],
    [CLIQUE, '{intervalo_inicio}'],
    [CLIQUE, '{intervalo_fim}'],
    [CLIQUE, '{jornada_ultimo_dia}'],
    // Cronograma: a 1ª linha vira a linha repetida para cada atividade; as outras 3
    // linhas vazias do modelo saem (o docxtemplater repete a linha inteira).
    [CLIQUE, '{#atividades}{atividade}'],
    [CLIQUE, '{descricao}'],
    [CLIQUE, '{resultado}'],
    [CLIQUE, '{periodo}{/atividades}'],
    ...Array.from({ length: 12 }, () => [CLIQUE, REMOVE_ROW]),
    [CLIQUE, '{concedente_nome}'],
    [X, '{data_definicao_plano}'],
    [CLIQUE, '{estagiario_nome}'],
  ],
  paragraphs: [],
}

// Relatório de Atividades Parcial (T031). A tabela de atividades tem 5 linhas numeradas
// ("1." … "5."): a 1ª vira a linha repetida, com o número em {numero}, e as outras saem.
// A data da declaração da empresa fica em branco no documento, para preencher à mão
// (o rodapé do modelo é cópia do PAE — ver templates/README.md).
const PARCIAL = {
  fields: [
    [CLIQUE, '{estagiario_nome}'],
    ['00000000000000', '{estagiario_ra}'],
    [ESCOLHER, '{curso}'],
    [ESCOLHER, '{semestre}'],
    ['xx horas', '{horas} horas'],
    [X, '{periodo_inicio}'],
    [X, '{periodo_fim}'],
    [CLIQUE, '{contratacao}'],
    [CLIQUE, '{cronograma}'],
    [CLIQUE, '{preparacao}'],
    [CLIQUE, '{#atividades}{atividade}'],
    [CLIQUE, '{comentario}{/atividades}'],
    ...Array.from({ length: 8 }, () => [CLIQUE, REMOVE_ROW]),
    [CLIQUE, '{dificuldades}'],
    [CLIQUE, '{conhecimentos}'],
    [CLIQUE, '{novas_ferramentas}'],
    [CLIQUE, '{outros_comentarios}'],
    ['Nome da Empresa', '{concedente_nome}'],
    [X, X],
    ['NOME DO ESTAGIÁRIO', '{estagiario_nome}'],
  ],
  paragraphs: [],
  numberedLoop: '{#atividades}',
}

// Relatório Final (T033). Datas da capa e da assinatura: data da geração; o "Aceite
// do supervisor da Fatec" e sua data ficam para preencher à mão.
const FINAL = {
  fields: [
    [ESCOLHER, '{curso}'],
    [CLIQUE, '{estagiario_nome}'],
    [CLIQUE, '{concedente_nome}'],
    [CLIQUE, '{setor_estagio}'],
    [CLIQUE, '{supervisor_nome}'],
    [CLIQUE, '{supervisor_cargo}'],
    [CLIQUE, '{coordenador_curso}'],
    ['xx/xx/20xx', '{periodo_inicio}'],
    ['xx/xx/20xx', '{periodo_fim}'],
    ['xx', '{total_horas}'],
    ['MÊS/ANO', '{mes_ano}'],
    [CLIQUE, '{historico_empresa}'],
    [CLIQUE, '{produtos}'],
    [CLIQUE, '{objetivos}'],
    [CLIQUE, '{politica_missao}'],
    [CLIQUE, '{setor_economico}'],
    ['', PICTURE],
    [CLIQUE, '{funcoes_area}'],
    [CLIQUE, '{disciplinas}'],
    [CLIQUE, '{equipamentos}'],
    [CLIQUE, '{outras_descricoes}'],
    [CLIQUE, '{atividades}'],
    [CLIQUE, '{sugestoes}'],
    [CLIQUE, '{conclusao}'],
    ['Mococa/SP', '{local_assinatura}'],
    ['00', '{data_dia}'],
    ['janeiro', '{data_mes}'],
    ['202_', '{data_ano}'],
    ['número RA', '{estagiario_ra}'],
    ['nome completo', '{estagiario_nome}'],
    [ESCOLHER, '{curso}'],
    [ESCOLHER, '{semestre}'],
    ['Local', '{concedente_nome}'],
    ['Local', '{setor_estagio}'],
    ['nome completo', '{supervisor_nome}'],
  ],
  paragraphs: [],
}

// Avaliação de Desempenho do Estagiário (T035). Preenchida à mão pelo supervisor: o
// sistema só traz a identificação e os dados do Termo de Encerramento (do relatório
// final aprovado). Letras, S/N, comentários e o "aprovado/reprovado" saem em branco.
const AVALIACAO = {
  fields: [
    ['número RA', '{estagiario_ra}'],
    ['nome completo', '{estagiario_nome}'],
    [ESCOLHER, '{curso}'],
    [ESCOLHER, '{semestre}'],
    ['Local', '{setor_estagio}'],
    ['nome completo', '{supervisor_nome}'],
    ...Array.from({ length: 12 }, () => ['LETRA', '']),
    [CLIQUE, '{espaco_comentarios}'],
    ...Array.from({ length: 4 }, () => ['LETRA', '']),
    [CLIQUE, '{espaco_expectativas}'],
    ['nome completo', '{estagiario_nome}'],
    ['Local', '{setor_estagio}'],
    ['Data inicial ', '{periodo_inicio} '], // o espaço antes do "e" fica dentro do campo no modelo
    ['Data final', '{periodo_fim}'],
    ['X', '{total_horas}'],
    [CLIQUE, '____________'],
    ['Nome da Empresa', '{concedente_nome}'],
    [X, X],
    ['NOME DO ESTAGIÁRIO', '{estagiario_nome}'],
  ],
  paragraphs: [],
}

const TEMPLATES = {
  'tce-anexo-a.docx': {
    src: 'Modelo ANEXO A - Termo-de-Compromisso-de-Estagio-nao-Obrigatorio-Remunerado-3.docx',
    ...tce('00.000.000/0001-00', true),
  },
  'tce-anexo-b.docx': {
    src: 'Modelo ANEXO B - Termo-de-Compromisso-de-Estagio-Obrigatorio-Remunerado-2.docx',
    ...tce('00.000.000/0001-00', true),
  },
  'tce-anexo-c-cnpj.docx': {
    src: 'Modelo ANEXO C - Termo-de-Compromisso-de-Estagio-Obrigatorio-nao-Remunerado-CNPJ-1.docx',
    ...tce('00.000.000/0001-00', false),
  },
  'tce-anexo-c-cpf.docx': {
    src: 'Modelo ANEXO C - Termo-de-Compromisso-de-Estagio-Obrigatorio-nao-Remunerado.-CPF-1.docx',
    ...tce('000.000.000-00', false),
  },
  'tce-anexo-c-crea.docx': {
    src: 'Modelo ANEXO C - Termo-de-Compromisso-de-Estagio-Obrigatorio-nao-Remunerado-CREA-1.docx',
    ...tce('000000001-0', false),
  },
  'pae-anexo-a1.docx': {
    src: 'Modelo ANEXO A1 - Plano-de-Atividades-de-Estagio-PAE.docx',
    ...PAE,
  },
  'relatorio-parcial.docx': {
    src: 'Modelo Relatorio-de-Atividades-Parcial.docx',
    ...PARCIAL,
  },
  'relatorio-final.docx': {
    src: 'Modelo Relatorio-Final.docx',
    ...FINAL,
  },
  'avaliacao-desempenho.docx': {
    src: 'Modelo Avaliacao-Desempenho-do-Estagiario.docx',
    ...AVALIACAO,
  },
}

// ---------------------------------------------------------------- xml
const els = (node, name) => Array.from(node.getElementsByTagNameNS(W, name))
const textOf = (node) => els(node, 't').map((t) => t.textContent).join('')
const child = (node, name) => Array.from(node.childNodes).find((c) => c.namespaceURI === W && c.localName === name)

/** Campo de imagem: tira o content control e marca o desenho de exemplo pelo nome. */
function unwrapPicture(sdt) {
  const content = child(sdt, 'sdtContent')
  const docPr = content && Array.from(content.getElementsByTagNameNS('*', 'docPr'))[0]
  if (!docPr || !child(child(sdt, 'sdtPr'), 'picture')) throw new Error('campo de imagem fora do padrão')
  docPr.setAttribute('name', PICTURE_NAME)
  docPr.setAttribute('descr', PICTURE_NAME)
  for (const node of Array.from(content.childNodes)) sdt.parentNode.insertBefore(node, sdt)
  sdt.parentNode.removeChild(sdt)
}

/** Troca o content control por um único run com o texto dado, sem o estilo cinza de placeholder. */
function replaceSdt(sdt, text) {
  if (text === PICTURE) return unwrapPicture(sdt)
  const content = child(sdt, 'sdtContent')
  const nodes = content ? Array.from(content.childNodes).filter((c) => c.nodeType === 1) : []
  // Marcas de revisão ortográfica e marcadores não têm conteúdo: podem sair.
  const IGNORABLE = new Set(['proofErr', 'bookmarkStart', 'bookmarkEnd'])
  const runs = nodes.filter((c) => c.localName === 'r')
  if (!runs.length || nodes.some((c) => c.localName !== 'r' && !IGNORABLE.has(c.localName))) {
    throw new Error('content control fora do padrão (esperado: só runs dentro de sdtContent)')
  }
  const run = runs[0]
  // Formatação do conteúdo preenchido: a do sdtPr (é o que o Word aplica quando alguém
  // digita no campo). O run de exemplo pode ter outra (ex.: 12 pt cinza no "Escolher
  // um item."), que não deve passar para o documento gerado.
  const fillRPr = child(child(sdt, 'sdtPr') ?? sdt, 'rPr')
  const oldRPr = child(run, 'rPr')
  if (fillRPr) {
    if (oldRPr) run.removeChild(oldRPr)
    run.insertBefore(fillRPr.cloneNode(true), run.firstChild)
  }
  const rPr = child(run, 'rPr')
  const rStyle = rPr && child(rPr, 'rStyle')
  if (rStyle && /reservado|placeholder/i.test(rStyle.getAttributeNS(W, 'val'))) rPr.removeChild(rStyle)
  for (const c of Array.from(run.childNodes)) if (c.localName !== 'rPr') run.removeChild(c)
  const t = run.ownerDocument.createElementNS(W, 'w:t')
  t.setAttribute('xml:space', 'preserve')
  t.appendChild(run.ownerDocument.createTextNode(text))
  run.appendChild(t)
  sdt.parentNode.insertBefore(run, sdt)
  sdt.parentNode.removeChild(sdt)
}

/** Parágrafo cujo texto inteiro é `from` passa a ter só `to` (no 1º run). */
function replaceParagraph(doc, from, to) {
  const ps = els(doc, 'p').filter((p) => textOf(p).trim() === from)
  if (ps.length === 0) throw new Error(`parágrafo não encontrado: «${from}»`)
  for (const p of ps) {
    const ts = els(p, 't')
    ts.forEach((t, i) => (t.textContent = i === 0 ? to : ''))
  }
}

function build(name, spec) {
  const zip = new PizZip(readFileSync(join(SRC, spec.src)))
  const doc = new DOMParser().parseFromString(zip.file('word/document.xml').asText(), 'text/xml')
  const sdts = els(doc, 'sdt')
  if (sdts.length !== spec.fields.length) {
    throw new Error(`${name}: ${sdts.length} campos no modelo, ${spec.fields.length} esperados`)
  }
  sdts.forEach((sdt, i) => {
    const [expected, replacement] = spec.fields[i]
    const actual = textOf(child(sdt, 'sdtContent'))
    if (expected !== null && actual !== expected) {
      throw new Error(`${name}: campo ${i} deveria ser «${expected}», mas o modelo tem «${actual}»`)
    }
    replaceSdt(sdt, replacement)
  })
  for (const [from, to] of spec.paragraphs) replaceParagraph(doc, from, to)
  for (const tr of els(doc, 'tr')) if (textOf(tr).includes(REMOVE_ROW)) tr.parentNode.removeChild(tr)
  if (spec.numberedLoop) {
    const row = els(doc, 'tr').find((tr) => textOf(tr).includes(spec.numberedLoop))
    const num = row && els(row, 't').find((t) => /^\d+\.$/.test(t.textContent))
    if (!num) throw new Error(`${name}: número da linha repetida não encontrado`)
    num.textContent = '{numero}.'
  }

  const xml = new XMLSerializer().serializeToString(doc)
  if (xml.includes(REMOVE_ROW)) throw new Error(`${name}: sobrou marcador de linha a remover`)
  zip.file('word/document.xml', xml)
  writeFileSync(join(OUT, name), zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }))
  console.log(`ok  templates/${name}  (${spec.fields.length} campos)`)
}

mkdirSync(OUT, { recursive: true })
for (const [name, spec] of Object.entries(TEMPLATES)) build(name, spec)
