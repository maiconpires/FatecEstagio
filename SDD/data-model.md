# Data Model — Sistema de Estágio Fatec Mococa

Modelo relacional pensado para Supabase (Postgres + Row Level Security). Tipos em
notação Postgres; `uuid` com `default gen_random_uuid()`.

## Visão geral das entidades

```
student_roster (importado semestralmente pelo Administrador, chave = RA)
  └── vinculado 1:1, quando reivindicado, a → profiles.ra

profiles (alunos, coordenador e administrador, 1:1 com auth.users)
  ├─< coordinator_courses (curso(s) de cada coordenador; N:N com os cursos do roster)
  └─< internship_cases (um processo de estágio ou de equivalência por aluno)
        ├─< companies (concedente — pode ser reaproveitada entre casos)
        ├─< tce_documents (1:1 ou 1:N por aditivo/rescisão)
        │     ├─< tce_amendments (TATCE)
        │     └─< tce_terminations (RTCE)
        ├─< pae_documents (1:1)
        ├─< partial_reports (1:N)
        ├─< final_report (1:1)
        ├─< performance_evaluations (1:1, ligada ao final_report)
        ├─< equivalence_requests (1:1, só quando case.modality = 'equivalence')
        │     └─< employment_declarations (1:N, conforme tipo de vínculo)
        └─< review_events (histórico de pareceres/estado, N:1 com qualquer documento acima)
```

## Tabelas

### `student_roster` (importação semestral — RN-IMP-01 a RN-IMP-06)
| Coluna | Tipo | Notas |
|---|---|---|
| ra | text PK | Registro Acadêmico — chave única do aluno, vinda da planilha |
| full_name | text | |
| social_name | text | nullable — nome social (spec §8, 2026-11-25) |
| cpf | text | |
| rg | text | RG ou RNE |
| birth_date | date | nullable |
| nationality | text | nullable |
| birthplace | text | nullable — naturalidade, "Cidade/UF" |
| sex | text | nullable — como no SIGA (Masculino/Feminino) |
| email_institutional | citext | e-mail CPS (`@aluno.cps.sp.gov.br`); **único e o único que vincula o login** (RN-IMP-05, spec §8 2026-12-07); a rpc de importação o exige; índice único `student_roster_email_inst_key` |
| email1 | citext | nullable — pessoal 1, só contato (pode repetir entre RAs); `citext` requer extensão `citext` do Postgres |
| email2 | citext | nullable — pessoal 2, só contato. CHECK: ao menos um dos três e-mails preenchido |
| phone1 | text | |
| phone2 | text | nullable |
| course | text | |
| semester | text | semestre/período atual, atualizado a cada importação semestral |
| profile_id | uuid FK → profiles, nullable, unique | preenchido quando o aluno reivindica a conta (RN-IMP-06: 1 RA = no máximo 1 conta) |
| imported_at | timestamptz | data da primeira importação deste RA |
| updated_at | timestamptz | atualizado a cada upsert (RN-IMP-01) |

### `student_roster_imports` (log de cada upload — RN-IMP-03)
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| imported_by | uuid FK → profiles | deve ter `role = admin` |
| file_name | text | |
| rows_created | integer | |
| rows_updated | integer | |
| rows_with_error | integer | |
| error_details | jsonb | nullable — linhas que falharam validação, para o Administrador corrigir e reimportar |
| created_at | timestamptz | |

### `profiles`
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | = `auth.users.id` |
| role | text | `student` \| `internship_coordinator` \| `admin` — só estes têm login (revisão 2026-11-23) |
| ra | text FK → student_roster.ra, nullable, unique | só para `role = student`; é como o sistema sabe "quem" é o aluno — os dados de nome/CPF/RG/e-mails/telefones/curso/semestre são lidos de `student_roster` via join, nunca duplicados em `profiles` (RN-IMP-01: reimportação atualiza um lugar só) |
| full_name | text | preenchido só para `internship_coordinator`/`admin` (quem é `student` usa `student_roster.full_name` via `ra`) |
| active | boolean | default `true`. `false` = desativado pelo admin (T081): `current_app_role()` devolve `null` e todas as policies negam acesso, mas o perfil continua sendo o autor em `review_events` e nos pareceres |
| deactivated_at | timestamptz | preenchido só quando `active = false` (CHECK) |
| created_at | timestamptz | |

