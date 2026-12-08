import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Testes de schema/RLS/trigger contra as migrações reais, num Postgres em WASM (PGlite),
// com um stub mínimo de auth.users/auth.uid() e dos papéis do Supabase.
// Não substitui o teste com `supabase start` (plan.md §8), mas roda sem Docker.
// Uso: npm run test:db
const MIG = process.argv[2] ?? fileURLToPath(new URL('../migrations', import.meta.url))
const db = new PGlite({ extensions: { citext, btree_gist } })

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
    email_confirmed_at timestamptz,
    last_sign_in_at timestamptz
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

let legacyCoord = null
for (const f of readdirSync(MIG).sort()) {
  // Coordenador com profiles.course (antes de coordinator_courses): a migração copia o curso.
  if (f.startsWith('20261206000000')) {
    legacyCoord = (await db.query(`insert into auth.users (email, email_confirmed_at) values ('antigo@fatec', now()) returning id`)).rows[0].id
    await db.query(`insert into public.profiles (id, role, full_name, course) values ($1, 'internship_coordinator', 'Antigo', 'GE')`, [legacyCoord])
  }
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
await sys(`insert into public.coordinator_courses (profile_id, course) values ($1, 'DSM')`, [coord])

console.log('\n# import_student_roster')
// Login do aluno só pelo e-mail institucional (spec §8, 2026-12-07).
const rows = [
  { ra: '1', full_name: 'Ana', email_institutional: 'Ana@Aluno.cps.sp.gov.br', email1: 'Ana@X.com', course: 'DSM', line: 2 },
  { ra: '2', full_name: 'Bia', email_institutional: 'bia@aluno.cps.sp.gov.br', email1: 'bia@x.com', email2: 'bia2@x.com', course: 'GE', line: 3 },
  { ra: '3', full_name: '', email_institutional: 'nope', line: 4 },
  { ra: '1', full_name: 'Ana dup', email_institutional: 'outra@aluno.cps.sp.gov.br', line: 5 },
  { ra: '4', full_name: 'Caio', email_institutional: 'BIA@aluno.cps.sp.gov.br', line: 6 },
]
const dry = (await as(admin, `select public.import_student_roster('a.xlsx', $1::jsonb, true) r`, [JSON.stringify(rows)])).rows[0].r
ok(dry.rows_created === 2 && dry.rows_updated === 0 && dry.rows_with_error === 3, `dry run conta 2 novos / 3 erros: ${JSON.stringify(dry)}`)
ok(dry.error_details.map((e) => e.row).join() === '4,5,6', 'erros usam nº da linha da planilha')
ok(dry.error_details[2].errors.join() === 'E-mail institucional repetido em outro RA da planilha', 'institucional repetido na planilha é recusado')
ok((await sys(`select count(*)::int n from public.student_roster`)).rows[0].n === 0, 'dry run não grava')

const real = (await as(admin, `select public.import_student_roster('a.xlsx', $1::jsonb, false) r`, [JSON.stringify(rows)])).rows[0].r
ok(real.rows_created === 2 && real.import_id, 'importação real grava e registra log')
ok((await sys(`select email1::text e from public.student_roster where ra='1'`)).rows[0].e === 'ana@x.com', 'e-mail gravado em minúsculas')

const re = (await as(admin, `select public.import_student_roster('b.csv', $1::jsonb, false) r`, [JSON.stringify([{ ra: '1', full_name: 'Ana Silva', email_institutional: 'ana@aluno.cps.sp.gov.br', email1: 'ana@x.com', course: 'DSM', semester: '4' }])])).rows[0].r
ok(re.rows_updated === 1 && re.rows_created === 0, 'reimportação faz upsert por RA (RN-IMP-01)')

const clash = (await as(admin, `select public.import_student_roster('c.csv', $1::jsonb, true) r`, [JSON.stringify([{ ra: '9', full_name: 'X', email_institutional: 'ANA@aluno.cps.sp.gov.br' }])])).rows[0].r
ok(clash.rows_with_error === 1 && /institucional já cadastrado/.test(clash.error_details[0].errors.join()), 'institucional já usado por outro RA na base é recusado')
const personal = (await as(admin, `select public.import_student_roster('d.csv', $1::jsonb, true) r`, [JSON.stringify([
  { ra: '10', full_name: 'Dani', email_institutional: 'dani@aluno.cps.sp.gov.br', email1: 'ANA@x.com', email2: 'bia2@x.com' },
  { ra: '11', full_name: 'Eva', email_institutional: 'eva@aluno.cps.sp.gov.br', email1: 'ana@x.com' },
])])).rows[0].r
ok(personal.rows_created === 2 && personal.rows_with_error === 0, 'e-mail pessoal repetido (na planilha ou na base) é aceito: é só contato')
const onlyPersonal = (await as(admin, `select public.import_student_roster('e.csv', $1::jsonb, true) r`, [JSON.stringify([{ ra: '12', full_name: 'Fê', email1: 'fe@x.com' }])])).rows[0].r
ok(onlyPersonal.error_details[0]?.errors.join() === 'Sem e-mail institucional', 'linha só com e-mail pessoal é recusada')

const sigaRows = [
  { ra: '5', full_name: 'Duda', social_name: 'Dudu', birth_date: '2001-03-04', nationality: 'Brasileira', birthplace: 'Mococa/SP', sex: 'Feminino',
    email_institutional: 'Duda@Aluno.cps.sp.gov.br', email1: 'duda@aluno.cps.sp.gov.br', email2: 'duda@x.com', line: 2 },
  { ra: '6', full_name: 'Edu', email_institutional: 'edu@aluno.cps.sp.gov.br', line: 3 },
  { ra: '7', full_name: 'Sem mail', line: 4 },
  { ra: '8', full_name: 'Data ruim', email_institutional: 'd@aluno.cps.sp.gov.br', birth_date: '2001-02-30', line: 5 },
  { ra: '9', full_name: 'Repete inst', email_institutional: 'edu@aluno.cps.sp.gov.br', line: 6 },
]
const siga = (await as(admin, `select public.import_student_roster('siga.csv', $1::jsonb, false) r`, [JSON.stringify(sigaRows)])).rows[0].r
ok(siga.rows_created === 2 && siga.error_details.map((e) => e.row).join() === '4,5,6', `campos do SIGA: 2 novos, erros nas linhas 4,5,6: ${JSON.stringify(siga.error_details)}`)
const duda = (await sys(`select social_name, birth_date::text b, birthplace, sex, email_institutional::text i, email1::text e1, email2::text e2 from public.student_roster where ra='5'`)).rows[0]
ok(duda.social_name === 'Dudu' && duda.b === '2001-03-04' && duda.birthplace === 'Mococa/SP' && duda.sex === 'Feminino', 'grava nome social, nascimento, naturalidade e sexo')
ok(duda.i === 'duda@aluno.cps.sp.gov.br' && duda.e1 === null && duda.e2 === 'duda@x.com', 'e-mail pessoal igual ao institucional não é duplicado')
ok((await sys(`select count(*)::int n from public.student_roster where ra in ('7','8','9')`)).rows[0].n === 0, 'linhas sem institucional, com data inválida ou institucional de outro RA não entram')

ok(/Administrador/.test(await asFails(coord, `select public.import_student_roster('x', '[]'::jsonb, false)`)), 'coordenador não pode importar')
ok(await asFails(admin, `insert into public.student_roster (ra, full_name, email1) values ('z','z','z@z.com')`) !== null, 'admin não escreve direto na tabela (só via rpc)')
ok(await sys(`insert into public.student_roster (ra, full_name, email_institutional) values ('z', 'z', 'EDU@aluno.cps.sp.gov.br')`).then(() => false, () => true),
  'índice único: dois RAs não ficam com o mesmo institucional (sem diferenciar maiúsculas)')

console.log('\n# handle_new_user')
const u1 = (await sys(`insert into auth.users (email) values ('ANA@aluno.cps.sp.gov.br') returning id`)).rows[0].id
ok((await sys(`select count(*)::int n from public.profiles where id=$1`, [u1])).rows[0].n === 0, 'sem e-mail confirmado: não vincula')
await sys(`update auth.users set email_confirmed_at = now() where id=$1`, [u1])
const p1 = (await sys(`select role, ra from public.profiles where id=$1`, [u1])).rows[0]
ok(p1?.role === 'student' && p1?.ra === '1', 'confirmação vincula ao RA pelo institucional (case-insensitive, RN-IMP-05)')
ok((await sys(`select profile_id from public.student_roster where ra='1'`)).rows[0].profile_id === u1, 'student_roster.profile_id preenchido')

const u2 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('bia@aluno.cps.sp.gov.br', now()) returning id`)).rows[0].id
ok((await sys(`select ra from public.profiles where id=$1`, [u2])).rows[0]?.ra === '2', 'vincula no insert já confirmado')

const u3 = (await sys(`insert into auth.users (email, email_confirmed_at) values ('bia2@x.com', now()) returning id`)).rows[0].id
ok((await sys(`select count(*)::int n from public.profiles where id=$1`, [u3])).rows[0].n === 0, 'e-mail pessoal (Email1/Email2) não vincula: só o institucional')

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
const caseA = (await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 4, true) returning id, student_id, status, is_mandatory`)).rows[0]
ok(caseA.is_mandatory === true, 'a partir do 4º semestre o estágio é obrigatório (derivado do período)')
ok(/Informe o semestre/.test(await asFails(u1, `insert into public.internship_cases (modality, is_paid) values ('conventional', true)`)), 'convencional exige o período do aluno')
ok(/6 semestres/.test(await asFails(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 7, true)`)), 'período acima da duração do curso é recusado')
ok(await asFails(u1, `insert into public.internship_cases (modality, student_period, is_mandatory, is_paid) values ('conventional', 2, true, true)`) !== null, 'aluno não informa a obrigatoriedade (sem grant)')
const caseEarly = (await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 3, true) returning is_mandatory`)).rows[0]
ok(caseEarly.is_mandatory === false, 'antes do 4º semestre o estágio é não obrigatório')
await sys(`insert into public.course_settings (course, period_kind, period_count, mandatory_from) values ('DSM', 'year', 2, 2)`)
ok((await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 2, false) returning is_mandatory`)).rows[0].is_mandatory === true, 'curso anual (como ADS AMS): obrigatório a partir do 2º ano')
ok(/2 anos/.test(await asFails(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 3, true)`)), 'curso anual de 2 anos não aceita 3º ano')
await sys(`delete from public.course_settings where course = 'DSM'`)
ok(caseA.student_id === u1 && caseA.status === 'open', 'aluno abre o próprio processo, status open')
ok(/precisa ser remunerado/.test(await asFails(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 2, false)`)), 'não obrigatório sem remuneração é recusado')
ok(await asFails(u1, `insert into public.internship_cases (student_id, modality) values ($1, 'conventional')`, [u2]) !== null, 'aluno não abre processo em nome de outro')
ok(await asFails(coord, `insert into public.internship_cases (modality) values ('conventional')`) !== null, 'coordenador não abre processo')
ok(await asFails(admin, `insert into public.internship_cases (modality) values ('conventional')`) !== null, 'admin não abre processo')
ok(/permission denied|coordenação/.test(await asFails(u1, `update public.internship_cases set status = 'active' where id = $1`, [caseA.id])), 'aluno não muda o status do processo (RN-TCE-03)')
ok(/permission denied/.test(await asFails(coord, `update public.internship_cases set current_end_date = '2030-01-01' where id = $1`, [caseA.id])), 'nem o coordenador muda situação/datas oficiais direto (só pelas funções)')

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
ok((await as(coord, `select legal_name from public.companies`)).rows.map((r) => r.legal_name.toUpperCase()).join() === 'PESSOA FÍSICA', 'coordenador vê só a concedente ligada ao TCE do curso')
ok((await as(admin, `select (select count(*) from public.internship_cases) + (select count(*) from public.tce_documents) + (select count(*) from public.companies) n`)).rows[0].n == 0, 'admin não vê processos, TCEs nem concedentes')

const caseU2 = (await as(u2, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 5, false) returning id`)).rows[0].id
ok((await as(coord, `select count(*)::int n from public.internship_cases where id = $1`, [caseU2])).rows[0].n === 0, 'coordenador não vê processo de outro curso')
ok(await asFails(u2, `insert into public.tce_documents (case_id, company_id) values ($1, $2)`, [caseU2, compA]) !== null, 'aluno não usa concedente de outro aluno')
const compU2 = (await as(u2, `insert into public.companies (legal_name, tax_id_type) values ('Escritório', 'crea') returning id`)).rows[0].id
ok(/2 anos/.test(await asFails(u2, `insert into public.tce_documents (case_id, company_id, start_date, end_date) values ($1, $2, '2027-01-01', '2030-01-01')`, [caseU2, compU2])), 'sem PCD: 3 anos recusado')
ok(/pcd_justified/.test(await asFails(u2, `update public.internship_cases set is_pcd_exception = true where id = $1`, [caseU2])), 'exceção PCD exige justificativa')
await as(u2, `update public.internship_cases set is_pcd_exception = true, pcd_justification = 'Estagiário com deficiência (art. 11)' where id = $1`, [caseU2])
ok((await as(u2, `insert into public.tce_documents (case_id, company_id, start_date, end_date) values ($1, $2, '2027-01-01', '2030-01-01') returning annex_type, company_tax_id_type`, [caseU2, compU2])).rows[0].company_tax_id_type === 'crea', 'com PCD justificado: 3 anos aceito; anexo C variante CREA')

const caseEq = (await as(u1, `insert into public.internship_cases (modality) values ('equivalence') returning id`)).rows[0].id
ok(/convencional/.test(await asFails(u1, `insert into public.tce_documents (case_id, company_id) values ($1, $2)`, [caseEq, compA])), 'processo de equivalência não tem TCE')

