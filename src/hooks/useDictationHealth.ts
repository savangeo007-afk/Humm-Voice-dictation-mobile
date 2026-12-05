import {useCallback, useEffect, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {
  disabledFeatures,
  getDictationHealth,
  type DictationFeature,
} from '../services/dictationHealth';

export type DictationHealthState = {
  /** Switched-off features that still need the user's attention. */
  issues: DictationFeature[];
  dismiss: (feature: DictationFeature) => void;
};

/**
 * Watches the features Android can switch off behind Humm's back.
 *
 * Checks run when the hook mounts and every time the app returns to the
 * foreground, so a fix made in Android Settings clears the alert immediately.
 * A dismissed alert stays hidden until the next time the app is opened.
 */
export function useDictationHealth(): DictationHealthState {
  const [issues, setIssues] = useState<DictationFeature[]>([]);
  const dismissed = useRef(new Set<DictationFeature>());
  const mounted = useRef(true);
  const generation = useRef(0);

  const refresh = useCallback(async (clearDismissed = false) => {
    if (clearDismissed) {
      dismissed.current.clear();
    }
    const current = ++generation.current;
    const health = await getDictationHealth();
    if (!mounted.current || current !== generation.current) {
      return;
    }
    setIssues(
      disabledFeatures(health).filter(
        feature => !dismissed.current.has(feature),
      ),
    );
  }, []);

  useEffect(() => {
    mounted.current = true;
    refresh();
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        refresh(true);
      }
    });
    return () => {
      mounted.current = false;
      subscription.remove();
    };
  }, [refresh]);

  const dismiss = useCallback((feature: DictationFeature) => {
    dismissed.current.add(feature);
    setIssues(current => current.filter(item => item !== feature));
  }, []);

  return {issues, dismiss};
}
