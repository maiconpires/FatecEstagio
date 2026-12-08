# Spec — Sistema de Elaboração e Análise de Documentação de Estágio (Fatec Mococa)

Status: v1 revisada — baseado nos modelos oficiais fornecidos (`Convencional/` e
`Por Equivalência/`) e em duas rodadas de revisão com o solicitante em 2026-11-23
(ver §8 para o histórico de decisões). Sem pendências `[VALIDAR]` em aberto nesta
versão.

## 1. Atores

| Ator | Descrição | Acesso ao sistema |
|---|---|---|
| Aluno estagiário | Preenche e envia documentos do seu processo de estágio | Sim — vê só os próprios processos |
| Professor Coordenador de Estágio | Analisa **todos** os processos (convencional e equivalência), aprova/reprova/solicita correção; parecer dele é a decisão final no sistema | Sim — vê os processos do(s) curso(s) sob sua responsabilidade |
| Administrador do sistema | Importa a planilha semestral de alunos (RA, nome, CPF, RG, e-mails, telefones, curso, semestre) — ver §5 | Sim — acesso restrito à importação de alunos, sem acesso a processos/documentos |
| Professor Coordenador de Curso | Recebe o processo de equivalência já decidido e assina fisicamente como formalização | Não é usuário do sistema (100% offline) |
| Diretor da Unidade / Coordenador de Unidade | Assina fisicamente o TCE e seus aditivos/rescisões, pela Instituição de Ensino | Não é usuário do sistema (100% offline) |
| Empresa concedente / supervisor | Fornece dados e assina fisicamente os documentos | Não é usuário do sistema (dados inseridos pelo aluno; assinatura fora do sistema) |
| Professor responsável / orientador | Assina PAE/aditivos conforme modelo | Não é usuário do sistema |

> Importante: no sistema só existem três perfis com login — **Aluno**,
> **Coordenador de Estágio** e **Administrador do sistema** (este último só para
> importação de alunos, ver §5). Coordenador de Curso e Diretor da Unidade aparecem
> no spec apenas como destinatários físicos do documento já pré-analisado; não têm
> conta, não recebem fila de tarefas e não "decidem" nada dentro do software.

## 2. Modalidades de estágio

### 2.1 Estágio Convencional
Estágio realizado em empresa, podendo ser:
- **Obrigatório** — exigido pelo Plano Pedagógico do Curso.
- **Não obrigatório** — opcional, mas sempre remunerado (bolsa-estágio), conforme os
  modelos oficiais disponíveis (não existe modelo "não obrigatório sem remuneração").

### 2.2 Estágio por Equivalência
Processo pelo qual a experiência profissional prévia do aluno (CLT, sócio/dono de
empresa, MEI, autônomo, RPA) é avaliada como equivalente total ou parcial ao estágio
obrigatório, dispensando ou reduzindo a carga horária a cumprir.

## 3. Documentos — Estágio Convencional

### 3.1 Termo de Compromisso de Estágio (TCE)

Documento que formaliza o início do estágio entre Concedente, Estagiário e Instituição
de Ensino (interveniente). Existem **3 modelos**, escolhidos automaticamente pelo
sistema a partir de duas respostas do aluno/coordenador:

| Anexo | Obrigatoriedade | Remuneração | Observação |
|---|---|---|---|
| Anexo A | Não obrigatório | Remunerado | único modelo para não obrigatório |
| Anexo B | Obrigatório | Remunerado | |
| Anexo C | Obrigatório | Não remunerado | 3 variantes conforme natureza jurídica da concedente: **CNPJ**, **CPF** (pessoa física empregadora) ou **CREA** (concedente com registro em conselho profissional) |

**Campos principais** (comuns aos 3 anexos):
- Concedente: razão social, nº de inscrição (CNPJ, CPF ou CREA conforme variante),
  endereço, representante legal (nome, CPF);
- Estagiário: nome, RG, endereço, cidade, curso, semestre;
- Instituição de ensino: dados fixos da Fatec Mococa (pré-cadastrados, não editáveis);
- Jornada: horário de entrada/saída, intervalo de refeição, dias da semana, carga
  horária semanal;
- Vigência: data de início e término;
- Bolsa-estágio: valor mensal (quando remunerado);
- Apólice de seguro contra acidentes pessoais: número da apólice e seguradora;
- Local e data de assinatura;
- Assinatura/carimbo do coordenador de unidade (dado fixo da instituição).

**Regras de negócio**
- RN-TCE-01: o sistema só libera a geração do Anexo correto após o aluno/coordenador
  responder (a) obrigatório/não obrigatório e (b) remunerado/não remunerado — essa
  combinação define o anexo (A, B ou C) e não pode ser escolhida livremente.
- RN-TCE-02: se Anexo C, o sistema pergunta a natureza jurídica da concedente
  (CNPJ/CPF/CREA) para escolher a sub-variante.
- RN-TCE-03: o estágio não pode ser registrado como "em andamento" no sistema antes de
  o TCE assinado ser anexado/confirmado.
- RN-TCE-04: duração do estágio na mesma concedente limitada a 2 anos, exceto
  estagiário com deficiência (flag "PCD" libera exceção, com justificativa).
- RN-TCE-05: carga horária semanal informada deve ser compatível com o calendário
  escolar; o sistema deve exibir um aviso (não bloqueante) lembrando a redução pela
  metade em períodos de avaliação.
- RN-TCE-06: via física — o sistema deve lembrar que o TCE é assinado em 3 vias e
  entregue/retirado na Secretaria Acadêmica em até 5 dias úteis (checklist operacional,
  não bloqueia o fluxo digital).

### 3.2 Plano de Atividades de Estágio (PAE) — Anexo A1

Detalha o cronograma de atividades do estágio. Deve ser protocolado **junto** com o TCE.

**Campos principais**
- Identificação do aluno, empresa e do estágio (reaproveitados do TCE já preenchido);
- Cronograma de atividades: lista de (atividade, descrição, objetivo/resultado
  esperado, período previsto);
- Classificação: obrigatório/não obrigatório (herdado do TCE);
- Período previsto x período real de execução;
- Horário de trabalho;
- Declaração da empresa (local onde o plano foi definido);
- Parecer do coordenador de estágios: **Aprovado / Reprovado** + motivo + data.

**Regras de negócio**
- RN-PAE-01: a contagem oficial do período de estágio **só começa a contar a partir da
  aprovação do PAE** pelo coordenador — mesmo que o TCE já esteja assinado e o aluno já
  tenha iniciado as atividades na empresa. O sistema deve manter dois campos de data
  distintos: "início na empresa" (informativo) e "início válido para fins de carga
  horária" (= data da aprovação do PAE, preenchida automaticamente quando o parecer
  muda para Aprovado).
- RN-PAE-02: é preferível, mas não obrigatório, que o PAE seja aprovado junto com o
  TCE; o sistema permite submissão do PAE em separado, com status "aguardando parecer".
- RN-PAE-03: se reprovado, o motivo é obrigatório e o processo volta para o aluno como
  "correção solicitada".

### 3.3 Apólice de Seguro contra Acidentes Pessoais

Não é um "formulário" preenchido, mas um anexo obrigatório (cópia da apólice),
exigido por lei (Lei 11.788/08, art. 9º, IV) e citado dentro do próprio TCE.

**Regras de negócio**
- RN-SEG-01: o TCE só pode ser enviado para análise com o número da apólice e a
  seguradora preenchidos (são campos do documento). A cópia da apólice segue em papel
  com o TCE; anexá-la no sistema é opcional (revisado em 2026-11-27 — ver §8).

### 3.4 Relatório de Atividades Parcial

Entregue a cada período **não maior que 6 meses** durante a execução do estágio (pode
haver mais de um relatório parcial num estágio longo).

**Campos principais**
- Identificação do aluno/curso/semestre;
- Período do relatório e horas estagiadas (não pode coincidir com período já reportado
  em relatório anterior, nem acumular horas de períodos diferentes);
- Texto livre: forma de contratação, desenvolvimento do cronograma, preparação inicial,
  lista de atividades + comentários, dificuldades e soluções, aplicação de
  conhecimentos das disciplinas do curso, novas ferramentas/técnicas conhecidas,
  comentários adicionais;
- Declaração da empresa + assinatura do estagiário;
- Parecer do coordenador: Aprovado/Reprovado + motivo + data.

**Regras de negócio**
- RN-RP-01: o sistema sugere (não bloqueia) a criação de um novo relatório parcial
  quando se aproximam 6 meses desde o início válido do estágio (RN-PAE-01) sem um
  relatório parcial cobrindo o período.
