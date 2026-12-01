// T013. Gera os templates do docgen (templates/*.docx) a partir dos modelos oficiais
// (TATCE e RTCE, sem modelo oficial, são reconstruídos: ver COMPOSED)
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
const SRC_EQ = join(ROOT, 'SDD', 'Documentação Oficial de estágio da fatec mococa', 'Por Equivalência')
const OUT = join(ROOT, 'templates')
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REMOVE_ROW = '§REMOVER-LINHA§'
const REMOVE_PARA = '§REMOVER-PARÁGRAFO§'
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
  // Assinatura da concedente: quem assina é o representante legal (spec §8, 2026-11-28).
  ['CONCEDENTE DE ESTÁGIO (nome completo/ carimbo e assinatura)', '{representante_nome}'],
]
// Bloco de assinatura da instituição: texto fixo no modelo, parametrizado para não
// precisar refazer o template quando o Coordenador de Unidade mudar.
const UNIDADE = [
  ['Adriano Dias de Carvalho', '{unidade_coordenador_nome}'],
  ['024.263.626-85', '{unidade_coordenador_cpf}'],
  ['f120dir@cps.sp.gov.br', '{unidade_coordenador_email}'],
]

// Rótulo embaixo do nome em cada coluna da tabela de assinaturas (a 3ª já traz
// "Coordenador de Unidade" no modelo). spec §8, 2026-11-28.
const TCE_SIGNATURE_LABELS = { table: '{unidade_coordenador_nome}', labels: ['ESTAGIÁRIO', 'CONCEDENTE DE ESTÁGIO'] }

