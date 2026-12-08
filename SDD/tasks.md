# Tasks — Lista de Implementação

Tarefas derivadas de `plan.md` §10, agrupadas por fase. Marque `[x]` ao concluir.
IDs estáveis (`T001`, `T002`, ...) para referenciar em commits/PRs.

## Fase 0 — Fundação

- [ ] T001. Criar projeto Supabase (free tier); anotar `SUPABASE_URL` e `anon key`.
- [x] T002. Criar repositório GitHub; scaffold Vite + React + TypeScript.
- [x] T003. Configurar `HashRouter` e layout base com áreas `/aluno` e `/coordenador`.
- [x] T004. Configurar GitHub Actions `deploy-pages.yml` (build + publish via GitHub
      Pages, fonte "GitHub Actions"); validar que o site estático sobe.
      Publicado e validado em 2026-12-01 em https://maiconpires.github.io/FatecEstagio/
      (disparo manual do workflow; variáveis `VITE_SUPABASE_URL`,
      `VITE_SUPABASE_ANON_KEY` e `VITE_PUBLIC_URL` no Actions; build conferido: versão
      atual, chave anon aceita pelo Supabase, tela de login e orientação pública sem erros).
      Pendente fora desta tarefa: cadastrar a URL do Pages em Supabase → Authentication →
      URL Configuration e testar login/primeiro acesso reais no site publicado.
- [~] T005. Criar schema inicial no Postgres (tabela `profiles`, sem trigger ainda —
      a trigger real de vínculo de conta depende de `student_roster` e entra na
      Fase 1, T009b) — ver `data-model.md` §`profiles`.
      Migração escrita em `supabase/migrations/20261124000000_profiles.sql`;
      falta aplicar no projeto (`supabase db push`).
- [x] T006. Implementar tela de login (Supabase Auth) e guarda de rota por
      `profiles.role`. Sem tela de "cadastro" livre: Coordenador de Estágio e
      Administrador são semeados manualmente; o login de aluno só funciona depois da
      Fase 1 (T009b), quando a trigger de vínculo existir.
- [~] T007. Escrever RLS policies básicas de `profiles` (usuário só lê/edita o
      próprio perfil; coordenador lista perfis do seu papel).

## Fase 1 — Importação de alunos (pré-requisito para login de aluno)

> `[~]` = implementado e testado localmente (`npm test`, `npm run test:db`), com
> pendência registrada no item. Em 2026-11-25 as 4 migrações estavam aplicadas no
> Supabase (via SQL Editor) e a importação de ponta a ponta foi validada com a turma
> ADS AMS (44 alunos, 43 fotos; RLS do coordenador e do anônimo conferida).

- [~] T008. Criar tabelas `student_roster` e `student_roster_imports` (habilitar
      extensão `citext` para `email1`/`email2`); RLS: só `role = admin` lê/escreve
      (data-model.md).
- [~] T009. Tela do Administrador: upload `.xlsx`/`.csv` (libs `xlsx` + `papaparse`),
      validação client-side de colunas obrigatórias, chamada de `rpc` de upsert por
      `ra`, e tela de confirmação com `rows_created`/`rows_updated`/`rows_with_error`
      (RF-14, RN-IMP-01 a RN-IMP-03).
- [~] T009b. Implementar a função/trigger `handle_new_user()` (Postgres, `AFTER INSERT
      ON auth.users`) que vincula o e-mail do novo usuário a um RA em
      `student_roster` por `email1`/`email2` e cria `profiles.role = 'student'`;
      cobrir com teste o caso "e-mail não encontrado" (sem criar perfil) e o caso "RA
      já vinculado a outra conta" (RF-15, RF-16, RN-IMP-04 a RN-IMP-06).
- [~] T009c. Criar tabela `student_profile_details` e tela do aluno para preencher
      endereço e contatos preferenciais (RN-IMP-07), reaproveitada pelo PAE (T017) e
      demais documentos que precisem desses campos. Semestre/período **não** entra
      aqui: vem da importação (`student_roster.semester`).
