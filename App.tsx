import React, {useEffect, useRef, useState} from 'react';
import {Linking, Platform, StyleSheet} from 'react-native';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import type {User} from '@supabase/supabase-js';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {AppProvider} from './src/context/AppContext';
import {useHaptics} from './src/hooks/useHaptics';
import {navigationRef, resetToHome} from './src/navigation/rootNavigation';
import {
  installDeepLinkCapture,
  isKeyboardSignUpUrl,
  linking,
} from './src/navigation/linking';
import type {RootStackParamList} from './src/navigation/types';
import {SplashScreen} from './src/screens/SplashScreen';
import MainAppScreen from './src/screens/MainAppScreen';
import SettingsHubScreen from './src/screens/SettingsHubScreen';
import AccountOnboarding from './src/screens/onboarding/AccountOnboarding';
import AuthScreen from './src/screens/onboarding/AuthScreen';
import FloatingPillPermissionScreen from './src/screens/onboarding/FloatingPillPermissionScreen';
import GetStartedScreen from './src/screens/onboarding/GetStartedScreen';
import KeyboardPermissionScreen from './src/screens/onboarding/KeyboardPermissionScreen';
import AdvancedSettingsScreen from './src/screens/settings/AdvancedSettingsScreen';
import TranslateSettingsScreen from './src/screens/settings/TranslateSettingsScreen';
import BillingScreen from './src/screens/settings/BillingScreen';
import AndroidBillingScreen from './src/screens/settings/AndroidBillingScreen';
import SubscriptionScreen from './src/screens/settings/SubscriptionScreen';
import InvitationsScreen from './src/screens/settings/InvitationsScreen';
import PersonalDetailsScreen from './src/screens/settings/PersonalDetailsScreen';
import {getSession, observeSession} from './src/services/auth';
import {BillingProvider} from './src/services/billing/BillingProvider';
import {openAccountStorage, type UserStorage} from './src/services/storage';
import {developmentAccountNamespace} from './src/services/supabase';
import {
  consumePendingNotificationReason,
  handleInitialNotificationPress,
  initializeNotifications,
  setNotificationPressHandler,
} from './src/services/notifications';
import {Theme} from './src/theme';
import {androidDictationEnabled} from './src/services/androidDictation';

const Stack = createNativeStackNavigator<RootStackParamList>();

function HomeNavigator({
  onboarding,
}: {
  onboarding?: {user: User; store: UserStorage};
}) {
  const activeRouteKey = useRef<string | undefined>(undefined);
  const playHaptic = useHaptics();

  useEffect(() => {
    return () => setNotificationPressHandler(null);
  }, []);

  return (
    <NavigationContainer
      ref={navigationRef}
      linking={linking}
      onReady={() => {
        activeRouteKey.current = navigationRef.getCurrentRoute()?.key;
        setNotificationPressHandler(resetToHome);
        if (consumePendingNotificationReason()) {
          resetToHome();
        }
      }}
      onStateChange={() => {
        const routeKey = navigationRef.getCurrentRoute()?.key;
        if (routeKey && routeKey !== activeRouteKey.current) {
          playHaptic();
        }
        activeRouteKey.current = routeKey;
      }}>
      <Stack.Navigator
        initialRouteName="MainApp"
        screenOptions={{
          headerShown: false,
          contentStyle: {backgroundColor: Theme.colors.background},
          animation: 'fade',
        }}>
        <Stack.Screen name="MainApp">
          {({navigation}) => onboarding ? (
            <AccountOnboarding {...onboarding} isScreenFocused={navigation.isFocused}>
              <MainAppScreen />
            </AccountOnboarding>
          ) : <MainAppScreen />}
        </Stack.Screen>
        <Stack.Screen
          name="PersonalDetails"
          component={PersonalDetailsScreen}
        />
        {Platform.OS === 'android' && (
          <>
            <Stack.Screen name="SettingsHub" component={SettingsHubScreen} />
            <Stack.Screen name="Invitations" component={InvitationsScreen} />
            <Stack.Screen name="Subscription" component={SubscriptionScreen} />
            <Stack.Screen name="FloatingPillRepair">
              {({navigation}) => (
                <FloatingPillPermissionScreen
                  mode="repair"
                  onBack={navigation.goBack}
                  onContinue={navigation.goBack}
                />
              )}
            </Stack.Screen>
            <Stack.Screen name="ManageHummKeyboard">
              {({navigation}) => (
                <KeyboardPermissionScreen
                  mode="repair"
                  onBack={navigation.goBack}
                />
              )}
            </Stack.Screen>
          </>
        )}
        {androidDictationEnabled && (
          <Stack.Screen name="Translate" component={TranslateSettingsScreen} />
        )}
        <Stack.Screen
          name="AdvancedSettings"
          component={AdvancedSettingsScreen}
        />
        <Stack.Screen
          name="Billing"
          component={Platform.OS === 'android' ? AndroidBillingScreen : BillingScreen}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function SignedInApp({user}: {user: User}) {
  const [store] = useState(() =>
    openAccountStorage(user, developmentAccountNamespace),
  );
  const navigation = Platform.OS === 'android' ? (
    <HomeNavigator onboarding={{user, store}} />
  ) : (
    <AccountOnboarding user={user} store={store}>
      <HomeNavigator />
    </AccountOnboarding>
  );
  return (
    <AppProvider user={user} store={store}>
      {Platform.OS === 'android' ? (
        <BillingProvider userId={user.id}>{navigation}</BillingProvider>
      ) : navigation}
    </AppProvider>
  );
}

function AppShell() {
  const [user, setUser] = useState<User | null>();
  const [sessionError, setSessionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [keyboardSignUp, setKeyboardSignUp] = useState(false);

  useEffect(() => {
    installDeepLinkCapture();
    void initializeNotifications()
      .then(handleInitialNotificationPress)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let current = true;
    let observed = false;
    const stop = observeSession(next => {
      if (!current) {
        return;
      }
      observed = true;
      setSessionError(false);
      setUser(next);
    });
    getSession()
      .then(session => {
        if (current && !observed) {
          setUser(session?.user ?? null);
        }
      })
      .catch(() => {
        if (current && !observed) {
          setSessionError(true);
        }
      });
    return () => {
      current = false;
      stop();
    };
  }, [attempt]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let listening = true;
    const openSignUp = (url: string | null | undefined) => {
      if (listening && isKeyboardSignUpUrl(url)) setKeyboardSignUp(true);
    };
    const subscription = Linking.addEventListener('url', ({url}) => {
      openSignUp(url);
    });
    void Linking.getInitialURL().then(openSignUp).catch(() => undefined);
    return () => {
      listening = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (user && keyboardSignUp) setKeyboardSignUp(false);
  }, [user, keyboardSignUp]);

  if (keyboardSignUp && (user === null || sessionError)) {
    return <AuthScreen signUp />;
  }
  if (sessionError) {
    return (
      <GetStartedScreen
        actionLabel="Retry"
        error="Could not restore your session. Check your connection and try again."
        onSignIn={() => {
          setSessionError(false);
          setAttempt(previous => previous + 1);
        }}
      />
    );
  }
  if (user === undefined) {
    return <SplashScreen />;
  }
  if (user === null) {
    return <AuthScreen />;
  }
  return <SignedInApp key={user.id} user={user} />;
}

export default function App(): React.JSX.Element {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AppShell />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: Theme.colors.background},
});