console.log('\n# fluxo do TCE: espelho, envio, análise, assinatura, impressão (T016/T020)')
const q = (fn, n) => `select public.${fn}(${Array.from({ length: n }, (_, i) => `$${i + 1}`).join(', ')}) r`
const tceRow0 = async () => (await sys(`select weekly_hours from public.tce_documents where case_id = $1`, [caseA.id])).rows[0]
const tceRow = async () => (await sys(`select * from public.tce_documents where case_id = $1`, [caseA.id])).rows[0]
ok((await asFails(u1, `update public.tce_documents set status = 'submitted' where case_id = $1`, [caseA.id])) !== null, 'aluno não muda o status por UPDATE (sem grant na coluna)')
ok(await asFails(coord, `update public.tce_documents set status = 'approved' where case_id = $1`, [caseA.id]) !== null, 'nem o coordenador')
ok(/configurados/.test(await asFails(u1, q('tce_document_data', 1), [caseA.id])), 'sem os dados da Fatec configurados, não há espelho')
await sys(`insert into public.institution_settings (unit_coordinator_name, unit_coordinator_cpf, unit_coordinator_email) values ('Diretor Exemplo', '000.111.222-33', 'dir@fatec')`)
ok(await asFails(u1, `select * from public.institution_settings`) !== null, 'cliente não lê institution_settings diretamente')
ok(await asFails(u1, `select public.tce_pending(t, '{}', '{}') from public.tce_documents t`) !== null, 'funções internas não são chamáveis pelo cliente')

const draftData = (await as(u1, q('tce_document_data', 1), [caseA.id])).rows[0].r
ok(draftData.pending.includes('Seguradora') && draftData.pending.includes('RG do aluno (cadastro da secretaria)') && !draftData.pending.some((p) => /bolsa/.test(p)),
  `espelho do rascunho lista as pendências: ${draftData.pending.join('; ')}`)
const missingMsg = await asFails(u1, q('submit_tce', 1), [caseA.id])
ok(/Faltam dados para enviar/.test(missingMsg) && /Endereço do aluno/.test(missingMsg), 'envio com pendências é recusado')
ok((await tceRow()).status === 'draft', 'envio recusado não muda nada')
ok(/Cópia da apólice de seguro/.test(missingMsg), 'envio sem a cópia da apólice anexada é recusado')
const addPolicy = async (caseId) =>
  (await as(u1, `insert into public.documents (case_id, kind, storage_path, file_name, content_type, size_bytes) values ($1, 'insurance_copy', $2, 'apolice.pdf', 'application/pdf', 1000) returning id`,
    [caseId, `${caseId}/${crypto.randomUUID()}`])).rows[0].id
const policyA = await addPolicy(caseA.id)

await sys(`update public.student_roster set rg = '11.111.111-1' where ra = '1'`)
await as(u1, `update public.student_profile_details set address_street = 'Rua Um, 10', address_district = 'Centro' where profile_id = $1`, [u1])
await as(u1, `update public.companies set tax_id_value = '111.444.777-35', address = 'RUA DOIS, 20', address_district = 'Centro', address_zip = '13730-000', address_city = 'Mococa', address_state = 'SP', legal_rep_name = 'Rep', legal_rep_role = 'Titular', legal_rep_cpf = '111.444.777-35' where id = $1`, [compCpf])
// 08h00–14h00 com 15 min de intervalo = 5h45 por dia; × 5 dias = 28h45 (não fecha em horas inteiras).
ok(/28h45 por semana/.test(await asFails(u1, `update public.tce_documents set work_start = '08:00', work_end = '14:00', break_start = '11:00', break_end = '11:15', last_weekday = 'fri' where case_id = $1`, [caseA.id])),
  'jornada semanal que não fecha em horas inteiras é recusada')
ok(await asFails(u1, `update public.tce_documents set weekly_hours = 30 where case_id = $1`, [caseA.id]) !== null, 'aluno não digita as horas semanais (sem grant)')
await as(u1, `update public.tce_documents set work_start = '08:00', work_end = '13:00', break_start = null, break_end = null, last_weekday = 'sat' where case_id = $1`, [caseA.id])
ok(Number((await tceRow0()).weekly_hours) === 30, 'sem intervalo, 5h × 6 dias = 30h calculadas pelo banco')
ok(/break_pair/.test(await asFails(u1, `update public.tce_documents set break_start = '11:00' where case_id = $1`, [caseA.id])), 'intervalo exige início e fim')
ok(/break_min/.test(await asFails(u1, `update public.tce_documents set work_end = '13:05', break_start = '11:00', break_end = '11:05' where case_id = $1`, [caseA.id])), 'intervalo de menos de 10 minutos é recusado')
await as(u1, `update public.tce_documents set work_start = '08:00', work_end = '14:15', break_start = '11:00', break_end = '11:15', last_weekday = 'fri', insurance_policy_number = 'AP-1', insurance_company = 'Seguradora X' where case_id = $1`, [caseA.id])
ok(Number((await tceRow0()).weekly_hours) === 30, '6h por dia (sem o intervalo) × 5 dias = 30h')
ok(/companies_email_format/.test(await asFails(u1, `update public.companies set email = 'sem-arroba' where id = $1`, [compCpf])), 'e-mail da concedente é conferido no banco')

// Vigência relativa a hoje (fuso de São Paulo): o teste não depende da data em que roda.
const spToday = `(now() at time zone 'America/Sao_Paulo')::date`
await as(u1, `update public.tce_documents set start_date = ${spToday} - 1, end_date = ${spToday} + 180 where case_id = $1`, [caseA.id])
ok(/já passou/.test(await asFails(u1, q('submit_tce', 1), [caseA.id])), 'vigência começando antes de hoje: envio recusado (constitution §4)')
await as(u1, `update public.tce_documents set start_date = ${spToday} + 10 where case_id = $1`, [caseA.id])

ok((await as(u1, q('tce_document_data', 1), [caseA.id])).rows[0].r.pending.length === 0, 'espelho do rascunho completo não tem pendências')
ok(/aprovado pelo coordenador/.test(await asFails(u1, q('generate_tce', 1), [caseA.id])), 'rascunho não é impresso')
ok(await asFails(coord, q('submit_tce', 1), [caseA.id]) !== null, 'coordenador não envia pelo aluno')
ok(await asFails(u2, q('submit_tce', 1), [caseA.id]) !== null, 'aluno não envia TCE de outro')
await as(u1, q('submit_tce', 1), [caseA.id])
ok((await as(u1, `delete from public.documents where id = $1 returning id`, [policyA])).rows.length === 0, 'cópia da apólice não é apagada com o TCE enviado')
let row = await tceRow()
ok(row.status === 'submitted' && row.submitted_at && row.student_snapshot.rg === '11.111.111-1' && row.company_snapshot.address === 'RUA DOIS, 20' && row.company_snapshot.created_by === undefined,
  'envio: em análise, com cópia do aluno e da concedente')
ok(/em análise/.test(await asFails(u1, `update public.tce_documents set insurance_company = 'Y' where case_id = $1`, [caseA.id])), 'TCE em análise não é alterado pelo aluno')
ok(/em análise/.test(await asFails(coord, `update public.tce_documents set insurance_company = 'Y' where case_id = $1`, [caseA.id])), 'nem pelo coordenador')
ok(/não mudam/.test(await asFails(u1, `update public.internship_cases set student_period = 2, is_paid = true where id = $1`, [caseA.id])), 'período/obrigatoriedade/remuneração travam em análise')
ok(/já foi enviado/.test(await asFails(u1, q('submit_tce', 1), [caseA.id])), 'não reenvia o que já está em análise')

await sys(`update public.student_roster set rg = '99.999.999-9' where ra = '1'`)
await as(u1, `update public.companies set address = 'RUA NOVA, 30' where id = $1`, [compCpf])
const mirror = (await as(coord, q('tce_document_data', 1), [caseA.id])).rows[0].r
ok(mirror.student.rg === '11.111.111-1' && mirror.company.address === 'RUA DOIS, 20' && mirror.institution.unit_coordinator_name === 'Diretor Exemplo',
  'espelho do coordenador mostra a cópia enviada, não o cadastro atual')
ok((await asFails(u2, q('tce_document_data', 1), [caseA.id])) !== null && (await asFails(admin, q('tce_document_data', 1), [caseA.id])) !== null,
  'outro aluno e admin não veem o espelho')

ok(await asFails(u1, q('review_tce', 2), [caseA.id, 'approve']) !== null, 'aluno não aprova o próprio TCE')
ok(/motivo/.test(await asFails(coord, q('review_tce', 3), [caseA.id, 'request_changes', '  '])), 'correção exige motivo')
await as(coord, q('review_tce', 3), [caseA.id, 'request_changes', 'Envie a apólice digitalizada e confira o endereço.'])
row = await tceRow()
ok(row.status === 'changes_requested' && row.review_note === 'Envie a apólice digitalizada e confira o endereço.', 'correção solicitada volta ao aluno com o motivo')
await as(u1, `update public.tce_documents set insurance_policy_number = 'AP-2' where case_id = $1`, [caseA.id])
ok((await tceRow()).insurance_policy_number === 'AP-2', 'em correção o aluno edita de novo')
await as(u1, q('submit_tce', 1), [caseA.id])
row = await tceRow()
ok(row.status === 'submitted' && row.student_snapshot.rg === '99.999.999-9' && row.company_snapshot.address === 'RUA NOVA, 30', 'reenvio copia os dados atuais de novo')

await as(coord, q('review_tce', 2), [caseA.id, 'approve'])
row = await tceRow()
ok(row.status === 'approved' && row.approved_by === coord && row.approved_at && row.review_note === null, 'coordenador aprova')
const gen1 = (await as(u1, q('generate_tce', 1), [caseA.id])).rows[0].r
ok(gen1.status === 'approved' && gen1.annex_type === 'C' && gen1.company_tax_id_type === 'cpf' && gen1.generated_at && gen1.student.rg === '99.999.999-9' && gen1.tce.insurance_policy_number === 'AP-2',
  'aprovado: aluno imprime a partir da cópia aprovada')
await sys(`update public.student_roster set rg = '00.000.000-0' where ra = '1'`)
const gen2 = (await as(coord, q('generate_tce', 1), [caseA.id])).rows[0].r
ok(gen2.student.rg === '99.999.999-9' && gen2.generated_at === gen1.generated_at, 'reimpressão usa a mesma cópia; 1ª impressão fica registrada')

ok(await asFails(u1, q('register_tce_signed', 2), [caseA.id, '2026-01-01']) !== null, 'aluno não registra a assinatura')
ok(/futura/.test(await asFails(coord, `select public.register_tce_signed($1, ${spToday} + 1)`, [caseA.id])), 'assinatura com data futura é recusada')
ok(/anterior à aprovação/.test(await asFails(coord, `select public.register_tce_signed($1, ${spToday} - 30)`, [caseA.id])), 'assinatura antes da aprovação é recusada')
await as(coord, `select public.register_tce_signed($1, ${spToday})`, [caseA.id])
const signedRow = (await as(u1, `select t.status ts, t.signed_on, c.status cs from public.tce_documents t join public.internship_cases c on c.id = t.case_id where c.id = $1`, [caseA.id])).rows[0]
ok(signedRow.ts === 'signed' && signedRow.signed_on && signedRow.cs === 'active', 'assinatura registrada: TCE assinado e processo "arquivado temporariamente" (active)')
ok(/assinado/.test(await asFails(u1, `update public.tce_documents set insurance_company = 'Y' where case_id = $1`, [caseA.id])), 'TCE assinado não é alterado')
ok(/aprovado/.test(await asFails(coord, q('review_tce', 3), [caseA.id, 'request_changes', 'x'])), 'TCE assinado não volta para correção')
ok((await as(u1, q('generate_tce', 1), [caseA.id])).rows[0].r.status === 'signed', 'TCE assinado pode ser reimpresso')

const events = (await as(u1, `select subject_table, from_status, to_status, reason, actor_id from public.review_events where case_id = $1 order by created_at, id`, [caseA.id])).rows
const trail = events.map((e) => `${e.from_status}>${e.to_status}`).join(' ')
ok(['draft>submitted', 'submitted>changes_requested', 'changes_requested>submitted', 'submitted>approved', 'approved>signed', 'open>active'].every((t) => trail.includes(t)),
  `review_events registra cada transição: ${trail}`)
ok(events.find((e) => e.to_status === 'changes_requested').reason.startsWith('Envie a apólice') && events.find((e) => e.to_status === 'submitted').actor_id === u1,
  'evento guarda motivo e autor')
ok((await as(u2, `select count(*)::int n from public.review_events`)).rows[0].n === 0, 'aluno não vê histórico de outro')
ok(await asFails(u1, `insert into public.review_events (case_id, subject_table, subject_id, to_status, actor_id) values ($1, 'tce_documents', $1, 'approved', $2)`, [caseA.id, u1]) !== null,
  'cliente não grava review_events')

console.log('\n# PAE (T017) e início válido (T018)')
const paeRow = async (cid) => (await sys(`select * from public.pae_documents where case_id = $1`, [cid])).rows[0]
const validStart = async (cid) => (await sys(`select valid_start_date::text v from public.internship_cases where id = $1`, [cid])).rows[0].v
const spDate = async (days) => (await sys(`select (${spToday} + ${days})::text d`)).rows[0].d
const spMonth = async (days) => (await sys(`select to_char(${spToday} + ${days}, 'YYYY-MM') m`)).rows[0].m
const paeFields = `department = 'TI', supervisor_name = 'Sueli', supervisor_role = 'Analista', supervisor_phone = '(19) 3656-0001', supervisor_email = 'sueli@x.com', plan_defined_on = ${spToday}`
const item = (start, end) => JSON.stringify([{ activity: 'Levantamento', description: 'Entrevistas', expected_result: 'Requisitos', period_start: start, period_end: end }])