> **Revisão 2026-12-06 (T081)**: a coluna `course` saiu de `profiles` (migração
> `20261206000000_coordinator_management`, que copiou os valores para
> `coordinator_courses`).

> **Revisão 2026-11-23**: não existe papel `course_coordinator` no sistema.
> `internship_coordinator` (Professor Coordenador de Estágio) é o único papel de
> análise, e decide **tanto** o estágio convencional **quanto** a equivalência
> (RN-EQ-01). "Coordenador de Curso" e "Diretor da Unidade" são destinatários
> externos (só nome/cargo de referência nos documentos gerados), nunca linhas em
> `profiles` nem sujeitos de RLS.

### `coordinator_courses` (curso(s) de cada coordenador — T081, spec §8 2026-12-06)
| Coluna | Tipo | Notas |
|---|---|---|
| profile_id | uuid FK → profiles, PK parcial | coordenador |
| course | text, PK parcial | como vem do SIGA (`student_roster.course`); a rpc só aceita curso existente no roster |
| assigned_at / assigned_by | timestamptz / uuid FK → profiles | quando e por qual admin |

Um coordenador pode ter vários cursos e um curso pode ter vários coordenadores
(titular e substituto). O recorte de acesso do coordenador é `coordinates_course(course)`
(SECURITY DEFINER: coordenador **ativo** com aquele curso), usado por
`is_course_coordinator_of`, pela policy do roster e pela das fotos. Leitura: o próprio
coordenador (os seus) e o admin; escrita só pelas rpc `admin_*`.

### `staff_invitations` (convites de coordenador pendentes — T081)
| Coluna | Tipo | Notas |
|---|---|---|
| email | text PK | minúsculas |
| role | text | só `internship_coordinator` |
| full_name | text | |
| courses | text[] | ao menos um |
| invited_by / created_at | uuid / timestamptz | |

Sem acesso direto do cliente. Quando a conta com esse e-mail é confirmada,
`handle_new_user()` cria o perfil de coordenador com os cursos do convite e apaga o
convite (o convite tem prioridade sobre o vínculo de aluno; a rpc recusa convidar
e-mail que está no roster).

### `admin_events` (registro das ações do admin sobre coordenadores — T081)
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| actor_id | uuid FK → profiles, nullable | admin que agiu; `null` no vínculo feito pela trigger |
| action | text | `invite` \| `invite_update` \| `invite_cancel` \| `linked` \| `update` \| `deactivate` \| `reactivate` \| `password_reset` |
| target_profile / target_email | uuid / text | |
| details | jsonb | nome e cursos (antes/depois na edição) |
| created_at | timestamptz | |

Leitura só do admin; gravado pelas rpc `admin_*` e por `handle_new_user`.

### `student_profile_details` (dados complementares — RN-IMP-07)
| Coluna | Tipo | Notas |
|---|---|---|
| profile_id | uuid PK, FK → profiles | 1:1 |
| address_street | text | |
| address_district | text | bairro |
| address_city | text | |
| address_state | text | |
| address_zip | text | |
| preferred_phone | text | nullable — se o aluno quiser usar um telefone diferente de `phone1`/`phone2` da importação num documento específico |
| preferred_email | text | nullable — idem, para e-mail de contato num documento (não confundir com o e-mail de login) |
| updated_at | timestamptz | |

### Storage `student-photos` (fotos dos alunos — spec §8, 2026-11-25)
Bucket **privado**, até 1 MB por arquivo, `image/jpeg` ou `image/png`. Objeto = RA do
aluno (sem extensão; o tipo vai no content-type). Enviado pelo admin na tela de
importação (ZIP do exportador do SIGA), só para RAs gravados naquela importação.
RLS em `storage.objects`: admin lê/grava; o aluno lê a própria; o
`internship_coordinator` lê as dos alunos do seu curso (mesmo recorte de
`student_roster`). Exibição só por URL assinada (1 h). Não entra no
`student_snapshot` (RN-IMP-08): serve para identificar o aluno, não aparece em
documento.

