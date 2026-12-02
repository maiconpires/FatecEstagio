# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Estado do projeto

FatecEstagio é o **Sistema Documental de Estágio da Fatec Mococa** (Centro Paula Souza): aplicação Web para elaboração e análise dos documentos de estágio **convencional** e **por equivalência**.

Fases 0 e 1 implementadas no código: login Supabase Auth com guarda de rota por papel (`src/app/auth/`), primeiro acesso do aluno, importação de planilha pelo admin (`src/features/roster-import/`), dados complementares do aluno (`src/features/student/`). A planilha de alunos vem do SIGA via `tools/siga-exporter/` (script de console, só leitura; ver README lá) — o CSV e o ZIP de fotos gerados têm dados pessoais e nunca devem ser versionados. Fotos ficam no bucket privado `student-photos` (RLS em `storage.objects`; o `test:db` tem um stub mínimo do schema `storage`). Migrações são aplicadas à mão pelo **SQL Editor** do Supabase, então o histórico de migrações do projeto fica vazio mesmo com elas aplicadas — confira o schema real (tabelas/funções) antes de assumir o que está no remoto. Em 2026-12-01 todas as migrações até `20261202010000_final_report_signed` estavam aplicadas; o remoto tem alunos reais de ADS e ADS AMS importados e os alunos de teste `TESTE-0001` e `TESTE-0002` (dados fictícios, ambos de ADS). O processo do `TESTE-0001` está **Encerrado** (travado pelo banco; as datas dos documentos dele foram recuadas 2 meses para testar o relatório final): para novos testes use outro aluno ou crie outro processo. **Nunca edite uma migração já aplicada**: crie outra. Deploy no Pages publicado e validado em 2026-12-01 (T004): https://maiconpires.github.io/FatecEstagio/ (ver "Deploy" abaixo).

## Comandos

Node.js LTS instalado em `C:\Program Files\nodejs` (no Git Bash pode ser preciso `export PATH="/c/Program Files/nodejs:$PATH"`).

- `npm run dev` — servidor de desenvolvimento Vite
- `npm run build` — `tsc -b` + `vite build` (saída em `dist/`)
- `npm run lint` — `oxlint` (o template atual do Vite usa oxlint, não ESLint)
- `npm run preview` — servir o build localmente
- `npm test` — vitest (testes unitários do front); teste único: `npx vitest run src/features/roster-import/parseRoster.test.ts` ou `npx vitest run -t "trecho do nome"`
- `npm run build:templates` — regera `templates/*.docx` a partir dos modelos oficiais da SDD (`scripts/build-templates.mjs`); nunca edite os templates à mão. Campos/tags em `templates/README.md`.
- `npm run build:guide-images` — regera as páginas de exemplo (dados fictícios) dos guias ilustrados em `src/features/guides/img/` a partir dos templates; requer LibreOffice e Python com PyMuPDF. Rode após mudar os templates do TCE/PAE/Relatório Parcial/Termo Aditivo/Relatório Final/Avaliação e confira as posições das assinaturas em `DeliveryGuide.tsx`, `PartialReportGuide.tsx`, `AmendmentGuide.tsx` e `FinalReportGuide.tsx` (peças comuns em `guideParts.tsx`).
- `npm run test:db` — aplica todas as migrações num Postgres em WASM (PGlite) com stub de `auth.users`/`auth.uid()` e testa RLS, rpc e triggers (`supabase/tests/db.test.mjs`). Rode após mexer em qualquer migração.