- RN-RP-02: ao criar um novo relatório parcial, o sistema valida que o período
  informado não se sobrepõe a nenhum relatório parcial anterior do mesmo estágio.

### 3.5 Relatório Final de Estágio

Documento de encerramento, com estrutura de trabalho acadêmico (introdução, análise da
estrutura organizacional, caracterização da área de estágio, metodologias utilizadas,
atividades desenvolvidas, sugestões, conclusão, anexos).

**Campos principais**
- Identificação do aluno, empresa, supervisor, coordenador da Fatec, curso do aluno
  (para preencher "tecnólogo em ___"), período e total de horas do estágio;
- Seções de texto longo (as citadas acima);
- Campo "Aceite do supervisor da Fatec Mococa" + data;
- Observação operacional: o relatório final deve ser impresso, assinado e
  **encadernado** antes da entrega física — o sistema registra isso como um passo do
  checklist de entrega, não como algo que ele produz.

**Regras de negócio**
- RN-RF-01: o Relatório Final só pode ser submetido depois que (a) o PAE estiver
  aprovado e (b) existir ao menos um Relatório Parcial aprovado — **exceto** quando o
  estágio tem duração total ≤ 6 meses, caso em que o Relatório Parcial é dispensado e
  o aluno vai direto para o Relatório Final. **[Confirmado com a coordenação.]**
- RN-RF-02: total de horas declarado deve ser compatível com a soma dos períodos dos
  relatórios parciais + atividades adicionais declaradas. **Revista em 2026-12-02**
  (§8, "Relatório Final — horas e ordem dos envios"): total menor que a soma dos
  parciais é bloqueado; o aviso fica só para o total acima do máximo possível.

### 3.6 Avaliação de Desempenho do Estagiário

Preenchida pela empresa (papel timbrado), acompanha o Relatório Final.

**Campos principais**
- Identificação do aluno/empresa/supervisor;
- 12 critérios avaliados em escala **I (Insuficiente) / R (Regular) / B (Bom) /
  O (Ótimo)**: Adaptação, Capacitação técnica, Aprendizagem prática, Qualidade,
  Comunicabilidade, Dedicação, Cooperação, Iniciativa, Disciplina, Organização,
  Responsabilidade, Sociabilidade;
- Comentários extras (opcional);
- "Expectativas atendidas": Superadas / Atendidas plenamente / Atendidas parcialmente
  (com detalhamento) / Não atendidas (com detalhamento);
- Termo de Encerramento: nome do aluno, departamento, período, total de horas,
  resultado final — **Aprovado / Reprovado** pela empresa.

**Regras de negócio**
- RN-AVAL-01: o resultado "Aprovado/Reprovado" da empresa é um dado informativo da
  avaliação; o **parecer final do estágio no sistema** é sempre dado pelo coordenador
  (distinção entre avaliação da empresa e decisão institucional).

### 3.7 Termo Aditivo ao TCE (TATCE) — modelo reconstruído

Usado quando o estágio é **prorrogado** além do período definido no TCE vigente.
Não constava nos modelos publicados pela Fatec; reconstruído a partir de um exemplar
real assinado, e deve ser tratado como modelo de primeira classe.

**Campos principais**
- Identificação de Concedente, Estagiário e Instituição de Ensino (reaproveitados do
  TCE original);
- Objeto do aditivo: renovação de vigência e, quando aplicável, atualização de dados
  da apólice de seguro e/ou retificação de valores de bolsa-auxílio/auxílio-transporte;
- Nova vigência (data início/fim), substituindo integralmente a vigência anterior;
- Nova apólice de seguro (número e seguradora), se alterada;
- Retificação de valores (quando aplicável), com cláusula explícita de que não
  constitui redução de benefício;
- Ratificação das demais cláusulas do TCE original;
- Assinaturas: Concedente, Estagiário, Professor Responsável/Coordenador de Unidade;
- 3 vias.

**Regras de negócio**
- RN-TATCE-01: o sistema deve alertar (notificação) o aluno e o coordenador quando a
  vigência do TCE estiver a **20 dias ou menos** do término e não houver TATCE em
  andamento — para cumprir o prazo legal de antecedência de prorrogação.
- RN-TATCE-02: um TATCE só pode ser aberto para um TCE já com status "assinado/anexado".
- RN-TATCE-03: ao ser confirmado, o TATCE atualiza a vigência "oficial" do estágio
  usada pelas demais regras (RN-TCE-04 duração máxima, RN-RP-01 sugestão de relatório
  parcial, etc.).

### 3.8 Rescisão de TCE (RTCE) — modelo reconstruído

Usado quando o estágio é **encerrado antes do prazo previsto** no TCE. Também não
constava nos modelos publicados; reconstruído a partir de exemplar real.

**Campos principais**
- Data da rescisão e data do TCE original;
- Dados da concedente (nome, CNPJ) e do estagiário (nome, RG, curso, matrícula);
- Motivo da rescisão, como lista de opção única:
  1. Contratação do estagiário em regime CLT;
  2. Por iniciativa da empresa;
  3. Situação irregular de matrícula do estudante;
  4. Por iniciativa do estudante;
- Assinaturas: Instituição de Ensino (coordenador), Concedente, Estagiário — 3 vias
  (uma para cada parte).

**Regras de negócio**
- RN-RTCE-01: ao registrar um RTCE, o sistema muda o status do estágio para
  "encerrado por rescisão" e bloqueia novos relatórios parciais/finais para esse TCE.
  A rescisão é, por si só, o documento de encerramento — **não se exige Relatório
  Final** do período trabalhado. **[Confirmado com a coordenação.]**
- RN-RTCE-02 (removida): rescisão por "contratação em regime CLT" **não** gera
  qualquer sugestão ou vínculo automático com um processo de equivalência — os dois
  módulos (estágio convencional e equivalência) são independentes. Se o aluno quiser
  abrir uma equivalência pelo tempo trabalhado, faz isso manualmente, como qualquer
  outro aluno. **[Confirmado com a coordenação — regra descartada.]**

## 4. Documentos — Estágio por Equivalência

### 4.1 Ficha "Processo de Equivalência a Estágio Supervisionado"

Solicitação formal de avaliação da experiência profissional como equivalente ao
estágio obrigatório.

**Campos principais**
- Identificação do aluno (nome, matrícula, curso, semestre);
- Checklist de documentos comprobatórios anexados (marcar quais foram protocolados):
  cópia do registro na Carteira de Trabalho; cópia do Contrato Social com nome do
  aluno; documento timbrado com descrição pormenorizada das atividades; registro de
  MEI; contrato de prestação de serviços; registro de autônomo; recibo RPA com
  comprovação de carga horária; relatório final com atividades exercidas;
- Observações do aluno;
- Decisão (preenchida na análise pelo Coordenador de Estágio): **Equivalente
  integralmente** / **Equivalente parcialmente** (+ horas restantes a cumprir) /
  **Não equivalente** (+ motivo) — esta é a decisão final dentro do sistema;
- Campo de referência "assinante físico": sempre **Coordenador de Curso** (ver
  RN-EQ-01), preenchido automaticamente no documento gerado, mas sem corresponder a
  nenhuma conta no sistema;
- Assinatura/carimbo e data no papel, feitos pelo Coordenador de Curso.

**Regras de negócio**
- RN-EQ-01 **[revisado em 2026-11-23 — substitui a versão anterior]**: quem **decide**
  o processo de equivalência **dentro do sistema** é sempre o **Coordenador de
  Estágio** — é ele quem analisa os documentos e registra o parecer (equivalente
  total/parcial/não equivalente), para todos os cursos da unidade, sem exceção. O
  **Coordenador de Curso** só entra depois, fora do sistema, para **assinar
  fisicamente** o documento já decidido, como formalização da decisão (coerente com o
  rodapé do formulário oficial, que atribui a assinatura ao Coordenador de Curso — mas
  a análise e o parecer são do Coordenador de Estágio). O sistema não cria uma segunda
  etapa de decisão para o Coordenador de Curso, porque ele não tem conta nem acesso.
- RN-EQ-02: a submissão exige ao menos um documento comprobatório anexado condizente
  com o tipo de vínculo declarado (ver §4.2).
- RN-EQ-03: se "equivalente parcialmente", o sistema registra o saldo de horas a
  cumprir de forma **apenas informativa** no cadastro do aluno — não abre
  automaticamente nenhum processo de estágio convencional complementar. Se o aluno
  precisar cumprir o saldo, ele abre um novo processo convencional manualmente, como
  qualquer outro aluno. **[Confirmado com a coordenação.]**

### 4.2 Declaração de Vínculo Empregatício (Comprovante)