- [~] T009e. Exportador do SIGA (`tools/siga-exporter/`): script de console que
      percorre o Catálogo de Alunos da Unidade (todos os cursos, situação "Em Curso",
      todas as páginas), lê a ficha de cada aluno e gera o CSV de §5.1. Importador,
      `student_roster` e `handle_new_user()` ampliados para nome social, nascimento,
      nacionalidade, naturalidade, sexo e e-mail institucional (spec §8,
      2026-11-25). Pendente: origem do Semestre/Período.
- [~] T009f. Fotos dos alunos: exportador baixa o original da foto do SIGA (a partir
      da miniatura da lista; ZIP `<RA>.jpg|png`, alunos com `padrao.jpg` ficam sem
      foto) — validado no SIGA em 2026-11-25 (GESTÃO TI: 17/17 fotos). Importador envia
      ao bucket privado `student-photos` (migração `20261125000000_student_photos.sql`,
      RLS: aluno/coordenador do curso/admin); Área do Aluno mostra a própria foto. A
      tela do coordenador (T019) deve usar `useStudentPhotoUrl`. Pendente: ver a foto
      na Área do Aluno com uma conta real de aluno.
- [x] T009d. Mensagem de erro amigável no frontend para usuário autenticado sem
      `profiles` (e-mail não encontrado na planilha), orientando a procurar a
      secretaria/coordenação.

## Fase 2 — Estágio Convencional (núcleo)

- [x] T010. Criar tabelas `companies`, `internship_cases`, `tce_documents` (ver
      `data-model.md`), com RLS: aluno só enxerga os próprios casos.
      Migração `20261125010000_internship_cases.sql` + 29 testes no `test:db`: anexo
      derivado (RN-TCE-01/02), 2 anos/PCD (RN-TCE-04), aluno sem status/snapshot,
      coordenador por curso, admin sem acesso. Aplicada e validada no Supabase em
      2026-11-25 (teste de fumaça com rollback).
- [x] T011. Tela "Abrir novo processo" (RF-01): escolher modalidade; se Convencional,
      coletar obrigatoriedade/remuneração/tipo de concedente (RN-TCE-01, RN-TCE-02).
      `/aluno/processos/novo` + "Meus processos" na Área do Aluno + página do processo.
      A natureza da concedente (CNPJ/CPF/CREA) é informada no cadastro da concedente
      (T015), onde fica gravada; aqui o aluno já vê o anexo e o aviso de CNPJ para A/B.
- [x] T012. Lógica de seleção automática do Anexo de TCE (A/B/C + sub-variante) a
      partir das respostas acima (RF-02). `src/features/cases/annex.ts` (espelho da
      regra do banco, com testes) + `tceTemplateFile()` para o docgen (T014).
- [x] T013. Converter os `.docx` oficiais dos Anexos A/A1/B/C em templates com
      placeholders (`templates/`); validar visualmente contra o original.
      Gerados por `npm run build:templates` (campo a campo, conferindo o texto de
      exemplo), testados em `src/lib/docgen/templates.test.ts` e comparados
      visualmente (LibreOffice) com os originais. Tags, origem dos dados e divergências
      dos modelos oficiais em `templates/README.md`.
- [x] T014. Implementar `docgen` (docxtemplater) para gerar o TCE preenchido a partir
      de `tce_documents` + `companies` + `internship_cases`. Os dados do aluno vêm
      sempre de `student_snapshot`, gravado na primeira geração (RN-IMP-08); esse
      padrão vale para todos os documentos gerados nas fases seguintes.
      rpc `generate_tce` (migração `20261126000000_tce_generation`): confere as
      pendências no banco, congela `student_snapshot` na 1ª geração, regrava
      `company_snapshot` até o TCE ser assinado e é o único caminho para o status
      `generated`. Bloco de assinatura da Fatec em `institution_settings` (preenchida no
      SQL Editor). Front: `src/lib/docgen/` (render sob demanda, extenso) e
      `src/features/tce/tceDocument.ts` (tags + de-para SIGA → nome oficial do curso).
      Depois da conferência do 1º TCE gerado (migração `20261127000000_tce_hours_and_start`):
      horas semanais não passam de horas por dia × dias (constraint + form; aviso quando
      menores) e a geração recusa vigência começando antes de hoje (constitution §4).
