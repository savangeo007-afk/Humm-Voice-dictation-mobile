import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import type {User} from '@supabase/supabase-js';
import {AppState} from 'react-native';
import {supabase} from './supabase';

const WEB_CLIENT_ID =
  '1077405414695-7efsfs8j0qiektgk01i5bdra0du42kal.apps.googleusercontent.com';

let isConfigured = false;

function configureGoogleSignIn() {
  if (isConfigured) {
    return;
  }
  GoogleSignin.configure({
    webClientId: WEB_CLIENT_ID,
  });
  isConfigured = true;
}

export async function googleSignIn(): Promise<
  | {status: 'signedIn'; user: User}
  | {status: 'cancelled'}
  | {status: 'failed'; error: string}
> {
  try {
    configureGoogleSignIn();
    await GoogleSignin.hasPlayServices();
    const signInResult = await GoogleSignin.signIn();
    if (isCancelledResponse(signInResult)) {
      return {status: 'cancelled'};
    }
    const idToken = signInResult.data.idToken;

    if (!idToken) {
      return {
        status: 'failed',
        error: 'Google did not complete sign-in. Try again.',
      };
    }

    const {data, error} = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });

    if (error || !data.user) {
      return {
        status: 'failed',
        error: 'Humm could not finish signing you in. Try again.',
      };
    }

    return {status: 'signedIn', user: data.user};
  } catch (error) {
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        return {status: 'cancelled'};
      }
      if (error.code === '10') {
        return {
          status: 'failed',
          error: 'Google sign-in is unavailable for this build of Humm.',
        };
      }
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return {
          status: 'failed',
          error: 'Update Google Play services and try again.',
        };
      }
    }
    return {
      status: 'failed',
      error: 'Google sign-in failed. Check your connection and try again.',
    };
  }
}

export async function signOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {}
  const {error} = await supabase.auth.signOut({scope: 'local'});
  if (error) {
    throw error;
  }
}

export async function getSession() {
  const {data, error} = await supabase.auth.getSession();
  if (error) {
    throw error;
  }
  return data.session;
}

export function observeSession(onChange: (user: User | null) => void) {
  const {data} = supabase.auth.onAuthStateChange((event, session) => {
    if (event !== 'INITIAL_SESSION') {
      onChange(session?.user ?? null);
    }
  });
  const lifecycle = AppState.addEventListener('change', state => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh().catch(() => undefined);
    } else {
      supabase.auth.stopAutoRefresh().catch(() => undefined);
    }
  });
  return () => {
    lifecycle.remove();
    data.subscription.unsubscribe();
  };
}

export async function getCurrentUser() {
  const {data} = await supabase.auth.getUser();
  return data.user;
}