const tce = (docExample, withStipend) => {
  const fields = [...TCE_INICIO, ...(withStipend ? TCE_BOLSA : []), ...TCE_FIM]
  fields[1] = [docExample, '{concedente_documento}']
  return { fields, paragraphs: UNIDADE, signatureLabels: TCE_SIGNATURE_LABELS }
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

// Ficha "Processo de Equivalência a Estágio Supervisionado" (T053). Os 8 "X" saem dos
// anexos enviados; o bloco da decisão não tem campos no modelo: os parênteses e o
// "___ horas" viram tags (spec §8, "Equivalência", 2026-11-29).
const EQ_FICHA = {
  dir: SRC_EQ,
  fields: [
    [CLIQUE, '{estagiario_nome}'],
    [CLIQUE, '{estagiario_ra}'],
    [ESCOLHER, '{curso}'],
    [ESCOLHER, '{semestre}'],
    ['-', '{x_ctps}'],
    ['-', '{x_contrato_social}'],
    ['-', '{x_declaracao}'],
    ['-', '{x_mei}'],
    ['-', '{x_contrato_servicos}'],
    ['-', '{x_autonomo}'],
    ['-', '{x_rpa}'],
    ['-', '{x_relatorio_final}'],
    [CLIQUE, '{observacoes}'],
    ['Mococa/SP', '{local_assinatura}'],
    ['00', '{data_dia}'],
    ['janeiro', '{data_mes}'],
    ['202_', '{data_ano}'],
    ['NOME DO ESTAGIÁRIO', '{estagiario_nome}'],
  ],
  paragraphs: [
    ['(    ) Equivalentes à carga horária total do Estágio Curricular Supervisionado Obrigatório.',
      '( {x_total} ) Equivalentes à carga horária total do Estágio Curricular Supervisionado Obrigatório.'],
    ['(    ) Equivalentes a parte da carga horária total do Estágio Curricular Supervisionado.',
      '( {x_parcial} ) Equivalentes a parte da carga horária total do Estágio Curricular Supervisionado.'],
    ['Obrigatório, devendo o(a) aluno(a) cumprir ainda ___ horas.',
      '      Obrigatório, devendo o(a) aluno(a) cumprir ainda {horas_restantes} horas.'],
    ['(    ) Não equivalentes ao Estágio Curricular Supervisionado, pelo(s) motivo(s):',
      '( {x_nao} ) Não equivalentes ao Estágio Curricular Supervisionado, pelo(s) motivo(s): {motivo}'],
  ],
}

// Declaração de vínculo (T051/T052): as 5 linhas de atividade viram um laço de 2 a 20
// (parágrafos {#atividades} / linha / {/atividades}; as 2 últimas saem). A data e os
// carimbos ficam para a empresa (ou o contador) preencher.
const EQ_ATIVIDADE = (n) => `ATIVIDADE 00${n}: Descrição da atividade`
const EQ_DECLARACAO = {
  dir: SRC_EQ,
  fields: [
    ['NOME COMPLETO DO ALUNO', '{estagiario_nome}'],
    ['XX.XXX.XXX-X', '{estagiario_rg}'],
    ['funcionário(a)', '{vinculo}'],
    ['digitar data de admissão', '{admissao}'],
    [CLIQUE, '{funcao}'],
    ['__/__/20__', '{periodo_inicio}'],
    ['__/__/20__', '{periodo_fim}'],
    ['NOME COMPLETO DO ALUNO', '{estagiario_nome}'],
    [EQ_ATIVIDADE(1), '{#atividades}'],
    [EQ_ATIVIDADE(2), 'ATIVIDADE {numero}: {descricao}'],
    [EQ_ATIVIDADE(3), '{/atividades}'],
    [EQ_ATIVIDADE(4), REMOVE_PARA],
    [EQ_ATIVIDADE(5), REMOVE_PARA],
    ['Mococa/SP', '{local_assinatura}'],
    ['00', '{data_dia}'],
    ['janeiro', '{data_mes}'],
    ['202_', '{data_ano}'],
    ['NOME COMPLETO E ASSINATURA DA ENTIDADE CONCEDENTE', '{assinante_nome}'],
    ['[Carimbo da pessoa que assinou]', '{carimbo_assinante}'],
    ['Incluir aqui o carimbo contendo CNPJ da entidade CONCEDENTE', '{carimbo_cnpj}'],
  ],
  paragraphs: [['Responsável pelo estágio na empresa', '{assinante_funcao}']],
  loopParagraphs: ['{#atividades}', '{/atividades}'],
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
  'equivalencia-ficha.docx': {
    src: 'Modelo Processo-de-Validacao-de-Equivalencia.docx',
    ...EQ_FICHA,
  },
  'equivalencia-declaracao.docx': {
    src: 'Modelo Declaracao-Vinculo-Equivalencia.docx',
    ...EQ_DECLARACAO,
  },
}

// ---------------------------------------------------------------- termos reconstruídos (T040)
// TATCE e RTCE não têm modelo oficial: o texto é reconstruído a partir da estrutura dos
// exemplares em Convencional/obs/ (nenhum dado pessoal deles é usado) e montado sobre o
// TCE Anexo B, para herdar página, margens e fonte (Arial 10). templates/README.md.
const BASE_TERMO = 'Modelo ANEXO B - Termo-de-Compromisso-de-Estagio-Obrigatorio-Remunerado-2.docx'

const xmlText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const B = (t) => ({ t, b: true })
const BU = (t) => ({ t, b: true, u: true })
function run(r, size) {
  const { t, b, u } = typeof r === 'string' ? { t: r } : r
  const rPr = `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${b ? '<w:b/><w:bCs/>' : ''}${u ? '<w:u w:val="single"/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`
  return `<w:r>${rPr}<w:t xml:space="preserve">${xmlText(t)}</w:t></w:r>`
}
/** Parágrafo: alinhamento, espaço depois (twips), recuo da 1ª linha ou marcador. */
function P(runs, { align = 'both', after = 160, size = 20, firstLine = 0, bullet = false, keepNext = false } = {}) {
  const ind = bullet ? '<w:ind w:left="567" w:hanging="283"/>' : firstLine ? `<w:ind w:firstLine="${firstLine}"/>` : ''
  const pPr = `<w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:spacing w:after="${after}" w:line="276" w:lineRule="auto"/>${ind}<w:jc w:val="${align}"/></w:pPr>`
  return `<w:p>${pPr}${(bullet ? ['•\t', ...runs] : runs).map((r) => run(r, size)).join('')}</w:p>`
}
/** Parágrafo só com a tag de abertura/fechamento de seção (some no documento: paragraphLoop). */
const TAG = (tag) => P([tag], { after: 0 })
const H = (t) => P([B(t)], { after: 120, keepNext: true })
// keepWithNext: segura o bloco na mesma página do seguinte (assinaturas juntas).
const SIGN = (label, name, keepWithNext = false) =>
  P(['_______________________________________'], { align: 'center', after: 0, keepNext: true }) +
  P([B(label)], { align: 'center', after: 0, keepNext: true }) +
  P([name], { align: 'center', after: 480, keepNext: keepWithNext })

const TATCE_BODY = [
  P([B('{titulo}')], { align: 'center', after: 0, size: 22 }),
  P([B('(Lei nº 11.788/08)')], { align: 'center', after: 360, size: 16 }),
  P(['Pelo presente instrumento particular, de um lado:']),
  P([B('CONCEDENTE: {concedente_nome}'), ', {concedente_qualificacao} ', B('{concedente_documento}'),
    ', com sede na {concedente_endereco}, neste ato representada por ', B('{representante_nome}'),
    ', inscrito(a) no CPF sob o nº ', B('{representante_cpf}'), ';'], { bullet: true }),
  P([B('ESTAGIÁRIO(A): {estagiario_nome}'), ', inscrito(a) no CPF sob o nº ', B('{estagiario_cpf}'),
    ', regularmente matriculado(a) no Curso Superior de Tecnologia em {curso} da ', B('FATEC MÁRIO ROBERTSON DE SYLOS FILHO'), ';'],
  { bullet: true }),
  P([B('INSTITUIÇÃO DE ENSINO (INTERVENIENTE): FACULDADE DE TECNOLOGIA DE MOCOCA – FATEC MÁRIO ROBERTSON DE SYLOS FILHO'),
    ', mantida pelo Centro Estadual de Educação Tecnológica Paula Souza (CEETEPS);'], { bullet: true }),
  P(['Resolvem celebrar o presente ', B('TERMO ADITIVO AO TERMO DE COMPROMISSO DE ESTÁGIO'),
    ' firmado em {tce_assinado_em}, mediante as cláusulas e condições seguintes:']),
  H('CLÁUSULA 1ª – DO OBJETO'),
  P(['O presente Termo Aditivo tem por objeto {objeto}.']),
  H('CLÁUSULA 2ª – DA NOVA VIGÊNCIA'),
  P(['A vigência do Termo de Compromisso de Estágio fica renovada pelo período de ', B('{vigencia_inicio} a {vigencia_fim}'),
    ', substituindo integralmente a vigência pactuada no termo original, observados os limites legais e o regulamento da Instituição de Ensino.']),
  TAG('{#tem_apolice}'),
  H('CLÁUSULA {clausula_apolice} – DA APÓLICE DE SEGURO'),
  P(['Para fins de cumprimento do inciso IV do art. 9º da Lei nº 11.788/08, fica registrado que a nova apólice de seguro contra acidentes pessoais em favor do ESTAGIÁRIO é a de ',
    B('nº {apolice_numero}'), ', emitida pela Seguradora ', B('{seguradora}'), ', com cobertura válida por todo o período do estágio.']),
  TAG('{/tem_apolice}'),
  TAG('{#tem_retificacao}'),
  H('CLÁUSULA {clausula_retificacao} – DA RETIFICAÇÃO {retificacao_titulo}'),
  P(['Fica expressamente retificado o valor constante no instrumento original decorrente de mero erro material/digitação. O valor correto e efetivamente ajustado entre as partes, desde o início, é:']),
  TAG('{#valores}'),
  P([B('{rotulo}:'), ' R$ {valor} ({extenso}){sufixo}'], { bullet: true, after: 80 }),
  TAG('{/valores}'),
  P([B('Parágrafo único:'), ' A presente retificação possui caráter exclusivamente corretivo e declaratório de erro material, não constituindo redução salarial ou supressão de benefício pactuado.']),
  TAG('{/tem_retificacao}'),
  H('CLÁUSULA {clausula_ratificacao} – DA RATIFICAÇÃO'),
  P(['Permanecem inalteradas, válidas e em pleno vigor todas as demais cláusulas e condições do Termo de Compromisso de Estágio original que não conflitarem com este Termo Aditivo.']),
  H('CLÁUSULA {clausula_integracao} – DA INTEGRAÇÃO'),
  P(['O presente Termo Aditivo passa a integrar o Termo de Compromisso de Estágio original para todos os efeitos de direito.']),
  P(['E, por estarem de pleno acordo, as partes assinam o presente instrumento em ', B('3 (três) vias'),
    ' de igual teor e forma, destinando-se uma para cada signatário.'], { keepNext: true }),
  P(['{local_assinatura}, {data_extenso}.'], { align: 'center', after: 720, keepNext: true }),
  SIGN('CONCEDENTE DE ESTÁGIO', '{representante_nome} (carimbo e assinatura)', true),
  SIGN('ESTAGIÁRIO(A)', '{estagiario_nome}', true),
  SIGN('PROFESSOR RESPONSÁVEL', '{unidade_coordenador_nome} – Coordenador de Unidade'),
]

const RTCE_BODY = [
  P([BU('RESCISÃO DE TERMO DE COMPROMISSO DE ESTÁGIO')], { align: 'center', after: 480, size: 22 }),
  P(['{local_assinatura}, {data_extenso}.'], { align: 'right', after: 480 }),
  P(['Comunicamos que a partir de ', B('{rescisao_data}'), ' fica rescindido o Termo de Compromisso de Estágio firmado na data de ',
    B('{tce_assinado_em}'), ' entre a concedente ', B('{concedente_nome}'), ', {concedente_documento_rotulo} ', B('{concedente_documento}'),
    ', e o(a) estagiário(a) ', B('{estagiario_nome}'), ', RG nº ', B('{estagiario_rg}'),
    ', regularmente matriculado(a) no Curso Superior de Tecnologia em ', B('{curso}'), ' sob a matrícula nº ', B('{estagiario_ra}'),
    ', com interveniência da ', B('Faculdade de Tecnologia de Mococa – FATEC'), '.'], { firstLine: 709, after: 240 }),
  P(['Informamos que o referido estágio foi rescindido na supracitada data pelo seguinte motivo:'], { firstLine: 709, after: 240 }),
  P(['( {x_clt} ) Contratação do estagiário em regime CLT'], { after: 60 }),
  P(['( {x_empresa} ) Por iniciativa da empresa'], { after: 60 }),
  P(['( {x_matricula} ) Situação irregular de matrícula do estudante'], { after: 60 }),
  P(['( {x_estudante} ) Por iniciativa do estudante'], { after: 360 }),
  P(['E por estarem de inteiro e comum acordo com as condições e dizeres desta Rescisão, as partes assinam-na em 03 (três) vias de igual teor, cabendo a 1ª à Unidade Concedente, a 2ª ao(à) estagiário(a) e a 3ª à Instituição de Ensino.'],
  { firstLine: 709, after: 720 }),
  SIGN('INSTITUIÇÃO DE ENSINO', '{unidade_coordenador_nome} – Coordenador de Unidade'),
  SIGN('CONCEDENTE', '{concedente_nome}'),
  SIGN('ESTAGIÁRIO(A)', '{estagiario_nome}'),
]

const COMPOSED = {
  'tatce.docx': TATCE_BODY,
  'rtce.docx': RTCE_BODY,
}

/** Troca o corpo do modelo-base pelos parágrafos dados (mantém a seção: página e margens). */
function buildComposed(name, body) {
  const zip = new PizZip(readFileSync(join(SRC, BASE_TERMO)))
  const xml = zip.file('word/document.xml').asText()
  const start = xml.indexOf('<w:body>') + '<w:body>'.length
  const sect = xml.lastIndexOf('<w:sectPr')
  if (start < 8 || sect < start) throw new Error(`${name}: corpo do modelo-base fora do padrão`)
  const out = xml.slice(0, start) + body.join('') + xml.slice(sect)
  new DOMParser().parseFromString(out, 'text/xml') // falha cedo se o XML ficar inválido
  zip.file('word/document.xml', out)
  writeFileSync(join(OUT, name), zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }))
  console.log(`ok  templates/${name}  (reconstruído)`)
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