- [x] T015. Form de TCE com validação `zod` espelhando campos obrigatórios (jornada,
      vigência, bolsa quando remunerado, dados da apólice) — bloquear geração se
      faltar campo (constitution.md §7).
      `/aluno/processos/:id/tce`: concedente (CNPJ/CPF com dígito verificador, CEP,
      UF), representante legal, jornada (máx. 6 h/dia e 30 h/semana — Lei 11.788,
      art. 10), vigência, bolsa (só A/B) e apólice; rascunho salva incompleto e o
      painel lista o que falta (`missingForGeneration`) + RG/endereço do aluno.
      O botão "Gerar o TCE" usa essa lista para bloquear (T014).
- [x] T016. Análise do TCE pelo coordenador (spec §8, 2026-11-27): rascunho → em
      análise → correção solicitada/aprovado → assinado (registrado pelo coordenador,
      sem upload; processo vai a "Arquivado temporariamente"). Espelho = o próprio
      .docx renderizado (`docx-preview`); impressão só depois de aprovado. Migração
      `20261127010000_tce_review_flow`; telas `TcePage` (aluno) e `TceReviewPage` +
      fila em `/coordenador`.
- [x] T016b. Upload auxiliar de documentos pelo aluno (RF-04): só apoio à análise do
      coordenador, nenhuma transição depende dele. Tabela `documents` + bucket privado.
      Migração `20261127040000_case_documents`; componente `CaseDocuments` na página do
      processo e nas telas de análise do coordenador (que também pode anexar).
- [x] T017. Implementar PAE (RF-03): pré-preencher dados do TCE; form de cronograma
      (`schedule_items`); parecer do coordenador (aprovar/reprovar/correção).
      Migração `20261127020000_pae`; telas `PaePage` (aluno) e `PaeReviewPage`; espelho
      genérico em `src/lib/docgen/DocxMirror.tsx`; fila do coordenador com TCE e PAE.
      Decisões em spec §8 ("PAE", 2026-11-27).
- [x] T018. Regra RN-PAE-01: ao aprovar PAE, popular `internship_cases.valid_start_date`
      automaticamente (trigger de banco ou lógica de app + teste cobrindo os dois
      casos: aprovação imediata e aprovação tardia).
      `case_refresh_valid_start`: mais tardia entre aprovação do PAE e início da
      vigência, com PAE aprovado e TCE assinado (nas duas ordens); testes no `test:db`.
      Revisto (spec §8, "PAE assinado", 2026-11-28; migração `20261128000000_pae_signed`):
      conta a partir da assinatura do PAE, registrada pelo coordenador
      (`register_pae_signed`), com TCE e PAE assinados.
- [x] T018a. Ajustes após o teste completo (spec §8, 2026-11-27; migração
      `20261127030000_post_test_adjustments`): obrigatoriedade derivada do período
      informado na abertura (`course_settings`; ADS AMS anual), horas semanais
      calculadas e inteiras, intervalo opcional (mín. 10 min, `--h--` no documento),
      PAE desde o TCE salvo, máscaras (`src/lib/masks.ts`) e e-mails validados.
- [~] T019a. Tela inicial do coordenador "Alunos do curso" (`/coordenador`): lista só
      leitura dos alunos do curso do coordenador (filtro pela RLS), com foto (URLs
      assinadas em lote), nome social prevalecendo, RA, e-mails, telefones, selo
      "acesso ativo" e busca sem acento por nome/RA/e-mail. Sem CPF/RG (minimização).
- [x] T019. Tela do coordenador: fila de processos por status/curso/prazo (RF-05).
      Mostrar a foto do aluno (`useStudentPhotoUrl`, T009f) para identificação.
      `/coordenador/processos` (`CoordinatorProcessesPage`, `processesData.ts`): próxima
      etapa do fluxo e de quem é a vez, filtro por situação (inclui "aguardando minha
      ação") e por prazo (vigência terminando em ≤ 20 dias, já terminada, relatório
      parcial a entregar); ordem: o que espera o coordenador primeiro, depois o término
      mais próximo. O curso é o do perfil do coordenador (recorte pela RLS), por isso
      não há filtro de curso. Só leitura, sem migração. Equivalência entra na Fase 5.
