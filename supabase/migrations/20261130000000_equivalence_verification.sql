-- Conferência do coordenador (RN-DVE-02) gravada a cada marcação, sem esperar a decisão.
--
-- Antes, o checklist só era gravado junto com review_equivalence; quem conferia aos
-- poucos perdia as marcações ao sair da página. Agora cada item é gravado sozinho
-- (atômico por chave, para cliques rápidos não sobrescreverem uns aos outros), com o
-- pedido em análise ou decidido (antes da ficha assinada). É informativo: não gera
-- review_events. review_equivalence continua gravando o checklist inteiro na decisão.

create function public.set_equivalence_verification(p_case uuid, p_key text, p_checked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req          public.equivalence_requests;
  v_verification jsonb;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso marca a conferência (RN-DVE-02).' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[a-z_]{1,40}$' then
    raise exception 'Item de conferência inválido.' using errcode = '22023';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem pedido de equivalência.' using errcode = 'P0002';
  end if;
  if v_req.status not in ('submitted', 'decided') then
    raise exception 'A conferência só é marcada com o pedido em análise ou decidido (antes da ficha assinada).'
      using errcode = '23514';
  end if;

  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests
     set verification = case when coalesce(p_checked, false)
                             then verification || jsonb_build_object(p_key, true)
                             else verification - p_key end
   where id = v_req.id
  returning verification into v_verification;
  perform set_config('app.equivalence_transition', 'off', true);
  return v_verification;
end;
$$;

revoke all on function public.set_equivalence_verification(uuid, text, boolean) from public, anon;
grant execute on function public.set_equivalence_verification(uuid, text, boolean) to authenticated;
