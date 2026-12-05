import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.101.1';

export function supabaseForRequest(req: Request) {
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) {
    throw new Error('SUPABASE_URL or SUPABASE_ANON_KEY missing');
  }
  return createClient(url, anonKey, {
    global: {
      headers: {Authorization: req.headers.get('Authorization') ?? ''},
    },
  });
}

export async function requireUser(req: Request) {
  const client = supabaseForRequest(req);
  const {data, error} = await client.auth.getUser();
  if (error || !data.user) {
    throw new Error('AUTH_REQUIRED');
  }
  const {data: appUser, error: appUserError} = await client
    .from('users')
    .select('*')
    .eq('supabase_auth_uid', data.user.id)
    .maybeSingle();
  if (appUserError) throw appUserError;
  if (appUser) return {client, user: data.user, appUser};

  const {data: account, error: bootstrapError} = await client.rpc('account_bootstrap', {p_platform: 'windows'});
  if (bootstrapError) throw bootstrapError;
  if (!account?.profile?.id) throw new Error('ACCOUNT_REQUIRED');
  return {client, user: data.user, appUser: account.profile};
}
