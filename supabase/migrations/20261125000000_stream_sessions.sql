-- Successive Edge Function workers share a usage ID. Only the newest generation
-- may advance its checkpoint or settle its result.
create table public.stream_sessions (
  usage_id uuid primary key,
  user_id uuid not null,
  settings_hash text not null,
  generation integer not null check (generation > 0),
  next_sample bigint not null default 0 check (next_sample >= 0),
  lease_expires_at timestamptz not null,
  connection_claimed_at timestamptz,
  provider_state jsonb,
  result_json jsonb,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index stream_sessions_user_idx on public.stream_sessions (user_id, created_at desc);
create index stream_sessions_retention_idx on public.stream_sessions (created_at);
alter table public.stream_sessions enable row level security;
revoke all on public.stream_sessions from anon, authenticated;
grant select, insert, update on public.stream_sessions to service_role;

create or replace function public.claim_stream_session(
  p_user_id uuid, p_usage_id uuid, p_generation integer, p_settings_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.stream_sessions%rowtype;
begin
  if p_generation < 1 or p_settings_hash is null or length(p_settings_hash) < 16 then
    return jsonb_build_object('claimed', false);
  end if;
  insert into public.stream_sessions (usage_id, user_id, settings_hash, generation, lease_expires_at)
  values (p_usage_id, p_user_id, p_settings_hash, p_generation, now() + interval '30 seconds')
  on conflict (usage_id) do update
    set generation = excluded.generation, next_sample = 0, connection_claimed_at = null,
        lease_expires_at = excluded.lease_expires_at, updated_at = now()
    where public.stream_sessions.user_id = excluded.user_id
      and public.stream_sessions.settings_hash = excluded.settings_hash
      and public.stream_sessions.result_json is null
      and public.stream_sessions.generation < excluded.generation;
  if found then return jsonb_build_object('claimed', true); end if;
  select * into v_row from public.stream_sessions where usage_id = p_usage_id and user_id = p_user_id;
  if v_row.result_json is not null then
    return jsonb_build_object('claimed', false, 'result', v_row.result_json);
  end if;
  return jsonb_build_object('claimed', false);
end;
$$;

create or replace function public.activate_stream_connection(
  p_user_id uuid, p_usage_id uuid, p_generation integer
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stream_sessions
    set connection_claimed_at = now(), updated_at = now()
    where user_id = p_user_id and usage_id = p_usage_id
      and generation = p_generation and result_json is null
      and connection_claimed_at is null;
  return found;
end;
$$;

create or replace function public.read_soniox_state(
  p_user_id uuid, p_usage_id uuid, p_generation integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_state jsonb;
begin
  select provider_state into v_state from public.stream_sessions
    where user_id = p_user_id and usage_id = p_usage_id
      and generation = p_generation and result_json is null;
  return v_state;
end;
$$;

create or replace function public.save_soniox_state(
  p_user_id uuid, p_usage_id uuid, p_generation integer, p_state jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stream_sessions
    set provider_state = p_state, updated_at = now()
    where user_id = p_user_id and usage_id = p_usage_id
      and generation = p_generation and result_json is null;
  return found;
end;
$$;

create or replace function public.checkpoint_stream_session(
  p_user_id uuid, p_usage_id uuid, p_generation integer, p_next_sample bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stream_sessions
    set next_sample = greatest(next_sample, p_next_sample),
        lease_expires_at = now() + interval '30 seconds', updated_at = now()
    where user_id = p_user_id and usage_id = p_usage_id
      and generation = p_generation and result_json is null;
  return found;
end;
$$;

create or replace function public.settle_stream_result(
  p_user_id uuid, p_usage_id uuid, p_generation integer,
  p_mode text, p_source text, p_delivered_words integer, p_result jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.stream_sessions%rowtype;
  v_billing jsonb;
begin
  select * into v_row from public.stream_sessions
    where usage_id = p_usage_id and user_id = p_user_id for update;
  if not found then return jsonb_build_object('claimed', false); end if;
  if v_row.result_json is not null then
    return jsonb_build_object('claimed', false, 'result', v_row.result_json);
  end if;
  if v_row.generation <> p_generation then return jsonb_build_object('claimed', false); end if;
  select to_jsonb(public.record_payg_usage(
    p_user_id := p_user_id, p_usage_id := p_usage_id, p_mode := p_mode,
    p_source := p_source, p_delivered_words := p_delivered_words
  )) into v_billing;
  update public.stream_sessions
    set result_json = p_result || jsonb_build_object('billing', v_billing),
        finished_at = now(), updated_at = now()
    where usage_id = p_usage_id;
  return jsonb_build_object('claimed', true, 'billing', v_billing,
    'result', p_result || jsonb_build_object('billing', v_billing));
end;
$$;

revoke all on function public.claim_stream_session(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.activate_stream_connection(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.read_soniox_state(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.save_soniox_state(uuid, uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.checkpoint_stream_session(uuid, uuid, integer, bigint) from public, anon, authenticated;
revoke all on function public.settle_stream_result(uuid, uuid, integer, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.claim_stream_session(uuid, uuid, integer, text) to service_role;
grant execute on function public.activate_stream_connection(uuid, uuid, integer) to service_role;
grant execute on function public.read_soniox_state(uuid, uuid, integer) to service_role;
grant execute on function public.save_soniox_state(uuid, uuid, integer, jsonb) to service_role;
grant execute on function public.checkpoint_stream_session(uuid, uuid, integer, bigint) to service_role;
grant execute on function public.settle_stream_result(uuid, uuid, integer, text, text, integer, jsonb) to service_role;

-- Results are recovery state, not server-side transcription history. Remove
-- their text after one day, including abandoned sessions.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'humm-stream-session-retention', '15 * * * *',
  'delete from public.stream_sessions where created_at < now() - interval ''24 hours'''
);
