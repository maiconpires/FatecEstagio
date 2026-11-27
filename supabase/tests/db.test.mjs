import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Testes de schema/RLS/trigger contra as migrações reais, num Postgres em WASM (PGlite),
// com um stub mínimo de auth.users/auth.uid() e dos papéis do Supabase.
// Não substitui o teste com `supabase start` (plan.md §8), mas roda sem Docker.
// Uso: npm run test:db
const MIG = process.argv[2] ?? fileURLToPath(new URL('../migrations', import.meta.url))
const db = new PGlite({ extensions: { citext } })

// Stub mínimo do ambiente Supabase.
await db.exec(`
  create schema auth;
  create schema extensions;
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public, extensions to anon, authenticated;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  -- Stub mínimo do Supabase Storage (só o que as policies usam).
  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text, owner uuid
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`)

for (const f of readdirSync(MIG).sort()) {
  await db.exec(readFileSync(join(MIG, f), 'utf8'))
  console.log('aplicada', f)
}

let fails = 0
const ok = (cond, msg) => { console.log(cond ? '  ok  ' : '  FALHOU', msg); if (!cond) fails++ }

async function as(uid, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role authenticated;`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role') }
}
async function asFails(uid, sql, params) {
  try { await as(uid, sql, params); return null } catch (e) { return e.message }
}
const sys = (sql, params) => db.query(sql, params)

// Seeds: admin e coordenador (perfis criados manualmente).
const admin = (await sys(`insert into auth.users (email, email_confirmed_at) values ('admin@fatec', now()) returning id`)).rows[0].id
const coord = (await sys(`insert into auth.users (email, email_confirmed_at) values ('coord@fatec', now()) returning id`)).rows[0].id
await sys(`insert into public.profiles (id, role, full_name) values ($1, 'admin', 'Admin'), ($2, 'internship_coordinator', 'Coord')`, [admin, coord])
await sys(`update public.profiles set course = 'DSM' where id = $1`, [coord])

console.log('\n# import_student_roster')
const rows = [
  { ra: '1', full_name: 'Ana', email1: 'Ana@X.com', course: 'DSM', line: 2 },
  { ra: '2', full_name: 'Bia', email1: 'bia@x.com', email2: 'bia2@x.com', course: 'GE', line: 3 },
  { ra: '3', full_name: '', email1: 'nope', line: 4 },
  { ra: '1', full_name: 'Ana dup', email1: 'outra@x.com', line: 5 },
  { ra: '4', full_name: 'Caio', email1: 'bia2@x.com', line: 6 },
]
const dry = (await as(admin, `select public.import_student_roster('a.xlsx', $1::jsonb, true) r`, [JSON.stringify(rows)])).rows[0].r
ok(dry.rows_created === 2 && dry.rows_updated === 0 && dry.rows_with_error === 3, `dry run conta 2 novos / 3 erros: ${JSON.stringify(dry)}`)
ok(dry.error_details.map((e) => e.row).join() === '4,5,6', 'erros usam nº da linha da planilha')
ok((await sys(`select count(*)::int n from public.student_roster`)).rows[0].n === 0, 'dry run não grava')

const real = (await as(admin, `select public.import_student_roster('a.xlsx', $1::jsonb, false) r`, [JSON.stringify(rows)])).rows[0].r
ok(real.rows_created === 2 && real.import_id, 'importação real grava e registra log')
ok((await sys(`select email1::text e from public.student_roster where ra='1'`)).rows[0].e === 'ana@x.com', 'e-mail gravado em minúsculas')

const re = (await as(admin, `select public.import_student_roster('b.csv', $1::jsonb, false) r`, [JSON.stringify([{ ra: '1', full_name: 'Ana Silva', email1: 'ana@x.com', course: 'DSM', semester: '4' }])])).rows[0].r
ok(re.rows_updated === 1 && re.rows_created === 0, 'reimportação faz upsert por RA (RN-IMP-01)')

const clash = (await as(admin, `select public.import_student_roster('c.csv', $1::jsonb, true) r`, [JSON.stringify([{ ra: '9', full_name: 'X', email1: 'ANA@x.com' }])])).rows[0].r
ok(clash.rows_with_error === 1, 'e-mail já usado por outro RA na base é recusado')

const sigaRows = [
  { ra: '5', full_name: 'Duda', social_name: 'Dudu', birth_date: '2001-03-04', nationality: 'Brasileira', birthplace: 'Mococa/SP', sex: 'Feminino',
    email_institutional: 'Duda@Aluno.cps.sp.gov.br', email1: 'duda@aluno.cps.sp.gov.br', email2: 'duda@x.com', line: 2 },
  { ra: '6', full_name: 'Edu', email_institutional: 'edu@aluno.cps.sp.gov.br', line: 3 },
  { ra: '7', full_name: 'Sem mail', line: 4 },
  { ra: '8', full_name: 'Data ruim', email1: 'd@x.com', birth_date: '2001-02-30', line: 5 },
  { ra: '9', full_name: 'Repete inst', email1: 'edu@aluno.cps.sp.gov.br', line: 6 },
]
const siga = (await as(admin, `select public.import_student_roster('siga.csv', $1::jsonb, false) r`, [JSON.stringify(sigaRows)])).rows[0].r
ok(siga.rows_created === 2 && siga.error_details.map((e) => e.row).join() === '4,5,6', `campos do SIGA: 2 novos, erros nas linhas 4,5,6: ${JSON.stringify(siga.error_details)}`)
const duda = (await sys(`select social_name, birth_date::text b, birthplace, sex, email_institutional::text i, email1::text e1, email2::text e2 from public.student_roster where ra='5'`)).rows[0]
ok(duda.social_name === 'Dudu' && duda.b === '2001-03-04' && duda.birthplace === 'Mococa/SP' && duda.sex === 'Feminino', 'grava nome social, nascimento, naturalidade e sexo')
ok(duda.i === 'duda@aluno.cps.sp.gov.br' && duda.e1 === null && duda.e2 === 'duda@x.com', 'e-mail pessoal igual ao institucional não é duplicado')
ok((await sys(`select count(*)::int n from public.student_roster where ra in ('7','8','9')`)).rows[0].n === 0, 'linhas sem e-mail, com data inválida ou e-mail de outro RA não entram')

ok(/Administrador/.test(await asFails(coord, `select public.import_student_roster('x', '[]'::jsonb, false)`)), 'coordenador não pode importar')
ok(await asFails(admin, `insert into public.student_roster (ra, full_name, email1) values ('z','z','z@z.com')`) !== null, 'admin não escreve direto na tabela (só via rpc)')

console.log('\n# handle_new_user')
const u1 = (await sys(`insert into auth.users (email) values ('ANA@x.com') returning id`)).rows[0].id
ok((await sys(`select count(*)::int n from public.profiles where id=$1`, [u1])).rows[0].n === 0, 'sem e-mail confirmado: não vincula')
await sys(`update auth.users set email_confirmed_at = now() where id=$1`, [u1])
const p1 = (await sys(`select role, ra from public.profiles where id=$1`, [u1])).rows[0]
ok(p1?.role === 'student' && p1?.ra === '1', 'confirmação vincula ao RA (case-insensitive, RN-IMP-05)')
ok((await sys(`select profile_id from public.student_roster where ra='1'`)).rows[0].profile_id === u1, 'student_roster.profile_id preenchido')

const u2 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('bia2@x.com', now()) returning id`)).rows[0].id
ok((await sys(`select ra from public.profiles where id=$1`, [u2])).rows[0]?.ra === '2', 'vincula também por email2 (insert já confirmado)')