### `course_settings` (regras por curso — spec §8, ajustes de 2026-11-27)
| Coluna | Tipo | Notas |
|---|---|---|
| course | text PK | como vem do SIGA (`student_roster.course`) |
| period_kind | text | `semester` \| `year` |
| period_count | smallint | duração do curso |
| mandatory_from | smallint | período a partir do qual o estágio é obrigatório |

Leitura para qualquer usuário autenticado; escrita só pelo SQL Editor. Curso sem linha
= semestral, 6 períodos, obrigatório a partir do 4º (`course_rule()`).

### `companies`
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| created_by | uuid FK → profiles | quem cadastrou (default `auth.uid()`). **Sem catálogo compartilhado**: tem CPF do representante, então só quem cadastrou e o coordenador dos processos que a usam enxergam (T010) |
| legal_name | text | razão social / nome da concedente |
| tax_id_type | text | `cnpj` \| `cpf` \| `crea` (RN-TCE-02) |
| tax_id_value | text | |
| address | text | logradouro e número (o TCE imprime o endereço completo montado com os campos abaixo) |
| address_district / address_zip / address_city / address_state | text | exigidos pelo PAE (Anexo A1) — T013 |
| phone / email / website | text | exigidos pelo PAE; `website` opcional |
| legal_rep_name | text | representante legal |
| legal_rep_role | text | cargo ou função do representante (TCE) — T013 |
| legal_rep_cpf | text | |
| created_at | timestamptz | |

### `internship_cases`
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| student_id | uuid FK → profiles | |
| modality | text | `conventional` \| `equivalence` |
| student_period | smallint | semestre (ou ano, em curso anual) informado na abertura; obrigatório para `conventional` (spec §8, ajustes de 2026-11-27) |
| is_mandatory | boolean | **derivado** de `student_period` pela regra do curso (`course_settings`), trigger `internship_cases_derive`; sem grant de escrita. CHECK: não existe "não obrigatório e não remunerado" |
| is_paid | boolean | null até definido; obrigatoriedade/remuneração travam quando o TCE sai de `draft` |
| status | text | `open` \| `active` \| `extended` \| `terminated_early` \| `completed` — aluno não altera (trigger) |
| valid_start_date | date | RN-PAE-01: preenchido só quando PAE aprovado — aluno não altera |
| current_end_date | date | atualizado por cada TATCE (RN-TATCE-03) — aluno não altera |
| is_pcd_exception | boolean | RN-TCE-04 |
| pcd_justification | text | obrigatória quando `is_pcd_exception` (CHECK) |
| final_result / final_reason / closed_at / closed_by | text / text / timestamptz / uuid | parecer final do coordenador ao encerrar (`close_internship`, RN-AVAL-01): `approved` \| `rejected`; na equivalência também `register_equivalence_signed` e `cancel_equivalence` (`cancelled` = encerrado sem parecer, com o motivo em `final_reason`). `status = 'completed'` só por essas funções, e processo encerrado não muda |
| created_at / updated_at | timestamptz | |

