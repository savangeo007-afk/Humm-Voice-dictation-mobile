import React, {useRef, useEffect, useState} from 'react';
import {Platform, View, StyleSheet, Pressable, Text} from 'react-native';
import {SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
} from 'react-native-reanimated';
import {BookText, Home, Settings, SlidersHorizontal, WandSparkles} from 'lucide-react-native';
import {HomeContent} from './HomeScreen';
import {CustomDictionaryContent} from './CustomDictionaryScreen';
import {PersonalContextsContent} from './PersonalContextsScreen';
import {SettingsHubContent} from './SettingsHubScreen';
import {TonesContent} from './TonesScreen';
import {Theme} from '../theme';
import {useHaptics} from '../hooks/useHaptics';
import {useReducedMotion} from '../hooks/useReducedMotion';

type TabKey = 'home' | 'dictionary' | 'contexts' | 'settings' | 'tones';

const TAB_BAR_BORDER_WIDTH = 1;
const TAB_BAR_HEIGHT_INCREASE = 0.005;
const TAB_KEYS: TabKey[] =
  Platform.OS === 'android'
    ? ['home', 'dictionary', 'contexts', 'tones', 'settings']
    : ['home', 'dictionary', 'contexts', 'settings'];

const TAB_LABELS: Record<TabKey, string> = {
  home: 'Home',
  dictionary: 'Dictionary',
  contexts: 'Contexts',
  settings: 'Settings',
  tones: 'Tones',
};

const TAB_COMPONENTS: Record<TabKey, React.ComponentType<{active?: boolean}>> = {
  home: HomeContent,
  dictionary: CustomDictionaryContent,
  contexts: PersonalContextsContent,
  settings: () => <SettingsHubContent />,
  tones: TonesContent,
};

const TAB_ICONS: Record<TabKey, React.ComponentType<any>> = {
  home: Home,
  dictionary: BookText,
  contexts: WandSparkles,
  settings: Settings,
  tones: SlidersHorizontal,
};

/**
 * Wraps a single tab scene in an Animated.View that crossfades + lifts.
 * The scene stays mounted at all times so scroll position / state is preserved.
 */
function TabScene({
  tabKey,
  activeTab,
  reducedMotion,
}: {
  tabKey: TabKey;
  activeTab: TabKey;
  reducedMotion: boolean;
}) {
  const isActive = activeTab === tabKey;
  const opacity = useSharedValue(isActive ? 1 : 0);
  const translateY = useSharedValue(isActive ? 0 : Theme.motion.lift.sm);

  // Track whether this is the first render (skip animation on mount)
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const duration = reducedMotion ? 0 : Theme.motion.duration.screen;
    const easing = Easing.bezier(
      Theme.motion.easing.outCubic[0],
      Theme.motion.easing.outCubic[1],
      Theme.motion.easing.outCubic[2],
      Theme.motion.easing.outCubic[3],
    );

    if (isActive) {
      opacity.value = withTiming(1, {duration, easing});
      translateY.value = withTiming(0, {duration, easing});
    } else {
      // Fade out slightly faster so the new tab feels snappy
      const outDuration = reducedMotion ? 0 : Theme.motion.duration.short;
      opacity.value = withTiming(0, {duration: outDuration, easing});
      translateY.value = withTiming(Theme.motion.lift.sm, {
        duration: outDuration,
        easing,
      });
    }
  }, [isActive, reducedMotion, opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{translateY: translateY.value}],
  }));

  const Component = TAB_COMPONENTS[tabKey];

  return (
    <Animated.View
      style={[styles.scene, animStyle]}
      accessibilityElementsHidden={!isActive}
      importantForAccessibility={isActive ? 'auto' : 'no-hide-descendants'}
      pointerEvents={isActive ? 'auto' : 'none'}>
      <Component active={isActive} />
    </Animated.View>
  );
}

