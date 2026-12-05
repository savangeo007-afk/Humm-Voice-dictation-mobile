import {Linking} from 'react-native';
import {getStateFromPath, type LinkingOptions} from '@react-navigation/native';
import {navigationRef} from './rootNavigation';
import type {RootStackParamList} from './types';

let pendingUrl: string | null = null;
let captureInstalled = false;

export function isKeyboardSignUpUrl(url: string | null | undefined): boolean {
  return url === 'humm://signup' || url === 'humm://signup/';
}

/**
 * Captures notification deep links that arrive before the signed-in
 * NavigationContainer exists. The URL is handed to React Navigation through
 * `getInitialURL` when the container mounts.
 */
export function installDeepLinkCapture(): void {
  if (captureInstalled) {
    return;
  }
  captureInstalled = true;

  Linking.getInitialURL()
    .then(url => {
      if (url && !isKeyboardSignUpUrl(url) && !navigationRef.isReady()) {
        pendingUrl = url;
      }
    })
    .catch(() => undefined);

  Linking.addEventListener('url', ({url}) => {
    if (!isKeyboardSignUpUrl(url) && !navigationRef.isReady()) {
      pendingUrl = url;
    }
  });
}

function consumePendingUrl(): string | null {
  const url = pendingUrl;
  pendingUrl = null;
  return url;
}

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['humm://'],
  config: {
    screens: {
      MainApp: 'home',
      FloatingPillRepair: 'floating-pill-repair',
      Subscription: 'subscription',
    },
  },
  getStateFromPath(path, options) {
    if (options && /^\/?subscription\/?(?:\?|$)/.test(path)) {
      return getStateFromPath(path, {...options, initialRouteName: 'MainApp'});
    }
    return getStateFromPath(path, options);
  },
  async getInitialURL() {
    const pending = consumePendingUrl();
    if (pending) {
      return pending;
    }
    const url = await Linking.getInitialURL();
    return isKeyboardSignUpUrl(url) ? null : url;
  },
  subscribe(listener) {
    const subscription = Linking.addEventListener('url', ({url}) => {
      if (!isKeyboardSignUpUrl(url)) listener(url);
    });
    return () => subscription.remove();
  },
};