// caseB: obrigatório remunerado (Anexo B) com a concedente CNPJ do aluno.
const caseB = (await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 6, true) returning id`)).rows[0].id
await as(u1, `update public.companies set address = 'Rua A, 1', address_district = 'Centro', address_zip = '13730-000', address_city = 'Mococa', address_state = 'SP', legal_rep_name = 'Rep A', legal_rep_role = 'Sócio' where id = $1`, [compA])
ok(/Salve o TCE/.test(await asFails(u1, `insert into public.pae_documents (case_id) values ($1)`, [caseB])), 'PAE só depois de salvo o TCE')
await as(u1, `insert into public.tce_documents (case_id, company_id, monthly_stipend, start_date, end_date, work_start, work_end, break_start, break_end, last_weekday, insurance_policy_number, insurance_company)
  values ($1, $2, 1200, ${spToday} + 5, ${spToday} + 100, '08:00', '14:15', '11:00', '11:15', 'fri', 'AP-B', 'Seg B')`, [caseB, compA])
ok(await asFails(coord, `insert into public.pae_documents (case_id) values ($1)`, [caseB]) !== null, 'coordenador não cria o PAE')
ok(await asFails(u2, `insert into public.pae_documents (case_id) values ($1)`, [caseB]) !== null, 'outro aluno não cria o PAE')
await as(u1, `insert into public.pae_documents (case_id) values ($1)`, [caseB])
ok((await paeRow(caseB)).status === 'draft', 'aluno cria o PAE com o TCE ainda em rascunho')

const pData = (await as(u1, q('pae_document_data', 1), [caseB])).rows[0].r
ok(pData.pending.includes('Nome do supervisor') && pData.pending.includes('Ao menos uma atividade no cronograma') && pData.period.number === 6 && pData.period.kind === 'semester',
  `espelho do PAE lista as pendências: ${pData.pending.join('; ')}`)
ok(pData.company.legal_name === 'EMPRESA A' && pData.student.ra === '1' && pData.is_mandatory === true && Number(pData.tce.monthly_stipend) === 1200 && pData.annex_type === 'B',
  'PAE usa os dados atuais do TCE (concedente, aluno, bolsa) e o período do processo')
ok((await asFails(u2, q('pae_document_data', 1), [caseB])) !== null && (await asFails(admin, q('pae_document_data', 1), [caseB])) !== null, 'outro aluno e admin não veem o PAE')

const [mFirst, mLast, mAfter] = [await spMonth(5), await spMonth(100), await spMonth(400)]
await as(u1, `update public.pae_documents set ${paeFields}, schedule_items = $2::jsonb where case_id = $1`, [caseB, item(mFirst, mAfter)])
const paePending = async () => (await as(u1, q('pae_document_data', 1), [caseB])).rows[0].r.pending.join('; ')
ok(/fora da vigência/.test(await paePending()), 'atividade fora da vigência do TCE fica pendente')
await as(u1, `update public.pae_documents set schedule_items = $2::jsonb where case_id = $1`, [caseB, item(mLast, mFirst)])
ok(mLast === mFirst || /antes do início/.test(await paePending()), 'término antes do início fica pendente')
ok(/schedule_items/.test(await asFails(u1, `update public.pae_documents set schedule_items = '{}' where case_id = $1`, [caseB])), 'cronograma tem de ser uma lista')
await as(u1, `update public.pae_documents set schedule_items = $2::jsonb where case_id = $1`, [caseB, item(mFirst, mLast)])
ok(/Envie o TCE/.test(await asFails(u1, q('submit_pae', 1), [caseB])), 'PAE não é enviado antes do TCE')
await as(u1, `update public.tce_documents set monthly_stipend = 1500 where case_id = $1`, [caseB])
ok(Number((await as(u1, q('pae_document_data', 1), [caseB])).rows[0].r.tce.monthly_stipend) === 1500, 'mudou o TCE editável: o PAE já mostra o valor novo')
await addPolicy(caseB)
await as(u1, q('submit_tce', 1), [caseB])
await as(u1, `update public.pae_documents set department = 'TI e Dados' where case_id = $1`, [caseB])
ok((await paeRow(caseB)).department === 'TI E DADOS', 'PAE segue editável com o TCE em análise (texto em caixa alta)')
ok(await asFails(coord, q('submit_pae', 1), [caseB]) !== null, 'coordenador não envia o PAE pelo aluno')
await as(u1, q('submit_pae', 1), [caseB])
ok((await paeRow(caseB)).status === 'submitted', 'aluno envia o PAE para análise')
ok(/em análise/.test(await asFails(u1, `update public.pae_documents set department = 'X' where case_id = $1`, [caseB])), 'PAE em análise não é alterado')
ok(await asFails(u1, `update public.pae_documents set status = 'approved' where case_id = $1`, [caseB]) !== null, 'aluno não muda o status do PAE')
ok(await asFails(u1, q('review_pae', 2), [caseB, 'approve']) !== null, 'aluno não aprova o próprio PAE')
ok(/aprovado pelo coordenador/.test(await asFails(u1, q('generate_pae', 1), [caseB])), 'PAE em análise não é impresso')
ok(/TCE aprovado/.test(await asFails(coord, q('review_pae', 2), [caseB, 'approve'])), 'PAE não é aprovado com o TCE só enviado')
await as(coord, q('review_tce', 2), [caseB, 'approve'])
await as(coord, q('review_pae', 2), [caseB, 'approve'])
ok((await paeRow(caseB)).status === 'approved' && (await validStart(caseB)) === null, 'PAE aprovado com o TCE ainda não assinado: início válido continua vazio')
const pGen = (await as(u1, q('generate_pae', 1), [caseB])).rows[0].r
ok(pGen.status === 'approved' && pGen.pae.generated_at && pGen.pending.length === 0, 'PAE aprovado é impresso e a 1ª impressão fica registrada')

await as(coord, q('review_tce', 3), [caseB, 'request_changes', 'Confira a bolsa.'])
const reopened = await paeRow(caseB)
ok(reopened.status === 'changes_requested' && /TCE foi reaberto/.test(reopened.review_note), 'reabrir o TCE devolve o PAE aprovado para correção')
ok((await as(u1, q('pae_document_data', 1), [caseB])).rows[0].r.tce_status === 'changes_requested', 'com o TCE reaberto, o espelho do PAE usa os dados atuais')
ok(/Envie o TCE/.test(await asFails(u1, q('submit_pae', 1), [caseB])), 'PAE não é reenviado com o TCE reaberto')
await as(u1, q('submit_tce', 1), [caseB])
await as(coord, q('review_tce', 2), [caseB, 'approve'])
await as(u1, q('submit_pae', 1), [caseB])
await as(coord, q('review_pae', 2), [caseB, 'approve'])
ok(/TCE assinado/.test(await asFails(coord, `select public.register_pae_signed($1, ${spToday})`, [caseB])), 'PAE assinado só depois do TCE assinado')
await as(coord, `select public.register_tce_signed($1, ${spToday})`, [caseB])
ok((await validStart(caseB)) === null, 'TCE assinado com o PAE só aprovado: início válido continua vazio (RN-PAE-01 revista)')
await as(coord, q('review_pae', 3), [caseB, 'request_changes', 'Detalhe as atividades.'])
ok((await validStart(caseB)) === null, 'PAE reaberto: início válido segue vazio')
ok(/em análise ou aprovado/.test(await asFails(coord, q('review_tce', 3), [caseB, 'request_changes', 'x'])), 'TCE assinado não volta para correção')
await as(u1, q('submit_pae', 1), [caseB])
await as(coord, q('review_pae', 2), [caseB, 'approve'])
ok(await asFails(u1, `select public.register_pae_signed($1, ${spToday})`, [caseB]) !== null, 'aluno não registra o PAE assinado')
ok(/futura/.test(await asFails(coord, `select public.register_pae_signed($1, ${spToday} + 1)`, [caseB])), 'PAE assinado com data futura é recusado')
ok(/anterior à aprovação/.test(await asFails(coord, `select public.register_pae_signed($1, ${spToday} - 1)`, [caseB])), 'PAE assinado antes da aprovação é recusado')
await as(coord, `select public.register_pae_signed($1, ${spToday})`, [caseB])
const signedPae = await paeRow(caseB)
ok(signedPae.status === 'signed' && signedPae.signed_on && (await validStart(caseB)) === (await spDate(5)),
  'PAE assinado antes da vigência: início válido = início da vigência')
ok(/em análise ou aprovado/.test(await asFails(coord, q('review_pae', 3), [caseB, 'request_changes', 'x'])), 'PAE assinado não volta para correção')
ok(/assinado/.test(await asFails(u1, `update public.pae_documents set department = 'X' where case_id = $1`, [caseB])), 'PAE assinado não é alterado')
ok((await as(u1, q('generate_pae', 1), [caseB])).rows[0].r.status === 'signed', 'PAE assinado pode ser reimpresso')

// caseA: TCE já assinado; a vigência começou antes da aprovação do PAE.
await sys(`select set_config('app.tce_transition', 'on', false)`)
await sys(`update public.tce_documents set start_date = ${spToday} - 20 where case_id = $1`, [caseA.id])
await sys(`select set_config('app.tce_transition', 'off', false)`)
await as(u1, `insert into public.pae_documents (case_id) values ($1)`, [caseA.id])
await as(u1, `update public.pae_documents set ${paeFields}, schedule_items = $2::jsonb where case_id = $1`, [caseA.id, item(await spMonth(-20), await spMonth(180))])
await as(u1, q('submit_pae', 1), [caseA.id])
await as(coord, q('review_pae', 2), [caseA.id, 'approve'])
ok((await validStart(caseA.id)) === null, 'PAE só aprovado: ainda sem início válido')
await as(coord, `select public.register_pae_signed($1, ${spToday})`, [caseA.id])
ok((await validStart(caseA.id)) === (await spDate(0)), 'PAE assinado depois do início da vigência: início válido = data da assinatura (RN-PAE-01)')

const paeTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where case_id = $1 and subject_table = 'pae_documents' order by created_at, id`, [caseB])).rows.map((r) => r.t).join(' ')
ok(paeTrail.startsWith('draft>submitted submitted>approved approved>changes_requested') && paeTrail.endsWith('approved>signed'), `review_events registra o fluxo do PAE: ${paeTrail}`)

console.log('\n# ajustes do 2º teste (caixa alta, e-mail, data do PAE)')
await as(u1, `update public.student_profile_details set address_street = 'rua das flores, 10', address_city = 'mococa' where profile_id = $1`, [u1])
const det = (await sys(`select address_street, address_city from public.student_profile_details where profile_id = $1`, [u1])).rows[0]
ok(det.address_street === 'RUA DAS FLORES, 10' && det.address_city === 'MOCOCA', 'endereço do aluno é gravado em caixa alta')
ok(/email_format/.test(await asFails(u1, `update public.student_profile_details set preferred_email = 'sem-arroba' where profile_id = $1`, [u1])), 'e-mail preferencial do aluno é conferido')
await as(u1, `update public.student_profile_details set preferred_email = 'Ana@Exemplo.com' where profile_id = $1`, [u1])
ok((await sys(`select preferred_email from public.student_profile_details where profile_id = $1`, [u1])).rows[0].preferred_email === 'Ana@Exemplo.com', 'e-mail não vira caixa alta')