### `tce_documents`
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | `unique`: 1 TCE por processo (aditivos e rescisão ficam em tabelas próprias) |
| company_id | uuid FK → companies | a concedente tem que ser do próprio aluno (trigger) |
| annex_type | text | `A` \| `B` \| `C` — **derivado pelo banco** de `is_mandatory`/`is_paid` (RN-TCE-01), recalculado se as respostas mudarem com o TCE em rascunho; A/B exigem concedente CNPJ |
| company_tax_id_type | text | copiado de `companies` pelo banco a cada gravação (RN-TCE-02, sub-variante do anexo C) |
| weekly_hours | numeric | **calculado** pelo trigger: (horas por dia sem o intervalo) × dias (`last_weekday`); precisa ser inteiro. Sem grant de escrita |
| work_start / work_end | time | horário do estágio (TCE e PAE: "das 08h00 às 14h00") — T013 |
| break_start / break_end | time | intervalo de refeição, opcional: os dois ou nenhum, mínimo 10 min (`tce_documents_break_pair`/`_min`) |
| last_weekday | text | último dia da jornada: `fri` (2ª a 6ª) \| `sat` (2ª a sábado) |
| monthly_stipend | numeric | null se não remunerado |
| insurance_policy_number | text | |
| insurance_company | text | |
| start_date / end_date | date | vigência original; máx. 2 anos salvo `is_pcd_exception` (RN-TCE-04). `generate_tce` recusa `start_date` anterior a hoje, no fuso de São Paulo (constitution §4: não começa antes da assinatura) |
| status | text | `draft` \| `submitted` \| `changes_requested` \| `approved` \| `signed` (spec §8, 2026-11-27). Sem grant de UPDATE na coluna: muda só pelas rpcs `submit_tce` (aluno), `review_tce` e `register_tce_signed` (coordenador). Conteúdo só é editável em `draft`/`changes_requested` |
| submitted_at / approved_at / approved_by | timestamptz / timestamptz / uuid FK → profiles | último envio e aprovação |
| review_note | text | motivo da última correção pedida (mostrado ao aluno) |
| signed_on | date | data da assinatura, registrada pelo coordenador (sem upload); não pode ser posterior ao início da vigência |
| student_snapshot / company_snapshot | jsonb / jsonb | RN-IMP-08. Sem grant de escrita para o cliente: copiados por `submit_tce` a cada envio para análise; definitivos a partir da aprovação. Espelho (`tce_document_data`) e impressão (`generate_tce`) usam a cópia |
| generated_at | timestamptz | 1ª impressão do documento aprovado |

### `institution_settings` (bloco de assinatura da Fatec — T014)
Linha única (`id boolean = true`). Preenchida/atualizada à mão no SQL Editor quando muda
o Coordenador de Unidade; sem grant para o cliente, só as funções de geração leem.

| Coluna | Tipo | Notas |
|---|---|---|
| unit_coordinator_name / unit_coordinator_cpf / unit_coordinator_email | text | tags `unidade_coordenador_*` dos TCEs |
| signature_place | text | default `Mococa/SP` (tag `local_assinatura`) |

### `tce_amendments` (TATCE — T041, migração `20261127090000`; spec §8 "Aditivo e rescisão")
Fluxo do TCE (`draft` → `submitted` → `changes_requested` \| `approved` → `signed`);
um em andamento por vez por processo (índice único parcial). Assinado, atualiza
`internship_cases.current_end_date` e o status `extended` (RN-TATCE-03).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | |
| sequence | smallint | nº do aditivo no processo, derivado (unique com case_id) |
| new_start_date | date | derivado: dia seguinte ao término em vigor |
| new_end_date | date | ≤ início do TCE + 2 anos (salvo PCD) |
| insurance_policy_number / insurance_company | text | nova apólice, opcional, em par (CHECK) |
| corrected_stipend / corrected_transport_aid | numeric | correção de erro material, opcional; transporte só com a bolsa; não existe no Anexo C |
| status | text | `draft` \| `submitted` \| `changes_requested` \| `approved` \| `signed` |
| student_snapshot | jsonb | cópia a cada envio (RN-IMP-08) |
| submitted_at / review_note / approved_at / approved_by / signed_on / generated_at | | como no TCE |

### `tce_terminations` (RTCE — T043, migração `20261127090000`)
Uma por processo, mesmo fluxo. Assinada, o processo vai a `terminated_early` (com
`closed_at`/`closed_by`, sem `final_result`) e fica imutável (RN-RTCE-01).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | unique |
| termination_date | date | ≥ início do TCE e < término em vigor |
| reason | text | `clt_hired` \| `company_initiative` \| `enrollment_irregular` \| `student_initiative` |
| status | text | `draft` \| `submitted` \| `changes_requested` \| `approved` \| `signed` |
| student_snapshot | jsonb | cópia a cada envio |
| submitted_at / review_note / approved_at / approved_by / signed_on / generated_at | | como no TCE |

