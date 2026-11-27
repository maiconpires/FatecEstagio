-- T016b. Upload auxiliar de documentos (RF-04; spec §8, "Fluxo do TCE e papel dos
-- uploads", 2026-11-27): só apoio à análise do coordenador — nenhuma transição depende
-- deles. PDF, JPG ou PNG, até 5 MB, no máximo 30 arquivos por processo.
--
-- Bucket privado "case-documents"; objeto = "<case_id>/<uuid>". A linha em documents é
-- gravada ANTES do upload e o Storage só aceita/serve/apaga objetos que tenham linha
-- visível ao usuário — assim a RLS de documents vale também para os arquivos e não
-- sobra arquivo sem registro.

create table public.documents (
  id           uuid primary key default gen_random_uuid(),
  case_id      uuid not null references public.internship_cases (id),
  kind         text not null check (kind in (
                 'tce_signed', 'pae_signed', 'insurance_copy', 'partial_report_signed', 'final_report_signed',
                 'evaluation_signed', 'tatce_signed', 'rtce_signed', 'equivalence_proof', 'other')),
  storage_path text not null unique,
  file_name    text not null check (char_length(btrim(file_name)) between 1 and 200),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes   integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  note         text check (note is null or char_length(note) <= 500),
  uploaded_by  uuid not null default auth.uid() references public.profiles (id),
  uploaded_at  timestamptz not null default now(),
  constraint documents_path_in_case check (
    storage_path ~ ('^' || case_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
);

create index documents_case_idx on public.documents (case_id, uploaded_at);

-- Processo encerrado ou rescindido não recebe nem perde anexos.
create function public.case_accepts_documents(p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.internship_cases c
     where c.id = p_case and c.status not in ('completed', 'terminated_early'))
$$;

create function public.documents_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.documents where case_id = new.case_id) >= 30 then
    raise exception 'Limite de 30 arquivos por processo. Remova algum antes de enviar outro.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger documents_limit before insert on public.documents
  for each row execute function public.documents_limit();

revoke all on function public.documents_limit() from public, anon, authenticated;
revoke all on function public.case_accepts_documents(uuid) from public, anon;
grant execute on function public.case_accepts_documents(uuid) to authenticated;

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, delete on public.documents to authenticated;
grant insert (case_id, kind, storage_path, file_name, content_type, size_bytes, note) on public.documents to authenticated;

create policy documents_select on public.documents
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

-- Aluno anexa nos próprios processos; o coordenador do curso também pode anexar.
create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and public.case_accepts_documents(case_id)
    and ((public.is_case_owner(case_id) and (select public.current_app_role()) = 'student')
         or public.is_case_coordinator(case_id))
  );

-- Só quem enviou remove (sem UPDATE: para trocar, remove e envia de novo).
create policy documents_delete on public.documents
  for delete to authenticated
  using (uploaded_by = (select auth.uid()) and public.case_accepts_documents(case_id));

------------------------------------------------------------------------------
-- Storage
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('case-documents', 'case-documents', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Lê quem enxerga a linha (a RLS de documents faz o recorte aluno/coordenador do curso).
create policy case_documents_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'case-documents'
    and exists (select 1 from public.documents d where d.storage_path = storage.objects.name)
  );

-- Envia/remove só o arquivo da própria linha (sem política de UPDATE: não sobrescreve).
create policy case_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'case-documents'
    and exists (
      select 1 from public.documents d
       where d.storage_path = storage.objects.name and d.uploaded_by = (select auth.uid()))
  );

create policy case_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'case-documents'
    and exists (
      select 1 from public.documents d
       where d.storage_path = storage.objects.name and d.uploaded_by = (select auth.uid())
         and public.case_accepts_documents(d.case_id))
  );
