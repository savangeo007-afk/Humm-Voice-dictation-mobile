alter table public.stream_sessions
  add column platform text not null default 'desktop' check (platform in ('desktop', 'android')),
  add column transport text not null default 'stream' check (transport in ('stream', 'batch')),
  add column cancelled_at timestamptz;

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
      and public.stream_sessions.platform = 'desktop'
      and public.stream_sessions.settings_hash = excluded.settings_hash
      and public.stream_sessions.result_json is null
      and public.stream_sessions.generation < excluded.generation;
  if found then return jsonb_build_object('claimed', true); end if;
  select * into v_row from public.stream_sessions
    where usage_id = p_usage_id and user_id = p_user_id and platform = 'desktop';
  if v_row.result_json is not null then
    return jsonb_build_object('claimed', false, 'result', v_row.result_json);
  end if;
  return jsonb_build_object('claimed', false);
end;
$$;

create function public.claim_android_dictation(
  p_user_id uuid, p_usage_id uuid, p_generation integer, p_settings_hash text, p_transport text, p_mode text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.stream_sessions%rowtype;
  v_inserted boolean;
  v_state jsonb;
  v_generation integer;
begin
  if p_generation is null or p_generation < 1 or p_settings_hash is null
      or length(p_settings_hash) < 16 or p_transport is null or p_transport not in ('stream', 'batch') then
    return jsonb_build_object('claimed', false);
  end if;
  insert into public.stream_sessions
    (usage_id, user_id, platform, transport, settings_hash, generation, lease_expires_at)
  values (p_usage_id, p_user_id, 'android', p_transport, p_settings_hash, p_generation, now())
  on conflict (usage_id) do nothing;
  v_inserted := found;

  select * into v_row from public.stream_sessions
    where usage_id = p_usage_id and user_id = p_user_id and platform = 'android'
    for update;
  if not found then return jsonb_build_object('claimed', false); end if;
  if v_row.cancelled_at is not null then return jsonb_build_object('cancelled', true); end if;
  if v_row.settings_hash <> p_settings_hash then return jsonb_build_object('claimed', false); end if;
  if v_row.result_json is not null then return jsonb_build_object('result', v_row.result_json); end if;

  v_generation := p_generation;
  if not v_inserted then
    if v_row.transport = 'batch' then
      if p_transport = 'stream' then return jsonb_build_object('claimed', false); end if;
      if v_row.lease_expires_at > clock_timestamp() then return jsonb_build_object('pending', true); end if;
      v_generation := greatest(p_generation, v_row.generation + 1);
    elsif p_generation <= v_row.generation then
      return jsonb_build_object('claimed', false, 'generation', v_row.generation);
    end if;
  end if;

  v_state := public.admit_subscription_usage(p_user_id, p_usage_id, p_mode, 'android');
  if coalesce((v_state->>'subscription_payment_pending')::boolean, false)
      or not coalesce((v_state->>'can_transcribe')::boolean, false) then
    if v_inserted then delete from public.stream_sessions where usage_id = p_usage_id; end if;
    return jsonb_build_object('claimed', false, 'admission', v_state);
  end if;

  update public.stream_sessions set
    generation = v_generation, transport = p_transport, next_sample = 0,
    connection_claimed_at = null, updated_at = now(),
    lease_expires_at = now() + case p_transport when 'batch' then interval '120 seconds' else interval '30 seconds' end,
    provider_state = case when p_transport = 'stream' then provider_state else null end
  where usage_id = p_usage_id;
  return jsonb_build_object('claimed', true, 'generation', v_generation);
end;
$$;

create function public.cancel_android_dictation(p_user_id uuid, p_usage_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_row public.stream_sessions%rowtype;
begin
  insert into public.stream_sessions
    (usage_id, user_id, platform, settings_hash, generation, lease_expires_at, cancelled_at)
  values (p_usage_id, p_user_id, 'android', '', 1, now(), now())
  on conflict (usage_id) do nothing;

  select * into v_row from public.stream_sessions
    where usage_id = p_usage_id and user_id = p_user_id and platform = 'android'
    for update;
  if not found then return 'conflict'; end if;
  if v_row.result_json is not null then return 'already_completed'; end if;
  if v_row.cancelled_at is not null then return 'cancelled'; end if;

  update public.stream_sessions set
    cancelled_at = now(), settings_hash = '', next_sample = 0, connection_claimed_at = null,
    provider_state = null, lease_expires_at = now(), updated_at = now()
  where usage_id = p_usage_id;
  delete from private.subscription_usage_admissions
    where usage_id = p_usage_id and user_id = p_user_id and source = 'android';
  return 'cancelled';
end;
$$;

create function public.release_android_dictation_batch(p_user_id uuid, p_usage_id uuid, p_generation integer)
returns void language sql security definer set search_path = '' as $$
  update public.stream_sessions set lease_expires_at = now()
  where usage_id = p_usage_id and user_id = p_user_id and platform = 'android'
    and transport = 'batch' and generation = p_generation and cancelled_at is null and result_json is null;
$$;

create or replace function public.activate_stream_connection(
  p_user_id uuid, p_usage_id uuid, p_generation integer
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stream_sessions
    set connection_claimed_at = now(), updated_at = now()
    where user_id = p_user_id and usage_id = p_usage_id
      and generation = p_generation and result_json is null and cancelled_at is null
      and transport = 'stream' and connection_claimed_at is null;
  return found;
end;
$$;

create or replace function public.read_soniox_state(
  p_user_id uuid, p_usage_id uuid, p_generation integer
) returns jsonb language sql security definer set search_path = '' as $$
  select provider_state from public.stream_sessions
  where user_id = p_user_id and usage_id = p_usage_id and generation = p_generation
    and result_json is null and cancelled_at is null and transport = 'stream';
$$;

create or replace function public.save_soniox_state(
  p_user_id uuid, p_usage_id uuid, p_generation integer, p_state jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stream_sessions set provider_state = p_state, updated_at = now()
    where user_id = p_user_id and usage_id = p_usage_id and generation = p_generation
      and result_json is null and cancelled_at is null and transport = 'stream';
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
    where user_id = p_user_id and usage_id = p_usage_id and generation = p_generation
      and result_json is null and cancelled_at is null and transport = 'stream';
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
    where usage_id = p_usage_id and user_id = p_user_id and platform = p_source for update;
  if not found then return jsonb_build_object('claimed', false); end if;
  if v_row.cancelled_at is not null then return jsonb_build_object('cancelled', true); end if;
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
        provider_state = null, finished_at = now(), updated_at = now()
    where usage_id = p_usage_id;
  return jsonb_build_object('claimed', true, 'billing', v_billing,
    'result', p_result || jsonb_build_object('billing', v_billing));
end;
$$;

revoke all on function public.claim_android_dictation(uuid, uuid, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.cancel_android_dictation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_android_dictation_batch(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_android_dictation(uuid, uuid, integer, text, text, text) to service_role;
grant execute on function public.cancel_android_dictation(uuid, uuid) to service_role;
grant execute on function public.release_android_dictation_batch(uuid, uuid, integer) to service_role;

select cron.schedule(
  'humm-stream-session-retention', '15 * * * *',
  'delete from public.stream_sessions where coalesce(cancelled_at, created_at) < now() - interval ''24 hours'''
);