- [x] T020. Registrar `review_events` em toda transição de parecer (RF-06, RF-12).
      Gravado nas transições de TCE, PAE, relatórios parcial e final, avaliação da
      empresa e do processo (TCE assinado → ativo; encerramento). A tela de histórico
      é a T061.

## Fase 3 — Relatórios e encerramento

- [x] T030. Tabela `partial_reports` com `exclusion constraint` de período por
      `case_id` (RN-RP-02) — implementar como constraint de banco, não só validação
      de frontend.
      Migração `20261127050000_partial_reports` (ativa `btree_gist`); período e horas
      validados no trigger; decisões em spec §8 ("Relatório Parcial", 2026-11-27).
- [x] T031. Form de Relatório Parcial (texto livre + atividades + horas) e template
      `.docx` correspondente.
      `templates/relatorio-parcial.docx` (`npm run build:templates`); telas
      `PartialReportPage` / `PartialReportReviewPage`; fila do coordenador.
- [x] T032. Notificação/sugestão de novo relatório parcial ao se aproximar 6 meses
      desde `valid_start_date` sem relatório cobrindo o período (RN-RP-01).
      Aviso na página do processo (`nextReportSuggestion`), 30 dias antes.
- [x] T033. Tabela `final_report` + form com as seções do modelo oficial; cálculo de
      aviso de divergência de horas (RN-RF-02).
      Migração `20261127060000_final_reports`; `templates/relatorio-final.docx` com o
      organograma inserido como imagem (`src/lib/docgen/image.ts`); telas
      `FinalReportPage` / `FinalReportReviewPage`; decisões em spec §8.
- [x] T034. Implementar a exceção confirmada da RN-RF-01: se a duração total do
      estágio for ≤ 6 meses, liberar o Relatório Final sem exigir Relatório Parcial
      prévio.
      Conferido em `submit_final_report` (vigência do TCE < 6 meses).
- [x] T035. Tabela `performance_evaluations` + form com os 12 critérios (I/R/B/O) e
      bloco de expectativas atendidas; distinguir claramente do parecer institucional
      (RN-AVAL-01).
      Revisto (spec §8, 2026-11-27): critérios preenchidos no papel; documento
      `templates/avaliacao-desempenho.docx` gerado do relatório final aprovado; o
      coordenador registra só o resultado da empresa e encerra o estágio com o parecer
      final (`close_internship`). Migração `20261127070000_evaluation_and_closing`.

## Fase 4 — Aditivo e Rescisão

- [~] T040. Reconstruir os templates `.docx` de **TATCE** e **RTCE** a partir dos
      exemplares fornecidos, usando dados fictícios/placeholders (nunca os dados reais
      de terceiros vistos no exemplar) e submeter para validação do coordenador antes
      de uso em produção (constitution.md §3).
      `templates/tatce.docx` e `templates/rtce.docx` gerados por `build:templates`
      (COMPOSED) sobre o TCE Anexo B; falta a validação da coordenação.
- [x] T041. Tabela `tce_amendments`; form de TATCE herdando dados do TCE original;
      atualizar `internship_cases.current_end_date` ao confirmar assinatura
      (RN-TATCE-03).
      Migração `20261127090000_amendments_terminations`; fluxo do TCE (spec §8,
      "Aditivo e rescisão"); telas em `src/features/tceChanges/`.
- [x] T042. Job/checagem periódica (ex.: função agendada ou verificação no load da
      fila do coordenador) para alertar TCEs a ≤ 20 dias do término sem TATCE em
      andamento (RN-TATCE-01, RF-09).
      Verificação no carregamento (`amendmentAlert`): aviso na página do processo do
      aluno e filtro/aviso na tela Processos do coordenador.
