import type { HelpTopic } from '../../lib/HelpTip.tsx'

/**
 * Popups de ajuda do Relatório Final de Estágio (spec §8, 2026-12-02), no mesmo padrão
 * do Relatório Parcial. Exemplos neutros, que servem para qualquer curso da Fatec
 * Mococa: a empresa do exemplo é fictícia.
 */
export const FINAL_REPORT_HELP = {
  period_end: {
    title: 'Término do estágio',
    what: 'Informe o último dia do seu estágio. O período do relatório vai do início válido do estágio até esta data.',
    tipsTitle: 'Como escolher a data',
    tips: [
      'Se você cumpriu todo o período combinado no TCE, use o último dia da vigência.',
      'Se você já cumpriu a carga horária e vai terminar antes do fim da vigência, use o seu último dia de estágio.',
      'Não pode ser anterior ao fim do seu último relatório parcial.',
      'Você pode preencher o relatório antes, mas só consegue enviar depois desta data.',
    ],
    example: 'Seu TCE vai até 31/07 e você estagiou até esse dia: informe 31/07.',
    avoid:
      'Encerrar o estágio antes do prazo por desistência ou troca de empresa: nesse caso o caminho é a rescisão (termo de rescisão), e não este relatório.',
  },
  total_hours: {
    title: 'Total de horas do estágio',
    what: 'Informe quantas horas você estagiou ao todo, do início do estágio até o término informado.',
    tipsTitle: 'Como conferir',
    tips: [
      'Some todas as horas do estágio: as dos relatórios parciais e as feitas depois do último relatório parcial.',
      'O total não pode ser menor que a soma das horas dos relatórios parciais aprovados.',
      'Use o seu controle de frequência (folha de ponto ou registro da empresa) e desconte faltas e recessos.',
    ],
    example:
      'Os relatórios parciais somaram 540 horas e, depois do último, você estagiou mais 160 horas: o total é 700 horas.',
    avoid:
      'Arredondar para a carga horária exigida pelo curso. Informe as horas realmente cumpridas; o sistema mostra o máximo possível pelo seu TCE.',
  },
  course_coordinator_name: {
    title: 'Nome do Coordenador de Curso',
    what: 'Escreva o nome completo do coordenador do seu curso na Fatec Mococa. Ele aparece na capa do relatório.',
    tips: [
      'Não é o coordenador de estágio, e sim o coordenador do curso em que você está matriculado.',
      'Em caso de dúvida, pergunte na Secretaria Acadêmica.',
    ],
    example: 'Prof. Maria Helena Souza',
    avoid: 'Escrever só o primeiro nome ou o nome do supervisor da empresa.',
  },
  company_history: {
    title: 'Histórico da empresa',
    what: 'Conte, em poucas linhas, como a empresa surgiu e como evoluiu, e quais são as suas principais atividades.',
    tips: [
      'Quando e por quem a empresa foi fundada?',
      'Houve mudanças importantes ao longo do tempo? (crescimento, novas unidades, novos serviços)',
      'O que a empresa faz hoje? Quem são os clientes?',
      'Onde pesquisar: com o seu supervisor, no site e nos materiais da empresa.',
    ],
    example:
      'A Empresa Exemplo foi fundada em 1995 como uma pequena distribuidora de materiais de escritório da região. Em 2008 abriu uma segunda unidade e passou a atender também escolas e prefeituras. Hoje vende produtos e presta serviço de entrega e instalação para clientes de todo o estado.',
    avoid: 'Copiar o texto do site da empresa. Escreva com as suas palavras, a partir do que você apurou.',
  },
  main_products: {
    title: 'Principais produtos desenvolvidos',
    what: 'Liste e descreva os principais produtos ou serviços que a empresa oferece ou produz.',
    tips: [
      'Quais são os produtos ou serviços mais importantes para a empresa?',
      'Para quem eles são vendidos ou prestados?',
      'Algum deles tem relação direta com o setor em que você estagiou?',
    ],
    example:
      'A empresa trabalha com três linhas: materiais de escritório (papel, canetas e pastas), móveis para escritório e serviço de entrega e montagem. A linha de móveis é a que mais cresce e é a que o meu setor atende.',
    avoid: 'Responder só "vários produtos". Cite os principais pelo nome.',
  },
  company_objectives: {
    title: 'Objetivos da empresa',
    what: 'Explique o que a empresa quer alcançar: a função dela na sociedade, onde pretende chegar e os compromissos que assume.',
    tips: [
      'Qual é a função social da empresa? (empregos, atendimento à comunidade, apoio a projetos locais)',
      'Aonde ela pretende chegar nos próximos anos?',
      'Ela tem ações ambientais ou certificações, como o "selo verde"?',
      'Se a concedente não for empresa privada, escreva "Não se aplica" e explique o motivo.',
    ],
    example:
      'A empresa quer ser referência no fornecimento de materiais para escolas da região e dobrar o número de clientes em cinco anos. Também mantém um programa de reaproveitamento de papel e de embalagens, que a empresa informa como parte do compromisso ambiental.',
    avoid: 'Copiar a missão da empresa aqui: ela tem o seu próprio item.',
  },
  company_mission: {
    title: 'Política e missão da empresa',
    what: 'Descreva a política da empresa (como ela trabalha e trata clientes e funcionários) e a missão (a razão de ela existir).',
    tips: [
      'A empresa tem missão, visão e valores escritos? Onde ficam divulgados?',
      'Como isso aparece no dia a dia do seu setor?',
      'Se não houver um texto oficial, descreva como a empresa age na prática.',
    ],
    example:
      'A missão é "fornecer soluções práticas para o trabalho do cliente, com atendimento rápido e preço justo". No meu setor isso aparece na regra de responder a todo pedido de cliente no mesmo dia.',
    avoid: 'Só copiar o texto de um quadro ou do site, sem relacionar com o que você viu na empresa.',
  },
  economic_sector: {
    title: 'Setor econômico',
    what: 'Diga em que setor a empresa atua e quais são as principais características desse setor.',
    tips: [
      'A empresa é da indústria, do comércio, de serviços ou do agronegócio? Em qual segmento?',
      'O setor é muito concorrido? Depende de época do ano, de leis ou de tecnologia?',
      'Como a empresa se posiciona nesse setor?',
    ],
    example:
      'A empresa atua no comércio atacadista, no segmento de materiais de escritório. É um setor com muita concorrência de preço e com picos de venda no início do ano letivo, quando as escolas fazem as compras.',
    avoid: 'Escrever só o nome do setor, como "comércio". Explique as características dele.',
  },
  org_chart: {
    title: 'Organograma da área',
    what: 'Envie uma imagem (JPG ou PNG) mostrando como é organizada a área onde você estagiou: quem se reporta a quem.',
    tips: [
      'Peça ao seu supervisor o organograma da empresa ou da área. Se não existir, faça um simples.',
      'Mostre o seu setor, o chefe dele e os cargos mais próximos de você.',
      'A imagem precisa estar legível: confira se dá para ler os nomes dos cargos.',
      'Ela entra no documento em até 16 × 20 cm, sem distorcer.',
    ],
    example: 'Um quadro com a diretoria no alto, a gerência do setor abaixo e, embaixo, os analistas e os estagiários.',
    avoid: 'Enviar foto torta, cortada ou com a tela de um celular em cima. Prefira um arquivo de imagem ou uma captura de tela inteira.',
  },
  area_functions: {
    title: 'Principais funções da área',
    what: 'Explique para que serve a área ou o setor em que você estagiou e quais atividades ele realiza.',
    tips: [
      'Qual é o papel do setor dentro da empresa?',
      'Quais são as rotinas da equipe? (atendimento, controle, elaboração de documentos…)',
      'Com quais outros setores ele trabalha?',
    ],
    example:
      'O setor de logística recebe os pedidos aprovados, separa os produtos, agenda as entregas e acompanha a chegada ao cliente. Trabalha em conjunto com o comercial, que envia os pedidos, e com o financeiro, que confirma os pagamentos.',
    avoid: 'Falar só das suas tarefas. Aqui vale descrever a área toda; as suas atividades vão em "Atividades desenvolvidas".',
  },
  related_courses: {
    title: 'Disciplinas cursadas relacionadas ao estágio',
    what: 'Cite as disciplinas do curso que ajudaram nas suas atividades e explique como.',
    tips: [
      'Em quais atividades você usou o que aprendeu em sala?',
      'Quais disciplinas foram mais úteis? Por quê?',
      'Alguma disciplina fez falta? Qual?',
    ],
    example:
      'Gestão de Projetos me ajudou a organizar o cronograma das minhas tarefas e a acompanhar prazos. Comunicação e Expressão me ajudou a escrever e-mails e relatórios para o supervisor.',
    avoid: 'Só listar nomes de disciplinas. Relacione cada uma a uma atividade do estágio.',
  },
  equipment: {
    title: 'Equipamentos e descrição do seu manejo',
    what: 'Liste os equipamentos, máquinas, ferramentas e programas que você usou e explique como os usou.',
    tips: [
      'O que você usou no dia a dia? (computador, programas, aparelhos, ferramentas, instrumentos de medição…)',
      'Para que servia cada um?',
      'Você precisou de treinamento ou de autorização para usar?',
    ],
    example:
      'Usei o computador do setor com a planilha de controle de pedidos e o sistema de gestão da empresa, para registrar entradas e saídas. Usei também a impressora de etiquetas, que aprendi a configurar no segundo mês.',
    avoid: 'Citar o equipamento sem dizer como e para quê foi usado.',
  },
  other_descriptions: {
    title: 'Outras descrições necessárias',
    what: 'Campo opcional: use se houver algo importante sobre o estágio ou a empresa que não coube nos outros itens.',
    tips: [
      'Houve alguma situação, projeto ou aprendizado que merece registro à parte?',
      'Se não tiver nada a acrescentar, deixe em branco: o documento sai com um traço.',
    ],
    example: 'Participei de um treinamento de atendimento oferecido pela empresa a todos os setores, que ajudou a organizar o meu trabalho.',
    avoid: 'Repetir o que já escreveu em outros itens.',
  },
  activities_description: {
    title: 'Atividades desenvolvidas no estágio',
    what: 'Descreva, com clareza, o que você fez durante todo o estágio: análises, visitas técnicas, tarefas de rotina e projetos.',
    tips: [
      'Quais foram as suas atividades principais, em ordem ou por fase do estágio?',
      'O que cada uma exigia? Com quem você fazia? Qual foi o resultado?',
      'Houve visitas técnicas, reuniões ou projetos especiais?',
      'Você pode se basear no seu PAE e nos relatórios parciais, mas conte o estágio inteiro.',
    ],
    example:
      'No primeiro trimestre, aprendi as rotinas do setor e registrei os pedidos recebidos na planilha de controle. Depois passei a conferir as entregas com o transportador e a responder as dúvidas dos clientes. No último trimestre, organizei o arquivo de documentos do setor e ajudei a criar o roteiro de atendimento que passou a ser usado pela equipe.',
    avoid: 'Escrever só "atendimento ao cliente e organização". Explique o que foi feito e o resultado.',
  },
  suggestions: {
    title: 'Sugestões para o seu curso na Fatec',
    what: 'Diga o que o curso poderia melhorar ou acrescentar, a partir do que você viu no estágio.',
    tips: [
      'O que você precisou usar no estágio e não aprendeu na Fatec?',
      'Alguma disciplina poderia ter mais prática ou outros exemplos?',
      'O que funcionou bem e deveria ser mantido?',
    ],
    example:
      'Senti falta de mais exercícios práticos de atendimento e de elaboração de relatórios com dados reais. Os trabalhos em grupo do curso me ajudaram muito a trabalhar em equipe na empresa e devem continuar.',
    avoid: 'Críticas sem exemplo ou dirigidas a pessoas. Fale do conteúdo e da forma de ensinar.',
  },
  conclusion: {
    title: 'Conclusão',
    what: 'Faça um fechamento do estágio: o que você aprendeu, que progressos teve e como avalia a experiência.',
    tips: [
      'O que mudou em você, profissional e pessoalmente, desde o início do estágio?',
      'Quais conhecimentos novos você levou?',
      'O estágio atendeu ao que você esperava? Ele ajudou a decidir o que quer fazer depois?',
    ],
    example:
      'O estágio me ensinou a organizar o meu tempo, a lidar com prazos e a conversar com clientes. No começo eu tinha receio de perguntar; hoje consigo pedir ajuda e propor melhorias. Foi uma experiência muito útil para a minha formação.',
    avoid: 'Uma conclusão muito curta ou só de agradecimentos. Resuma o que aprendeu e como o estágio contribuiu.',
  },
} satisfies Record<string, HelpTopic>
