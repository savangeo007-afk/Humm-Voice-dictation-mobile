import React, {useRef, useState} from 'react';
import {Platform} from 'react-native';
import {googleSignIn} from '../../services/auth';
import GetStartedScreen from './GetStartedScreen';

export default function AuthScreen({signUp = false}: {signUp?: boolean}) {
  const signingIn = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function signIn() {
    if (signingIn.current) {
      return;
    }
    signingIn.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await googleSignIn();
      if (result.status === 'failed') {
        setError(result.error);
      }
    } finally {
      signingIn.current = false;
      setBusy(false);
    }
  }

  return (
    <GetStartedScreen
      signUp={signUp}
      onSignIn={signIn}
      busy={busy}
      error={error}
      showTutorials={Platform.OS === 'android'}
    />
  );
}