// caseD: PAE com data de definição anterior ao envio do TCE.
const caseD = (await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 6, true) returning id`)).rows[0].id
await as(u1, `insert into public.tce_documents (case_id, company_id, monthly_stipend, start_date, end_date, work_start, work_end, break_start, break_end, last_weekday, insurance_policy_number, insurance_company)
  values ($1, $2, 1000, ${spToday} + 1, ${spToday} + 60, '08:00', '14:15', '11:00', '11:15', 'fri', 'ap-d', 'seg d')`, [caseD, compA])
ok((await sys(`select insurance_company from public.tce_documents where case_id = $1`, [caseD])).rows[0].insurance_company === 'SEG D', 'seguradora do TCE em caixa alta')
await as(u1, `insert into public.pae_documents (case_id) values ($1)`, [caseD])
await as(u1, `update public.pae_documents set ${paeFields}, schedule_items = $2::jsonb where case_id = $1`, [caseD, item(await spMonth(1), await spMonth(60))])
await as(u1, `update public.pae_documents set plan_defined_on = ${spToday} - 3, supervisor_name = 'beatriz' where case_id = $1`, [caseD])
ok((await paeRow(caseD)).supervisor_name === 'BEATRIZ', 'supervisor do PAE em caixa alta')
ok(!(await as(u1, q('pae_document_data', 1), [caseD])).rows[0].r.pending.some((m) => /anterior ao envio do TCE/.test(m)), 'com o TCE em rascunho a data do plano ainda não é conferida')
await addPolicy(caseD)
await as(u1, q('submit_tce', 1), [caseD])
const dPending = (await as(u1, q('pae_document_data', 1), [caseD])).rows[0].r.pending
ok(dPending.some((m) => /não pode ser anterior ao envio do TCE/.test(m)), `data do plano anterior ao envio do TCE fica pendente: ${dPending.join('; ')}`)
ok(/anterior ao envio do TCE/.test(await asFails(u1, q('submit_pae', 1), [caseD])), 'PAE com data anterior ao envio do TCE não é enviado')
await as(u1, `update public.pae_documents set plan_defined_on = ${spToday} where case_id = $1`, [caseD])
await as(u1, q('submit_pae', 1), [caseD])
ok((await paeRow(caseD)).status === 'submitted', 'com a data corrigida o PAE é enviado')

console.log('\n# student-photos (Storage)')
ok((await sys(`select public from storage.buckets where id='student-photos'`)).rows[0]?.public === false, 'bucket de fotos existe e é privado')
await as(admin, `insert into storage.objects (bucket_id, name) values ('student-photos','1'), ('student-photos','2')`)
ok((await as(admin, `select count(*)::int n from storage.objects`)).rows[0].n === 2, 'admin grava e lê fotos')
ok((await as(u1, `select name from storage.objects`)).rows.map((r) => r.name).join() === '1', 'aluno vê só a própria foto')
ok((await as(coord, `select name from storage.objects`)).rows.map((r) => r.name).join() === '1', 'coordenador vê só fotos do seu curso')
ok((await as(u4, `select count(*)::int n from storage.objects`)).rows[0].n === 0, 'usuário sem perfil não vê fotos')
ok(await asFails(u1, `insert into storage.objects (bucket_id, name) values ('student-photos','1x')`) !== null, 'aluno não envia foto')
ok(await asFails(coord, `insert into storage.objects (bucket_id, name) values ('student-photos','3')`) !== null, 'coordenador não envia foto')

console.log('\n# documentos anexados (T016b)')
const docPath = (caseId) => `${caseId}/${crypto.randomUUID()}`
const insDoc = (path, caseId, extra = {}) => {
  const d = { kind: 'insurance_copy', file_name: 'apolice.pdf', content_type: 'application/pdf', size_bytes: 1000, ...extra }
  return [`insert into public.documents (case_id, kind, storage_path, file_name, content_type, size_bytes) values ($1, $2, $3, $4, $5, $6) returning id`,
    [caseId, d.kind, path, d.file_name, d.content_type, d.size_bytes]]
}
ok((await sys(`select public, file_size_limit from storage.buckets where id = 'case-documents'`)).rows[0]?.public === false, 'bucket de documentos existe e é privado')

const docA = docPath(caseB)
await as(u1, ...insDoc(docA, caseB, { kind: 'other' }))
await as(u1, `insert into storage.objects (bucket_id, name) values ('case-documents', $1)`, [docA])
ok((await as(u1, `select count(*)::int n from storage.objects where bucket_id = 'case-documents'`)).rows[0].n === 1, 'aluno anexa e vê o próprio arquivo')
ok((await as(coord, `select count(*)::int n from public.documents where case_id = $1`, [caseB])).rows[0].n === 2
  && (await as(coord, `select count(*)::int n from storage.objects where bucket_id = 'case-documents'`)).rows[0].n === 1, 'coordenador do curso vê o anexo e o arquivo')
ok((await as(u2, `select count(*)::int n from public.documents`)).rows[0].n === 0
  && (await as(u2, `select count(*)::int n from storage.objects where bucket_id = 'case-documents'`)).rows[0].n === 0, 'outro aluno não vê')
ok((await as(admin, `select count(*)::int n from storage.objects where bucket_id = 'case-documents'`)).rows[0].n === 0, 'admin não vê documentos dos processos')

ok(await asFails(u1, `insert into storage.objects (bucket_id, name) values ('case-documents', $1)`, [docPath(caseB)]) !== null, 'arquivo sem registro em documents é recusado')
ok(await asFails(u2, ...insDoc(docPath(caseB), caseB)) !== null, 'aluno não anexa no processo de outro')
ok(/documents_path_in_case/.test(await asFails(u1, ...insDoc(docPath(caseU2), caseB))), 'caminho do arquivo tem de ser do próprio processo')
ok(await asFails(u1, ...insDoc(docPath(caseB), caseB, { size_bytes: 6 * 1024 * 1024 })) !== null, 'arquivo acima de 5 MB é recusado')
ok(await asFails(u1, ...insDoc(docPath(caseB), caseB, { content_type: 'image/gif' })) !== null, 'só PDF, JPG ou PNG')
ok(await asFails(u1, `update public.documents set kind = 'other' where storage_path = $1`, [docA]) !== null, 'anexo não é alterado (remove e envia de novo)')

const docC = docPath(caseB)
await as(coord, ...insDoc(docC, caseB, { kind: 'other', file_name: 'obs.png', content_type: 'image/png' }))
await as(coord, `insert into storage.objects (bucket_id, name) values ('case-documents', $1)`, [docC])
ok((await as(u1, `select count(*)::int n from public.documents where case_id = $1`, [caseB])).rows[0].n === 3, 'coordenador também anexa; aluno vê (com a cópia da apólice)')
ok((await as(u1, `delete from public.documents where storage_path = $1 returning id`, [docC])).rows.length === 0, 'aluno não remove o anexo do coordenador')
ok((await as(u1, `delete from storage.objects where name = $1 returning id`, [docC])).rows.length === 0, 'nem o arquivo dele')
ok((await as(u1, `delete from storage.objects where name = $1 returning id`, [docA])).rows.length === 1
  && (await as(u1, `delete from public.documents where storage_path = $1 returning id`, [docA])).rows.length === 1, 'quem enviou remove o arquivo e o registro')

await sys(`select set_config('request.jwt.claim.sub', '', false)`)
await sys(`select set_config('app.case_transition', 'on', false)`)
await sys(`update public.internship_cases set status = 'completed' where id = $1`, [caseB])
await sys(`select set_config('app.case_transition', 'off', false)`)
ok(await asFails(u1, ...insDoc(docPath(caseB), caseB)) !== null, 'processo encerrado não recebe anexo')
ok((await as(coord, `delete from public.documents where storage_path = $1 returning id`, [docC])).rows.length === 0, 'nem perde anexo')

console.log('\n# relatório parcial (T030/T031)')
// caseA: TCE assinado e PAE aprovado. Início válido recuado para testar períodos passados.
await sys(`select set_config('request.jwt.claim.sub', '', false)`)
await sys(`update public.internship_cases set valid_start_date = ${spToday} - 300 where id = $1`, [caseA.id])
const rq = (fn, n) => `select public.${fn}(${Array.from({ length: n }, (_, i) => `$${i + 1}`).join(', ')}) r`
const insReport = (caseId, start, end, hours) =>
  [`insert into public.partial_reports (case_id, student_period, period_start, period_end, hours_logged) values ($1, 5, ${spToday} + ${start}, ${spToday} + ${end}, ${hours}) returning id`, [caseId]]

ok(/em andamento|Processo encerrado/.test(await asFails(u1, `insert into public.partial_reports (case_id) values ($1)`, [caseB])), 'relatório só com o estágio em andamento (caseB está encerrado)')
ok(await asFails(u2, ...insReport(caseA.id, -300, -200, 10)) !== null, 'outro aluno não cria relatório no processo')
ok(await asFails(coord, ...insReport(caseA.id, -300, -200, 10)) !== null, 'coordenador não cria relatório')
ok(/partial_reports_period_max/.test(await asFails(u1, ...insReport(caseA.id, -300, -100, 10))), 'período de mais de 6 meses é recusado')
ok(/início válido/.test(await asFails(u1, ...insReport(caseA.id, -310, -200, 10))), 'período antes do início válido é recusado')
ok(/depois de hoje/.test(await asFails(u1, ...insReport(caseA.id, -10, 1, 10))), 'período terminando no futuro é recusado')
// 151 dias = 22 semanas começadas × 30 h = 660 h
ok(/no máximo 660 horas \(30 horas semanais do TCE × 22 semanas\)/.test(await asFails(u1, ...insReport(caseA.id, -300, -150, 661))), 'horas acima de horas semanais × semanas são recusadas')
const r1 = (await as(u1, ...insReport(caseA.id, -300, -150, 600))).rows[0].id
ok(/partial_reports_no_overlap/.test(await asFails(u1, ...insReport(caseA.id, -160, -100, 10))), 'período que se sobrepõe a outro relatório é recusado (RN-RP-02)')
const r2 = (await as(u1, ...insReport(caseA.id, -149, -1, 100))).rows[0].id
ok((await as(u1, `delete from public.partial_reports where id = $1 returning id`, [r2])).rows.length === 1, 'rascunho nunca enviado pode ser descartado')

const rData = (await as(u1, rq('partial_report_document_data', 1), [r1])).rows[0].r
ok(rData.pending.includes('Como aconteceu a contratação') && rData.pending.includes('Ao menos uma atividade desenvolvida') && rData.max_hours === 660
  && rData.company_name.toUpperCase() === 'PESSOA FÍSICA' && rData.student.ra === '1', `espelho lista pendências, máximo de horas e concedente: ${rData.pending.join('; ')}`)
ok(/Faltam dados/.test(await asFails(u1, rq('submit_partial_report', 1), [r1])), 'envio com pendências é recusado')
await as(u1, `update public.partial_reports set hiring = 'Processo seletivo', schedule_progress = 'Em dia', preparation = 'Treinamento', difficulties = 'Nenhuma', course_knowledge = 'Banco de dados', new_tools = 'Docker', activities = $2::jsonb where id = $1`,
  [r1, JSON.stringify([{ activity: 'Levantamento', comment: 'Entrevistas' }])])
ok((await as(u1, rq('partial_report_document_data', 1), [r1])).rows[0].r.pending.length === 0, 'relatório completo não tem pendências (outros comentários é opcional)')
ok(await asFails(u2, rq('submit_partial_report', 1), [r1]) !== null, 'outro aluno não envia')
await as(u1, rq('submit_partial_report', 1), [r1])
ok((await sys(`select status, student_snapshot ->> 'ra' ra from public.partial_reports where id = $1`, [r1])).rows[0].ra === '1', 'envio copia os dados do aluno')
ok(/em análise/.test(await asFails(u1, `update public.partial_reports set hours_logged = 10 where id = $1`, [r1])), 'relatório em análise não é alterado')
ok((await as(u1, `delete from public.partial_reports where id = $1 returning id`, [r1])).rows.length === 0, 'relatório enviado não é descartado')
ok(await asFails(u1, rq('review_partial_report', 2), [r1, 'approve']) !== null, 'aluno não aprova o próprio relatório')
ok(/aprovado pelo coordenador/.test(await asFails(u1, rq('generate_partial_report', 1), [r1])), 'relatório em análise não é impresso')
ok(/motivo/.test(await asFails(coord, rq('review_partial_report', 3), [r1, 'request_changes', ''])), 'correção exige motivo')
await as(coord, rq('review_partial_report', 3), [r1, 'request_changes', 'Detalhe as atividades.'])
await as(u1, `update public.partial_reports set other_comments = 'Ótimo ambiente' where id = $1`, [r1])
await as(u1, rq('submit_partial_report', 1), [r1])
await as(coord, rq('review_partial_report', 2), [r1, 'approve'])
const rGen = (await as(u1, rq('generate_partial_report', 1), [r1])).rows[0].r
ok(rGen.status === 'approved' && rGen.report.generated_at && rGen.report.other_comments === 'Ótimo ambiente', 'aprovado: o aluno imprime')
const rTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where subject_id = $1 order by created_at, id`, [r1])).rows.map((x) => x.t).join(' ')
ok(rTrail === 'draft>submitted submitted>changes_requested changes_requested>submitted submitted>approved', `review_events registra o fluxo do relatório: ${rTrail}`)
ok((await as(u2, `select count(*)::int n from public.partial_reports`)).rows[0].n === 0 && (await as(admin, `select count(*)::int n from public.partial_reports`)).rows[0].n === 0,
  'outro aluno e admin não veem relatórios')
ok((await as(coord, `select count(*)::int n from public.partial_reports where case_id = $1`, [caseA.id])).rows[0].n === 1, 'coordenador do curso vê')

console.log('\n# relatório final (T033/T034)')
// caseA: em andamento, início válido = hoje − 300, TCE até hoje + 180, PAE aprovado, relatório parcial r1 aprovado (600 h).
ok(/em andamento|Processo encerrado/.test(await asFails(u1, `insert into public.final_reports (case_id) values ($1)`, [caseB])), 'relatório final só com o estágio em andamento')
ok(await asFails(u2, `insert into public.final_reports (case_id) values ($1)`, [caseA.id]) !== null, 'outro aluno não cria')
ok(await asFails(coord, `insert into public.final_reports (case_id) values ($1)`, [caseA.id]) !== null, 'coordenador não cria')
const f1 = (await as(u1, `insert into public.final_reports (case_id, student_period) values ($1, 6) returning id`, [caseA.id])).rows[0].id
ok(await asFails(u1, `insert into public.final_reports (case_id) values ($1)`, [caseA.id]) !== null, 'um relatório final por processo')
ok(/antes do início válido/.test(await asFails(u1, `update public.final_reports set period_end = ${spToday} - 301 where id = $1`, [f1])), 'término antes do início válido é recusado')
ok(/fim da vigência/.test(await asFails(u1, `update public.final_reports set period_end = ${spToday} + 181 where id = $1`, [f1])), 'término depois da vigência é recusado')
// 300 dias (de hoje − 300 a hoje − 1) = 43 semanas começadas × 30 h = 1290 h
ok(/no máximo 1290 horas/.test(await asFails(u1, `update public.final_reports set period_end = ${spToday} - 1, total_hours = 1291 where id = $1`, [f1])), 'total de horas acima do máximo pelo TCE é recusado')

const orgPath = docPath(caseA.id)
const orgDoc = (await as(u1, ...insDoc(orgPath, caseA.id, { kind: 'org_chart', file_name: 'org.png', content_type: 'image/png' }))).rows[0].id
const pdfDoc = (await as(u1, ...insDoc(docPath(caseA.id), caseA.id, { kind: 'other' }))).rows[0].id
ok(/organograma/.test(await asFails(u1, `update public.final_reports set org_chart_document_id = $2 where id = $1`, [f1, pdfDoc])), 'organograma tem de ser imagem do tipo organograma')
await as(u1, `update public.final_reports set org_chart_document_id = $2, period_end = ${spToday} + 1, total_hours = 900 where id = $1`, [f1, orgDoc])

const fq = (fn) => `select public.${fn}($1) r`
const fData = (await as(u1, fq('final_report_document_data'), [f1])).rows[0].r
ok(fData.pending.includes('Histórico da empresa') && fData.pending.includes('Nome do Coordenador de Curso') && !fData.pending.includes('Organograma da área (imagem)'),
  `espelho lista pendências: ${fData.pending.join('; ')}`)
ok(fData.org_chart.storage_path === orgPath && fData.department === 'TI' && fData.supervisor_name === 'SUELI' && fData.company_name.toUpperCase() === 'PESSOA FÍSICA' && fData.pae_approved === true,
  'dados vêm do PAE aprovado, do TCE e do organograma enviado')
ok(fData.hours_check.partial_hours === 600 && fData.hours_check.max_after_partials === 660 && fData.rf01.short_internship === false && fData.rf01.has_approved_partial === true,
  `checagens de horas e RN-RF-01: ${JSON.stringify({ h: fData.hours_check, r: fData.rf01 })}`)

