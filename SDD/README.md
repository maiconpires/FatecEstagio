# SDD — Sistema de Documentação de Estágio (Fatec Mococa)

Pacote de especificação (Spec-Driven Development) para o software de elaboração e
análise da documentação de estágio supervisionado da Fatec Mococa.

Ordem de leitura recomendada:

1. [`constitution.md`](./constitution.md) — propósito, usuários, restrições legais e
   princípios do projeto.
2. [`spec.md`](./spec.md) — especificação funcional completa: atores, documentos,
   campos, regras de negócio (RN-*), requisitos funcionais (RF-*), cadastro/
   importação de alunos (§5) e o histórico de decisões revisadas com o solicitante
   (§8).
3. [`data-model.md`](./data-model.md) — modelo de dados proposto para Supabase
   (tabelas, colunas, RLS).
4. [`plan.md`](./plan.md) — plano técnico: arquitetura React + Supabase + GitHub
   Pages, geração de documentos, limitações do free tier, estrutura de repositório.
5. [`tasks.md`](./tasks.md) — lista de tarefas de implementação por fase.

## Base usada para esta especificação

Construído a partir dos modelos oficiais da Fatec Mococa (pastas `Convencional/` e
`Por Equivalência/`, incluindo o procedimento de estágio convencional, o procedimento
de equivalência e os exemplares reais de Termo Aditivo (TATCE) e Rescisão (RTCE) que
não constam nos modelos publicados), e refinado em três rodadas de revisão com o
solicitante em 2026-11-23: decisões de negócio da v1 (relatório parcial, rescisão,
equivalência), modelo de atores (só Aluno e Coordenador de Estágio têm login; demais
papéis são assinantes físicos externos) e origem do cadastro de aluno (importação
semestral via planilha, não autoatendimento). Sem pendências `[VALIDAR]` em aberto
nesta versão — novas pendências entram em `spec.md` §8 à medida que surgirem.