- [x] T043. Tabela `tce_terminations`; form de RTCE com motivo em lista fixa; ao
      salvar, mudar `internship_cases.status = 'terminated_early'` e bloquear novos
      relatórios (RN-RTCE-01).
      Revisto: o status muda ao registrar a rescisão assinada (fluxo do TCE); o
      processo fica imutável pela trava de processo encerrado.
- [x] T044. Garantir que o encerramento por RTCE **não** cria nem exige nenhum
      Relatório Final (RN-RTCE-01) e **não** oferece atalho para abrir equivalência
      (RN-RTCE-02, descartada) — cobrir com teste o caso de rescisão isolada.
      Coberto no `test:db` ("termo aditivo e rescisão").

## Fase 5 — Equivalência

- [x] T050. Tabelas `equivalence_requests` e `employment_declarations`; RLS
      garantindo que só `internship_coordinator` decide (RN-EQ-01, revisado —
      mesmo papel usado no módulo convencional, sem papel `course_coordinator`).
- [x] T051. Form da ficha de equivalência com checklist dos 8 documentos oficiais
      (RF-10) e campo de tipo de vínculo (`claimed_bond_type`).
      Revisto (spec §8, "Equivalência", 2026-11-29; migração `20261129000000_equivalence`):
      tabela única `equivalence_requests` (dados da declaração incluídos); checklist
      marcado pelos anexos; declaração de vínculo gerada
      (`templates/equivalencia-declaracao.docx`); telas em `src/features/equivalence/`.
- [x] T052. Roteiro condicional de upload conforme vínculo (CLT / sócio-dono / MEI) —
      textos de ajuda derivados da tabela em `spec.md` §4.2 (RN-DVE-01).
- [x] T053. Tela de decisão do Coordenador de Estágio: equivalente total / parcial
      (com horas restantes) / não equivalente (com motivo); campo "Coordenador de
      Curso" no documento gerado é só texto de referência para a assinatura física,
      sem vínculo com conta de usuário.
- [x] T054. Implementar RN-EQ-03 confirmada: saldo de horas de equivalência parcial é
      gravado só como campo informativo (`remaining_hours`) no cadastro do aluno — sem
      criar automaticamente nenhum processo de estágio convencional complementar.
- [x] T055. Equivalência em duas análises (spec §8, "Equivalência — duas análises",
      2026-11-30; migração `20261130010000_equivalence_two_stage`): pré-análise com cópias
      simples, prévia aprovada, recebimento dos documentos protocolados sinalizado pelo
      coordenador, análise final com conferência e itens entregues gravados a cada
      marcação, parecer ou devolutiva (novo protocolo). Encerramento sem parecer
      (falecimento, desistência do estágio ou do curso) em qualquer etapa antes da ficha
      assinada (migração `20261130020000_equivalence_cancel`).

## Fase 6 — Painel, notificações e auditoria

- [x] T060. Painel do coordenador consolidando pendências dos dois módulos
      (convencional + equivalência) em uma única visão por prazo/urgência.
      Tela Processos (T019, `/coordenador/processos`) com os dois módulos, "aguardando
      minha ação" primeiro e filtros de prazo; fila de documentos em `/coordenador`.
- [x] T061. Visualização de histórico (`review_events`) por processo, com diff de
      estado e motivo.
      Página do processo `/coordenador/processos/:id` (`CoordinatorCasePage`): situação,
      próxima etapa e prazos, todos os documentos com link para a análise, histórico
      completo (documento, de → para, quem fez, motivo; `caseHistory.ts`) e anexos.
- [ ] T062. (Opcional v1.1) Configurar provedor de e-mail transacional e ativar
      avisos por e-mail além do painel (plan.md §3).
- [ ] T063. Workflow `supabase-ping.yml` agendado (GitHub Actions `schedule`) para
      evitar pausa do projeto Supabase free tier por inatividade, se o uso real for
      sazonal (ex.: concentrado no início/fim de semestre).

## Fase 7 — Polimento

- [ ] T070. Revisão de mensagens de erro/validação em linguagem simples para alunos.
- [ ] T071. Teste end-to-end manual do fluxo completo: abrir caso → TCE → PAE →
      relatório parcial → relatório final → avaliação, e também o fluxo de
      equivalência completo.