const texts = `course_coordinator_name = 'Prof. Fulano', company_history = 'H', main_products = 'P', company_objectives = 'O', company_mission = 'M', economic_sector = 'S',
  area_functions = 'F', related_courses = 'D', equipment = 'E', activities_description = 'A', suggestions = 'Su', conclusion = 'C'`
await as(u1, `update public.final_reports set ${texts} where id = $1`, [f1])
ok((await as(u1, fq('final_report_document_data'), [f1])).rows[0].r.pending.length === 0, 'relatório completo não tem pendências (outras descrições é opcional)')
ok(/depois do término/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'só é enviado depois do término informado')
await as(u1, `update public.final_reports set period_end = ${spToday} - 1 where id = $1`, [f1])

await as(coord, rq('review_partial_report', 3), [r1, 'request_changes', 'Revisar'])
ok(/relatório parcial aprovado/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'sem relatório parcial aprovado o final é recusado (RN-RF-01)')
await as(u1, rq('submit_partial_report', 1), [r1])
ok(/Só um relatório aprovado/.test(await asFails(coord, `select public.register_partial_report_signed($1, ${spToday})`, [r1])), 'só relatório aprovado é registrado como assinado')
await as(coord, rq('review_partial_report', 2), [r1, 'approve'])

// Relatório parcial assinado, entregue em papel (spec §8, 2026-12-01).
ok(await asFails(u1, `select public.register_partial_report_signed($1, ${spToday})`, [r1]) !== null, 'aluno não registra o relatório parcial assinado')
ok(/futura/.test(await asFails(coord, `select public.register_partial_report_signed($1, ${spToday} + 1)`, [r1])), 'assinatura com data futura é recusada')
ok(/anterior à aprovação/.test(await asFails(coord, `select public.register_partial_report_signed($1, ${spToday} - 1)`, [r1])), 'assinatura antes da aprovação é recusada')
await as(coord, `select public.register_partial_report_signed($1, ${spToday})`, [r1])
const rDel = (await as(u1, `select status, signed_on from public.partial_reports where id = $1`, [r1])).rows[0]
ok(rDel.status === 'signed' && rDel.signed_on, 'coordenador registra o relatório parcial assinado')
ok(/em análise ou aprovado/.test(await asFails(coord, rq('review_partial_report', 3), [r1, 'request_changes', 'x'])), 'relatório assinado não é reaberto')
ok(/assinado/.test(await asFails(u1, `update public.partial_reports set hours_logged = 10 where id = $1`, [r1])), 'relatório assinado não é alterado')
ok((await as(u1, rq('generate_partial_report', 1), [r1])).rows[0].r.status === 'signed', 'relatório assinado pode ser reimpresso')
const fDel = (await as(u1, fq('final_report_document_data'), [f1])).rows[0].r
ok(fDel.rf01.has_approved_partial === true && fDel.hours_check.partial_hours === 600, 'relatório parcial assinado conta para o RN-RF-01 e para as horas')
ok((await as(u1, `select to_status from public.review_events where subject_id = $1 order by created_at desc, id desc limit 1`, [r1])).rows[0].to_status === 'signed',
  'assinatura vai para o histórico')

// Relatório final: horas e ordem dos envios (spec §8, 2026-12-02).
const fillPartial = (id) => as(u1, `update public.partial_reports set hiring = 'H', schedule_progress = 'S', preparation = 'P', difficulties = 'D', course_knowledge = 'K', new_tools = 'N', activities = $2::jsonb where id = $1`,
  [id, JSON.stringify([{ activity: 'A', comment: 'C' }])])
const setPartial = (id, status) => db.exec(`select set_config('app.report_transition', 'on', false); update public.partial_reports set status = '${status}', approved_at = now() where id = '${id}'; select set_config('app.report_transition', 'off', false);`)
const rX = (await as(u1, ...insReport(caseA.id, -60, -50, 5))).rows[0].id
await fillPartial(rX)
await as(u1, rq('submit_partial_report', 1), [rX])
ok(/em análise ou em correção/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'relatório parcial em análise impede o envio do final')
await as(coord, rq('review_partial_report', 3), [rX, 'request_changes', 'Ajustar'])
ok(/em análise ou em correção/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'relatório parcial em correção impede o envio do final')
await as(u1, rq('submit_partial_report', 1), [rX])
await as(coord, rq('review_partial_report', 2), [rX, 'approve'])
await as(coord, `select public.register_partial_report_signed($1, ${spToday})`, [rX])
await as(u1, `update public.final_reports set total_hours = 604 where id = $1`, [f1])
ok(/menor que a soma/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'total de horas menor que a soma dos parciais (605 h) é recusado')
await as(u1, `update public.final_reports set period_end = ${spToday} - 200, total_hours = 605 where id = $1`, [f1])
ok(/anterior ao fim do último relatório parcial/.test(await asFails(u1, fq('submit_final_report'), [f1])), 'término antes do fim do último parcial é recusado')
ok((await as(u1, fq('final_report_document_data'), [f1])).rows[0].r.rf01.short_internship === true, 'dispensa do parcial usa o término informado (até 6 meses)')
await as(u1, `update public.final_reports set period_end = ${spToday} - 1, total_hours = 900 where id = $1`, [f1])
ok((await as(u1, fq('final_report_document_data'), [f1])).rows[0].r.rf01.short_internship === false, 'estágio de mais de 6 meses não é dispensado')
// teto: o maior entre o limite do período pelo TCE e (soma dos parciais + máximo depois do último)
ok((await sys(`select public.final_report_hours_limit($1, ${spToday} - 200) n`, [caseA.id])).rows[0].n === 605, 'teto não fica abaixo da soma dos parciais (arredondamento de semanas)')
ok((await sys(`select public.final_report_hours_limit($1, ${spToday} - 1) n`, [caseA.id])).rows[0].n === 1290, 'teto é o limite do período quando maior')

ok(await asFails(u2, fq('submit_final_report'), [f1]) !== null, 'outro aluno não envia')
await as(u1, fq('submit_final_report'), [f1])
const rLate = (await as(u1, ...insReport(caseA.id, -40, -30, 5))).rows[0].id
await fillPartial(rLate)
ok(/relatório final já foi enviado/.test(await asFails(u1, rq('submit_partial_report', 1), [rLate])), 'com o final enviado não se envia relatório parcial')
await setPartial(rLate, 'approved')
ok(/relatório final já foi enviado/.test(await asFails(coord, rq('review_partial_report', 3), [rLate, 'request_changes', 'x'])), 'com o final enviado o parcial aprovado não volta para correção')
await setPartial(rLate, 'draft')
await as(u1, `delete from public.partial_reports where id = $1`, [rLate])
ok((await sys(`select status, student_snapshot ->> 'ra' ra from public.final_reports where id = $1`, [f1])).rows[0].ra === '1', 'envio copia os dados do aluno')
ok(/em análise/.test(await asFails(u1, `update public.final_reports set conclusion = 'x' where id = $1`, [f1])), 'relatório em análise não é alterado')
ok((await as(u1, `delete from public.documents where id = $1 returning id`, [orgDoc])).rows.length === 0
  && (await as(u1, `delete from storage.objects where name = $1 returning id`, [orgPath])).rows.length === 0, 'organograma de relatório enviado não é apagado')
