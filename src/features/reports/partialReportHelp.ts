import type { HelpTopic } from '../../lib/HelpTip.tsx'

/**
 * Popups de ajuda do Relatório de Atividades Parcial (spec §8, 2026-12-01). Exemplos
 * neutros, que servem para qualquer curso da Fatec Mococa.
 */
export const PARTIAL_REPORT_HELP = {
  hours_logged: {
    title: 'Horas estagiadas',
    what: 'Informe quantas horas você estagiou somente neste período, entre as datas "De" e "Até".',
    tipsTitle: 'Como contar',
    tips: [
      'Use o seu controle de frequência (folha de ponto ou registro da empresa).',
      'Conte só as horas deste período: não some as horas de relatórios anteriores.',
      'Desconte faltas, feriados e recessos em que você não estagiou.',
    ],
    example:
      'Você estagia 25 horas por semana, o período teve 12 semanas e houve um feriado num dia de 5 horas: 12 × 25 − 5 = 295 horas.',
    avoid:
      'Declarar horas acumuladas desde o início do estágio ou repetir datas de outro relatório. O sistema mostra abaixo o máximo possível pelo seu TCE.',
  },
  hiring: {
    title: 'Como aconteceu sua contratação',
    what: 'Conte como você conseguiu o estágio, do primeiro contato até o primeiro dia.',
    tips: [
      'Como você soube da vaga? (site de vagas, indicação, rede social, a própria Fatec, já trabalhava lá…)',
      'Como foi o processo seletivo? (envio de currículo, entrevista, prova, dinâmica de grupo…)',
      'Quanto tempo levou entre a inscrição e o começo?',
      'Por que você escolheu essa vaga?',
    ],
    example:
      'Soube da vaga por um colega de sala que já estagiava na empresa. Enviei meu currículo por e-mail e fui chamado para uma entrevista com o supervisor do setor. Uma semana depois, conversei com o RH, que me explicou as regras do estágio e os documentos necessários. Escolhi a vaga porque as atividades têm relação direta com o que estudo no curso.',
    avoid: 'Responder só "fui indicado" ou "mandei currículo". Conte o caminho todo, em ordem.',
  },
  schedule_progress: {
    title: 'Desenvolvimento do seu cronograma de estágio',
    what: 'Compare o que estava previsto no cronograma do seu PAE (Plano de Atividades) com o que realmente aconteceu neste período.',
    tips: [
      'Quais atividades do cronograma você já começou ou terminou?',
      'Alguma está atrasada ou adiantada? Por quê?',
      'Apareceu alguma atividade que não estava no cronograma?',
    ],
    example:
      'As atividades de atendimento ao público e de organização de documentos começaram no prazo previsto. A elaboração de relatórios mensais começou um mês depois do planejado, porque antes precisei aprender a usar a planilha de controle da empresa. Também passei a ajudar no inventário do setor, que não estava no cronograma.',
    avoid: 'Escrever só "está tudo dentro do cronograma". Cite as atividades pelo nome — elas estão no cronograma do seu PAE.',
  },
  preparation: {
    title: 'Sua preparação para o início do estágio',
    what: 'Conte o que você fez, ou o que a empresa ofereceu, para você começar o estágio preparado.',
    tips: [
      'Teve treinamento, integração ou alguém te acompanhando nos primeiros dias?',
      'Precisou estudar algum assunto antes de começar ou logo no início?',
      'O que você já tinha aprendido no curso e que ajudou?',
      'Como foram os primeiros dias?',
    ],
    example:
      'Na primeira semana participei da integração da empresa, onde conheci as normas internas e os outros setores. Meu supervisor me acompanhou nos primeiros dias, mostrando as rotinas do setor. Por conta própria, revisei o conteúdo de uma disciplina do curso ligada às minhas atividades, o que me deixou mais seguro.',
    avoid: 'Responder "não teve preparação". Mesmo sem treinamento formal, conte como você aprendeu a rotina.',
  },
  activities: {
    title: 'Atividades desenvolvidas no período',
    what: 'Liste as atividades que você realizou neste período, uma em cada linha, e comente cada uma.',
    tipsTitle: 'Como preencher',
    tips: [
      'Em "Atividade", escreva um nome curto do que você fez.',
      'Em "Comentário", explique como fez, com que frequência, com quem e o que aprendeu.',
      'Use "Adicionar atividade" para cada atividade nova.',
    ],
    example:
      'Atividade: "Atualização do cadastro de clientes". Comentário: "Todos os dias eu conferia e corrigia os dados dos clientes no sistema da empresa, a partir dos documentos recebidos. Aprendi a importância de manter as informações organizadas para evitar erros nos outros setores."',
    avoid: 'Repetir a mesma frase nos dois campos ou juntar várias atividades numa linha só.',
  },
  difficulties: {
    title: 'Dificuldades encontradas e como foram solucionadas',
    what: 'Conte o que foi difícil no estágio e o que você fez para resolver.',
    tips: [
      'O que você não sabia fazer no começo?',
      'Algo deu errado ou foi mais difícil do que esperava?',
      'Quem ou o que te ajudou? (supervisor, colegas, material do curso, cursos on-line, manuais…)',
      'O que você faria diferente hoje?',
    ],
    example:
      'No início tive dificuldade em usar o sistema interno da empresa, porque nunca tinha trabalhado com um parecido. Pedi ao meu supervisor uma explicação, anotei o passo a passo num caderno e, em duas semanas, já fazia os registros sozinho.',
    avoid: 'Responder só "não tive dificuldades". Toda adaptação a um trabalho novo tem algum desafio.',
  },
  course_knowledge: {
    title: 'Aplicação dos conhecimentos das disciplinas do curso',
    what: 'Mostre a ligação entre o que você aprendeu nas aulas e o que você faz no estágio, citando as disciplinas pelo nome.',
    tips: [
      'Qual disciplina mais ajudou, e em qual atividade?',
      'Que conteúdo dela você usou? (um conceito, uma ferramenta, uma técnica…)',
      'Tem algo que você só entendeu de verdade na prática?',
    ],
    example:
      'Na atividade de controle de estoque, usei o que aprendi em [nome da disciplina] sobre organizar dados em planilhas, criando filtros e fórmulas para os relatórios. Já o conteúdo de [outra disciplina] me ajudou a escrever e-mails e relatórios claros para o supervisor. (Troque os colchetes pelos nomes das disciplinas do seu curso.)',
    avoid: 'Só listar disciplinas sem dizer em qual atividade usou cada uma.',
  },
  new_tools: {
    title: 'Contato com novas ferramentas, técnicas ou métodos',
    what: 'Conte o que você aprendeu no estágio que não tinha visto no curso: programas, equipamentos, formas de trabalhar, normas.',
    tips: [
      'Usou algum sistema, programa ou equipamento novo?',
      'A empresa tem um jeito próprio de organizar o trabalho? (reuniões, metas, procedimentos, checklists…)',
      'Para que serve, e como você aprendeu a usar?',
    ],
    example:
      'Tive contato com o sistema de gestão da empresa, que eu não conhecia. Ele é usado para registrar pedidos e controlar o estoque, e aprendi a usá-lo com a ajuda de um colega e dos manuais internos. Também conheci as reuniões semanais em que a equipe acompanha as metas do setor.',
    avoid: 'Citar só o nome da ferramenta: explique para que ela serve. Se não houve nada novo, escreva "Não houve".',
  },
} satisfies Record<string, HelpTopic>
