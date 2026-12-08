# Constitution — Sistema de Estágio Fatec Mococa

## 1. Propósito

Software para **elaboração e análise da documentação de estágio supervisionado** da
Fatec Mococa (Centro Paula Souza), cobrindo as duas modalidades existentes hoje no
processo da unidade:

1. **Estágio Convencional** (obrigatório ou não obrigatório, com TCE + PAE + relatórios);
2. **Estágio por Equivalência** (validação de experiência profissional prévia como
   substituta do estágio obrigatório).

O sistema deve ajudar o **aluno** a preencher corretamente cada documento exigido pela
instituição e ajudar o **coordenador de estágio** a analisar, dar parecer e acompanhar
prazos — reduzindo erros de preenchimento, documentos incompletos e retrabalho que hoje
ocorrem no processo em papel.

## 2. Usuários (confirmado com o solicitante, revisão de 2026-11-23)

O sistema tem **três papéis com login**:

- **Aluno estagiário** — preenche os documentos de estágio convencional ou de
  equivalência e acompanha o andamento da análise. Não se auto-cadastra livremente:
  seu cadastro básico vem da importação semestral do sistema acadêmico (§2.1).
- **Professor Coordenador de Estágio** — é o único revisor dentro do sistema. Analisa
  **toda** a documentação (convencional **e** equivalência), solicita
  correções/mudanças e registra o parecer (aprovado, reprovado, aprovado
  parcialmente). O parecer dele já é a **decisão final** do processo dentro do
  sistema — não existe uma segunda instância de decisão no software.
- **Administrador do sistema** — papel estritamente técnico/operacional, sem acesso a
  processos de estágio: importa a planilha semestral de alunos (RA, nome, CPF, RG,
  e-mails, telefones, curso, semestre/período) exportada do sistema acadêmico. Ver `spec.md` §5 para as
  regras de importação e vínculo de conta. Também gerencia os usuários dos
  coordenadores — convite, curso(s) de cada um, envio de redefinição de senha e
  desativação —, sem nunca conhecer a senha de ninguém (`spec.md` §8, 2026-12-06).

### 2.1 Origem do cadastro de aluno

O aluno não escolhe seus próprios dados básicos (nome, RA, CPF, RG, e-mails,
telefones, curso, semestre/período) — eles vêm prontos da planilha importada pelo
Administrador. O aluno só consegue acessar o sistema com um e-mail que já conste nessa
planilha como seu **e-mail institucional** (CPS; os pessoais não dão acesso — `spec.md`
§8, 2026-12-07); não há cadastro de e-mail arbitrário para o papel de aluno. Dados que a planilha não cobre (endereço, dados complementares específicos de
um documento) continuam sendo preenchidos pelo próprio aluno.

Três papéis citados nos modelos oficiais **não usam o sistema** — são destinatários
externos, 100% offline, de documentos já pré-analisados pelo Coordenador de Estágio:

- **Professor Coordenador de Curso** — recebe o processo (sobretudo de equivalência)
  já decidido pelo Coordenador de Estágio e apenas assina fisicamente o documento, como
  formalização/materialização da decisão já tomada no sistema.
- **Diretor da Unidade / Coordenador de Unidade** — assina fisicamente o TCE e seus
  aditivos/rescisões (é quem assina pela "Instituição de Ensino" nos modelos), também
  sem qualquer acesso ao sistema.
- **Supervisor da empresa concedente** — fornece dados e assina fisicamente; seus
  dados são digitados pelo aluno.

Em outras palavras: o sistema existe para **preencher e pré-analisar** a documentação
**antes** da materialização física (impressão, assinatura, reconhecimento de firma,
carimbo). Depois que o Coordenador de Estágio aprova, o fluxo sai do sistema, é
assinado no papel pelas partes cabíveis, e volta ao sistema apenas como um upload do
documento assinado digitalizado, para registro e conferência — sem gerar uma nova
etapa de decisão.

## 3. Fonte de verdade

Os formulários e procedimentos oficiais fornecidos pela Fatec Mococa (pasta
`Convencional/` e `Por Equivalência/`) são a fonte de verdade sobre campos, cláusulas e
fluxo. Qualquer divergência entre este SDD e os modelos oficiais deve ser resolvida a
favor dos modelos oficiais, e sinalizada para validação do coordenador de estágio.

Duas observações registradas pelo próprio solicitante, que **contrariam ou completam**
os modelos oficiais, foram incorporadas como regras de negócio (ver `spec.md`):

- No processo de equivalência, quem assina/decide **é o Coordenador de Curso**, não o
  "Coordenador de Estágios" citado no rodapé do formulário oficial.
- Existem dois modelos de documento hoje **ausentes** do site oficial, mas usados na
  prática: Termo Aditivo ao TCE (TATCE) e Rescisão de TCE (RTCE). Ambos foram
  reconstruídos a partir de exemplares reais preenchidos e devem ser tratados como
  modelos de primeira classe no sistema.

## 4. Restrições legais e normativas

- Lei nº 11.788/2008 (Lei do Estágio) rege prazos, obrigatoriedade de seguro, limite de
  2 anos por concedente, recesso proporcional, redução de carga horária em período de
  provas, etc. Essas regras são **validações de negócio**, não apenas texto de cláusula.
- O estágio **não pode começar** antes da assinatura do TCE.
- A contagem do período do estágio **só começa a contar a partir da aprovação do PAE**
  pela instituição — mesmo que o TCE já tenha sido assinado antes.
- Prorrogação exige Termo Aditivo (TATCE) firmado com **20 dias de antecedência** do
  vencimento do TCE vigente.

## 5. Privacidade e dados sensíveis

Os documentos tratam de dados pessoais sensíveis de alunos e terceiros (CPF, RG,
endereço, remuneração, carteira de trabalho, dados de saúde indiretos via seguro). O
sistema deve:

- Aplicar controle de acesso por papel (aluno só vê os próprios processos; coordenador
  vê os processos do seu curso/unidade);
- Nunca expor arquivos de documentos (PDF/DOCX gerados ou anexados) publicamente —
  acesso sempre autenticado e por URL assinada/temporária;
- Tratar cópias de carteira de trabalho, RG e comprovantes como anexos restritos, não
  como texto pesquisável indexado publicamente.

## 6. Não objetivos (v1)

- Não substitui a assinatura física/reconhecida em cartório onde a lei ou o modelo
  exigir firma reconhecida — o sistema apenas gera o documento e registra o anexo
  assinado.
- Não integra com folha de pagamento da concedente nem com o seguro de acidentes
  (apenas registra número da apólice/seguradora informados).
- Não é um sistema acadêmico completo (não controla matrícula, grade, TCC); apenas o
  módulo de estágio.

## 7. Princípios de implementação

- **Modelo-fonte único**: cada tipo de documento tem um único "modelo" (template) por
  variante legal (ex.: TCE Anexo A/B/C), nunca campos livres que divirjam do texto
  oficial.
- **Validação antes de gerar**: o sistema impede a geração de um documento com campos
  obrigatórios vazios ou com combinações inválidas (ex.: concedente MEI tentando usar
  TCE "Obrigatório Remunerado" sem bolsa definida).
- **Rastreabilidade**: toda mudança de estado (enviado, em análise, aprovado,
  reprovado, correção solicitada) fica registrada com autor, data e motivo.
- **Baixo custo operacional**: hospedagem estática (GitHub Pages) + backend gerenciado
  gratuito (Supabase), sem servidor próprio para manter.
