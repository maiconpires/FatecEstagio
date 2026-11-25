-- T009f. Fotos dos alunos (spec §8, 2026-11-25): ajudam o Coordenador de Estágio a
-- identificar o aluno em atendimentos remotos.
--
-- Bucket privado "student-photos"; objeto = RA do aluno (sem extensão; o tipo vai no
-- content-type). Exibição só por URL assinada. Quem lê: o próprio aluno, o
-- coordenador do curso do aluno e o admin (que também é o único que grava, via tela
-- de importação). Mesmo recorte de acesso de student_roster.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-photos', 'student-photos', false, 1048576, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy student_photos_admin_all on storage.objects
  for all to authenticated
  using (bucket_id = 'student-photos' and (select public.current_app_role()) = 'admin')
  with check (bucket_id = 'student-photos' and (select public.current_app_role()) = 'admin');

create policy student_photos_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and name = (select p.ra from public.profiles p where p.id = (select auth.uid()))
  );

create policy student_photos_select_coordinator on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and (select public.current_app_role()) = 'internship_coordinator'
    and exists (
      select 1
      from public.student_roster r
      where r.ra = storage.objects.name
        and r.course = (select p.course from public.profiles p where p.id = (select auth.uid()))
    )
  );