export default function MainAppScreen() {
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const playHaptic = useHaptics();
  const [tabBarRowHeight, setTabBarRowHeight] = useState(0);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const tabScale = useSharedValue(1);

  const extraTabBarHeight = tabBarRowHeight
    ? (tabBarRowHeight + 2 * TAB_BAR_BORDER_WIDTH) * TAB_BAR_HEIGHT_INCREASE
    : 0;
  const tabBarHeight = 96 + Math.max(0, insets.bottom) + extraTabBarHeight;

  const tabBarAnimStyle = useAnimatedStyle(() => ({
    transform: [{scale: tabScale.value}],
  }));

  const handleTabPress = (nextTab: TabKey) => {
    if (nextTab === activeTab) {
      return;
    }
    playHaptic();
    setActiveTab(nextTab);
    if (!reducedMotion) {
      tabScale.value = withTiming(0.985, {duration: 90}, finished => {
        if (finished) {
          tabScale.value = withSpring(1, {
            damping: Theme.spring.damping,
            stiffness: Theme.spring.stiffness,
            mass: Theme.spring.mass,
          });
        }
      });
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={[styles.content, {paddingBottom: tabBarHeight}]}>
        {TAB_KEYS.map(key => (
          <TabScene
            key={key}
            tabKey={key}
            activeTab={activeTab}
            reducedMotion={reducedMotion}
          />
        ))}
      </View>

      <SafeAreaView style={styles.tabBarSafe} edges={['bottom']}>
        <Animated.View
          style={[
            styles.tabBar,
            {paddingVertical: extraTabBarHeight / 2},
            tabBarAnimStyle,
          ]}>
          <View
            style={styles.tabBarRow}
            onLayout={event =>
              setTabBarRowHeight(event.nativeEvent.layout.height)
            }>
            {TAB_KEYS.map(key => {
              const isActive = activeTab === key;
              const color = isActive
                ? Theme.colors.orange
                : Theme.colors.textSecondary;
              const Icon = TAB_ICONS[key];
              const compactSettings =
                key === 'settings' && Platform.OS === 'android';
              return (
                <React.Fragment key={key}>
                  {compactSettings && <View style={styles.tabDivider} />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{selected: isActive}}
                    accessibilityLabel={TAB_LABELS[key]}
                    onPress={() => handleTabPress(key)}
                    style={({pressed}) => [
                      styles.tabButton,
                      compactSettings && styles.compactSettingsButton,
                      isActive && styles.tabButtonActive,
                      pressed && styles.tabButtonPressed,
                    ]}>
                    <Icon color={color} size={22} />
                    {!compactSettings && (
                      <Text style={[styles.tabLabel, {color}]}>
                        {TAB_LABELS[key]}
                      </Text>
                    )}
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>
        </Animated.View>
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  content: {
    flex: 1,
  },
  tabBarSafe: {
    backgroundColor: 'transparent',
    paddingHorizontal: Theme.spacing.lg,
    paddingBottom: Theme.spacing.sm,
  },
  tabBar: {
    paddingHorizontal: Theme.spacing.sm,
    borderWidth: TAB_BAR_BORDER_WIDTH,
    borderColor: Theme.colors.border,
    borderRadius: Theme.borderRadius.pill,
    backgroundColor: Theme.colors.surface,
    ...Theme.shadows.morphicOuter,
  },
  tabBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: Theme.spacing.sm,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Theme.borderRadius.pill,
    paddingVertical: Theme.spacing.xs,
  },
  compactSettingsButton: {
    flex: 0,
    width: 48,
    marginLeft: Theme.spacing.xs,
  },
  tabDivider: {
    width: 1,
    height: 28,
    marginHorizontal: Theme.spacing.xs,
    backgroundColor: Theme.colors.border,
  },
  tabButtonActive: {
    backgroundColor: Theme.colors.surfaceSecondary,
  },
  tabButtonPressed: {
    opacity: 0.7,
  },
  tabLabel: {
    marginTop: Theme.spacing.xs,
    fontSize: 12,
    fontFamily: Theme.typography.interMedium,
  },
  scene: {
    ...StyleSheet.absoluteFill,
  },
});