### `pae_documents`
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | unique (1:1) |
| schedule_items | jsonb | array (até 20) de `{activity, description, expected_result, period_start, period_end}`, períodos em mês `AAAA-MM` dentro da vigência do TCE (conferido no envio) |
| department | text | divisão/departamento de aplicação do estágio (PAE) — T013 |
| supervisor_name / supervisor_role / supervisor_phone / supervisor_email | text | supervisor na concedente (PAE) — T013 |
| plan_defined_on | date | "DECLARAÇÃO: plano definido em" (PAE) |
| status | text | `draft` \| `submitted` \| `changes_requested` \| `approved` \| `signed`. Só muda pelas rpcs `submit_pae` (aluno), `review_pae` e `register_pae_signed` (coordenador; exige o TCE assinado); conteúdo editável só em `draft`/`changes_requested`. O PAE só pode ser criado com o TCE aprovado/assinado |
| submitted_at / approved_at / approved_by | timestamptz / timestamptz / uuid FK → profiles | |
| signed_on | date | data da assinatura registrada pelo coordenador (spec §8, "PAE assinado", 2026-11-28); define o início válido (RN-PAE-01) |

Desde `20261128010000_form_adjustments`: textos da concedente, da apólice, do PAE e do
endereço do aluno gravados em maiúsculas (trigger `z_uppercase` →
`uppercase_columns`); `plan_defined_on` não anterior ao envio do TCE (pendência em
`pae_pending`); envio do TCE exige anexo `insurance_copy`, travado contra exclusão
fora de rascunho/correção (`document_locked`).
| review_note | text | motivo da última correção (inclusive quando o TCE é reaberto) |
| generated_at | timestamptz | 1ª impressão |

Período previsto = vigência do TCE e período real = em branco no documento: não são
colunas do PAE. O início válido (RN-PAE-01) fica em `internship_cases.valid_start_date`,
calculado por `case_refresh_valid_start` (PAE aprovado + TCE assinado).

### `partial_reports` (T030/T031 — spec §3.4 e §8, 2026-11-27)
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | 1:N; só com o processo `active`/`extended` e `valid_start_date` definido |
| student_period | smallint | semestre/ano confirmado pelo aluno no relatório |
| period_start / period_end | date | ≥ início válido, ≤ hoje e ≤ fim da vigência; < 6 meses (CHECK); RN-RP-02: exclusion constraint `partial_reports_no_overlap` (`btree_gist`) por `case_id` |
| hours_logged | integer | ≤ `max_hours_in_period` (horas semanais do TCE × semanas começadas) |
| hiring / schedule_progress / preparation / difficulties / course_knowledge / new_tools | text | textos livres do modelo oficial (obrigatórios para enviar) |
| other_comments | text | opcional ("—" no documento) |
| activities | jsonb | array (até 30) de `{activity, comment}` |
| status | text | `draft` \| `submitted` \| `changes_requested` \| `approved` \| `signed`; só pelas rpcs `submit_partial_report` / `review_partial_report` / `register_partial_report_signed` (coordenador; assinado não é reaberto) |
| signed_on | date | data da assinatura do relatório entregue na Secretaria, registrada pelo coordenador (spec §8, 2026-12-01) |
| student_snapshot | jsonb | RN-IMP-08: copiado a cada envio, definitivo na aprovação |
| submitted_at / review_note / approved_at / approved_by / generated_at | — | como no PAE |

Rascunho nunca enviado pode ser apagado pelo aluno (libera o período).

### `final_reports` (T033/T034 — spec §3.5 e §8, 2026-11-27)
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | unique; só com o processo `active`/`extended` e início válido |
| student_period | smallint | semestre/ano confirmado pelo aluno |
| period_end | date | término (≥ início válido, ≤ fim da vigência); envio só depois dele |
| total_hours | integer | ≤ `max_hours_in_period(início válido, término)` (bloqueia); divergência com os parciais é aviso (RN-RF-02) |
| course_coordinator_name | text | nome do Coordenador de Curso, digitado |
| company_history / main_products / company_objectives / company_mission / economic_sector / area_functions / related_courses / equipment / activities_description / suggestions / conclusion | text | seções do modelo oficial (obrigatórias) |
| other_descriptions | text | opcional |
| org_chart_document_id | uuid FK → documents (`kind = 'org_chart'`, JPG/PNG do processo) | imagem inserida no documento; não pode ser apagada com o relatório enviado/aprovado (`document_locked`) |
| status / student_snapshot / submitted_at / review_note / approved_at / approved_by / generated_at | — | como nos demais documentos; `status` inclui `signed` (migração `20261202010000`) |
| signed_on | date | data da entrega do relatório assinado, registrada por `register_final_report_signed`; o encerramento exige `status = 'signed'` |