Documento-base para comprovar a relação de trabalho citada na ficha de equivalência.
O conteúdo exigido muda conforme o tipo de vínculo do aluno:

| Tipo de vínculo | Quem assina a declaração | Documentos adicionais exigidos |
|---|---|---|
| CLT | Responsável da empresa/estágio, com carimbo + CNPJ + firma reconhecida | Cópia autenticada da carteira de trabalho (se via app, precisa de materialização em cartório antes da autenticação) |
| Sócio ou dono da empresa | Responsável da empresa, com carimbo + CNPJ + firma reconhecida | Contrato social |
| MEI | Contador do MEI, com carimbo + CRC + firma reconhecida | Certificado MEI (Receita Federal); contrato com a empresa tomadora do serviço; declaração do contador descrevendo empresa, nome do aluno e funções (aderentes ao curso) |

**Campos principais (comuns)**
- Nome do declarado, RG;
- Vínculo (cargo/função) e data de início;
- Período de atividade a considerar para horas práticas;
- Descrição das atividades exercidas;
- Local/data e assinatura do responsável.

**Regras de negócio**
- RN-DVE-01: o sistema deve escolher o roteiro de upload/validação de anexos (tabela
  acima) a partir do tipo de vínculo selecionado pelo aluno na ficha de equivalência.
- RN-DVE-02: campos "firma reconhecida" e "carimbo com CNPJ" não são verificáveis
  automaticamente — o sistema apenas exibe um checklist de conferência para o
  coordenador marcar manualmente durante a análise.

## 5. Cadastro e importação de alunos (definido em 2026-11-23)

O cadastro do aluno **não** é auto-registro livre: os dados básicos vêm do sistema
acadêmico da Fatec, importados em lote a cada semestre.

### 5.1 Origem dos dados

- **Quem importa**: um terceiro papel de sistema, **Administrador do sistema**, cuja
  única função é fazer upload da planilha (Excel `.xlsx` ou `.csv`) a cada semestre.
  Esse papel **não** acessa processos de estágio, pareceres ou documentos — é
  estritamente o importador de dados cadastrais.
- **Colunas da planilha**: RA (matrícula), Nome completo, Nome social, CPF, RG/RNE,
  Nascimento, Nacionalidade, Naturalidade, Sexo, Email Institucional (CPS), Email1,
  Email2 (pessoais), Telefone1, Telefone2, Curso, Semestre/Período. Obrigatórios: RA,
  Nome e Email Institucional (revisto em 2026-12-07, ver §8; antes bastava qualquer um
  dos três e-mails). Endereço e demais dados **não** vêm da
  planilha — o aluno preenche esses complementares conforme a necessidade de cada
  documento. (Ampliado em 2026-11-25, ver §8.)
