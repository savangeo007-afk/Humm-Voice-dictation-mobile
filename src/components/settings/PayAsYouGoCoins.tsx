import React, {useEffect} from 'react';
import {StyleSheet, View} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, {Ellipse, Path} from 'react-native-svg';
import {useReducedMotion} from '../../hooks/useReducedMotion';

export default function PayAsYouGoCoins() {
  const reducedMotion = useReducedMotion();
  const bob = useSharedValue(0);
  useEffect(() => {
    if (reducedMotion) {
      bob.value = 0;
      return;
    }
    bob.value = withRepeat(withTiming(-2, {duration: 1100}), 4, true);
    return () => cancelAnimation(bob);
  }, [bob, reducedMotion]);

  const coinMotion = useAnimatedStyle(() => ({
    transform: [{translateY: bob.value}, {rotate: '-18deg'}],
  }));

  return (
    <View
      style={styles.icon}
      accessible={false}
      importantForAccessibility="no-hide-descendants">
      <Svg width={42} height={38} viewBox="0 0 42 38">
        <Path
          d="M4 24v6c0 2 5 4 11 4s11-2 11-4v-6"
          fill="#A76A26"
          stroke="#EBA642"
        />
        <Ellipse cx={15} cy={24} rx={11} ry={4} fill="#EBA642" />
        <Path
          d="M4 18v6c0 2 5 4 11 4s11-2 11-4v-6"
          fill="#BA7929"
          stroke="#EBA642"
        />
        <Ellipse cx={15} cy={18} rx={11} ry={4} fill="#FFCB65" />
        <Ellipse cx={15} cy={18} rx={7} ry={2} fill="none" stroke="#D18A34" />
      </Svg>
      <Animated.View style={[styles.leaning, coinMotion]}>
        <Svg width={20} height={27} viewBox="0 0 20 27">
          <Ellipse cx={9} cy={13} rx={7.5} ry={11} fill="#A76A26" />
          <Ellipse cx={11} cy={12.5} rx={7.5} ry={11} fill="#FFCB65" />
          <Ellipse
            cx={11}
            cy={12.5}
            rx={5}
            ry={8}
            fill="none"
            stroke="#D18A34"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {width: 44, height: 38},
  leaning: {position: 'absolute', top: 5, right: 1},
});