ok(await asFails(u1, fq('review_final_report').replace('($1)', '($1, $2)'), [f1, 'approve']) !== null, 'aluno não aprova')
ok(/aprovado pelo coordenador/.test(await asFails(u1, fq('generate_final_report'), [f1])), 'relatório em análise não é impresso')
await as(coord, `select public.review_final_report($1, 'request_changes', 'Detalhe as atividades.')`, [f1])
ok((await as(u1, `delete from public.documents where id = $1 returning id`, [pdfDoc])).rows.length === 1, 'em correção os anexos comuns seguem removíveis')
await as(u1, fq('submit_final_report'), [f1])
await as(coord, `select public.review_final_report($1, 'approve')`, [f1])
const fGen = (await as(u1, fq('generate_final_report'), [f1])).rows[0].r
ok(fGen.status === 'approved' && fGen.report.generated_at, 'aprovado: o aluno imprime')
const fTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where subject_id = $1 order by created_at, id`, [f1])).rows.map((x) => x.t).join(' ')
ok(fTrail === 'draft>submitted submitted>changes_requested changes_requested>submitted submitted>approved', `review_events registra o fluxo do relatório final: ${fTrail}`)
ok((await as(u2, `select count(*)::int n from public.final_reports`)).rows[0].n === 0, 'outro aluno não vê o relatório final')

console.log('\n# avaliação da empresa e encerramento (T035)')
// caseA: relatório final f1 aprovado, relatório parcial r1 aprovado.
// Relatório final assinado, entregue em papel (spec §8, 2026-12-02): o encerramento o exige.
const fsq = `select public.register_final_report_signed($1, ${spToday}) r`
ok(/relatório final assinado/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseA.id])), 'encerrar exige o relatório final assinado')
ok(await asFails(u1, fsq, [f1]) !== null, 'aluno não registra o relatório final assinado')
ok(/futura/.test(await asFails(coord, `select public.register_final_report_signed($1, ${spToday} + 1)`, [f1])), 'assinatura do final com data futura é recusada')
ok(/anterior à aprovação/.test(await asFails(coord, `select public.register_final_report_signed($1, ${spToday} - 1)`, [f1])), 'assinatura do final antes da aprovação é recusada')
await as(coord, fsq, [f1])
const fSig = (await as(u1, `select status, signed_on from public.final_reports where id = $1`, [f1])).rows[0]
ok(fSig.status === 'signed' && fSig.signed_on, 'coordenador registra o relatório final assinado')
ok(/aprovado pode ser registrado/.test(await asFails(coord, fsq, [f1])), 'só relatório final aprovado é registrado como assinado')
ok(/em análise ou aprovado/.test(await asFails(coord, `select public.review_final_report($1, 'request_changes', 'x')`, [f1])), 'relatório final assinado não é reaberto')
ok(/assinado/.test(await asFails(u1, `update public.final_reports set conclusion = 'x' where id = $1`, [f1])), 'relatório final assinado não é alterado')
ok((await as(u1, `select public.generate_final_report($1) r`, [f1])).rows[0].r.status === 'signed', 'relatório final assinado pode ser reimpresso')
ok((await as(u1, `select to_status from public.review_events where subject_id = $1 order by created_at desc, id desc limit 1`, [f1])).rows[0].to_status === 'signed',
  'assinatura do relatório final vai para o histórico')
const evalSql = `select public.register_company_evaluation($1, $2, ${spToday}, $3)`
ok(await asFails(u1, evalSql, [caseA.id, 'approved', null]) !== null, 'aluno não registra a avaliação da empresa')
ok(/futura/.test(await asFails(coord, `select public.register_company_evaluation($1, 'approved', ${spToday} + 1)`, [caseA.id])), 'data futura é recusada')
ok(/avaliação da empresa registrada/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseA.id])), 'encerrar exige a avaliação registrada')
await as(coord, evalSql, [caseA.id, 'rejected', 'Supervisor marcou reprovado por engano'])
await as(coord, evalSql, [caseA.id, 'approved', null])
const ev = (await as(u1, `select company_result, evaluated_on from public.performance_evaluations where case_id = $1`, [caseA.id])).rows
ok(ev.length === 1 && ev[0].company_result === 'approved', 'coordenador registra e corrige o resultado; aluno vê')
ok(await asFails(u1, `insert into public.performance_evaluations (case_id, company_result, evaluated_on) values ($1, 'approved', current_date)`, [caseA.id]) !== null,
  'cliente não grava a avaliação direto')

ok(/permission denied|parecer final/.test(await asFails(coord, `update public.internship_cases set status = 'completed' where id = $1`, [caseA.id])), 'encerramento não é feito por UPDATE direto')
ok(await asFails(u1, `select public.close_internship($1, 'approved')`, [caseA.id]) !== null, 'aluno não encerra o estágio')
ok(/motivo/.test(await asFails(coord, `select public.close_internship($1, 'rejected', ' ')`, [caseA.id])), 'reprovação exige motivo')
const rPend = (await as(u1, ...insReport(caseA.id, -149, -100, 10))).rows[0].id
await fillPartial(rPend)
ok(/relatório final já foi enviado/.test(await asFails(u1, rq('submit_partial_report', 1), [rPend])), 'com o final aprovado não se envia relatório parcial')
// Dados legados (parcial em análise/aprovado com o final aprovado): o encerramento continua conferindo.
await setPartial(rPend, 'submitted')
ok(/relatório parcial em análise/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseA.id])), 'relatório parcial em análise impede o encerramento')
await setPartial(rPend, 'approved')
ok(/relatório assinado/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseA.id])), 'relatório parcial aprovado sem o registro do assinado impede o encerramento')
await as(coord, `select public.register_partial_report_signed($1, ${spToday})`, [rPend])

await as(coord, `select public.close_internship($1, 'approved')`, [caseA.id])
const closed = (await as(u1, `select status, final_result, closed_at, closed_by from public.internship_cases where id = $1`, [caseA.id])).rows[0]
ok(closed.status === 'completed' && closed.final_result === 'approved' && closed.closed_at && closed.closed_by === coord, 'coordenador encerra com parecer final (Encerrado)')
const lastEv = (await as(u1, `select from_status, to_status, reason from public.review_events where case_id = $1 and subject_table = 'internship_cases' order by created_at desc, id desc limit 1`, [caseA.id])).rows[0]
ok(lastEv.from_status === 'active' && lastEv.to_status === 'completed' && /Parecer final: aprovado/.test(lastEv.reason), 'encerramento vai para o histórico')
ok(/encerrado/.test(await asFails(coord, `update public.internship_cases set is_pcd_exception = true, pcd_justification = 'x' where id = $1`, [caseA.id])), 'processo encerrado não é alterado')
ok(/andamento/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseA.id])), 'não encerra duas vezes')
ok(/andamento/.test(await asFails(coord, evalSql, [caseA.id, 'rejected', null])), 'avaliação não muda depois do encerramento')
ok(await asFails(u1, ...insDoc(docPath(caseA.id), caseA.id)) !== null, 'processo encerrado não recebe anexos')

// caseA está encerrado: nenhum documento muda, mas reimprimir continua possível.
ok(/Processo encerrado|em análise ou aprovado/.test(await asFails(coord, `select public.review_final_report($1, 'request_changes', 'x')`, [f1])), 'encerrado: relatório final não é reaberto')
ok(/Processo encerrado|em análise ou aprovado/.test(await asFails(coord, `select public.review_pae($1, 'request_changes', 'x')`, [caseA.id])), 'encerrado: PAE não é reaberto')
ok(/Processo encerrado|em análise ou aprovado/.test(await asFails(coord, rq('review_partial_report', 3), [r1, 'request_changes', 'x'])), 'encerrado: relatório parcial não é reaberto')
ok((await as(u1, `select public.generate_final_report($1) r`, [f1])).rows[0].r.status === 'signed', 'encerrado: relatório final pode ser reimpresso')
ok((await as(u1, `select public.generate_tce($1) r`, [caseA.id])).rows[0].r.status === 'signed', 'encerrado: TCE pode ser reimpresso')
ok((await sys(`select valid_start_date from public.internship_cases where id = $1`, [caseA.id])).rows[0].valid_start_date !== null, 'início válido preservado')

console.log('\n# termo aditivo e rescisão (T040–T044)')
// caseC: obrigatório remunerado (Anexo B), concedente CNPJ do aluno; vigência de amanhã a hoje + 30.
const caseC = (await as(u1, `insert into public.internship_cases (modality, student_period, is_paid) values ('conventional', 6, true) returning id`)).rows[0].id
await as(u1, `insert into public.tce_documents (case_id, company_id, monthly_stipend, start_date, end_date, work_start, work_end, break_start, break_end, last_weekday, insurance_policy_number, insurance_company)
  values ($1, $2, 1000, ${spToday} + 1, ${spToday} + 30, '08:00', '14:15', '11:00', '11:15', 'fri', 'AP-C', 'Seg C')`, [caseC, compA])
ok(/andamento/.test(await asFails(u1, `insert into public.tce_amendments (case_id) values ($1)`, [caseC])), 'aditivo só com o TCE assinado (RN-TATCE-02)')
ok(/andamento/.test(await asFails(u1, `insert into public.tce_terminations (case_id) values ($1)`, [caseC])), 'rescisão só com o TCE assinado')
await addPolicy(caseC)
await as(u1, q('submit_tce', 1), [caseC])
await as(coord, q('review_tce', 2), [caseC, 'approve'])
await as(coord, `select public.register_tce_signed($1, ${spToday})`, [caseC])

const amRow = async (id) => (await sys(`select *, new_start_date::text ns, new_end_date::text ne from public.tce_amendments where id = $1`, [id])).rows[0]
ok(await asFails(coord, `insert into public.tce_amendments (case_id) values ($1)`, [caseC]) !== null, 'coordenador não cria o aditivo')
ok(await asFails(u2, `insert into public.tce_amendments (case_id) values ($1)`, [caseC]) !== null, 'outro aluno não cria o aditivo')
ok(/2 anos/.test(await asFails(u1, `insert into public.tce_amendments (case_id, new_end_date) values ($1, ${spToday} + 1 + interval '2 years' + interval '1 day')`, [caseC])),
  'aditivo não passa de 2 anos desde o início do TCE (RN-TCE-04)')
const a1 = (await as(u1, `insert into public.tce_amendments (case_id) values ($1) returning id`, [caseC])).rows[0].id
let am = await amRow(a1)
ok(am.sequence === 1 && am.ns === await spDate(31) && am.status === 'draft', 'aditivo nº 1, nova vigência começa no dia seguinte ao término em vigor')
ok(await asFails(u1, `insert into public.tce_amendments (case_id) values ($1)`, [caseC]) !== null, 'um aditivo em andamento por vez')
ok(/insurance_pair/.test(await asFails(u1, `update public.tce_amendments set insurance_policy_number = 'AP-9' where id = $1`, [a1])), 'nova apólice exige número e seguradora')
ok(/transport_with_stipend/.test(await asFails(u1, `update public.tce_amendments set corrected_transport_aid = 150 where id = $1`, [a1])), 'auxílio-transporte só junto com a bolsa corrigida')
const amq = (fn) => `select public.${fn}($1) r`
const amPending = (await as(u1, amq('tce_amendment_document_data'), [a1])).rows[0].r.pending
ok(amPending.includes('Novo término da vigência') && amPending.includes('CPF do aluno (cadastro da secretaria)'), `espelho do aditivo lista pendências: ${amPending.join('; ')}`)
ok(/Faltam dados/.test(await asFails(u1, amq('submit_tce_amendment'), [a1])), 'aditivo incompleto não é enviado')
await sys(`update public.student_roster set cpf = '123.456.789-09' where ra = '1'`)
await as(u1, `update public.tce_amendments set new_end_date = ${spToday} + 200, insurance_policy_number = ' AP-9 ', insurance_company = 'Seg Nova', corrected_stipend = 1100, corrected_transport_aid = 150 where id = $1`, [a1])
ok((await amRow(a1)).insurance_policy_number === 'AP-9', 'campos de texto do aditivo são aparados')
await as(u1, amq('submit_tce_amendment'), [a1])
am = await amRow(a1)
ok(am.status === 'submitted' && am.student_snapshot.cpf === '123.456.789-09' && am.submitted_at, 'envio: em análise, com cópia do aluno')
ok(/em análise/.test(await asFails(u1, `update public.tce_amendments set new_end_date = ${spToday} + 100 where id = $1`, [a1])), 'aditivo em análise não é alterado')
ok(/aditivo em análise/.test(await asFails(u1, `insert into public.tce_terminations (case_id) values ($1)`, [caseC])), 'com aditivo em análise não se abre rescisão')
ok(/aprovado pelo coordenador/.test(await asFails(u1, amq('generate_tce_amendment'), [a1])), 'aditivo em análise não é impresso')
ok(await asFails(u1, `select public.review_tce_amendment($1, 'approve')`, [a1]) !== null, 'aluno não aprova o aditivo')
ok(/motivo/.test(await asFails(coord, `select public.review_tce_amendment($1, 'request_changes', ' ')`, [a1])), 'correção exige motivo')
await as(coord, `select public.review_tce_amendment($1, 'request_changes', 'Confira a seguradora.')`, [a1])
ok((await amRow(a1)).review_note === 'Confira a seguradora.', 'correção volta ao aluno com o motivo')
await as(u1, `update public.tce_amendments set insurance_company = 'Seguradora Nova' where id = $1`, [a1])
await as(u1, amq('submit_tce_amendment'), [a1])
await as(coord, `select public.review_tce_amendment($1, 'approve')`, [a1])
const amGen = (await as(u1, amq('generate_tce_amendment'), [a1])).rows[0].r
ok(amGen.status === 'approved' && amGen.amendment.sequence === 1 && amGen.company.legal_name === 'EMPRESA A' && amGen.tce.annex_type === 'B'
  && amGen.tce.signed_on && amGen.institution.unit_coordinator_name === 'Diretor Exemplo' && amGen.student.cpf === '123.456.789-09' && amGen.amendment.generated_at,
  'aprovado: aluno imprime com os dados do TCE assinado e da Fatec')
ok(/futura/.test(await asFails(coord, `select public.register_tce_amendment_signed($1, ${spToday} + 1)`, [a1])), 'assinatura futura é recusada')
ok(await asFails(u1, `select public.register_tce_amendment_signed($1, ${spToday})`, [a1]) !== null, 'aluno não registra a assinatura do aditivo')
await as(coord, `select public.register_tce_amendment_signed($1, ${spToday})`, [a1])
const ext = (await sys(`select status, current_end_date::text e from public.internship_cases where id = $1`, [caseC])).rows[0]
ok((await amRow(a1)).status === 'signed' && ext.status === 'extended' && ext.e === await spDate(200), 'aditivo assinado: processo Prorrogado e nova vigência em vigor (RN-TATCE-03)')
ok(/assinado/.test(await asFails(u1, `update public.tce_amendments set new_end_date = ${spToday} + 100 where id = $1`, [a1])), 'aditivo assinado não é alterado')
ok(/aprovado/.test(await asFails(coord, `select public.review_tce_amendment($1, 'request_changes', 'x')`, [a1])), 'aditivo assinado não volta para correção')
const amTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where case_id = $1 and subject_table in ('tce_amendments', 'internship_cases') order by created_at, id`, [caseC])).rows.map((x) => x.t).join(' ')
ok(amTrail.includes('draft>submitted') && amTrail.includes('approved>signed') && amTrail.includes('active>extended'), `review_events registra o aditivo: ${amTrail}`)

const a2 = (await as(u1, `insert into public.tce_amendments (case_id) values ($1) returning id`, [caseC])).rows[0].id
am = await amRow(a2)
ok(am.sequence === 2 && am.ns === await spDate(201), 'aditivo nº 2 começa depois do término prorrogado')
ok((await as(u1, `delete from public.tce_amendments where id = $1 returning id`, [a2])).rows.length === 1, 'rascunho de aditivo nunca enviado pode ser descartado')
ok((await as(u1, `delete from public.tce_amendments where id = $1 returning id`, [a1])).rows.length === 0, 'aditivo assinado não é apagado')

const trRow = async () => (await sys(`select * from public.tce_terminations where case_id = $1`, [caseC])).rows[0]
ok(await asFails(coord, `insert into public.tce_terminations (case_id) values ($1)`, [caseC]) !== null, 'coordenador não cria a rescisão')
ok(/termina em/.test(await asFails(u1, `insert into public.tce_terminations (case_id, termination_date) values ($1, ${spToday} + 200)`, [caseC])),
  'rescisão na data do término (ou depois) é recusada')
ok(/anterior ao início/.test(await asFails(u1, `insert into public.tce_terminations (case_id, termination_date) values ($1, ${spToday})`, [caseC])), 'rescisão antes do início da vigência é recusada')
await as(u1, `insert into public.tce_terminations (case_id) values ($1)`, [caseC])
ok(await asFails(u1, `insert into public.tce_terminations (case_id) values ($1)`, [caseC]) !== null, 'uma rescisão por processo')
ok(/reason_check/.test(await asFails(u1, `update public.tce_terminations set reason = 'outro' where case_id = $1`, [caseC])), 'motivo da rescisão é de lista fixa')
const trq = (fn) => `select public.${fn}($1) r`
const trPending = (await as(u1, trq('tce_termination_document_data'), [caseC])).rows[0].r.pending
ok(trPending.includes('Data da rescisão') && trPending.includes('Motivo da rescisão'), `espelho da rescisão lista pendências: ${trPending.join('; ')}`)
await as(u1, `update public.tce_terminations set termination_date = ${spToday} + 10, reason = 'clt_hired' where case_id = $1`, [caseC])
await as(u1, trq('submit_tce_termination'), [caseC])
ok((await trRow()).status === 'submitted', 'rescisão enviada para análise')
ok(/rescisão em análise/.test(await asFails(u1, `insert into public.tce_amendments (case_id) values ($1)`, [caseC])), 'com rescisão em análise não se abre aditivo')
await as(coord, `select public.review_tce_termination($1, 'approve')`, [caseC])
const trGen = (await as(u1, trq('generate_tce_termination'), [caseC])).rows[0].r
ok(trGen.termination.reason === 'clt_hired' && trGen.tce.signed_on && trGen.student.rg && trGen.effective_end === await spDate(200), 'aprovada: aluno imprime a rescisão')
ok(await asFails(u1, `select public.register_tce_termination_signed($1, ${spToday})`, [caseC]) !== null, 'aluno não registra a rescisão assinada')
await as(coord, `select public.register_tce_termination_signed($1, ${spToday})`, [caseC])
const term = (await sys(`select status, closed_at, closed_by, final_result from public.internship_cases where id = $1`, [caseC])).rows[0]
ok((await trRow()).status === 'signed' && term.status === 'terminated_early' && term.closed_at && term.closed_by === coord && term.final_result === null,
  'rescisão assinada: processo Rescindido, sem parecer final (RN-RTCE-01)')
const termEv = (await as(u1, `select from_status, to_status from public.review_events where case_id = $1 and subject_table = 'internship_cases' order by created_at desc, id desc limit 1`, [caseC])).rows[0]
ok(termEv.from_status === 'extended' && termEv.to_status === 'terminated_early', 'rescisão vai para o histórico do processo')
ok(/Processo encerrado/.test(await asFails(u1, `insert into public.tce_amendments (case_id) values ($1)`, [caseC])), 'rescindido: não se abre aditivo')
ok(/encerrado|andamento/.test(await asFails(u1, `insert into public.final_reports (case_id) values ($1)`, [caseC])), 'rescindido: não há relatório final (RN-RTCE-01)')
ok(/encerrado|andamento/.test(await asFails(u1, `insert into public.partial_reports (case_id) values ($1)`, [caseC])), 'rescindido: não há novos relatórios parciais')
ok(/aprovada|encerrado/.test(await asFails(coord, `select public.review_tce_termination($1, 'request_changes', 'x')`, [caseC])), 'rescisão assinada não é reaberta')
ok(/encerrado/.test(await asFails(coord, `update public.internship_cases set is_pcd_exception = true, pcd_justification = 'x' where id = $1`, [caseC])), 'processo rescindido não é alterado')
ok(/andamento/.test(await asFails(coord, `select public.close_internship($1, 'approved')`, [caseC])), 'processo rescindido não é encerrado com parecer')
ok((await as(u1, trq('generate_tce_termination'), [caseC])).rows[0].r.status === 'signed', 'rescisão assinada pode ser reimpressa')
ok((await as(u2, `select count(*)::int n from public.tce_terminations`)).rows[0].n === 0 && (await as(u2, `select count(*)::int n from public.tce_amendments`)).rows[0].n === 0,
  'outro aluno não vê aditivos nem rescisões')
