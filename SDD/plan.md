# Plan — Implementação Técnica

Stack confirmada com o solicitante: **React + Supabase**, hospedagem em
**GitHub Pages**, banco **Supabase free tier**. Este plano assume que não há servidor
próprio — tudo roda como site estático + BaaS.

## 1. Arquitetura

```
┌─────────────────────────────┐        ┌───────────────────────────────┐
│ GitHub Pages (estático)     │  HTTPS │ Supabase (free tier)          │
│ React + Vite SPA            │◄──────►│ - Postgres + RLS              │
│ (HashRouter, sem servidor)  │        │ - Auth (email/senha)          │
│                              │        │ - Storage (bucket privado)    │
│ Geração de DOCX/PDF         │        │ - Edge Functions (opcional)   │
│ 100% no navegador           │        └───────────────────────────────┘
└─────────────────────────────┘
          build via GitHub Actions → branch gh-pages
```

- O frontend fala diretamente com Supabase via `@supabase/supabase-js`, usando a
  **anon key pública** — a segurança vem de **Row Level Security** no Postgres, não de
  esconder a chave.
- Não há backend custom: regras de negócio que precisam ser "confiáveis" (ex.: só o
  `internship_coordinator` grava parecer/decisão, seja de convencional ou de
  equivalência) são impostas por **RLS policies** e por **CHECK
  constraints**/triggers no banco, nunca só no frontend.
- Geração de documento (TCE, PAE, relatórios, TATCE, RTCE, avaliação, declaração de
  vínculo) acontece **no navegador**, preenchendo os `.docx` oficiais da Fatec como
  template (ver §4) — não depende de função de servidor.

## 2. Por que essa stack atende o caso

| Necessidade | Solução |
|---|---|
| Hospedagem gratuita | GitHub Pages (estático) |
| Banco de dados + autenticação gratuitos | Supabase free tier |
| Controle de acesso por papel (aluno/coordenador) | Supabase Auth + tabela `profiles.role` + RLS |
| Armazenar anexos sensíveis (RG, carteira de trabalho, apólice) | Supabase Storage, bucket privado, URL assinada |
| Gerar documentos idênticos aos modelos oficiais | Templates `.docx` com placeholders + `docxtemplater` no browser |
| Rodar sem manter servidor | Nada além de build estático + Supabase gerenciado |

## 3. Limitações conhecidas do plano gratuito (documentar para o usuário)

- **Supabase free**: projeto é **pausado após ~1 semana sem uso** — precisa reativar
  manualmente ou configurar um "ping" periódico (ex.: GitHub Actions agendado batendo
  num endpoint leve) se o uso for esporádico (ex.: só em períodos de matrícula de
  estágio).
- Limite de armazenamento (Storage) e banco no free tier — como os anexos são PDFs de
  poucas páginas, o volume por aluno é baixo, mas deve-se monitorar o total ao longo
  dos semestres.
- Free tier permite **1 projeto** ativo "gratuito pleno" por organização — suficiente
  para esta aplicação isolada.
- **Sem e-mail transacional customizado** no free tier (limite baixo de envios); os
  avisos de prazo (RF-09) devem, na v1, aparecer como **notificação dentro do app**
  (painel/badge), com e-mail como melhoria futura caso se configure um provedor SMTP
  próprio.
- GitHub Pages não guarda segredos de servidor — por isso toda regra sensível vai para
  RLS no Postgres, nunca para uma "chave secreta" no frontend.

## 4. Geração de documentos

1. Os `.docx` oficiais fornecidos (Anexos A/A1/B/C, Relatório Parcial, Relatório
   Final, Avaliação de Desempenho, Declaração de Vínculo) são convertidos uma vez em
   **templates com placeholders** (`{{nome_aluno}}`, `{{data_inicio}}` etc.) e versionados
   no repositório em `templates/`.
2. Os modelos reconstruídos (TATCE, RTCE), que não existem como arquivo oficial da
   Fatec, são recriados como novos templates `.docx` seguindo fielmente a estrutura de
   cláusulas observada nos exemplares reais, e devem passar por **validação do
   coordenador** antes de entrarem em produção (ver `constitution.md` §3).
3. Biblioteca `docxtemplater` (+ `pizzip`) no frontend injeta os dados do caso
   (`internship_cases` + tabelas filhas) no template e gera o `.docx` final para
   download — pronto para impressão e assinatura física.