Departamento e supervisor vêm do PAE aprovado; concedente, da cópia do TCE.

### `performance_evaluations` (T035 — spec §8, 2026-11-27)
A avaliação é preenchida no papel pelo supervisor; o sistema guarda só o resultado,
registrado pelo coordenador (`register_company_evaluation`). Sem escrita pelo cliente.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | unique |
| company_result | text | `approved`\|`rejected` — resultado dado pela empresa (RN-AVAL-01, informativo) |
| evaluated_on | date | data da avaliação (não futura) |
| note | text | observação opcional |
| registered_by / registered_at | uuid / timestamptz | coordenador que registrou |

### `equivalence_requests` (T050–T054, migração `20261129000000_equivalence`; spec §8 "Equivalência")
Um por processo de equivalência. Os dados da declaração de vínculo ficam aqui (a tabela
`employment_declarations` prevista não foi criada: a declaração é gerada destes campos e
o arquivo assinado é um anexo `eq_declaration`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | unique; processo `modality = 'equivalence'` |
| bond_type | text | `clt` \| `partner_owner` \| `mei` |
| student_period | smallint | semestre/ano do aluno (vai para a ficha) |
| job_title / admission_date | text / date | cargo e admissão (não futura) |
| period_start / period_end | date | período das atividades (fim até hoje; início ≥ admissão) |
| activities | jsonb | lista de textos; 2 a 20 para gerar a declaração |
| declarant_name | text | quem assina a declaração (responsável ou contador) |
| student_notes | text | observações da ficha |
| status | text | `draft` \| `submitted` (pré-análise) \| `changes_requested` \| `pre_approved` (aguarda protocolo) \| `received` (análise final) \| `returned` (devolutiva, aguarda novo protocolo) \| `decided` \| `signed` \| `cancelled` (encerrado sem parecer) — spec §8, "Equivalência — duas análises" |
| cancel_reason / cancel_note | text / text | encerramento sem parecer (`cancel_equivalence`): `death` \| `internship_withdrawal` \| `course_withdrawal` \| `other` (nota obrigatória); só com `status = 'cancelled'` |
| pre_approved_at / pre_approved_by | timestamptz / uuid FK → profiles | prévia aprovada pelo coordenador (zera em `request_changes`) |
| received_on | date | último recebimento dos documentos protocolados (`register_equivalence_received`) |
| delivered_kinds | text[] | itens da ficha entregues no papel; pré-marcados no recebimento, gravados a cada marcação (`set_equivalence_delivered`); marcam o X da ficha (antes do recebimento: os anexos) |
| decision | text | `full_equivalence` \| `partial_equivalence` \| `not_equivalent` (só o coordenador, RN-EQ-01) |
| remaining_hours | integer | obrigatório só na parcial (RN-EQ-03, informativo) |
| decision_reason | text | obrigatório só na não equivalente |
| verification | jsonb | checklist de conferência do coordenador (RN-DVE-02); cada item é gravado ao marcar (`set_equivalence_verification`, só em `received`/`decided`) e o checklist vai junto no parecer |
| student_snapshot | jsonb | cópia a cada envio (RN-IMP-08) |
| submitted_at / review_note / decided_at / decided_by / signed_on / generated_at | | |

Anexos da equivalência em `documents.kind`: `eq_declaration`, `eq_ctps`,
`eq_social_contract`, `eq_mei_registration`, `eq_service_contract`,
`eq_autonomous_registration`, `eq_rpa_receipt`, `eq_final_report`.

### `documents` (anexos de apoio — T016b, RF-04)
Só apoio à análise do coordenador: nenhuma transição depende deles (spec §8,
2026-11-27). Até 30 por processo; processo `completed`/`terminated_early` não recebe
nem perde anexos.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | |
| kind | text | `tce_signed`\|`pae_signed`\|`insurance_copy`\|`partial_report_signed`\|`final_report_signed`\|`evaluation_signed`\|`tatce_signed`\|`rtce_signed`\|`equivalence_proof`\|`other` |
| storage_path | text unique | `<case_id>/<uuid>` no bucket privado `case-documents` (CHECK) |
| file_name / content_type / size_bytes | text / text / integer | PDF, JPG ou PNG, até 5 MB (CHECK + limites do bucket) |
| note | text | observação opcional (até 500) |
| uploaded_by | uuid FK → profiles | default `auth.uid()`; só quem enviou remove |
| uploaded_at | timestamptz | |

RLS: aluno do processo e coordenador do curso leem e anexam; sem UPDATE. O Storage só
aceita, serve e apaga objetos que tenham linha visível ao usuário (a linha é gravada
antes do upload), então a RLS de `documents` vale também para os arquivos.

### `review_events` (histórico/auditoria — RF-12)
| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → internship_cases | para a RLS (aluno do processo e coordenador do curso leem; ninguém grava pelo cliente) |
| subject_table | text | nome da tabela do documento revisado |
| subject_id | uuid | id do registro revisado |
| from_status | text | |
| to_status | text | |
| reason | text | obrigatório quando `to_status` = correção/reprovação |
| actor_id | uuid FK → profiles | |
| created_at | timestamptz | |

## Congelamento dos dados do aluno (RN-IMP-08)

Toda tabela de documento gerado — `tce_documents`, `tce_amendments`,
`tce_terminations`, `pae_documents`, `partial_reports`, `final_report`,
`performance_evaluations`, `equivalence_requests` e `employment_declarations` — recebe
duas colunas adicionais:

| Coluna | Tipo | Notas |
|---|---|---|
| student_snapshot | jsonb | cópia de `student_roster` + `student_profile_details` no momento da geração (nome, nome social, RA, CPF, RG/RNE, nascimento, nacionalidade, naturalidade, sexo, e-mails, telefones, curso, semestre, endereço, contatos preferenciais) |
| generated_at | timestamptz | momento em que o snapshot foi gravado |

O `docgen` sempre preenche o template a partir de `student_snapshot`, nunca por join
com `student_roster` — assim uma reimportação não altera documentos já emitidos.

## Regras de acesso (RLS) — resumo

- `profiles.role = student`: `SELECT`/`UPDATE` apenas em linhas onde
  `internship_cases.student_id = auth.uid()` (via join) em todas as tabelas filhas;
  `SELECT` apenas na própria linha de `student_roster` (via `ra = profiles.ra`,
  somente leitura — o aluno não edita seus dados importados) e leitura/escrita total
  na própria `student_profile_details`.
- Perfil com `active = false`: sem papel (`current_app_role()` = `null`), sem acesso a
  nada além da própria linha de `profiles` (para o front mostrar o aviso).
- `profiles.role = internship_coordinator`: acesso de leitura/escrita a **todos** os
  casos (`modality = 'conventional'` **e** `'equivalence'`, incluindo
  `equivalence_requests` e `employment_declarations`) do(s) curso(s) em `coordinator_courses`, enquanto o
  perfil estiver ativo — é o único papel de análise do sistema (RN-EQ-01, revisado). Leitura (sem
  escrita) em `student_roster` dos alunos do(s) seu(s) curso(s), para conferência de dados.
- `profiles.role = admin`: leitura/escrita em `student_roster` e
  `student_roster_imports` (upsert via importação, RF-14) — **sem** nenhum acesso a
  `internship_cases` ou qualquer documento de processo (constitution.md §2).
  Gerencia coordenadores só pelas rpc `admin_list_courses`, `admin_list_coordinators`,
  `admin_invite_coordinator`, `admin_cancel_invitation`, `admin_update_coordinator`,
  `admin_set_coordinator_active` e `admin_log_password_reset` (T081); lê
  `coordinator_courses` e `admin_events`. Não mexe em `auth.users` (sem `service_role`).
- Vínculo de conta nova (`auth.users` → `profiles`/`student_roster`): feito por uma
  função/trigger de banco (`handle_new_user`, ver `plan.md` §5), não pelo cliente —
  evita que o frontend precise de permissão de escrita ampla em `student_roster` só
  para resolver o primeiro login (RN-IMP-04, RN-IMP-05).
- Bucket de `documents`: sem acesso público; URLs assinadas com expiração curta,
  geradas sob demanda pelo frontend autenticado.
