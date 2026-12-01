// Gera as imagens das páginas do TCE, do PAE, do Relatório Parcial, do Termo Aditivo, do Relatório
// Final e da Avaliação de Desempenho usadas nos guias ilustrados (src/features/guides/img/*.jpg), a partir dos templates do sistema
// preenchidos com DADOS FICTÍCIOS. Rode de novo quando os templates mudarem (npm run build:templates).
//
// Uso: npm run build:guide-images
// Requer LibreOffice (soffice) e Python com PyMuPDF (pip install pymupdf).
// Os destaques dos guias (DeliveryGuide, PartialReportGuide, AmendmentGuide, FinalReportGuide) usam posições em % da página: se o layout
// do template mudar, confira as caixas de assinatura.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src', 'features', 'guides', 'img')

const TCE = {
  concedente_nome: 'EMPRESA EXEMPLO LTDA', concedente_documento: '11.222.333/0001-44',
  concedente_endereco: 'RUA DAS FLORES, 100 – CENTRO – MOCOCA/SP', representante_nome: 'CARLA REPRESENTANTE',
  representante_cargo: 'GERENTE DE RH', representante_cpf: '111.222.333-44', estagiario_nome: 'MARIA EXEMPLO DA SILVA',
  estagiario_rg: '12.345.678-9', estagiario_endereco: 'AV. BRASIL, 200 – JD. AMÉRICA', estagiario_cidade: 'MOCOCA',
  curso: 'Análise e Desenvolvimento de Sistemas', horario_inicio: '08h00', horario_fim: '14h00', intervalo_inicio: '11h00',
  intervalo_fim: '11h15', jornada_ultimo_dia: '6ª feira', horas_semanais: '30 (trinta)', vigencia_inicio: '01/02/2027',
  vigencia_fim: '31/07/2027', bolsa_valor: '1.200,00', bolsa_extenso: 'mil e duzentos reais', apolice_numero: 'AP-998877',
  seguradora: 'SEGURADORA EXEMPLO S.A.', local_assinatura: 'Mococa/SP', data_dia: '25', data_mes: 'janeiro', data_ano: '2027',
  unidade_coordenador_nome: 'NOME DO COORDENADOR DE UNIDADE', unidade_coordenador_cpf: '000.000.000-00',
  unidade_coordenador_email: 'coordenacao@exemplo.edu.br',
}
const PAE = {
  estagiario_ra: '0000000000000', estagiario_nome: 'MARIA EXEMPLO DA SILVA', curso: 'Análise e Desenvolvimento de Sistemas',
  semestre: '4º', estagiario_endereco: 'AV. BRASIL, 200', estagiario_bairro: 'JD. AMÉRICA', estagiario_telefone: '(19) 99999-0000',
  estagiario_cep: '13730-000', estagiario_cidade: 'MOCOCA', estagiario_uf: 'SP', estagiario_email: 'maria@exemplo.com.br',
  concedente_nome: 'EMPRESA EXEMPLO LTDA', setor_estagio: 'TECNOLOGIA DA INFORMAÇÃO', concedente_endereco: 'RUA DAS FLORES, 100',
  concedente_bairro: 'CENTRO', concedente_telefone: '(19) 3656-0000', concedente_cep: '13730-001', concedente_cidade: 'MOCOCA',
  concedente_uf: 'SP', concedente_email: 'contato@exemplo.com.br', concedente_site: 'www.exemplo.com.br',
  supervisor_nome: 'SUELI SUPERVISORA', supervisor_cargo: 'ANALISTA SÊNIOR', supervisor_telefone: '(19) 3656-0001',
  supervisor_email: 'sueli@exemplo.com.br', marca_obrigatorio: ' X ', marca_nao_obrigatorio: '   ',
  periodo_previsto_inicio: '01/02/2027', periodo_previsto_fim: '31/07/2027', bolsa_valor: '1.200,00',
  bolsa_extenso: 'mil e duzentos reais', periodo_real_inicio: '', periodo_real_fim: '', horario_inicio: '08h00',
  horario_fim: '14h00', intervalo_inicio: '11h00', intervalo_fim: '11h15', jornada_ultimo_dia: '6ª feira',
  atividades: [
    { atividade: 'Levantamento', descricao: 'Entrevistas com usuários', resultado: 'Requisitos', periodo: 'fev/2027' },
    { atividade: 'Desenvolvimento', descricao: 'Telas do sistema', resultado: 'Protótipo', periodo: 'mar–abr/2027' },
    { atividade: 'Testes', descricao: 'Testes com usuários', resultado: 'Relatório', periodo: 'mai/2027' },
    { atividade: 'Implantação', descricao: 'Treinamento', resultado: 'Sistema em uso', periodo: 'jun/2027' },
  ],
  data_definicao_plano: '20/01/2027',
}
const RP = {
  estagiario_nome: 'MARIA EXEMPLO DA SILVA', estagiario_ra: '0000000000000', curso: 'Análise e Desenvolvimento de Sistemas',
  semestre: '5º', horas: '600', periodo_inicio: '01/02/2027', periodo_fim: '31/07/2027',
  contratacao:
    'Soube da vaga por um colega de sala. Enviei meu currículo por e-mail, fiz uma entrevista com a supervisora do setor e, uma semana depois, conversei com o RH, que explicou as regras do estágio.',
  cronograma:
    'O levantamento de requisitos e o desenvolvimento das telas seguiram o prazo previsto. Os testes com usuários começaram duas semanas depois do planejado, porque antes precisei aprender a ferramenta de testes da empresa.',
  preparacao:
    'Na primeira semana participei da integração da empresa e a supervisora me acompanhou nas rotinas do setor. Também revisei por conta própria o conteúdo de banco de dados do curso.',
  atividades: [
    { numero: '1', atividade: 'Levantamento de requisitos', comentario: 'Entrevistas com os usuários do setor financeiro para entender as rotinas e registrar as necessidades.' },
    { numero: '2', atividade: 'Desenvolvimento de telas', comentario: 'Criação das telas de cadastro e de consulta, revisadas semanalmente com a supervisora.' },
    { numero: '3', atividade: 'Testes com usuários', comentario: 'Acompanhamento dos usuários usando o sistema e registro dos problemas encontrados.' },
    { numero: '4', atividade: 'Documentação', comentario: 'Elaboração do manual de uso do sistema para os novos funcionários.' },
  ],
  dificuldades:
    'No início tive dificuldade com o sistema interno de controle de versões. Pedi uma explicação à supervisora, anotei o passo a passo e em duas semanas já trabalhava sozinha.',
  conhecimentos:
    'Usei o que aprendi em Banco de Dados para modelar as tabelas do sistema e o conteúdo de Engenharia de Software para organizar os requisitos levantados com os usuários.',
  novas_ferramentas:
    'Conheci a ferramenta de gestão de tarefas da equipe e as reuniões diárias de acompanhamento, que eu não tinha visto no curso.',
  outros_comentarios: '—',
  concedente_nome: 'EMPRESA EXEMPLO LTDA',
}
const TATCE = {
  titulo: '1º TERMO ADITIVO AO TERMO DE COMPROMISSO DE ESTÁGIO SUPERVISIONADO OBRIGATÓRIO REMUNERADO',
  concedente_nome: TCE.concedente_nome, concedente_documento: TCE.concedente_documento,
  concedente_qualificacao: 'pessoa jurídica de direito privado, inscrita no CNPJ sob o nº',
  concedente_endereco: 'RUA DAS FLORES, 100, CENTRO, MOCOCA/SP, CEP 13730-001',
  representante_nome: TCE.representante_nome, representante_cpf: TCE.representante_cpf,
  estagiario_nome: TCE.estagiario_nome, estagiario_cpf: '555.666.777-88', curso: TCE.curso, tce_assinado_em: '28/01/2027',
  objeto:
    'a renovação do Termo de Compromisso de Estágio anteriormente firmado entre as partes, a atualização do período de vigência e a inclusão dos novos dados da apólice de seguro contra acidentes pessoais',
  vigencia_inicio: '01/08/2027', vigencia_fim: '31/01/2028', tem_apolice: true, clausula_apolice: '3ª',
  apolice_numero: 'AP-112233', seguradora: TCE.seguradora, tem_retificacao: false, retificacao_titulo: '',
  clausula_retificacao: '', valores: [], clausula_ratificacao: '4ª', clausula_integracao: '5ª',
  local_assinatura: TCE.local_assinatura, data_extenso: '12 de julho de 2027',
  unidade_coordenador_nome: TCE.unidade_coordenador_nome,
}

