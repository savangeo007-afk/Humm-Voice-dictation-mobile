import React, {useEffect, useRef} from 'react';
import {Animated, Easing, StyleSheet, View} from 'react-native';

const colors = ['#FF9500', '#FFD58A', '#FFFFFF', '#A8D990', '#FFB07C'];
const particles = Array.from({length: 32}, (_, index) => {
  const angle = (Math.PI * 2 * index) / 32 - Math.PI / 2;
  const distance = 54 + ((index * 17) % 58);
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance - 20,
    width: 4 + (index % 3),
    height: 6 + (index % 4),
    color: colors[index % colors.length],
    rotate: index % 2 === 0 ? '330deg' : '-260deg',
  };
});

export default function InviteConfettiCannon() {
  const progress = useRef(particles.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    const burst = Animated.stagger(
      13,
      progress.map(value =>
        Animated.timing(value, {
          toValue: 1,
          duration: 780,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ),
    );
    burst.start();
    return () => burst.stop();
  }, [progress]);

  return (
    <View pointerEvents="none" style={styles.layer}>
      {particles.map((particle, index) => {
        const value = progress[index];
        return (
          <Animated.View
            key={index}
            style={[
              styles.particle,
              {
                width: particle.width,
                height: particle.height,
                backgroundColor: particle.color,
                opacity: value.interpolate({
                  inputRange: [0, 0.12, 0.72, 1],
                  outputRange: [0, 1, 0.92, 0],
                }),
                transform: [
                  {
                    translateX: value.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, particle.x],
                    }),
                  },
                  {
                    translateY: value.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, particle.y],
                    }),
                  },
                  {
                    rotate: value.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', particle.rotate],
                    }),
                  },
                ],
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  particle: {position: 'absolute', borderRadius: 1},
});