ok((await as(coord, `select count(*)::int n from public.tce_amendments where case_id = $1`, [caseC])).rows[0].n === 1, 'coordenador do curso vê o aditivo')

console.log('\n# equivalência (T050–T054)')
// caseEq: processo de equivalência aberto do aluno u1 (curso DSM, coordenador coord).
const eqRow = async () => (await sys(`select * from public.equivalence_requests where case_id = $1`, [caseEq])).rows[0]
const eqq = (fn) => `select public.${fn}($1) r`
{ const m = await asFails(u1, `insert into public.equivalence_requests (case_id) values ($1)`, [caseD]); ok(/equivalência aberto/.test(m), `pedido de equivalência só em processo de equivalência: ${m}`) }
ok(await asFails(coord, `insert into public.equivalence_requests (case_id) values ($1)`, [caseEq]) !== null, 'coordenador não cria o pedido')
ok(await asFails(u2, `insert into public.equivalence_requests (case_id) values ($1)`, [caseEq]) !== null, 'outro aluno não cria o pedido')
await as(u1, `insert into public.equivalence_requests (case_id) values ($1)`, [caseEq])
ok(await asFails(u1, `insert into public.equivalence_requests (case_id) values ($1)`, [caseEq]) !== null, 'um pedido por processo')
ok(/bond_type_check/.test(await asFails(u1, `update public.equivalence_requests set bond_type = 'rpa' where case_id = $1`, [caseEq])), 'vínculo só CLT, sócio ou MEI')
ok(/futura/.test(await asFails(u1, `update public.equivalence_requests set admission_date = ${spToday} + 1 where case_id = $1`, [caseEq])), 'admissão não pode ser futura')
ok(/depois de hoje/.test(await asFails(u1, `update public.equivalence_requests set period_end = ${spToday} + 1 where case_id = $1`, [caseEq])), 'período não termina depois de hoje')
ok(/admission/.test(await asFails(u1, `update public.equivalence_requests set admission_date = ${spToday} - 10, period_start = ${spToday} - 20 where case_id = $1`, [caseEq])), 'admissão não é depois do início do período')
ok(await asFails(u1, `update public.equivalence_requests set decision = 'full_equivalence' where case_id = $1`, [caseEq]) !== null, 'aluno não grava a decisão')

const eqData0 = (await as(u1, eqq('equivalence_document_data'), [caseEq])).rows[0].r
ok(eqData0.declaration_pending.includes('Tipo de vínculo') && eqData0.declaration_pending.includes('Ao menos 2 atividades'), `declaração lista pendências: ${eqData0.declaration_pending.join('; ')}`)
await as(u1, `update public.equivalence_requests set bond_type = 'clt', student_period = 5, job_title = 'analista de suporte', admission_date = ${spToday} - 400,
  period_start = ${spToday} - 300, period_end = ${spToday} - 1, declarant_name = 'joão gerente', activities = $2::jsonb where case_id = $1`,
  [caseEq, JSON.stringify(['Suporte a usuários', '  '])])
let eqData = (await as(u1, eqq('equivalence_document_data'), [caseEq])).rows[0].r
ok(eqData.declaration_pending.join() === 'Atividade 2: descreva a atividade', `atividade em branco fica pendente: ${eqData.declaration_pending.join('; ')}`)
await as(u1, `update public.equivalence_requests set activities = $2::jsonb where case_id = $1`, [caseEq, JSON.stringify(['Suporte a usuários', 'Manutenção de redes'])])
eqData = (await as(u1, eqq('equivalence_document_data'), [caseEq])).rows[0].r
ok(eqData.declaration_pending.length === 0 && eqData.request.job_title === 'ANALISTA DE SUPORTE' && eqData.request.declarant_name.startsWith('JO') && eqData.request.declarant_name.toUpperCase() === 'JOÃO GERENTE',
  'declaração completa (cargo e assinante em caixa alta)')
ok(!eqData.pending.some((x) => /Declaração/.test(x)) && eqData.pending.includes('Anexo: Cópia do registro na Carteira de Trabalho')
  && eqData.required_kinds.join() === 'eq_ctps', `pré-análise: CLT exige a carteira de trabalho, não a declaração (gerada pelo sistema): ${eqData.pending.join('; ')}`)
ok(/Faltam dados/.test(await asFails(u1, eqq('submit_equivalence'), [caseEq])), 'sem os anexos do vínculo o pedido não é enviado (RN-EQ-02)')

const eqDoc = async (kind) =>
  (await as(u1, `insert into public.documents (case_id, kind, storage_path, file_name, content_type, size_bytes) values ($1, $2, $3, 'x.pdf', 'application/pdf', 1000) returning id`,
    [caseEq, kind, `${caseEq}/${crypto.randomUUID()}`])).rows[0].id
await eqDoc('eq_rpa_receipt')
ok((await as(u1, eqq('equivalence_document_data'), [caseEq])).rows[0].r.pending.join() === 'Anexo: Cópia do registro na Carteira de Trabalho', 'falta só a carteira de trabalho')
await as(u1, `update public.equivalence_requests set bond_type = 'mei' where case_id = $1`, [caseEq])
const meiPending = (await as(u1, eqq('equivalence_document_data'), [caseEq])).rows[0].r.pending
ok(meiPending.includes('Anexo: Certificado de MEI') && meiPending.includes('Anexo: Contrato de prestação de serviços com a empresa tomadora'), 'MEI exige certificado e contrato com a tomadora')
await as(u1, `update public.equivalence_requests set bond_type = 'clt' where case_id = $1`, [caseEq])
const eqCtps = await eqDoc('eq_ctps')
ok(await asFails(coord, eqq('submit_equivalence'), [caseEq]) !== null, 'coordenador não envia pelo aluno')
await as(u1, eqq('submit_equivalence'), [caseEq])
let eq = await eqRow()
ok(eq.status === 'submitted' && eq.student_snapshot.ra === '1', 'pedido enviado para pré-análise com cópia do aluno')
ok((await as(u1, `delete from public.documents where id = $1 returning id`, [eqCtps])).rows.length === 0, 'anexos da equivalência não são apagados com o pedido enviado')
ok(/em análise/.test(await asFails(u1, `update public.equivalence_requests set job_title = 'x' where case_id = $1`, [caseEq])), 'pedido em análise não é alterado')
ok(/depois da decisão/.test(await asFails(u1, eqq('generate_equivalence'), [caseEq])), 'ficha só é impressa depois da decisão')
const eqData2 = (await as(coord, eqq('equivalence_document_data'), [caseEq])).rows[0].r
ok(eqData2.attached_kinds.join() === 'eq_ctps,eq_rpa_receipt', `coordenador vê os anexos enviados: ${eqData2.attached_kinds.join()}`)

const review = `select public.review_equivalence($1, $2, $3, $4, $5::jsonb)`
const receivedOn = (days) => `select public.register_equivalence_received($1, ${spToday} + ${days})`
const verify = `select public.set_equivalence_verification($1, $2, $3) r`
const deliver = `select public.set_equivalence_delivered($1, $2, $3) r`
ok(await asFails(u1, review, [caseEq, 'pre_approve', null, null, null]) !== null, 'aluno não aprova a prévia (RN-EQ-01)')
ok(/recebimento/.test(await asFails(coord, review, [caseEq, 'full_equivalence', null, null, null])), 'pré-análise: sem os documentos protocolados não há parecer')
ok(/recebimento/.test(await asFails(coord, verify, [caseEq, 'firma_reconhecida', true])), 'pré-análise: conferência (RN-DVE-02) só sobre o papel recebido')
ok(/depois de receber/.test(await asFails(coord, review, [caseEq, 'return_documents', null, 'x', null])), 'pré-análise: sem devolutiva de documentos físicos')
ok(/prévia aprovada/.test(await asFails(coord, receivedOn(0), [caseEq])), 'recebimento só depois da prévia aprovada')
await as(coord, review, [caseEq, 'request_changes', null, 'Corrija o cargo.', null])
eq = await eqRow()
ok(eq.status === 'changes_requested' && eq.review_note === 'Corrija o cargo.', 'pré-análise: coordenador pede correção dos dados com motivo')
await as(u1, eqq('submit_equivalence'), [caseEq])
await as(coord, review, [caseEq, 'pre_approve', null, null, null])
eq = await eqRow()
ok(eq.status === 'pre_approved' && eq.pre_approved_by === coord && eq.decision === null && eq.review_note === null, 'prévia aprovada não é o parecer')
ok(/prévia aprovada/.test(await asFails(u1, `update public.equivalence_requests set job_title = 'x' where case_id = $1`, [caseEq])), 'com a prévia aprovada o aluno não altera os dados')
ok(!!(await eqDoc('eq_declaration')), 'com a prévia aprovada o aluno ainda anexa os digitalizados (opcional)')
await as(coord, review, [caseEq, 'request_changes', null, 'Atividade 2 mal descrita.', null])
eq = await eqRow()
ok(eq.status === 'changes_requested' && eq.pre_approved_at === null, 'correção dos dados depois da prévia exige nova pré-análise')
await as(u1, eqq('submit_equivalence'), [caseEq])
await as(coord, review, [caseEq, 'pre_approve', null, null, null])

ok(await asFails(u1, receivedOn(0), [caseEq]) !== null, 'aluno não registra o recebimento dos documentos')
ok(/futura/.test(await asFails(coord, receivedOn(1), [caseEq])), 'recebimento futuro é recusado')
ok(/anterior/.test(await asFails(coord, receivedOn(-1), [caseEq])), 'recebimento antes da prévia aprovada é recusado')
await as(coord, receivedOn(0), [caseEq])
eq = await eqRow()
ok(eq.status === 'received' && eq.received_on && eq.delivered_kinds.join() === 'eq_ctps,eq_declaration,eq_rpa_receipt',
  `recebimento abre a análise final e pré-marca os itens entregues: ${eq.delivered_kinds}`)

ok(await asFails(u1, verify, [caseEq, 'firma_reconhecida', true]) !== null, 'aluno não marca a conferência (RN-DVE-02)')
ok(/inválido/.test(await asFails(coord, verify, [caseEq, "x'); drop", true])), 'item de conferência com chave inválida é recusado')
await as(coord, verify, [caseEq, 'firma_reconhecida', true])
const v2 = (await as(coord, verify, [caseEq, 'papel_timbrado', true])).rows[0].r
ok(v2.firma_reconhecida === true && v2.papel_timbrado === true, 'cada marcação da conferência é gravada sem esperar a decisão')
const v3 = (await as(coord, verify, [caseEq, 'papel_timbrado', false])).rows[0].r
ok(v3.firma_reconhecida === true && !('papel_timbrado' in v3) && (await eqRow()).status === 'received', 'desmarcar grava e não muda o status')
ok(await asFails(u1, deliver, [caseEq, 'eq_ctps', false]) !== null, 'aluno não marca os documentos entregues')
ok(/inválido/.test(await asFails(coord, deliver, [caseEq, 'other', true])), 'só os 8 itens da ficha são marcados como entregues')
ok((await as(coord, deliver, [caseEq, 'eq_rpa_receipt', false])).rows[0].r.join() === 'eq_ctps,eq_declaration', 'desmarca item não entregue no papel')
ok((await as(coord, deliver, [caseEq, 'eq_final_report', true])).rows[0].r.join() === 'eq_ctps,eq_declaration,eq_final_report', 'marca item entregue só no papel')

ok(/corrigido/.test(await asFails(coord, review, [caseEq, 'return_documents', null, ' ', null])), 'devolutiva exige o que corrigir')
await as(coord, review, [caseEq, 'return_documents', null, 'Falta o reconhecimento de firma.', null])
eq = await eqRow()
ok(eq.status === 'returned' && eq.review_note === 'Falta o reconhecimento de firma.' && eq.verification.firma_reconhecida === true && eq.delivered_kinds.includes('eq_final_report'),
  'devolutiva dos documentos: aluno corrige e protocola de novo, conferência mantida')
ok(/recebimento/.test(await asFails(coord, review, [caseEq, 'full_equivalence', null, null, null])), 'devolvido: parecer só depois do novo recebimento')
ok(/recebimento/.test(await asFails(coord, verify, [caseEq, 'carimbo_cnpj', true])), 'devolvido: conferência só depois do novo recebimento')
await as(coord, receivedOn(0), [caseEq])
eq = await eqRow()
ok(eq.status === 'received' && eq.review_note === null && eq.delivered_kinds.join() === 'eq_ctps,eq_declaration,eq_final_report', 'novo recebimento mantém os itens marcados')

ok(await asFails(u1, review, [caseEq, 'full_equivalence', null, null, null]) !== null, 'aluno não decide (RN-EQ-01)')
ok(/horas/.test(await asFails(coord, review, [caseEq, 'partial_equivalence', null, null, null])), 'parcial exige as horas restantes (RN-EQ-03)')
ok(/motivo/.test(await asFails(coord, review, [caseEq, 'not_equivalent', null, ' ', null])), 'não equivalente exige motivo')
await as(coord, review, [caseEq, 'partial_equivalence', 120, null, JSON.stringify({ firma_reconhecida: true, carimbo_cnpj: true })])
eq = await eqRow()
ok(eq.status === 'decided' && eq.decision === 'partial_equivalence' && eq.remaining_hours === 120 && eq.verification.carimbo_cnpj === true && eq.decided_by === coord,
  'parecer parcial com horas restantes e checklist de conferência')
await as(coord, review, [caseEq, 'not_equivalent', null, 'Atividades sem relação com o curso.', null])
eq = await eqRow()
ok(eq.decision === 'not_equivalent' && eq.remaining_hours === null && eq.decision_reason === 'Atividades sem relação com o curso.', 'coordenador refaz o parecer antes da ficha assinada')
await as(coord, review, [caseEq, 'full_equivalence', null, null, null])
ok((await eqRow()).verification.carimbo_cnpj === true, 'parecer sem checklist mantém a conferência gravada')
const eqGen = (await as(u1, eqq('generate_equivalence'), [caseEq])).rows[0].r
ok(eqGen.status === 'decided' && eqGen.request.decision === 'full_equivalence' && eqGen.request.generated_at && eqGen.signature_place
  && eqGen.request.delivered_kinds.join() === 'eq_ctps,eq_declaration,eq_final_report', 'decidido: a ficha é impressa com a decisão e os itens entregues')
