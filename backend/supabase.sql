-- Выполнить один раз в SQL Editor своего проекта Supabase.
begin;
create table if not exists public.research_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists public.research_responses (
  id uuid primary key,
  study_id text not null,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  received_at timestamptz not null default now(),
  answers jsonb not null,
  metrics jsonb not null
);
create index if not exists research_responses_study_date on public.research_responses(study_id,received_at desc);
alter table public.research_admins enable row level security;
alter table public.research_responses enable row level security;
revoke all on public.research_admins from anon, authenticated;
revoke all on public.research_responses from anon, authenticated;
grant select on public.research_admins,public.research_responses to authenticated;
drop policy if exists admin_self on public.research_admins;
create policy admin_self on public.research_admins for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists researcher_read on public.research_responses;
create policy researcher_read on public.research_responses for select to authenticated using (
  exists(select 1 from public.research_admins a where a.user_id = (select auth.uid()))
);
create or replace function public.submit_research_response(payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  answer_key text;
  started timestamptz;
  completed timestamptz;
begin
  if payload is null or pg_catalog.octet_length(payload::text) > 20000 then
    raise exception 'Invalid payload';
  end if;
  if payload->>'study_id' is distinct from 'financial-adventure-5sec-v1'
    or pg_catalog.jsonb_typeof(payload->'answers') is distinct from 'object'
    or pg_catalog.jsonb_typeof(payload->'metrics') is distinct from 'object' then
    raise exception 'Invalid study or response';
  end if;
  foreach answer_key in array array['about','remembered','action','audience'] loop
    if pg_catalog.jsonb_typeof(payload->'answers'->answer_key) is distinct from 'string'
      or pg_catalog.length(pg_catalog.btrim(payload->'answers'->>answer_key)) < 1
      or pg_catalog.length(payload->'answers'->>answer_key) > 1500 then
      raise exception 'Missing or invalid answer';
    end if;
  end loop;
  foreach answer_key in array array['interest','clarity'] loop
    if pg_catalog.jsonb_typeof(payload->'answers'->answer_key) is distinct from 'number'
      or (payload->'answers'->>answer_key)::numeric not in (1,2,3,4,5) then
      raise exception 'Invalid rating';
    end if;
  end loop;
  if payload->'answers' ? 'improve' then
    if pg_catalog.jsonb_typeof(payload->'answers'->'improve') is distinct from 'string'
      or pg_catalog.length(payload->'answers'->>'improve') > 1500 then
      raise exception 'Invalid optional answer';
    end if;
  end if;
  if payload->'metrics'->>'videoCompleted' is distinct from 'true'
    or pg_catalog.jsonb_typeof(payload->'metrics'->'totalSeconds') is distinct from 'number'
    or (payload->'metrics'->>'totalSeconds')::numeric < 5
    or (payload->'metrics'->>'totalSeconds')::numeric > 604800 then
    raise exception 'Invalid viewing data';
  end if;
  if payload->>'started_at' is null or payload->>'completed_at' is null or payload->>'id' is null then
    raise exception 'Missing identifiers';
  end if;
  started := (payload->>'started_at')::timestamptz;
  completed := (payload->>'completed_at')::timestamptz;
  if completed < started or completed - started < interval '5 seconds' then
    raise exception 'Invalid timestamps';
  end if;
  insert into public.research_responses(id,study_id,started_at,completed_at,answers,metrics)
    values ((payload->>'id')::uuid,payload->>'study_id',started,completed,payload->'answers',payload->'metrics')
    on conflict(id) do nothing;
end;
$$;
revoke all on function public.submit_research_response(jsonb) from public;
grant execute on function public.submit_research_response(jsonb) to anon,authenticated;
commit;

-- Затем создай пользователя в Authentication → Users → Add user.
-- Подставь UUID пользователя (НЕ пароль) и выполни отдельно:
-- insert into public.research_admins(user_id) values ('UUID_ИССЛЕДОВАТЕЛЯ') on conflict do nothing;

-- Публичный приём ответов не защищает от целевого спама/поддельных анкет.
-- Для массового открытого набора добавь проверку CAPTCHA и лимиты через Edge Function.