/**
 * Tabela de assinaturas (a que contém `table`): em cada coluna da 1ª linha, repete o
 * parágrafo do nome com o rótulo dado logo abaixo, com a mesma formatação.
 */
function addSignatureLabels(doc, name, { table, labels }) {
  const tbl = els(doc, 'tbl').find((t) => textOf(t).includes(table))
  const cells = tbl && els(els(tbl, 'tr')[0], 'tc')
  if (!cells || cells.length < labels.length) throw new Error(`${name}: tabela de assinaturas fora do padrão`)
  labels.forEach((label, i) => {
    const p = els(cells[i], 'p')[0]
    const copy = p.cloneNode(true)
    const ts = els(copy, 't')
    if (!ts.length) throw new Error(`${name}: coluna ${i} da tabela de assinaturas sem texto`)
    ts.forEach((t, k) => (t.textContent = k === 0 ? label : ''))
    p.parentNode.insertBefore(copy, p.nextSibling)
  })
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
  const zip = new PizZip(readFileSync(join(spec.dir ?? SRC, spec.src)))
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
  if (spec.signatureLabels) addSignatureLabels(doc, name, spec.signatureLabels)
  for (const tr of els(doc, 'tr')) if (textOf(tr).includes(REMOVE_ROW)) tr.parentNode.removeChild(tr)
  for (const p of els(doc, 'p')) if (textOf(p).includes(REMOVE_PARA)) p.parentNode.removeChild(p)
  // Parágrafo de abertura/fechamento de laço: só a tag (o docxtemplater some com ele).
  for (const tag of spec.loopParagraphs ?? []) {
    const p = els(doc, 'p').find((q) => textOf(q).includes(tag))
    if (!p) throw new Error(`${name}: parágrafo do laço ${tag} não encontrado`)
    for (const t of els(p, 't')) if (t.textContent !== tag) t.textContent = ''
  }
  if (spec.numberedLoop) {
    const row = els(doc, 'tr').find((tr) => textOf(tr).includes(spec.numberedLoop))
    const num = row && els(row, 't').find((t) => /^\d+\.$/.test(t.textContent))
    if (!num) throw new Error(`${name}: número da linha repetida não encontrado`)
    num.textContent = '{numero}.'
  }

  const xml = new XMLSerializer().serializeToString(doc)
  if (xml.includes(REMOVE_ROW) || xml.includes(REMOVE_PARA)) throw new Error(`${name}: sobrou marcador de linha/parágrafo a remover`)
  zip.file('word/document.xml', xml)
  writeFileSync(join(OUT, name), zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }))
  console.log(`ok  templates/${name}  (${spec.fields.length} campos)`)
}

mkdirSync(OUT, { recursive: true })
for (const [name, spec] of Object.entries(TEMPLATES)) build(name, spec)
for (const [name, body] of Object.entries(COMPOSED)) buildComposed(name, body)