const LINHAS = '_______________________________________________'
const RF = {
  curso: 'Análise e Desenvolvimento de Sistemas', estagiario_nome: 'MARIA EXEMPLO DA SILVA', concedente_nome: 'EMPRESA EXEMPLO LTDA',
  setor_estagio: 'TECNOLOGIA DA INFORMAÇÃO', supervisor_nome: 'SUELI SUPERVISORA', supervisor_cargo: 'ANALISTA SÊNIOR',
  coordenador_curso: 'Prof. Coordenador Exemplo', periodo_inicio: '01/02/2027', periodo_fim: '31/07/2027', total_horas: '720',
  mes_ano: 'AGOSTO/2027', estagiario_ra: '0000000000000', semestre: '6º',
  historico_empresa: 'Fundada em 1995 como distribuidora regional de materiais de escritório, cresceu e hoje atende escolas e prefeituras de todo o estado.',
  produtos: 'Materiais de escritório, móveis para escritório e serviço de entrega e montagem.',
  objetivos: 'Ser referência no fornecimento para escolas da região e dobrar o número de clientes em cinco anos.',
  politica_missao: 'Fornecer soluções práticas para o trabalho do cliente, com atendimento rápido e preço justo.',
  setor_economico: 'Comércio atacadista de materiais de escritório, com picos de venda no início do ano letivo.',
  funcoes_area: 'Receber os pedidos aprovados, separar os produtos, agendar as entregas e acompanhar a chegada ao cliente.',
  disciplinas: 'Gestão de Projetos e Comunicação e Expressão.',
  equipamentos: 'Computador do setor, planilha de controle de pedidos e impressora de etiquetas.',
  outras_descricoes: '—',
  atividades: 'Registro de pedidos, conferência de entregas, atendimento a clientes e organização do arquivo do setor.',
  sugestoes: 'Mais exercícios práticos de atendimento e de elaboração de relatórios.',
  conclusao: 'O estágio ensinou a organizar o tempo, lidar com prazos e conversar com clientes.',
  local_assinatura: 'Mococa/SP', data_dia: '2', data_mes: 'agosto', data_ano: '2027',
}
const AV = {
  estagiario_ra: '0000000000000', estagiario_nome: 'MARIA EXEMPLO DA SILVA', curso: 'Análise e Desenvolvimento de Sistemas', semestre: '6º',
  setor_estagio: 'TECNOLOGIA DA INFORMAÇÃO', supervisor_nome: 'SUELI SUPERVISORA', espaco_comentarios: LINHAS, espaco_expectativas: LINHAS,
  periodo_inicio: '01/02/2027', periodo_fim: '31/07/2027', total_horas: '720', concedente_nome: 'EMPRESA EXEMPLO LTDA',
}

