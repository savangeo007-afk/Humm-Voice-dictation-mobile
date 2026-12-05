create or replace function public.settle_private_android_dictation(
  p_user_id uuid, p_usage_id uuid, p_generation integer,
  p_mode text, p_settings_hash text, p_receipt_hash text, p_word_count integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.stream_sessions%rowtype;
  v_settlement jsonb;
begin
  if p_receipt_hash is null or p_receipt_hash !~ '^[A-Za-z0-9_-]{43}$' then
    return jsonb_build_object('claimed', false);
  end if;

  select * into v_row from public.stream_sessions
  where usage_id = p_usage_id and user_id = p_user_id and platform = 'android'
  for update;
  if not found then return jsonb_build_object('claimed', false); end if;
  if v_row.cancelled_at is not null then return jsonb_build_object('cancelled', true); end if;
  if v_row.transport <> 'batch' or v_row.generation is distinct from p_generation
      or v_row.settings_hash is distinct from p_settings_hash then
    return jsonb_build_object('claimed', false);
  end if;

  if v_row.result_json is not null then
    if v_row.result_json->>'privateReceiptHash' is distinct from p_receipt_hash then
      return jsonb_build_object('claimed', false);
    end if;
    return jsonb_build_object('claimed', true, 'billing', v_row.result_json->'billing');
  end if;

  v_settlement := public.settle_stream_result(
    p_user_id, p_usage_id, p_generation, p_mode, 'android', p_word_count,
    jsonb_build_object('privateReceiptHash', p_receipt_hash)
  );
  return v_settlement - 'result';
end;
$$;

revoke all on function public.settle_private_android_dictation(uuid, uuid, integer, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.settle_private_android_dictation(uuid, uuid, integer, text, text, text, integer)
  to service_role;