- **Origem da planilha**: o SIGA não exporta essa lista pronta; o script
  `tools/siga-exporter/` percorre o Catálogo de Alunos da Unidade (situação "Em
  Curso", todos os cursos) e gera o CSV no formato acima.
- **Chave de identificação**: o **RA** é a chave única do aluno no sistema.

### 5.2 Reimportação semestral (upsert)

- RN-IMP-01: ao importar uma nova planilha, o sistema faz **upsert por RA** — se o RA
  já existe, os campos Nome/CPF/RG/Email1/Email2/Telefone1/Telefone2/Curso/Semestre são
  **atualizados** com os novos valores; se o RA é novo, cria-se um registro novo.
- RN-IMP-02: a atualização de dados cadastrais (ex.: aluno mudou de curso, trocou de
  telefone) **nunca** desfaz o vínculo do aluno com processos de estágio já abertos —
  o histórico continua associado ao mesmo RA/conta.
- RN-IMP-03: o sistema deve mostrar ao Administrador um resumo da importação (quantos
  RAs novos, quantos atualizados, eventuais linhas com erro de formato) antes de
  confirmar, para evitar importar uma planilha corrompida/errada sem perceber.

### 5.3 Vínculo da conta de login do aluno

- RN-IMP-04: o aluno só consegue criar/usar uma conta de login (Supabase Auth) com o
  **Email Institucional** de algum RA importado (revisto em 2026-12-07, ver §8: Email1
  e Email2 não dão mais acesso). Não existe cadastro livre de e-mail arbitrário para o papel `student`.
- RN-IMP-05: no primeiro acesso, o sistema confere o e-mail usado no cadastro contra o
  Email Institucional de todos os RAs importados (comparação case-insensitive). Se
  encontrar correspondência e o RA ainda não estiver vinculado a nenhuma conta, cria o
  perfil (`profiles`, `role = student`) vinculado a esse RA. Se não encontrar
  correspondência, a conta não recebe papel `student` e fica sem acesso a nenhum
  processo — a interface deve orientar o aluno a procurar a secretaria/coordenação
  para verificar se seu e-mail está correto na planilha acadêmica.
- RN-IMP-06: um RA só pode estar vinculado a **uma** conta por vez. Se o aluno perder
  acesso ao e-mail antigo, a troca de vínculo é um procedimento manual do
  Administrador (fora do escopo de autoatendimento da v1).

### 5.4 Congelamento dos dados no documento gerado

- RN-IMP-08: ao gerar um documento, o sistema grava junto dele uma **cópia dos dados
  do aluno naquele momento** (nome, nome social, RA, CPF, RG/RNE, nascimento,
  nacionalidade, naturalidade, sexo, e-mails, telefones, curso, semestre/período,
  endereço e contatos complementares). Reimportações posteriores ou
  alterações nos dados complementares **não** alteram documentos já gerados; uma
  reemissão do mesmo documento usa a cópia gravada, não os dados atuais. Só um
  documento **novo** (ex.: um novo relatório parcial) usa os dados atuais.
  **[Confirmado com o solicitante.]**

### 5.5 Dados complementares preenchidos pelo aluno

- RN-IMP-07: endereço completo (rua, bairro, cidade, estado, CEP) e, quando
  diferente dos importados, telefone/e-mail de contato preferencial
  para um documento específico, são preenchidos pelo próprio aluno, por processo de
  estágio ou em uma tela de "dados complementares" reaproveitável entre processos —
  decisão de UX livre para `plan.md`/implementação, não é regra de negócio travada.

## 6. Fluxo de aprovação (estados)

Modelo de estados comum a todos os documentos com parecer (PAE, Relatório Parcial,
Relatório Final, Ficha de Equivalência):

```
Rascunho → Enviado → Em análise → [Aprovado | Aprovado parcialmente | Reprovado]
                                        ↑                                 |
                                        └────── Correção solicitada ←─────┘
```

- **Rascunho**: aluno ainda editando, nada enviado ao coordenador.
- **Enviado**: aluno confirmou envio; vira "em análise" quando o coordenador abre o
  processo pela primeira vez.
- **Em análise**: Coordenador de Estágio revisando (único papel que revisa, inclusive
  para equivalência — RN-EQ-01).
- **Correção solicitada**: motivo obrigatório; volta para o aluno em modo editável.
- **Aprovado / Aprovado parcialmente / Reprovado**: estado final **dentro do
  sistema** — é a decisão do Coordenador de Estágio, não sujeita a uma segunda
  aprovação de outro papel (reprovado pode gerar novo rascunho vinculado, conforme
  decisão do coordenador).

Depois de **Aprovado**, o documento segue para materialização física **fora do
sistema**: impressão, encaminhamento ao assinante físico cabível (Coordenador de
Curso para equivalência; Diretor da Unidade/Concedente/Estagiário para TCE, TATCE e
RTCE), reconhecimento de firma quando exigido, e devolução à Secretaria. O sistema não
acompanha esse trâmite passo a passo — só registra o resultado quando alguém faz
upload do documento assinado digitalizado.

O **TCE** segue o fluxo próprio definido em §8 ("Fluxo do TCE", 2026-11-27): a
análise do coordenador sobre o espelho no sistema é **obrigatória** e é ela que libera
a impressão; a assinatura é registrada pelo coordenador, sem upload. (A redação
anterior — "Gerado → Aguardando assinaturas → Assinado/Anexado", confirmado por
upload — foi substituída.) TATCE e RTCE seguem o mesmo modelo (§8, "Aditivo e
rescisão", 2026-11-27).

## 7. Requisitos funcionais

- **RF-01**: o sistema deve permitir ao aluno abrir um novo processo de estágio
  escolhendo a modalidade (Convencional ou Equivalência).
- **RF-02**: para Convencional, o sistema deve coletar obrigatoriedade, remuneração e
  (se aplicável) natureza jurídica da concedente, e gerar automaticamente o Anexo de
  TCE correto (A, B ou C + sub-variante).
- **RF-03**: o sistema deve gerar o PAE pré-preenchido com os dados já informados no
  TCE do mesmo processo, evitando redigitação.
- **RF-04**: o sistema deve permitir upload de documentos assinados digitalizados
  (TCE, PAE, apólice, aditivos, rescisão, relatórios, avaliação) associados ao
  processo do aluno.
- **RF-05**: o sistema deve permitir ao coordenador listar processos por status,
  curso e prazo (ex.: "TCEs vencendo em 20 dias sem aditivo").
- **RF-06**: o sistema deve permitir ao coordenador registrar parecer (aprovado /
  aprovado parcialmente / reprovado / correção solicitada) com motivo, em qualquer
  documento do fluxo de aprovação (§6).
- **RF-07**: o sistema deve impedir a submissão de um Relatório Parcial cujo período
  se sobreponha a um relatório parcial já existente no mesmo processo (RN-RP-02).
- **RF-08**: o sistema deve calcular e exibir a data "início válido para carga
  horária" automaticamente quando o PAE for aprovado (RN-PAE-01).
- **RF-09**: o sistema deve notificar (painel e, se configurado, e-mail) quando um
  TCE estiver a ≤ 20 dias do término sem TATCE em andamento (RN-TATCE-01).
- **RF-10**: o sistema deve oferecer, para Equivalência, a ficha de solicitação com
  checklist de documentos por tipo de vínculo (RN-DVE-01) e registrar a decisão do
  **Coordenador de Estágio** (RN-EQ-01), com o nome do Coordenador de Curso apenas
  como campo de referência no documento gerado para assinatura física.
- **RF-11**: todo documento gerado deve poder ser exportado em PDF/DOCX para
  impressão e assinatura física, mantendo os textos oficiais de cláusulas intactos.
- **RF-12**: toda mudança de parecer/estado deve ficar registrada em um histórico
  auditável (quem, quando, de qual estado para qual estado, motivo).
- **RF-13**: o acesso aos arquivos anexados (documentos pessoais, carteira de
  trabalho, RG) deve ser restrito ao próprio aluno e ao(s) Coordenador(es) de Estágio
  responsáveis pelo seu curso — nenhum outro papel externo (Coordenador de Curso,
  Diretor da Unidade, empresa) acessa o sistema.
- **RF-14**: o Administrador do sistema deve poder fazer upload de uma planilha
  `.xlsx`/`.csv` (colunas de §5.1, ex.: o CSV do exportador do SIGA) e o
  sistema deve fazer upsert por RA, mostrando um resumo antes de confirmar (RN-IMP-01
  a RN-IMP-03).
- **RF-15**: o sistema deve impedir que um e-mail não encontrado em Email
  Institucional/`Email1`/`Email2` de algum RA importado assuma o papel `student`
  (RN-IMP-04, RN-IMP-05).
- **RF-16**: o sistema deve impedir que um mesmo RA seja vinculado a mais de uma conta
  de login simultaneamente (RN-IMP-06).

## 8. Decisões de negócio confirmadas com a coordenação (revisão de 2026-11-23)

Os pontos antes marcados **[VALIDAR]** foram revisados e decididos; não há mais
pendências abertas nesta versão do spec:

1. ✅ Relatório Final dispensa Relatório Parcial em estágios ≤ 6 meses. (RN-RF-01)
2. ✅ Rescisão (RTCE) encerra o processo **sem** exigir Relatório Final. (RN-RTCE-01)
3. ✅ Rescisão por CLT **não** gera sugestão/vínculo automático com equivalência — regra
   descartada. (RN-RTCE-02, removida)
4. ✅ Saldo de horas de equivalência parcial é **só registro informativo**, sem abrir
   processo complementar automático. (RN-EQ-03)
5. ✅ Quem **decide** equivalência dentro do sistema, em **todos** os cursos da
   unidade, é o **Coordenador de Estágio** — o Coordenador de Curso só assina
   fisicamente depois, sem acesso ao sistema. (RN-EQ-01, revisado em 2026-11-23)

### Revisão adicional de atores (2026-11-23)

Nesta mesma rodada de revisão, ficou confirmado que o sistema tem **apenas dois
papéis de análise com login**: Aluno e Professor Coordenador de Estágio. Coordenador
de Curso, Diretor da Unidade e Supervisor da empresa são sempre destinatários
físicos/offline, nunca usuários do sistema (ver `constitution.md` §2 e `spec.md` §1).
Essa revisão corrige a primeira versão deste spec, que havia modelado "Coordenador de
Curso" como um segundo papel com login — isso foi descartado.

### Cadastro de alunos por importação (2026-11-23)

Decisão adicional: o cadastro de aluno não é autoatendimento livre. Um terceiro papel,
**Administrador do sistema**, importa semestralmente uma planilha do sistema acadêmico
(RA, Nome, CPF, RG, Email1, Email2, Telefone1, Telefone2, Curso, Semestre/Período —
este último incluído em correção posterior do solicitante); o aluno só consegue
logar com um e-mail já presente nessa planilha (§5). Documentos gerados congelam os
dados do aluno do momento da geração (RN-IMP-08). Isso substitui a suposição
original de `plan.md` §5 de que o aluno se cadastraria livremente no primeiro acesso.

### Exportador do SIGA e colunas ampliadas (2026-11-25)

Decisão do solicitante: a planilha passa a vir do script `tools/siga-exporter/`, que
lê a ficha de cada aluno "Em Curso" no SIGA. Com isso:

- Entram também **Nome social, Nascimento, Nacionalidade, Naturalidade e Sexo**
  (antes fora da planilha por minimização de dados). Ficam sob a mesma RLS do restante
  de `student_roster` (admin, o próprio aluno e o coordenador do curso).
- E-mails passam a ser três: **Email Institucional** (CPS, `@aluno.cps.sp.gov.br`) e
  até dois **pessoais** (Email1/Email2). Qualquer um deles vincula a conta de login
  (RN-IMP-04/05); basta um para a linha ser aceita. **Revisto em 2026-12-07**: só o
  institucional vincula e ele é obrigatório (ver "Login do aluno só pelo e-mail
  institucional"). O e-mail `@fatec.sp.gov.br`, que
  também aparece no SIGA, **não** é exportado.
- **Foto do aluno**: o exportador também baixa a foto do SIGA (ZIP separado, um
  `<RA>.jpg` por aluno). Finalidade: ajudar o Coordenador de Estágio a identificar o
  aluno em atendimentos remotos. Fica num bucket **privado** do Storage, visível só ao
  próprio aluno, ao coordenador do curso e ao admin, por URL assinada. Não aparece em
  nenhum documento gerado.
- **Pendência**: o SIGA não mostra o semestre/período atual do aluno de forma direta
  (a ficha só tem "semestres cursados"), então o exportador **não** preenche
  Semestre/Período. Definir com a secretaria de onde vem esse dado, ou se a coluna
  deixa de ser usada.

### Nome nos documentos gerados (2026-11-25)

Documentos de estágio (TCE, PAE e demais) usam sempre o **nome civil** do aluno
(`student_snapshot.full_name`). O nome social, quando existe, é usado apenas nas telas
do sistema (ex.: lista de alunos do coordenador).

### TCE remunerado com concedente pessoa física ou CREA — pendente (2026-11-25)

Os modelos oficiais só têm variante CPF/CREA no Anexo C (obrigatório **não**
remunerado); os Anexos A e B trazem fixo "inscrita no CNPJ". Por isso o banco recusa
TCE remunerado (A/B) com concedente CPF ou CREA, orientando a procurar a coordenação
(T010). Confirmar com a coordenação se esse caso existe e, se existir, qual modelo usar.

### Login do aluno — pendente (2026-11-25)

Por ora mantém-se e-mail + senha com confirmação por e-mail (coordenador e admin
idem). Em aberto, para decisão do solicitante:

- O envio de e-mails usa o SMTP padrão do Supabase, limitado a poucos e-mails por
  hora: não comporta o primeiro acesso de ~900 alunos. Precisa de SMTP próprio ou de
  um login que dispense e-mail.
- Alternativas avaliadas: (1) login com a conta Microsoft institucional
  (`@aluno.cps.sp.gov.br`, provedor Azure do Supabase; pode exigir aprovação da TI do
  CPS) — preferida; (2) primeiro acesso validando RA + CPF + data de nascimento contra
  `student_roster` e senha escolhida pelo aluno. **Descartado**: RA como senha (o RA
  não é segredo — permitiria um colega acessar dados pessoais de outro).

### Fluxo do TCE e papel dos uploads (2026-11-27)

O fluxo vai **do sistema para o papel**, não do papel para o sistema: ninguém precisa
digitalizar documentos assinados para o processo andar.

- **Estados do TCE**: Rascunho → **Em análise** (aluno envia; não edita mais) →
  **Correção solicitada** (coordenador, motivo obrigatório; volta editável para o
  aluno, que reenvia) ou **Aprovado** (coordenador dá o aval sobre o **espelho** — o
  próprio documento renderizado no sistema). Só com o TCE aprovado o aluno baixa o
  `.docx` para imprimir e colher assinaturas, carimbos e reconhecimentos de firma. O
  coordenador pode reabrir um TCE aprovado pedindo correção. **Assinado**: o
  coordenador registra a entrega do TCE assinado (data), sem upload.
- **Estados do processo**: com o TCE registrado como assinado, o processo passa a
  **Arquivado temporariamente** — o hiato entre a entrega do TCE e o fim das
  atividades (status `active`; prorrogação = `extended`). **Encerrado** (`completed`)
  só depois da entrega dos demais documentos: Relatório Parcial (quando o estágio
  passa de 6 meses), Relatório Final e Avaliação do Supervisor.
- **Uploads** (RF-04) continuam existindo, mas só como **apoio** à análise do
  coordenador: nenhuma transição depende deles. Ao pedir correção, o coordenador pode
  pedir que o aluno suba a digitalização de algum documento.
- **Congelamento (RN-IMP-08)**: os dados do aluno e da concedente são copiados a cada
  envio para análise e ficam definitivos na aprovação — o coordenador aprova
  exatamente o que será impresso; reimpressões usam a cópia aprovada.
- **Apólice (RN-SEG-01)**: no sistema, só número e seguradora (preenchem o TCE).

### PAE (2026-11-27)

- ~~O PAE só fica disponível com o TCE aprovado~~ (revisto no mesmo dia, ver
  "Ajustes após o teste completo"): o PAE pode ser preenchido desde que o TCE esteja
  salvo, é enviado só com o TCE enviado e aprovado só com o TCE aprovado. Concedente,
  horário, bolsa, vigência (= período previsto) e dados do aluno vêm sempre do TCE.
  Se o coordenador reabrir o TCE, o PAE em análise ou aprovado volta junto para
  correção.
- Mesmo fluxo do TCE: Rascunho → Em análise → Correção solicitada (motivo obrigatório,
  inclusive no "reprovado" da RN-PAE-03) ou Aprovado, que libera a impressão.
- **Início válido (RN-PAE-01)**: a data mais tardia entre a aprovação do PAE e o início
  da vigência do TCE, gravada automaticamente quando o PAE está aprovado **e** o TCE
  assinado; reabrir o PAE apaga a data.
- **Semestre**: ~~informado pelo aluno no PAE~~ informado na abertura do processo
  (ver "Ajustes após o teste completo"), já que o SIGA não traz o dado.
- **Período real de execução**: sai em branco no documento, para preencher à mão.

### Ajustes após o teste completo (2026-11-27)

- **Obrigatoriedade pelo período**: o aluno informa o semestre (ou ano) na abertura do
  processo e o sistema deriva a obrigatoriedade — cursos semestrais: obrigatório a
  partir do 4º semestre (1º ao 3º: não obrigatório, logo remunerado); **ADS AMS** é
  anual, com 2 anos: obrigatório a partir do 2º ano. Regras por curso em
  `course_settings` (curso sem linha = semestral, 6 semestres, a partir do 4º).
  **Pendente**: confirmar a regra de "SIST.INTERNET (ANUAL)" e dos demais cursos quando
  forem importados.
- **Jornada**: horas semanais calculadas (horas por dia sem o intervalo × dias da
  semana) e obrigatoriamente **inteiras**, com ou sem intervalo; máximo 30 h.
  Intervalo **opcional** (a Lei 11.788 não exige); se houver, início e fim, mínimo de
  **10 minutos**. Sem intervalo, o trecho do modelo oficial ("com intervalo das
  refeições das … às …") é mantido com `--h--` (TCE e PAE).
- **PAE**: preenchível desde o TCE salvo, mostrando os dados atuais do TCE enquanto
  este é editável; envio só com o TCE ao menos enviado (o coordenador recebe os dois
  juntos); aprovação só com o TCE aprovado.
- **Formulários**: máscaras de CNPJ, CPF, CEP, telefone e valor; e-mails validados ao
  sair do campo e no banco; telefone e e-mail da concedente marcados como opcionais.

### Relatório Parcial (2026-11-27)

- Disponível só com o estágio em andamento e **início válido** definido (PAE aprovado
  e TCE assinado). O período começa no início válido ou depois, termina até hoje e
  dentro da vigência do TCE, tem no máximo 6 meses e não se sobrepõe a outro
  relatório do mesmo processo (RN-RP-02, regra do banco).
- **Horas estagiadas** não podem passar de horas semanais do TCE × semanas do período
  (bloqueia, mostrando a conta).
- **Semestre/ano**: vem da abertura do processo, mas o aluno confirma em cada
  relatório.
- Mesmo fluxo do TCE/PAE (rascunho → em análise → correção | aprovado → impressão);
  rascunho nunca enviado pode ser descartado. RN-RP-01: o sistema avisa a partir de
  30 dias antes de completar 6 meses desde o último período relatado (ou do início
  válido), sem bloquear; não avisa se a vigência termina antes.
- O rodapé do modelo oficial é cópia do PAE ("DECLARAÇÃO: plano definido em",
  "PARECER: plano"); mantido como está, com a data da declaração **em branco** para a
  empresa preencher à mão. Divergência registrada em `templates/README.md`.

### Relatório Final (2026-11-27)

- Um por processo, disponível com o estágio em andamento. **Período**: do início
  válido ao término informado pelo aluno (até o fim da vigência); pode ser preenchido
  durante o estágio, mas **só é enviado depois do término**.
- RN-RF-01: envio exige o PAE aprovado e ao menos um relatório parcial aprovado,
  exceto quando a vigência do TCE tem no máximo 6 meses. RN-RF-02: total de horas
  acima do máximo pelo TCE no período é **bloqueado**; divergência com a soma dos
  relatórios parciais aprovados (mais o máximo possível depois do último) é só
  **aviso**.
- **Organograma**: o aluno envia uma imagem JPG/PNG, que o sistema insere no
  documento (o espelho já mostra); não pode ser apagada com o relatório enviado.
- **Coordenador da Fatec Mococa** na capa: nome do **Coordenador de Curso**, digitado
  pelo aluno (não tem conta no sistema).
- Datas da capa (mês/ano) e da assinatura: as do dia da geração; o "Aceite do
  supervisor da Fatec Mococa" e sua data ficam para preencher à mão.
- Seção "Análise da estrutura organizacional (para empresa privada)": obrigatória;
  quando não se aplica, o aluno escreve "Não se aplica".

### Avaliação de desempenho e encerramento (2026-11-27)

- A **Avaliação de Desempenho** é preenchida **no papel** pelo supervisor: o sistema
  gera o documento (depois do relatório final aprovado) com identificação e Termo de
  Encerramento — nome, departamento, período e total de horas do relatório final — e
  deixa em branco as letras I/R/B/O, as marcações S/N, os comentários e o "aprovado /
  reprovado". Ao receber o papel, o coordenador registra no sistema **só o resultado
  da empresa e a data** (pode corrigir enquanto o estágio estiver em andamento).
- RN-AVAL-01: esse resultado é informativo. O coordenador **encerra o estágio** com
  o **parecer final** (aprovado / reprovado, motivo obrigatório na reprovação), o que
  exige o relatório final aprovado, a avaliação registrada e nenhum relatório parcial
  em análise ou em correção. O processo vai a **Encerrado** e não muda mais (nem
  anexos). Encerrar só é possível por essa ação.

### Aditivo e rescisão (2026-11-27)

- **TATCE e RTCE seguem o fluxo do TCE**: o aluno preenche no sistema, o coordenador
  analisa o espelho e aprova (ou pede correção), o aluno imprime e colhe as assinaturas,
  e o coordenador registra o documento assinado (sem upload). Ambos só existem com o
  TCE assinado e o estágio em andamento, e não andam juntos: com um deles em análise ou
  aprovado, o outro não é enviado. Nenhum dos dois cabe com o relatório final enviado.
- **TATCE**: vários por processo, um em andamento por vez. A nova vigência começa no
  dia seguinte ao término em vigor (só o novo término é informado), respeita os 2 anos
  na mesma concedente contados do início do TCE (salvo PCD) e o aditivo precisa ser
  enviado, aprovado e assinado **antes** do término em vigor (não se prorroga TCE
  vencido). Nova apólice (número + seguradora) é opcional. A cláusula de valores é só
  **correção de erro material** (texto do exemplar: o valor correto vale "desde o
  início"), com bolsa obrigatória e auxílio-transporte opcional; não serve para
  reajuste. Assinado, atualiza `current_end_date` e o processo vai a **Prorrogado**
  (RN-TATCE-03); as regras de relatórios usam o término em vigor.
- **RTCE**: uma por processo; data da rescisão entre o início da vigência e antes do
  término em vigor, motivo da lista fixa. Assinada, o processo vai a **Rescindido** e
  fica imutável como o encerrado (relatórios em rascunho ou em análise deixam de
  andar); não há relatório final nem parecer final (RN-RTCE-01).
- **RN-TATCE-01**: o aviso aparece ao aluno (página do processo) e ao coordenador
  (Processos → prazo "Vigência termina em até 20 dias sem aditivo") quando faltam 20
  dias ou menos e não há aditivo nem rescisão em andamento.
- Situação e datas oficiais do processo (`status`, `valid_start_date`,
  `current_end_date`) deixaram de ter grant de escrita para o cliente: só as funções do
  servidor as mudam.
- Os modelos de TATCE e RTCE foram reconstruídos (`templates/tatce.docx`,
  `templates/rtce.docx`) e **precisam ser validados pela coordenação** antes do uso
  real (constitution §3; templates/README.md).

### PAE assinado (2026-11-28)

Achado no teste completo: o PAE terminava em "aprovado" e, com o TCE assinado, saía da
fila do coordenador sem nenhum registro da entrega do papel.

- O PAE ganha o estado **Assinado**: o coordenador registra "PAE assinado entregue"
  com a data, como no TCE (sem upload). Exige o PAE aprovado e o **TCE já assinado**
  (o PAE é entregue junto com o TCE); a data não pode ser futura nem anterior à
  aprovação. Assinado, o PAE não é reaberto. PAE aprovado aguardando a entrega fica na
  fila do coordenador.
- **RN-PAE-01 revista**: início válido para a carga horária = a data mais tardia entre
  a **assinatura do PAE** e o início da vigência do TCE, definida só com TCE e PAE
  assinados (antes: a aprovação do PAE). Relatórios parciais e final continuam
  dependendo do início válido.
- Processos em andamento sem relatórios e com PAE só aprovado perderam o início válido
  na migração `20261128000000_pae_signed` (em 2026-11-28, só o TESTE-0001).

### Ajustes do 2º teste (2026-11-28)

- **Caixa alta**: os textos da concedente (nome, endereço, bairro, cidade, UF,
  representante e cargo), da apólice (TCE e termo aditivo), do PAE (departamento,
  supervisor e cargo — o cronograma fica como digitado) e do endereço do aluno em
  "Meus dados" são gravados em maiúsculas (o banco converte; o formulário já mostra
  em maiúsculas). E-mails e site ficam como digitados. Vale para valores novos ou
  alterados: dados e cópias já gravados não mudam.
- **Meus dados**: máscara de CEP e telefone; e-mail conferido ao sair do campo e no
  banco.
- **TCE — jornada**: a checagem de 6 horas diárias e da soma semanal é refeita ao
  mudar qualquer horário (antes ficava o aviso antigo ao preencher o intervalo).
- **TCE — assinaturas**: na tabela de assinaturas, embaixo do nome do aluno sai
  "ESTAGIÁRIO"; na coluna da concedente sai o **nome do representante legal** (quem
  assina; antes saía o nome da empresa) e embaixo "CONCEDENTE DE ESTÁGIO". O nome da
  empresa fica no carimbo. Divergência do modelo oficial: ver templates/README.md.
- **TCE — cópia da apólice obrigatória** (revê "uploads só de apoio", 2026-11-27): o
  aluno só envia o TCE com um anexo "Cópia da apólice de seguro" no processo, que não
  pode ser apagado com o TCE enviado, aprovado ou assinado. Os demais anexos
  continuam opcionais.
- **PAE — data do plano**: "plano definido em" não pode ser anterior ao envio do TCE
  para análise (o envio mais recente, se o TCE foi reaberto).

### Equivalência (2026-11-29)

> O fluxo, a RN-EQ-02 revista e a marcação dos 8 itens da ficha foram substituídos por
> "Equivalência — duas análises" (2026-11-30), abaixo.

- **Fluxo**: o aluno escolhe o vínculo, informa o semestre e os dados da declaração
  (cargo, admissão, período e **de 2 a 20 atividades**, quem assina); o sistema gera a
  **Declaração de Vínculo** no modelo oficial para a empresa — ou o contador, no MEI —
  imprimir no papel timbrado, assinar e reconhecer firma. O aluno anexa a declaração
  assinada e os demais documentos e envia. O **Coordenador de Estágio** confere
  (checklist RN-DVE-02, informativo, gravado a cada marcação) e decide — total / parcial com horas restantes /
  não equivalente com motivo — ou pede correção; pode refazer a decisão até a ficha
  assinada. A **ficha** sai com a decisão marcada, o aluno e o Coordenador de Curso
  assinam no papel, e o processo só é **encerrado quando o coordenador de estágio
  registra a ficha assinada entregue** (final_result aprovado para total/parcial,
  reprovado para não equivalente).
- **Vínculos**: só **CLT, sócio/dono e MEI**. Registro de autônomo, contrato de
  prestação de serviços e recibo RPA são anexos que acompanham conforme o caso (não
  são vínculos).
- **RN-EQ-02 revista**: o envio exige **todos os anexos do vínculo** — CLT: declaração
  assinada + carteira de trabalho; sócio: declaração + contrato social; MEI:
  declaração do contador + certificado MEI + contrato com a tomadora. Os demais são
  opcionais. Enviados, esses anexos não são apagados (o coordenador pede correção).
- Os 8 itens da ficha ("preencher com X") são marcados **pelos anexos enviados**, sem
  marcação manual. O Coordenador de Curso não tem campo de nome no modelo: só o
  carimbo/assinatura no papel (o `course_coordinator_name` do data-model não foi criado).
- RN-EQ-03: as horas restantes ficam no pedido e aparecem para o aluno; nenhum processo
  convencional é aberto automaticamente.

### Equivalência — duas análises (2026-11-30)

Confirmado com a coordenação (migração `20261130010000_equivalence_two_stage`):

- **Pré-análise** (`submitted`): o aluno preenche o vínculo e a declaração (atividades)
  e anexa os documentos do vínculo em **cópia simples, ainda sem assinatura, carimbo ou
  autenticação**. O Coordenador de Estágio **aprova a prévia** (`pre_approved`, não é o
  parecer) ou pede correção dos dados (`changes_requested`).
- **RN-EQ-02 revista de novo**: no envio são obrigatórios os anexos do vínculo **sem a
  declaração**, que o próprio sistema gera — CLT: carteira de trabalho; sócio: contrato
  social; MEI: certificado MEI + contrato com a tomadora.
- **Prévia aprovada**: o aluno imprime no papel timbrado, colhe assinaturas e rubricas,
  reconhece firma, autentica os anexos e **protocola na Secretaria (obrigatório)**.
  Anexar os digitalizados no sistema é **opcional**.
- **Recebimento**: a Secretaria não tem login; o **Coordenador de Estágio sinaliza no
  sistema que pegou os documentos** (só a data, sem nº de protocolo) → `received`
  (análise final).
- **Análise final** (sobre o papel): conferência RN-DVE-02 e os **8 itens da ficha
  entregues no papel** são marcados pelo coordenador, gravados a cada clique
  (pré-marcados no recebimento com a declaração, os anexos exigidos e os enviados). O
  coordenador dá o **parecer** (total / parcial com horas / não equivalente com
  motivo) ou a **devolutiva** com as correções dos documentos (`returned`): o aluno
  corrige e protocola de novo, e o coordenador registra o novo recebimento. Correção
  nos **dados** (ex.: atividades) volta para `changes_requested` e exige nova
  pré-análise e nova entrega.
- Depois do parecer, sem mudança: a ficha sai com a decisão, o Coordenador de Curso
  assina no papel e o registro da ficha assinada encerra o processo. O parecer pode ser
  refeito, ou virar devolutiva, até esse registro.
- **Encerrar sem parecer** (confirmado em 2026-11-30; migração
  `20261130020000_equivalence_cancel`): o Coordenador de Estágio pode encerrar o
  processo **já na prévia** — e em qualquer etapa antes da ficha assinada, mesmo sem
  pedido criado — por **falecimento do aluno, desistência do estágio, desistência do
  curso** ou outro motivo (descrição obrigatória). Não é "não equivalente": o pedido
  vai a "Encerrado sem parecer" (`cancelled`), o processo a Encerrado com
  `final_result = cancelled` e motivo, e não é reaberto.

### Auxílio-transporte no TCE (2026-11-30)

- Os Anexos A e B só têm campo para o valor da bolsa; a cláusula IV cita o
  auxílio-transporte sem valor ("e auxílio transporte, conforme acordado entre as
  partes"). Decidido manter o modelo oficial: o TCE **não** tem campo de valor de
  auxílio-transporte, e a tela do TCE avisa o aluno disso. O valor só aparece na
  cláusula de correção de erro material do TATCE, que já o prevê.

### Entrega do TCE e do PAE em papel (2026-11-30)

- A página do processo mostra ao aluno um passo a passo enquanto o TCE ou o PAE está
  aprovado para impressão: 3 vias de cada (PAE em papel timbrado da empresa) e 1 cópia
  da apólice; assinaturas do aluno, do representante legal (TCE) e do supervisor (PAE)
  com carimbos; entrega na Secretaria Acadêmica.
- **Rubricas**: aluno e supervisor de estágio rubricam todas as páginas do TCE e do PAE,
  exceto a página de assinaturas.
- **Reconhecimento de firma**: não é exigido no TCE nem no PAE (só na equivalência).
- **Retirada das vias (revê RN-TCE-06)**: o aluno retira as vias na Secretaria **a
  partir de** 5 dias úteis após a entrega (não "em até"), para dar prazo ao coordenador.
- Dúvidas do aluno sobre o processo: procurar o coordenador de estágio.
- O passo a passo é **ilustrado** (páginas reais do TCE e do PAE com dados fictícios,
  onde assinar/rubricar/carimbar, calendário dos dias úteis, destino das vias), com
  animações que respeitam "reduzir movimento".

### Orientações públicas (2026-11-30)

- Guias de instrução ficam em **páginas públicas, sem login** (`#/orientacoes` e
  `#/orientacoes/<guia>`), para o **coordenador de estágio copiar o link** (botão
  "Copiar link", visível só para ele) e enviar por WhatsApp, e-mail etc. ao responder
  dúvidas. Os próximos guias entram no mesmo lugar.
- Só conteúdo geral: nenhum dado de aluno ou de processo; as imagens usam dados
  fictícios. Na página do processo, o aluno vê o mesmo guia adaptado à situação dele.
- O link usa `VITE_PUBLIC_URL` (endereço publicado) ou, sem ela, o endereço aberto no
  navegador; aberto em `localhost`, o link só funciona naquele computador (a tela avisa).
  Para os alunos abrirem, o sistema precisa estar publicado (T004).

### Ajuda nos campos do Relatório Parcial (2026-12-01)

- Cada campo de texto do Relatório Parcial (exceto "Outros comentários"), as horas
  estagiadas e a lista de atividades têm um botão **"?"** ao lado do rótulo que abre
  um popup em linguagem simples: o que escrever, perguntas que ajudam, um exemplo e o
  que evitar. As orientações entre parênteses continuam no rótulo.
- Exemplos **neutros**, que servem para qualquer curso (não há texto por curso).
- A data da "DECLARAÇÃO: plano definido em" do Relatório Parcial e da Avaliação de
  Desempenho **continua em branco**, preenchida à mão (decidido em 2026-12-01; a
  hipótese de usar a data final do relatório fica para depois).

### Entrega do Relatório Parcial em papel (2026-12-01)

- Aprovado o relatório, o aluno imprime **1 via em papel comum** (não precisa do papel
  timbrado), assina no quadro "Estagiário" e rubrica todas as páginas, exceto a das
  assinaturas. O **supervisor** escreve à mão a data da declaração ("plano definido
  em"), assina, coloca o carimbo da empresa (com CNPJ) e o dele e rubrica as mesmas
  páginas. O quadro "Coordenador de estágios — Parecer" fica em branco.
- O aluno entrega a via na **Secretaria Acadêmica**; ela **fica com a Fatec** (não há
  retirada). O guia sugere ao aluno guardar uma foto ou cópia.
- Novo estado **Assinado** (`signed`): o coordenador registra o relatório assinado
  entregue, com a data da assinatura (não futura, não anterior à aprovação), sem
  upload. Assinado, o relatório não é reaberto e continua podendo ser reimpresso. O
  relatório final (RN-RF-01) aceita o parcial aprovado ou assinado; **encerrar o
  estágio** exige que os relatórios parciais aprovados estejam assinados. (Criado no
  mesmo dia como "Entregue"/`delivered`; renomeado para seguir a convenção abaixo.)
- **Convenção para documentos assinados em papel** (TCE, PAE, Relatório Parcial, termo
  aditivo, rescisão, ficha de equivalência — e os próximos, como o Relatório Final e a
  Avaliação, se passarem a ter registro): depois de "Aprovado para impressão", o estado
  final é **Assinado** (`signed`), com a data em `signed_on`, registrado só pelo
  coordenador por uma rpc `register_<documento>_signed(…, p_signed_on date)` quando o
  papel assinado chega (data não futura nem anterior à aprovação; sem upload). Assinado
  não volta para correção e continua podendo ser reimpresso. Na fila do coordenador, o
  aprovado aparece como "aguardando a entrega do … assinado".
- O passo a passo é ilustrado como o do TCE/PAE (páginas reais do modelo com dados
  fictícios): aparece na página do relatório enquanto ele está aprovado para impressão
  e como orientação pública em `#/orientacoes/entrega-relatorio-parcial`.

### Entrega do Termo Aditivo em papel (2026-12-01)

- Passo a passo ilustrado do termo aditivo, nos moldes do TCE/PAE: na página do
  aditivo enquanto ele está aprovado para impressão e como orientação pública em
  `#/orientacoes/entrega-termo-aditivo`.
- Segue o caminho do TCE: 3 vias; aluno assina; representante legal assina e carimba;
  aluno e supervisor rubricam todas as páginas, exceto a das assinaturas; a linha
  "Professor Responsável" (Coordenador de Unidade) é da Fatec; entrega na
  **Secretaria Acadêmica**; retirada a partir de 5 dias úteis; 1 via da Fatec, 1 do
  aluno e 1 da empresa. Com apólice nova no aditivo, vai junto 1 cópia dela. Prazo:
  assinado por todos até o término em vigor.
- **A confirmar com a coordenação**: o pedido foi fazer "como no TCE e PAE"; as
  rubricas, o local de entrega (a tela dizia "coordenação de estágio"), a retirada e a
  cópia da nova apólice foram assumidos por analogia.
- O modelo reconstruído passou a manter o fecho, a data e as três assinaturas na mesma
  página (a da concedente ficava separada das outras).

### Relatório Final — horas e ordem dos envios (2026-12-02)

Decidido com a coordenação (migração `20261202000000_final_report_hours`):

- **Rescisão só para encerrar antes do combinado.** Quem cumpre o combinado não tem
  termo de rescisão. O aluno pode, porém, ter cumprido a **carga horária antes do fim da
  vigência**: então encerra pelo relatório final, informando o **término** (qualquer data
  do início válido ao fim da vigência). Na análise, o coordenador vê "término X dia(s)
  antes do fim da vigência".
- **RN-RF-02 revista** (antes só avisava): o **total de horas não pode ser menor** que a
  soma das horas dos relatórios parciais **aprovados ou assinados** — conferido no envio
  (`submit_final_report`), não ao salvar o rascunho, porque os parciais podem mudar
  enquanto o aluno preenche. Total maior continua permitido (há horas depois do último
  parcial).
- **Teto de horas** do final = o maior entre o limite do período pelo TCE e (soma dos
  parciais + o máximo possível depois do último parcial). Sem isso o aluno podia ficar
  sem total válido, porque cada parcial arredonda as semanas começadas (ex.: 30 h
  semanais, dois parciais de 8 dias = 120 h e um final de 16 dias = 90 h). Função
  `final_report_hours_limit` (e `finalHoursLimit` no front).
- **Término do final** não pode ser anterior ao fim do último parcial aprovado/assinado.
- **Ordem dos envios**: o final não é enviado com parcial **em análise ou em correção**;
  com o final **enviado ou aprovado**, não se envia nem se reabre relatório parcial
  (as horas dele já entraram no total). Para mexer num parcial, o coordenador pede antes
  a correção do final.
- **RN-RF-01 revista**: a dispensa do relatório parcial (estágio de até 6 meses) passa a
  valer pela **duração real** — do início válido ao **término informado no final** —, não
  pelo fim da vigência (um aditivo que estende a vigência não obriga o parcial a quem
  terminou em até 6 meses).
- **Ajuda nos campos** do Relatório Final: botão "?" com popup (o que escrever, perguntas,
  exemplo neutro, o que evitar) em término, total de horas, coordenador de curso,
  organograma e em todos os textos, como no Relatório Parcial (`finalReportHelp.ts`).
- **Espelho** (`DocxMirror`): o `docx-preview` agora calcula as paradas de tabulação
  (`experimental: true`); antes, o "Aceite do supervisor da Fatec Mococa: ____" do
  relatório final aparecia como "Mococa: __." (o `.docx` e a impressão sempre estiveram
  corretos). A linha ainda sai mais curta e centralizada que no Word.

### Entrega do Relatório Final em papel (2026-12-02)

Respostas da coordenação:

- **1 via física** do relatório final, **impressa e encadernada** (encadernação
  simples), entregue na **Secretaria Acadêmica**; segue a estrutura do modelo oficial.
  A via fica com a Fatec (o guia sugere ao aluno guardar uma foto ou cópia).
- **Rubrica**: **todas as folhas** do relatório são rubricadas pelo supervisor da
  empresa e pelo estagiário (inclusive a última: o modelo diz "Rubricar todas as folhas
  (supervisor e estagiário)"). O modelo da última página só traz o "Aceite do supervisor
  da Fatec Mococa" e a data, **em branco para a Fatec**; não tem linha de assinatura do
  aluno nem da empresa.
- **Avaliação de Desempenho do Estagiário** acompanha obrigatoriamente o relatório: em
  **papel timbrado da empresa**, com as notas do supervisor, o termo de encerramento
  (total de horas) e as assinaturas e carimbos (CNPJ da empresa e identificação do
  supervisor). O aluno assina no quadro "Estagiário — Identificação e assinatura" da
  última página; a empresa assina e carimba no quadro "Empresa"; o "Coordenador de
  estágios — Parecer" fica em branco.
- O guia (`#/orientacoes/entrega-relatorio-final` e na página do relatório aprovado)
  segue o padrão dos outros. O último passo mostra o relatório "Assinado" e o
  **encerramento**: o coordenador registra o resultado da avaliação e encerra o estágio
  com o parecer final (Encerrado).
- **Encadernação (confirmado em 2026-12-02)**: só o relatório final é encadernado. A
  Avaliação de Desempenho (com o termo de encerramento) **não é encadernada junto**: vai
  solta, acompanhando o relatório na entrega. O guia traz essa ressalva em destaque no
  passo 4 e nas dúvidas comuns.
- **A confirmar com a coordenação**: quantidade de vias da avaliação (assumida 1).

### Relatório Final assinado e encerramento (2026-12-02)

Decidido com a coordenação (migração `20261202010000_final_report_signed`):

- O Relatório Final segue a **convenção dos documentos assinados em papel** (§8,
  2026-12-01): depois de "Aprovado para impressão" o estado final é **Assinado**
  (`signed`), com a data em `signed_on`, registrado só pelo coordenador por
  `register_final_report_signed(p_report, p_signed_on)` quando o papel chega (relatório
  encadernado e avaliação de desempenho solta). Data não futura nem anterior à
  aprovação; sem upload. Assinado não volta para correção, não é alterado e continua
  podendo ser reimpresso; a avaliação de desempenho passa a ser liberada também com o
  relatório assinado.
- **O encerramento exige o relatório final ASSINADO** (revê RN-AVAL-01, que exigia só
  o aprovado): `close_internship` recusa com "exige o relatório final assinado" até o
  registro. Continuam exigidos a avaliação da empresa registrada e os parciais
  aprovados já assinados. A ordem no papel não importa para o sistema: o coordenador
  pode registrar a avaliação antes ou depois do relatório assinado, mas só encerra com
  os dois.
- O **assinado entra nas regras de ordem dos envios** (§8, "horas e ordem dos
  envios"): com o final enviado, aprovado ou assinado, não se envia nem se reabre
  relatório parcial, e aditivo e rescisão não cabem.
- Fila e etapa do processo: o aprovado aparece como "aguardando a entrega do relatório
  final assinado" (com o aluno); o assinado, como "aguardando avaliação e encerramento"
  (com o coordenador).

### Gestão dos coordenadores pelo Administrador (2026-12-06)

Pedido do solicitante: o admin, que só importava alunos, passa a gerenciar os usuários
dos coordenadores (migração `20261206000000_coordinator_management`, T081–T083). Sem
servidor próprio nem chave `service_role` no front, nada é feito direto em
`auth.users`:

- **Curso(s) de cada coordenador** em `coordinator_courses` (substitui
  `profiles.course`). Um coordenador pode ter vários cursos e um curso pode ter mais de
  um coordenador (titular e substituto); o recorte de acesso é o conjunto. Só cursos
  existentes no cadastro importado podem ser atribuídos (um nome digitado errado não
  daria acesso a nada). Todo coordenador fica com ao menos um curso. A tela do admin
  destaca curso com alunos e **sem coordenador ativo**.
- **Cadastro por convite**: o admin informa e-mail, nome e curso(s); o professor cria a
  própria senha pelo "Primeiro acesso" com esse e-mail e, ao confirmar o e-mail, vira
  coordenador. Se o e-mail já tinha conta confirmada sem perfil, o vínculo é imediato.
  E-mail que está no cadastro de alunos, que já é de coordenador ou que tem outro
  papel é recusado. Convite pendente pode ser editado ou cancelado.
- **Redefinir senha**: o admin dispara o e-mail de redefinição do Supabase Auth para
  um coordenador ativo; nunca define nem vê a senha. A tela de login ganhou "Esqueci
  minha senha" para todos (aluno, coordenador, admin). Usa o **modelo de e-mail
  padrão** do Supabase (no plano gratuito o modelo não pode ser editado sem SMTP
  próprio): o pedido sai por um cliente em fluxo implícito, e o link volta ao app com
  a sessão de recuperação no fragmento (`#access_token=…&type=recovery`), o que
  funciona em qualquer navegador — com PKCE só funcionaria no navegador que pediu, e
  falharia sempre que o admin pede para outra pessoa. O app guarda os tokens na aba,
  troca a URL por `#/redefinir-senha` e só cria a sessão ao salvar a nova senha. O
  endereço do Pages deve estar em Authentication → URL Configuration (Site URL ou
  Redirect URLs, editáveis no plano gratuito). Limitação: o link padrão é gasto ao ser
  aberto, então um antivírus de e-mail que abra links sozinho pode invalidá-lo (pedir
  outro resolve).
- **Desativar em vez de excluir**: o coordenador desativado perde o papel no banco
  (`current_app_role()` = `null`) e vê só o aviso "Acesso desativado"; pareceres e
  histórico continuam com o autor original. Pode ser reativado. Trocar o coordenador
  de um curso = editar os cursos de cada um.
- **Trocar o e-mail** de quem já tem conta não é possível sem `service_role`: desativa
  e convida o novo e-mail.
- **Registro** das ações do admin em `admin_events` (convites, edições, desativação,
  reativação, redefinição de senha e o primeiro acesso do convidado), mostrado na tela.
- Fora do escopo: o admin continua sem acesso a processos e documentos; não gerencia
  outros admins nem alunos (aluno usa "Esqueci minha senha").

### Login do aluno só pelo e-mail institucional (2026-12-07)

Decisão do solicitante, para forçar o uso do e-mail institucional (migração
`20261207000000_institutional_email_login`; revê RN-IMP-04/05 e o item de e-mails do
"Exportador do SIGA", 2026-11-25):

- O **primeiro acesso do aluno só vincula a conta pelo Email Institucional**. Conta
  criada com Email1/Email2 fica "sem vínculo", e a tela orienta a usar o institucional.
  O domínio não é travado (vale o que o SIGA tiver em Email Institucional; na planilha
  de 2026-12-07, 1 de 348 alunos tinha `@cps.sp.gov.br` em vez de
  `@aluno.cps.sp.gov.br`).
- Na importação, **Email Institucional é obrigatório** (coluna e valor) e **único**: na
  planilha, na base e por índice único em `student_roster.email_institutional`.
- **Email1 e Email2 viram só contato** (coordenador, documentos gerados): continuam
  importados, mas podem se repetir entre RAs — na planilha de 2026-12-07 um aluno tinha
  como Email2 o Email1 de outra aluna e era recusado só por isso.
- Convites de coordenador continuam recusando qualquer e-mail (institucional ou
  pessoal) que esteja no cadastro de alunos.

Novas pendências identificadas durante a implementação devem ser adicionadas aqui à
medida que surgirem, para manter o spec como registro vivo das decisões do projeto.