Variáveis: copie `.env.example` para `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). No deploy elas vêm de *Actions variables* do repositório (`vars.VITE_SUPABASE_*`). Sem elas o app sobe, mas a tela de login avisa que falta configuração.

Deploy: `.github/workflows/deploy-pages.yml` roda lint + build e publica `dist/` via GitHub Pages (Actions); por ora só roda manualmente (`workflow_dispatch`), não a cada push em `main`: **depois de cada mudança que deva ir ao ar, dispare o workflow à mão** (Actions → Deploy GitHub Pages → Run workflow). Exige em Settings → Pages a fonte "GitHub Actions". Publicado em https://maiconpires.github.io/FatecEstagio/ com as *Actions variables* `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_PUBLIC_URL` (esta com a barra final). **A chave anon tem de ser colada em uma única linha**: com quebras de linha o navegador recusa o cabeçalho e todo login falha (aconteceu no primeiro deploy). Variáveis só entram quando o site é gerado, então mudar uma exige rodar o workflow de novo. Ainda em aberto: cadastrar o endereço do Pages em Supabase → Authentication → URL Configuration (Site URL e Redirect URLs; o e-mail de confirmação do primeiro acesso volta para ele) e testar um login/primeiro acesso reais no site publicado. `vite.config.ts` usa `base: './'` (caminhos relativos), combinado com `HashRouter`. Roteamento usa o pacote `react-router` (não `react-router-dom`).

## Especificação (SDD) — fonte da verdade

O desenvolvimento segue Spec-Driven Development. Leia/atualize `SDD/` antes de implementar, nesta ordem:

- `SDD/constitution.md` — propósito, papéis, restrições legais (Lei 11.788/2008), privacidade, princípios de implementação.
- `SDD/spec.md` — atores, documentos e seus campos, regras de negócio (`RN-*`), requisitos funcionais (`RF-*`), importação de alunos (§5), fluxo de estados (§6). **§8 registra decisões revisadas com a coordenação e prevalece sobre trechos anteriores** (ex.: a constitution §3 ainda cita o Coordenador de Curso decidindo equivalência, mas a revisão de §8 definiu que só o Coordenador de Estágio decide; "Coordenador de Curso" é apenas texto no documento impresso). Novas pendências entram em §8.
- `SDD/data-model.md` — tabelas Supabase, colunas e resumo de RLS.
- `SDD/plan.md` — arquitetura, bibliotecas, estrutura de repositório proposta (§7), testes (§8), deploy (§9).
- `SDD/tasks.md` — tarefas por fase com IDs estáveis (`T001`…), referenciadas em commits/PRs. Marque `[x]` ao concluir.
- `SDD/Documentação Oficial de estágio da fatec mococa/` — modelos oficiais `.docx`/`.pdf` (`Convencional/`, `Por Equivalência/`) e observações do solicitante. Em divergência entre SDD e modelos oficiais, os modelos vencem e a divergência deve ser sinalizada. TATCE e RTCE (`Convencional/obs/`) não existem como modelo oficial: são exemplares reais preenchidos — ao reconstruir templates, nunca reutilize os dados pessoais de terceiros que aparecem neles.

## Arquitetura planejada

- **Frontend**: Vite + React + TypeScript, SPA estática no **GitHub Pages** (deploy via GitHub Actions `deploy-pages.yml`). Usa `HashRouter` por causa da falta de rewrite de rotas no Pages. Áreas separadas por papel (`/aluno`, `/coordenador`, admin) com guarda de rota por `profiles.role`. Dados via `@tanstack/react-query` sobre `@supabase/supabase-js`; formulários com `react-hook-form` + `zod` espelhando as `RN-*`.
- **Backend**: apenas **Supabase** (Postgres + Auth + Storage privado com URL assinada). Não há servidor próprio e a anon key é pública, portanto **toda regra confiável fica no banco** (RLS, CHECK/exclusion constraints, triggers, funções `rpc`), nunca só no frontend. Exemplos: só `internship_coordinator` grava parecer/decisão; sobreposição de períodos de relatório parcial é exclusion constraint.
- **Papéis com login**: `student`, `internship_coordinator` (único revisor, convencional e equivalência; parecer é decisão final) e `admin` (só importa a planilha semestral de alunos, sem acesso aos processos). Demais pessoas (supervisor, concedente etc.) são apenas assinantes físicos.
- **Cadastro de aluno**: não há auto-registro livre. O admin importa `.xlsx`/`.csv` (parse no navegador) para `student_roster` (upsert por `ra`); a trigger `handle_new_user()` em `auth.users` vincula a conta ao RA pelo `email1`/`email2`. E-mail não encontrado → usuário autenticado sem `profiles`, e o front mostra orientação para procurar a secretaria.
- **Geração de documentos**: 100% no navegador com `docxtemplater` + `pizzip` sobre templates `.docx` com placeholders em `templates/`. Dados do aluno vêm sempre do `student_snapshot` gravado na primeira geração (RN-IMP-08), não do cadastro atual. Geração é bloqueada se faltar campo obrigatório. O documento assinado é reenviado como upload.
- **Orientações públicas**: `#/orientacoes/:slug` abre sem login (fora do `RequireRole`), só com conteúdo geral; o coordenador copia o link para enviar ao aluno. Registro dos guias em `src/features/guides/guides.ts`; o link usa `VITE_PUBLIC_URL` quando definida.
- **Rastreabilidade**: toda transição de estado/parecer grava em `review_events` (autor, data, motivo).
- **Documentos assinados em papel** (convenção, spec §8 2026-12-01): depois de `approved` ("Aprovado para impressão"), o estado final é `signed` ("Assinado"), data em `signed_on`, registrado só pelo coordenador via rpc `register_<documento>_signed(…, p_signed_on date)` — data não futura nem anterior à aprovação, sem upload; assinado não volta para correção e pode ser reimpresso; na fila do coordenador o aprovado fica "aguardando a entrega do … assinado". Siga o mesmo padrão em documentos novos (não invente `delivered`/"Entregue").
- **Free tier**: projeto Supabase pausa após ~1 semana sem uso (workflow opcional `supabase-ping.yml`); avisos de prazo são notificações no app, não e-mail, na v1.
- **Testes**: `vitest` no front; RLS/triggers via `npm run test:db` (PGlite). Funções `SECURITY DEFINER` usam `set search_path = ''` — por isso operadores de extensão precisam ser qualificados (ex.: `operator(extensions.=)` para `citext`; um `=` simples cai em `text = text`, sensível a maiúsculas). Migrações em `supabase/migrations`, aplicadas manualmente com `supabase db push`.