- [ ] T072. Conferência final de cada `.docx` gerado lado a lado com o modelo oficial
      impresso (checklist de fidelidade visual e de cláusulas).
- [ ] T073. Documentar no README do repositório como reativar o projeto Supabase caso
      seja pausado por inatividade (passo a passo para quem for manter o sistema).
- [x] T074. Orientações públicas (`#/orientacoes`, sem login) com guias ilustrados que o
      coordenador envia por link ("Copiar link"); primeiro guia: entrega do TCE e do
      PAE, também mostrado na página do processo do aluno. Imagens dos modelos com dados
      fictícios via `npm run build:guide-images`.
- [x] T075. Ajuda de campo (botão "?" com popup: o que escrever, perguntas, exemplo
      neutro para qualquer curso, o que evitar) no Relatório Parcial — horas, os três
      textos do início, atividades e os três da reflexão. Componente `HelpTip`
      reaproveitável no Relatório Final.
- [x] T076. Entrega do Relatório Parcial em papel: estado "Assinado" registrado pelo
      coordenador (`register_partial_report_signed`; encerramento exige os parciais
      aprovados assinados) e passo a passo ilustrado na página do relatório aprovado e
      em `#/orientacoes/entrega-relatorio-parcial` (imagens via
      `npm run build:guide-images`).
- [x] T077. Passo a passo ilustrado da entrega do Termo Aditivo, na página do aditivo
      aprovado e em `#/orientacoes/entrega-termo-aditivo` (`AmendmentGuide`); no
      `tatce.docx`, fecho, data e assinaturas ficam na mesma página.
- [x] T078. Relatório Final: total de horas não menor que a soma dos parciais (teto
      ajustado), ordem dos envios, dispensa do parcial pela duração real (migração
      `20261202000000_final_report_hours`, aplicada à mão no SQL Editor), ícones "?" de
      ajuda em todos os campos (`finalReportHelp.ts`) e espelho com tabulação
      (`DocxMirror`, `experimental: true`).
- [x] T079. Passo a passo ilustrado da entrega do Relatório Final no papel, na página
      do relatório aprovado e em `#/orientacoes/entrega-relatorio-final`
      (`FinalReportGuide`; imagens do relatório e da avaliação via
      `npm run build:guide-images`). O estado "Assinado" do relatório final ficou em
      aberto (spec §8, "Entrega do Relatório Final em papel").
- [x] T080. Relatório Final "Assinado" (`register_final_report_signed`, migração
      `20261202010000_final_report_signed`) e encerramento do estágio exigindo o
      relatório final assinado; fila e etapa do processo, tela de análise, painel de
      encerramento e guia atualizados.

## Fase 8 — Administração de usuários (spec §8, 2026-12-06)

- [x] T081. Banco: `coordinator_courses` (N:N, substitui `profiles.course`),
      `profiles.active`, convites (`staff_invitations` + `handle_new_user`), rpc
      `admin_*` e registro `admin_events` (migração
      `20261206000000_coordinator_management`; testes em `npm run test:db`).
- [x] T082. Tela `/admin/coordenadores`: cursos sem coordenador ativo, convidar,
      editar nome/cursos, cancelar convite, redefinir senha, desativar/reativar e
      últimas alterações; coordenador com mais de um curso nas telas dele; aviso de
      acesso desativado.
- [x] T083. "Esqueci minha senha" (`#/esqueci-senha`) e nova senha
      (`#/redefinir-senha`), com o modelo de e-mail padrão do Supabase (fluxo
      implícito, `src/lib/passwordRecovery.ts`).
- [x] T085. Login do aluno só pelo e-mail institucional (migração
      `20261207000000_institutional_email_login`): vínculo em `handle_new_user`,
      institucional obrigatório e único na importação (rpc, índice e parser do
      navegador), e-mails pessoais só contato; textos do primeiro acesso e da conta
      sem vínculo.
- [ ] T084. Aplicar a migração no SQL Editor, conferir o endereço do Pages em URL
      Configuration, publicar e testar convite, primeiro acesso do coordenador e
      redefinição de senha no site publicado.