const u3 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('bia@x.com', now()) returning id`)).rows[0].id
ok((await sys(`select count(*)::int n from public.profiles where id=$1`, [u3])).rows[0].n === 0, 'RA já vinculado a outra conta: sem perfil (RN-IMP-06)')

const u5 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('EDU@aluno.cps.sp.gov.br', now()) returning id`)).rows[0].id
ok((await sys(`select ra from public.profiles where id=$1`, [u5])).rows[0]?.ra === '6', 'vincula pelo e-mail institucional CPS')

const u4 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('estranho@y.com', now()) returning id`)).rows[0].id
ok((await sys(`select count(*)::int n from public.profiles where id=$1`, [u4])).rows[0].n === 0, 'e-mail não encontrado: sem perfil')

console.log('\n# RLS')
ok((await as(u1, `select ra from public.student_roster`)).rows.map((r) => r.ra).join() === '1', 'aluno vê só a própria linha do roster')
ok((await as(u1, `select id from public.profiles`)).rows.length === 1, 'aluno vê só o próprio perfil')
ok((await as(u4, `select * from public.student_roster`)).rows.length === 0, 'usuário sem perfil não vê nada')
ok((await as(coord, `select ra from public.student_roster order by ra`)).rows.map((r) => r.ra).join() === '1', 'coordenador vê roster só do seu curso')
ok((await as(coord, `select count(*)::int n from public.profiles where role='student'`)).rows[0].n === 3, 'coordenador lista perfis de alunos')
ok((await as(admin, `select count(*)::int n from public.student_roster`)).rows[0].n === 4, 'admin vê todo o roster')
ok((await as(u1, `select count(*)::int n from public.student_roster_imports`)).rows[0].n === 0, 'aluno não vê log de importação')
ok(await asFails(u1, `update public.profiles set role='admin' where id=$1`, [u1]) !== null, 'aluno não troca o próprio papel')
ok(await asFails(u1, `update public.student_roster set full_name='Hack' where ra='1'`) !== null, 'aluno não edita dados importados')
await as(admin, `update public.profiles set full_name='Admin 2' where id=$1`, [admin])
ok((await sys(`select full_name from public.profiles where id=$1`, [admin])).rows[0].full_name === 'Admin 2', 'usuário edita o próprio full_name')

console.log('\n# student_profile_details')
await as(u1, `insert into public.student_profile_details (profile_id, address_city, address_state, address_zip) values ($1, 'Mococa', 'SP', '13730-000')`, [u1])
ok((await as(u2, `select count(*)::int n from public.student_profile_details`)).rows[0].n === 0, 'aluno não vê detalhes de outro')
ok(await asFails(u2, `insert into public.student_profile_details (profile_id) values ($1)`, [u1]) !== null, 'aluno não grava detalhes de outro')
ok(await asFails(u1, `update public.student_profile_details set address_zip='abc' where profile_id=$1`, [u1]) !== null, 'CHECK de CEP')
ok(await asFails(coord, `insert into public.student_profile_details (profile_id) values ($1)`, [coord]) !== null, 'não-aluno não cria detalhes')

console.log('\n# internship_cases / companies / tce_documents (T010)')
// u1 = aluno RA 1 (curso DSM), u2 = aluno RA 2 (curso GE), coord = coordenador DSM.
const caseA = (await as(u1, `insert into public.internship_cases (modality, is_mandatory, is_paid) values ('conventional', true, true) returning id, student_id, status`)).rows[0]
ok(caseA.student_id === u1 && caseA.status === 'open', 'aluno abre o próprio processo, status open')
ok(/nonmandatory/.test(await asFails(u1, `insert into public.internship_cases (modality, is_mandatory, is_paid) values ('conventional', false, false)`)), 'não obrigatório sem remuneração é recusado')
ok(await asFails(u1, `insert into public.internship_cases (student_id, modality) values ($1, 'conventional')`, [u2]) !== null, 'aluno não abre processo em nome de outro')
ok(await asFails(coord, `insert into public.internship_cases (modality) values ('conventional')`) !== null, 'coordenador não abre processo')
ok(await asFails(admin, `insert into public.internship_cases (modality) values ('conventional')`) !== null, 'admin não abre processo')
ok(/coordenação/.test(await asFails(u1, `update public.internship_cases set status = 'active' where id = $1`, [caseA.id])), 'aluno não muda o status do processo (RN-TCE-03)')

const compA = (await as(u1, `insert into public.companies (legal_name, tax_id_type, tax_id_value, legal_rep_cpf) values ('Empresa A', 'cnpj', '11.222.333/0001-44', '111.222.333-44') returning id`)).rows[0].id
const compCpf = (await as(u1, `insert into public.companies (legal_name, tax_id_type) values ('Pessoa Física', 'cpf') returning id`)).rows[0].id
ok((await as(u2, `select count(*)::int n from public.companies`)).rows[0].n === 0, 'concedente de um aluno não é visível a outro')

const tceB = (await as(u1, `insert into public.tce_documents (case_id, company_id, monthly_stipend, start_date, end_date) values ($1, $2, 1200, '2027-02-01', '2027-07-31') returning annex_type, company_tax_id_type, status`, [caseA.id, compA])).rows[0]
ok(tceB.annex_type === 'B' && tceB.company_tax_id_type === 'cnpj' && tceB.status === 'draft', `anexo derivado: obrigatório + remunerado = B (RN-TCE-01): ${JSON.stringify(tceB)}`)
ok(/modelo oficial/.test(await asFails(u1, `update public.tce_documents set company_id = $2 where case_id = $1`, [caseA.id, compCpf])), 'TCE remunerado com concedente CPF é recusado (não há modelo oficial)')
ok(await asFails(u1, `update public.internship_cases set is_paid = false where id = $1`, [caseA.id]) !== null, 'virar não remunerado com bolsa preenchida é recusado (anexo C não tem bolsa)')
await as(u1, `update public.tce_documents set monthly_stipend = null where case_id = $1`, [caseA.id])
await as(u1, `update public.internship_cases set is_paid = false where id = $1`, [caseA.id])
ok((await as(u1, `select annex_type from public.tce_documents where case_id = $1`, [caseA.id])).rows[0].annex_type === 'C', 'mudou para não remunerado: anexo recalculado para C')
await as(u1, `update public.tce_documents set company_id = $2 where case_id = $1`, [caseA.id, compCpf])
ok((await as(u1, `select company_tax_id_type t from public.tce_documents where case_id = $1`, [caseA.id])).rows[0].t === 'cpf', 'anexo C com concedente CPF: variante CPF (RN-TCE-02)')
ok(await asFails(u1, `update public.tce_documents set monthly_stipend = 500 where case_id = $1`, [caseA.id]) !== null, 'anexo C não aceita bolsa')
ok(/2 anos/.test(await asFails(u1, `update public.tce_documents set end_date = '2029-03-01' where case_id = $1`, [caseA.id])), 'mais de 2 anos na concedente é recusado (RN-TCE-04)')
ok(await asFails(u1, `update public.tce_documents set student_snapshot = '{}' where case_id = $1`, [caseA.id]) !== null, 'aluno não grava o snapshot (RN-IMP-08)')
ok(await asFails(u1, `update public.tce_documents set annex_type = 'A' where case_id = $1`, [caseA.id]) !== null, 'aluno não escolhe o anexo')

ok((await as(u2, `select count(*)::int n from public.internship_cases`)).rows[0].n === 0, 'aluno não vê processo de outro')
ok((await as(u2, `select count(*)::int n from public.tce_documents`)).rows[0].n === 0, 'aluno não vê TCE de outro')
ok((await as(coord, `select count(*)::int n from public.internship_cases where id = $1`, [caseA.id])).rows[0].n === 1, 'coordenador vê processo de aluno do seu curso')
ok((await as(coord, `select legal_name from public.companies`)).rows.map((r) => r.legal_name).join() === 'Pessoa Física', 'coordenador vê só a concedente ligada ao TCE do curso')
ok((await as(admin, `select (select count(*) from public.internship_cases) + (select count(*) from public.tce_documents) + (select count(*) from public.companies) n`)).rows[0].n == 0, 'admin não vê processos, TCEs nem concedentes')

const caseU2 = (await as(u2, `insert into public.internship_cases (modality, is_mandatory, is_paid) values ('conventional', true, false) returning id`)).rows[0].id
ok((await as(coord, `select count(*)::int n from public.internship_cases where id = $1`, [caseU2])).rows[0].n === 0, 'coordenador não vê processo de outro curso')
ok(await asFails(u2, `insert into public.tce_documents (case_id, company_id) values ($1, $2)`, [caseU2, compA]) !== null, 'aluno não usa concedente de outro aluno')
const compU2 = (await as(u2, `insert into public.companies (legal_name, tax_id_type) values ('Escritório', 'crea') returning id`)).rows[0].id
ok(/2 anos/.test(await asFails(u2, `insert into public.tce_documents (case_id, company_id, start_date, end_date) values ($1, $2, '2027-01-01', '2030-01-01')`, [caseU2, compU2])), 'sem PCD: 3 anos recusado')
ok(/pcd_justified/.test(await asFails(u2, `update public.internship_cases set is_pcd_exception = true where id = $1`, [caseU2])), 'exceção PCD exige justificativa')
await as(u2, `update public.internship_cases set is_pcd_exception = true, pcd_justification = 'Estagiário com deficiência (art. 11)' where id = $1`, [caseU2])
ok((await as(u2, `insert into public.tce_documents (case_id, company_id, start_date, end_date) values ($1, $2, '2027-01-01', '2030-01-01') returning annex_type, company_tax_id_type`, [caseU2, compU2])).rows[0].company_tax_id_type === 'crea', 'com PCD justificado: 3 anos aceito; anexo C variante CREA')

const caseEq = (await as(u1, `insert into public.internship_cases (modality) values ('equivalence') returning id`)).rows[0].id
ok(/convencional/.test(await asFails(u1, `insert into public.tce_documents (case_id, company_id) values ($1, $2)`, [caseEq, compA])), 'processo de equivalência não tem TCE')

ok(/T016/.test(await asFails(u1, `update public.tce_documents set status = 'signed' where case_id = $1`, [caseA.id])), 'aluno não marca o TCE como assinado')

console.log('\n# generate_tce (T014)')
const genSql = `select public.generate_tce($1) r`
ok(/botão de gerar/.test(await asFails(u1, `update public.tce_documents set status = 'generated' where case_id = $1`, [caseA.id])), 'aluno não marca "gerado" por UPDATE direto')
ok(/botão de gerar/.test(await asFails(coord, `update public.tce_documents set status = 'generated' where case_id = $1`, [caseA.id])), 'nem o coordenador')
ok(/sistema/.test(await asFails(u1, `update public.tce_documents set status = 'awaiting_signatures' where case_id = $1`, [caseA.id])), 'aluno não muda o status do TCE')
ok(/configurados/.test(await asFails(u1, genSql, [caseA.id])), 'sem os dados da Fatec configurados, a geração é recusada')
await sys(`insert into public.institution_settings (unit_coordinator_name, unit_coordinator_cpf, unit_coordinator_email) values ('Diretor Exemplo', '000.111.222-33', 'dir@fatec')`)
ok(await asFails(u1, `select * from public.institution_settings`) !== null, 'cliente não lê institution_settings diretamente')

const missingMsg = await asFails(u1, genSql, [caseA.id])
ok(/Faltam dados/.test(missingMsg) && /Seguradora/.test(missingMsg) && /RG do aluno/.test(missingMsg) && /Endereço do aluno/.test(missingMsg) && !/bolsa/.test(missingMsg),
  `geração com pendências é recusada e lista o que falta: ${missingMsg}`)
ok((await as(u1, `select status, student_snapshot from public.tce_documents where case_id = $1`, [caseA.id])).rows[0].student_snapshot === null, 'geração recusada não grava snapshot')

await sys(`update public.student_roster set rg = '11.111.111-1' where ra = '1'`)
await as(u1, `update public.student_profile_details set address_street = 'Rua Um, 10', address_district = 'Centro' where profile_id = $1`, [u1])
await as(u1, `update public.companies set tax_id_value = '111.444.777-35', address = 'Rua Dois, 20', address_district = 'Centro', address_zip = '13730-000', address_city = 'Mococa', address_state = 'SP', legal_rep_name = 'Rep', legal_rep_role = 'Titular', legal_rep_cpf = '111.444.777-35' where id = $1`, [compCpf])
// 08h00–14h00 com 15 min de intervalo = 5h45 por dia; × 5 dias = 28h45 < 30h.
ok(/weekly_vs_daily/.test(await asFails(u1, `update public.tce_documents set work_start = '08:00', work_end = '14:00', break_start = '11:00', break_end = '11:15', last_weekday = 'fri', weekly_hours = 30 where case_id = $1`, [caseA.id])),
  'horas semanais acima de horas por dia × dias são recusadas')
ok((await asFails(u1, `update public.tce_documents set work_start = '08:00', work_end = '14:00', break_start = '11:00', break_end = '11:15', last_weekday = 'sat', weekly_hours = 30 where case_id = $1`, [caseA.id])) === null,
  'mesmo horário de 2ª a sábado (34h30) comporta 30h')
await as(u1, `update public.tce_documents set work_start = '08:00', work_end = '14:15', break_start = '11:00', break_end = '11:15', last_weekday = 'fri', weekly_hours = 30, insurance_policy_number = 'AP-1', insurance_company = 'Seguradora X' where case_id = $1`, [caseA.id])

// A vigência é relativa a hoje: o teste não pode depender da data em que roda.
await as(u1, `update public.tce_documents set start_date = (now() at time zone 'America/Sao_Paulo')::date - 1, end_date = current_date + 180 where case_id = $1`, [caseA.id])
ok(/já passou/.test(await asFails(u1, genSql, [caseA.id])), 'vigência começando antes de hoje: geração recusada (constitution §4)')
await as(u1, `update public.tce_documents set start_date = current_date + 10 where case_id = $1`, [caseA.id])

ok(await asFails(u2, genSql, [caseA.id]) !== null, 'aluno não gera TCE de outro')
ok(await asFails(admin, genSql, [caseA.id]) !== null, 'admin não gera TCE')
const gen1 = (await as(u1, genSql, [caseA.id])).rows[0].r
ok(gen1.status === 'generated' && gen1.annex_type === 'C' && gen1.company_tax_id_type === 'cpf' && gen1.generated_at,
  `1ª geração marca "gerado": ${JSON.stringify({ s: gen1.status, a: gen1.annex_type, t: gen1.company_tax_id_type })}`)
ok(gen1.student.rg === '11.111.111-1' && gen1.student.full_name === 'Ana Silva' && gen1.student.address_street === 'Rua Um, 10' && gen1.student.course === 'DSM',
  'snapshot do aluno = cadastro + dados complementares (RN-IMP-08)')
ok(gen1.company.legal_name === 'Pessoa Física' && gen1.company.created_by === undefined && gen1.tce.insurance_company === 'Seguradora X',
  'devolve concedente (sem campos internos) e dados do TCE')
ok(gen1.institution.unit_coordinator_name === 'Diretor Exemplo' && gen1.institution.signature_place === 'Mococa/SP', 'devolve o bloco de assinatura da Fatec')

await sys(`update public.student_roster set rg = '99.999.999-9' where ra = '1'`)
await as(u1, `update public.companies set address = 'Rua Nova, 30' where id = $1`, [compCpf])
await as(u1, `update public.tce_documents set weekly_hours = 20 where case_id = $1`, [caseA.id])
const gen2 = (await as(coord, genSql, [caseA.id])).rows[0].r
ok(gen2.student.rg === '11.111.111-1' && gen2.generated_at === gen1.generated_at, 'reemissão usa o snapshot do aluno da 1ª geração, não o cadastro atual')
ok(gen2.company.address === 'Rua Nova, 30' && Number(gen2.tce.weekly_hours) === 20, 'antes de assinar, reemissão usa concedente e TCE atuais')
ok(gen2.status === 'generated', 'coordenador do curso também gera')

ok(/gerado/.test(await asFails(u1, `update public.internship_cases set is_mandatory = false, is_paid = true where id = $1`, [caseA.id])), 'obrigatoriedade/remuneração travam depois do TCE gerado')
await as(coord, `update public.tce_documents set status = 'signed' where case_id = $1`, [caseA.id])
await as(coord, `update public.internship_cases set status = 'active' where id = $1`, [caseA.id])
ok((await as(u1, `select c.status cs, t.status ts from public.internship_cases c join public.tce_documents t on t.case_id = c.id where c.id = $1`, [caseA.id])).rows[0].ts === 'signed', 'coordenador marca TCE assinado e ativa o processo')
ok(/assinado/.test(await asFails(u1, `update public.tce_documents set weekly_hours = 20 where case_id = $1`, [caseA.id])), 'TCE assinado não é alterado pelo aluno')
await as(u1, `update public.companies set address = 'Endereço depois da assinatura' where id = $1`, [compCpf])
const gen3 = (await as(u1, genSql, [caseA.id])).rows[0].r
ok(gen3.status === 'signed' && gen3.company.address === 'Rua Nova, 30' && gen3.student.rg === '11.111.111-1', 'TCE assinado: reemissão devolve exatamente o que foi gravado')
await sys(`select set_config('request.jwt.claim.sub', '', false)`)
await sys(`update public.tce_documents set status = 'signed' where case_id = $1`, [caseU2])
ok(/sem ter sido gerado/.test(await asFails(u2, genSql, [caseU2])), 'TCE assinado sem geração prévia não é reemitido')

console.log('\n# student-photos (Storage)')
ok((await sys(`select public from storage.buckets where id='student-photos'`)).rows[0]?.public === false, 'bucket de fotos existe e é privado')
await as(admin, `insert into storage.objects (bucket_id, name) values ('student-photos','1'), ('student-photos','2')`)
ok((await as(admin, `select count(*)::int n from storage.objects`)).rows[0].n === 2, 'admin grava e lê fotos')
ok((await as(u1, `select name from storage.objects`)).rows.map((r) => r.name).join() === '1', 'aluno vê só a própria foto')
ok((await as(coord, `select name from storage.objects`)).rows.map((r) => r.name).join() === '1', 'coordenador vê só fotos do seu curso')
ok((await as(u4, `select count(*)::int n from storage.objects`)).rows[0].n === 0, 'usuário sem perfil não vê fotos')
ok(await asFails(u1, `insert into storage.objects (bucket_id, name) values ('student-photos','1x')`) !== null, 'aluno não envia foto')
ok(await asFails(coord, `insert into storage.objects (bucket_id, name) values ('student-photos','3')`) !== null, 'coordenador não envia foto')

console.log(fails ? `\n${fails} FALHA(S)` : '\nTudo ok')
process.exit(fails ? 1 : 0)