4. Quando o usuário quiser também PDF, usar `docx` → conversão opcional via
   biblioteca client-side (ex.: exportar diretamente como PDF usando `pdf-lib` para os
   poucos documentos sem tabelas complexas, ou orientar "abrir no Word/LibreOffice e
   exportar PDF" para os documentos com formatação mais rica) — **decisão a refinar em
   tasks.md**, não é bloqueante para a v1.
5. Upload do documento assinado (escaneado) acontece depois, como arquivo em
   `documents` (Storage), associado ao registro (`tce_documents.signed_file_id` etc.).

## 5. Autenticação e papéis

- Supabase Auth com e-mail/senha (magic link como alternativa, se o free tier de
  e-mail comportar o volume de alunos).
- Cadastro de Coordenador de Estágio e de Administrador do sistema é feito
  manualmente (seed via painel do Supabase), não há auto-registro para esses papéis.
- **Aluno não se registra livremente** (decisão de 2026-11-23, ver `spec.md` §5): o
  cadastro básico (colunas de `spec.md` §5.1, gerado do SIGA por
  `tools/siga-exporter/`)
  vem de uma planilha `.xlsx`/`.csv` importada a cada semestre pelo Administrador do
  sistema, em `student_roster`. O aluno só cria conta de login com um e-mail que já
  conste como `email_institutional` de algum RA importado (só o institucional desde
  2026-12-07, `spec.md` §8).

### 5.1 Importação da planilha (papel `admin`)

1. Tela restrita a `role = admin`: upload de `.xlsx` (biblioteca `xlsx`/`sheetjs`) ou
   `.csv` (`papaparse`), parseado **no navegador**.
2. Validação client-side de colunas obrigatórias e formato (CPF/RG com máscara
   básica, e-mails com formato válido) antes de enviar.
3. Envio em lote via `supabase-js` (`upsert` em `student_roster`, conflito por `ra`)
   dentro de uma única transação lógica — se possível, via uma função Postgres
   (`rpc`) que recebe o array de linhas e faz o upsert + grava o resumo em
   `student_roster_imports` (RF-14), para não depender de múltiplas chamadas
   sequenciais do cliente.
4. Tela de confirmação mostrando `rows_created`/`rows_updated`/`rows_with_error`
   antes de o Administrador considerar a importação concluída (RN-IMP-03).

### 5.2 Vínculo da conta do aluno ao RA importado

- Função/trigger Postgres `handle_new_user()`, disparada em `AFTER INSERT ON
  auth.users` (mecanismo padrão do Supabase para pós-signup):
  1. Procura em `student_roster` uma linha com `email_institutional`, `email1` ou
     `email2` igual (citext) a `NEW.email` e `profile_id IS NULL`.
  2. Se encontrar: cria `profiles (id = NEW.id, role = 'student', ra = roster.ra)` e
     atualiza `student_roster.profile_id = NEW.id` (RN-IMP-05).
  3. Se não encontrar: **não** cria `profiles` com papel `student` — o usuário fica
     autenticado no Supabase Auth, mas sem papel/sem acesso a nada (RLS nega tudo). O
     frontend detecta "autenticado sem perfil" e mostra uma mensagem orientando a
     procurar a secretaria/coordenação para corrigir o e-mail na base acadêmica.
  4. RN-IMP-06 (um RA → no máximo uma conta) é garantida pela constraint `unique` em
     `student_roster.profile_id` combinada com a checagem `profile_id IS NULL` no
     passo 1.
- Troca de e-mail/recuperação de vínculo perdido é operação manual do Administrador
  na v1 (sem fluxo de autoatendimento).
- **Ajuste de implementação (2026-11-24)**: o vínculo só acontece com o e-mail
  **confirmado**. A trigger roda em `AFTER INSERT` (projetos sem confirmação) e em
  `AFTER UPDATE OF email_confirmed_at`; sem isso, alguém poderia se cadastrar com o
  e-mail de outro aluno e tomar o RA antes do dono confirmar. Exige "Confirm email"
  ligado no Supabase Auth e a URL do site em *Redirect URLs*. O front usa
  `flowType: 'pkce'` para o retorno do link não colidir com o `HashRouter`.
- **Ajuste de implementação (2026-11-24)**: a importação usa só SheetJS (`xlsx`,
  instalado do CDN oficial `cdn.sheetjs.com`, pois a versão do npm está desatualizada)
  também para `.csv`; `papaparse` não foi necessário. A rpc
  `import_student_roster(p_file_name, p_rows, p_dry_run)` com `p_dry_run = true`
  gera a prévia exigida pela RN-IMP-03 sem gravar nada.

## 6. Frontend (React)

- Vite + React + TypeScript.
- Roteamento: `HashRouter` (evita problema de 404 em refresh/deep-link no GitHub
  Pages, que não suporta rewrite de rotas de SPA sem configuração extra).
- Gerenciamento de estado de dados: `@tanstack/react-query` sobre `supabase-js`.
- Formulários: `react-hook-form` + `zod` para validar os campos obrigatórios de cada
  documento (espelhando as regras de negócio RN-* do `spec.md`) antes de liberar a
  geração do `.docx`.
- UI organizada por papel: `/aluno/...` e `/coordenador/...` como áreas separadas,
  com guarda de rota conferindo `profiles.role`.

## 7. Estrutura de repositório proposta

```
/
├─ sdd/                     # este pacote de especificação
├─ templates/                # .docx oficiais + TATCE/RTCE reconstruídos, com placeholders
├─ src/
│  ├─ app/                   # rotas, guards de papel
│  ├─ features/
│  │   ├─ cases/             # internship_cases (abrir processo, listar)
│  │   ├─ tce/                # TCE + TATCE + RTCE
│  │   ├─ pae/
│  │   ├─ reports/           # parcial + final
│  │   ├─ evaluation/
│  │   ├─ equivalence/
│  │   └─ roster-import/      # upload de planilha + tela do Administrador
│  ├─ lib/
│  │   ├─ supabaseClient.ts
│  │   └─ docgen/            # wrappers de docxtemplater por tipo de documento
│  └─ components/
├─ supabase/
│  ├─ migrations/            # schema SQL (data-model.md)
│  └─ policies/              # RLS policies versionadas
└─ .github/workflows/
   ├─ deploy-pages.yml        # build + publish gh-pages
   └─ supabase-ping.yml       # (opcional) evita pausa do projeto free
```

## 8. Qualidade e testes

- `vitest` + `@testing-library/react` para formulários e regras de validação
  (RN-RP-02 sobreposição de período, RN-PAE-01 cálculo de data válida, etc.).
- Testes de RLS usando o Supabase CLI local (`supabase start`) com casos de
  "aluno tentando ler caso de outro aluno" e "coordenador de estágio tentando decidir
  processo de um curso que não é seu", garantindo que as policies barram o acesso.
- Checklist manual de conferência visual do `.docx` gerado comparado ao modelo oficial
  antes de cada release de template novo/alterado.

## 9. Deploy

1. Push na branch principal dispara `deploy-pages.yml`: `npm ci && npm run build`,
   publica `dist/` na branch `gh-pages` (ou Pages a partir de Actions, conforme
   configuração do repositório).
2. Variáveis públicas (`SUPABASE_URL`, `SUPABASE_ANON_KEY`) ficam em `.env` de build,
   injetadas como secrets do repositório GitHub (não são segredas de verdade, mas
   evita hardcode e facilita trocar de projeto Supabase).
3. Migrações de banco (`supabase/migrations`) aplicadas manualmente ou via
   `supabase db push` a partir da máquina do mantenedor (sem CI de banco na v1, para
   manter simplicidade).

## 10. Fases de entrega (visão geral — detalhado em `tasks.md`)

1. **Fundação**: projeto Supabase, schema inicial, auth, scaffold React, deploy vazio
   no GitHub Pages.
2. **Importação de alunos**: `student_roster`, upload de planilha (papel `admin`),
   trigger `handle_new_user` de vínculo de conta — pré-requisito para o aluno
   conseguir logar nas fases seguintes.
3. **Estágio Convencional — núcleo**: `internship_cases`, TCE (3 anexos), PAE com
   regra de data válida, upload de assinados.
4. **Relatórios e encerramento**: Relatório Parcial, Relatório Final, Avaliação de
   Desempenho.
5. **Aditivo e Rescisão**: TATCE, RTCE, alertas de prazo.
6. **Equivalência**: ficha, checklist de documentos por vínculo, declaração de
   vínculo, decisão pelo `internship_coordinator` (mesmo papel do módulo convencional).
7. **Painel do coordenador e auditoria**: filas, filtros, histórico (`review_events`).
8. **Polimento**: validações finas, mensagens de erro, revisão de acessibilidade dos
   formulários longos.
