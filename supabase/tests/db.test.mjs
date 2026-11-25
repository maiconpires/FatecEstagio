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