ok(await asFails(u1, `select public.register_equivalence_signed($1, ${spToday})`, [caseEq]) !== null, 'aluno não registra a ficha assinada')
ok(/futura/.test(await asFails(coord, `select public.register_equivalence_signed($1, ${spToday} + 1)`, [caseEq])), 'assinatura futura é recusada')
await as(coord, `select public.register_equivalence_signed($1, ${spToday})`, [caseEq])
const eqCase = (await sys(`select status, final_result, closed_by from public.internship_cases where id = $1`, [caseEq])).rows[0]
ok((await eqRow()).status === 'signed' && eqCase.status === 'completed' && eqCase.final_result === 'approved' && eqCase.closed_by === coord,
  'ficha assinada registrada: processo encerrado com resultado')
ok(/encerrado/.test(await asFails(coord, review, [caseEq, 'request_changes', null, 'x', null])), 'encerrado: decisão não muda mais')
ok((await as(u1, eqq('generate_equivalence'), [caseEq])).rows[0].r.status === 'signed', 'ficha pode ser reimpressa')
const eqTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where case_id = $1 order by created_at, id`, [caseEq])).rows.map((x) => x.t).join(' ')
ok(['submitted>changes_requested', 'submitted>pre_approved', 'pre_approved>changes_requested', 'pre_approved>received', 'received>returned', 'returned>received',
  'received>decided', 'decided>decided', 'decided>signed', 'open>completed'].every((t) => eqTrail.includes(t)),
  `review_events registra a equivalência: ${eqTrail}`)

// Encerramento sem parecer (falecimento, desistência do estágio ou do curso).
const cancel = `select public.cancel_equivalence($1, $2, $3)`
const caseEq2 = (await as(u1, `insert into public.internship_cases (modality) values ('equivalence') returning id`)).rows[0].id
await as(u1, `insert into public.equivalence_requests (case_id, bond_type, student_period, job_title, admission_date, period_start, period_end, declarant_name, activities)
  values ($1, 'clt', 5, 'Analista', ${spToday} - 400, ${spToday} - 300, ${spToday} - 1, 'Gerente', '["A", "B"]'::jsonb)`, [caseEq2])
await as(u1, `insert into public.documents (case_id, kind, storage_path, file_name, content_type, size_bytes) values ($1, 'eq_ctps', $2, 'x.pdf', 'application/pdf', 1000)`,
  [caseEq2, `${caseEq2}/${crypto.randomUUID()}`])
await as(u1, eqq('submit_equivalence'), [caseEq2])
ok(await asFails(u1, cancel, [caseEq2, 'course_withdrawal', null]) !== null, 'aluno não encerra o processo sem parecer')
ok(/inválido/.test(await asFails(coord, cancel, [caseEq2, 'rejected', null])), 'motivo de encerramento fora da lista é recusado')
ok(/Descreva/.test(await asFails(coord, cancel, [caseEq2, 'other', ' '])), 'outro motivo exige descrição')
await as(coord, cancel, [caseEq2, 'course_withdrawal', 'Trancou a matrícula.'])
const eqCancelled = (await sys(`select r.status rs, r.cancel_reason, r.decision, c.status cs, c.final_result, c.final_reason, c.closed_by
  from public.equivalence_requests r join public.internship_cases c on c.id = r.case_id where c.id = $1`, [caseEq2])).rows[0]
ok(eqCancelled.rs === 'cancelled' && eqCancelled.cancel_reason === 'course_withdrawal' && eqCancelled.cs === 'completed' && eqCancelled.final_result === 'cancelled'
  && eqCancelled.final_reason === 'Encerrado sem parecer: desistência do curso — Trancou a matrícula.' && eqCancelled.closed_by === coord,
  'pré-análise: coordenador encerra sem parecer por desistência do curso')
ok(/aberto/.test(await asFails(coord, cancel, [caseEq2, 'death', null])), 'encerrado sem parecer não é encerrado de novo')
ok(await asFails(coord, `select public.review_equivalence($1, 'pre_approve', null, null, null)`, [caseEq2]) !== null, 'encerrado sem parecer: o pedido não anda mais')
const caseEq3 = (await as(u1, `insert into public.internship_cases (modality) values ('equivalence') returning id`)).rows[0].id
await as(coord, cancel, [caseEq3, 'death', null])
ok((await sys(`select final_result from public.internship_cases where id = $1`, [caseEq3])).rows[0].final_result === 'cancelled', 'encerra mesmo sem pedido criado')
ok(/aberto/.test(await asFails(coord, cancel, [caseA.id, 'death', null])), 'só processo de equivalência é encerrado por aqui')
const cancelTrail = (await as(u1, `select from_status || '>' || to_status t from public.review_events where case_id = $1 order by created_at, id`, [caseEq2])).rows.map((x) => x.t).join(' ')
ok(cancelTrail.includes('submitted>cancelled') && cancelTrail.includes('open>completed'), `review_events registra o encerramento sem parecer: ${cancelTrail}`)
ok((await as(u2, `select count(*)::int n from public.equivalence_requests`)).rows[0].n === 0, 'outro aluno não vê o pedido')

console.log('\n# gestão de coordenadores (T081)')
const rpcErr = (uid, sql, params) => asFails(uid, sql, params)
ok((await sys(`select course from public.coordinator_courses where profile_id = $1`, [legacyCoord])).rows.map((r) => r.course).join() === 'GE',
  'migração copia profiles.course para coordinator_courses')
ok((await as(legacyCoord, `select ra from public.student_roster`)).rows.map((r) => r.ra).join() === '2', 'coordenador migrado vê os alunos do seu curso')
ok((await as(coord, `select course from public.coordinator_courses`)).rows.map((r) => r.course).join() === 'DSM', 'coordenador lê só os próprios cursos')
ok(await asFails(coord, `insert into public.coordinator_courses (profile_id, course) values ($1, 'GE')`, [coord]) !== null, 'coordenador não se atribui curso')
for (const [fn, args] of [['admin_list_coordinators', '()'], ['admin_list_courses', '()'], ['admin_invite_coordinator', `('x@y.com', 'X', '{DSM}')`],
  ['admin_set_coordinator_active', `('${coord}', false)`], ['admin_update_coordinator', `('${coord}', 'C', '{GE}')`]]) {
  ok(/Administrador/.test(await rpcErr(coord, `select * from public.${fn}${args}`)), `só o admin chama ${fn}`)
}
const courses = (await as(admin, `select course, student_count from public.admin_list_courses()`)).rows
ok(courses.map((c) => `${c.course}:${c.student_count}`).join() === 'DSM:1,GE:1', `admin_list_courses: ${JSON.stringify(courses)}`)

const invite = `select public.admin_invite_coordinator($1, $2, $3::text[]) r`
ok(/inválido/.test(await rpcErr(admin, invite, ['sem-arroba', 'Prof', '{DSM}'])), 'convite: e-mail inválido')
ok(/ao menos um curso/.test(await rpcErr(admin, invite, ['prof@fatec.sp.gov.br', 'Prof', '{" "}'])), 'convite: exige curso')
ok(/não existe/.test(await rpcErr(admin, invite, ['prof@fatec.sp.gov.br', 'Prof', '{DSN}'])), 'convite: curso fora do cadastro importado')
ok(/aluno/.test(await rpcErr(admin, invite, ['BIA2@x.com', 'Prof', '{DSM}'])), 'convite: e-mail de aluno é recusado')
ok((await as(admin, invite, [' Prof@Fatec.sp.gov.br ', 'Prof Novo', '{DSM}'])).rows[0].r === 'invited', 'convite criado (e-mail normalizado)')
ok((await as(admin, invite, ['prof@fatec.sp.gov.br', 'Prof Nova', '{GE,DSM,DSM}'])).rows[0].r === 'updated', 'convite pendente é atualizado')
const listInv = async () => (await as(admin, `select * from public.admin_list_coordinators()`)).rows
let pending = (await listInv()).find((r) => r.email === 'prof@fatec.sp.gov.br')
ok(pending?.status === 'invited' && pending.courses.join() === 'DSM,GE' && pending.full_name === 'Prof Nova' && pending.signed_up === false,
  `lista mostra o convite pendente: ${JSON.stringify(pending)}`)
ok((await as(coord, `select count(*)::int n from public.admin_events`)).rows[0].n === 0, 'coordenador não lê o registro do admin')

const profUser = (await sys(`insert into auth.users (email) values ('PROF@fatec.sp.gov.br') returning id`)).rows[0].id
pending = (await listInv()).find((r) => r.email === 'prof@fatec.sp.gov.br')
ok(pending?.signed_up === true && (await sys(`select count(*)::int n from public.profiles where id = $1`, [profUser])).rows[0].n === 0,
  'criou a conta sem confirmar: segue convidado, sem perfil')
await sys(`update auth.users set email_confirmed_at = now() where id = $1`, [profUser])
const profP = (await sys(`select role, full_name, active from public.profiles where id = $1`, [profUser])).rows[0]
ok(profP?.role === 'internship_coordinator' && profP.full_name === 'Prof Nova' && profP.active, 'confirmação do e-mail cria o perfil de coordenador')
ok((await as(profUser, `select ra from public.student_roster order by ra`)).rows.map((r) => r.ra).join() === '1,2', 'coordenador convidado vê os alunos dos dois cursos')
ok((await sys(`select count(*)::int n from public.staff_invitations`)).rows[0].n === 0, 'convite usado é apagado')
const active = (await listInv()).find((r) => r.email === 'prof@fatec.sp.gov.br')
ok(active?.status === 'active' && active.profile_id === profUser, 'lista mostra o coordenador ativo')
ok(/coordenador/.test(await rpcErr(admin, invite, ['prof@fatec.sp.gov.br', 'Prof', '{DSM}'])), 'convite: e-mail que já é de coordenador é recusado')
await sys(`update auth.users set email = 'admin@fatec.sp.gov.br' where id = $1`, [admin])
ok(/outro papel/.test(await rpcErr(admin, invite, ['ADMIN@fatec.sp.gov.br', 'Prof', '{DSM}'])), 'convite: e-mail do admin é recusado')

ok((await as(admin, invite, ['estranho@y.com', 'Prof Antes', '{GE}'])).rows[0].r === 'linked', 'conta já confirmada sem perfil é vinculada na hora')
ok((await sys(`select role from public.profiles where id = $1`, [u4])).rows[0]?.role === 'internship_coordinator', 'vínculo imediato cria o perfil')

await as(admin, invite, ['outro@fatec.sp.gov.br', 'Outro', '{DSM}'])
await as(admin, `select public.admin_cancel_invitation('OUTRO@fatec.sp.gov.br')`)
ok(!(await listInv()).some((r) => r.email === 'outro@fatec.sp.gov.br'), 'convite cancelado sai da lista')
ok(/não encontrado/.test(await rpcErr(admin, `select public.admin_cancel_invitation('outro@fatec.sp.gov.br')`)), 'cancelar convite inexistente avisa')

await as(admin, `select public.admin_update_coordinator($1, 'Coord Silva', '{GE}')`, [coord])
ok((await as(coord, `select ra from public.student_roster`)).rows.map((r) => r.ra).join() === '2', 'troca de curso muda o recorte do coordenador')
ok((await as(coord, `select count(*)::int n from public.internship_cases where student_id = $1`, [u1])).rows[0].n === 0, 'sem o curso, o coordenador deixa de ver os processos dele')
await as(admin, `select public.admin_update_coordinator($1, 'Coord Silva', '{DSM,GE}')`, [coord])
ok((await as(coord, `select count(*)::int n from public.internship_cases`)).rows[0].n > 0, 'curso devolvido: volta a ver os processos')
ok(/ao menos um curso/.test(await rpcErr(admin, `select public.admin_update_coordinator($1, 'C', '{}')`, [coord])), 'coordenador fica com ao menos um curso')
ok(/não encontrado/.test(await rpcErr(admin, `select public.admin_update_coordinator($1, 'C', '{DSM}')`, [u1])), 'não edita aluno como coordenador')

await as(admin, `select public.admin_set_coordinator_active($1, false)`, [coord])
ok((await as(coord, `select public.current_app_role() r`)).rows[0].r === null, 'desativado fica sem papel')
ok((await as(coord, `select count(*)::int n from public.student_roster`)).rows[0].n === 0
  && (await as(coord, `select count(*)::int n from public.internship_cases`)).rows[0].n === 0, 'desativado não vê alunos nem processos')
ok((await as(coord, `select active from public.profiles where id = $1`, [coord])).rows[0]?.active === false, 'desativado ainda lê o próprio perfil (para o aviso)')
ok(/ativo não encontrado/.test(await rpcErr(admin, `select public.admin_log_password_reset($1)`, [coord])), 'não redefine senha de desativado')
ok((await listInv()).find((r) => r.profile_id === coord)?.status === 'inactive', 'lista mostra o desativado')
await as(admin, `select public.admin_set_coordinator_active($1, true)`, [coord])
ok((await as(coord, `select count(*)::int n from public.internship_cases`)).rows[0].n > 0, 'reativado volta a ver os processos')
ok((await as(admin, `select public.admin_log_password_reset($1) e`, [coord])).rows[0].e === 'coord@fatec', 'redefinição de senha devolve o e-mail do coordenador')

const adminTrail = (await as(admin, `select action from public.admin_events order by created_at, id`)).rows.map((r) => r.action)
ok(['invite', 'invite_update', 'linked', 'invite_cancel', 'update', 'deactivate', 'reactivate', 'password_reset'].every((a) => adminTrail.includes(a)),
  `admin_events registra as ações: ${adminTrail.join(' ')}`)

console.log(fails ? `\n${fails} FALHA(S)` : '\nTudo ok')
process.exit(fails ? 1 : 0)