const SOFFICE = [
  'C:/Program Files/LibreOffice/program/soffice.exe',
  'C:/Program Files (x86)/LibreOffice/program/soffice.exe',
  '/usr/bin/soffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
].find(existsSync) ?? 'soffice'

const PY = `
import sys, pymupdf
src, out, name = sys.argv[1:4]
for i, p in enumerate(pymupdf.open(src)):
    pix = p.get_pixmap(dpi=110)
    open(f'{out}/{name}-{i + 1}.jpg', 'wb').write(pix.tobytes('jpeg', jpg_quality=72))
`

const tmp = mkdtempSync(join(tmpdir(), 'guide-img-'))
try {
  for (const [file, data, name] of [['tce-anexo-b.docx', TCE, 'tce'], ['pae-anexo-a1.docx', PAE, 'pae'], ['relatorio-parcial.docx', RP, 'rp'], ['tatce.docx', TATCE, 'tatce'], ['relatorio-final.docx', RF, 'rf'], ['avaliacao-desempenho.docx', AV, 'av']]) {
    const doc = new Docxtemplater(new PizZip(readFileSync(join(ROOT, 'templates', file))), { paragraphLoop: true, linebreaks: true })
    doc.render(data)
    writeFileSync(join(tmp, `${name}.docx`), doc.getZip().generate({ type: 'nodebuffer' }))
    execFileSync(SOFFICE, ['--headless', '--convert-to', 'pdf', '--outdir', tmp, join(tmp, `${name}.docx`)], { stdio: 'ignore' })
    execFileSync('python', ['-I', '-c', PY, join(tmp, `${name}.pdf`), OUT, name], { stdio: 'inherit' })
    console.log(`${name}: ok`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
