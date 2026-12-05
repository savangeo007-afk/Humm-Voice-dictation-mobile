import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {googleSignIn, signOut} from '../src/services/auth';
import {supabase} from '../src/services/supabase';

jest.mock('../src/services/supabase', () => ({
  supabase: {
    auth: {
      signInWithIdToken: jest.fn(),
      signOut: jest.fn().mockResolvedValue({error: null}),
    },
  },
}));

describe('Native Google authentication', () => {
  beforeEach(() => jest.clearAllMocks());

  it('hands a Google ID token to Supabase and returns its authenticated user', async () => {
    const user = {
      id: 'google-user',
      app_metadata: {provider: 'google'},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-11-20T00:00:00Z',
    };
    jest.mocked(supabase.auth.signInWithIdToken).mockResolvedValueOnce({
      data: {
        user,
        session: {
          user,
          access_token: 'test-session-token',
          refresh_token: 'test-refresh-token',
          token_type: 'bearer',
          expires_in: 3600,
        },
      },
      error: null,
    });

    expect(await googleSignIn()).toEqual({status: 'signedIn', user});
    expect(supabase.auth.signInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: 'test-token',
    });
  });

  it('does not attempt a Supabase exchange if Android OAuth configuration fails', async () => {
    jest.mocked(GoogleSignin.signIn).mockRejectedValueOnce({code: '10'});
    expect(await googleSignIn()).toEqual({
      status: 'failed',
      error: 'Google sign-in is unavailable for this build of Humm.',
    });
    expect(supabase.auth.signInWithIdToken).not.toHaveBeenCalled();
  });

  it('signs out the current device session for account switching', async () => {
    await signOut();
    expect(GoogleSignin.signOut).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signOut).toHaveBeenCalledWith({scope: 'local'});
  });
});
