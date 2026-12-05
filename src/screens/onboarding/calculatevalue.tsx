import React, {useEffect, useRef, useState} from 'react';
import {
  findNodeHandle,
  PixelRatio,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import OnboardingFrame, {
  type OnboardingStepProps,
} from '../../components/onboarding/OnboardingFrame';
import TimeSpoolingArt from '../../components/onboarding/TimeSpoolingArt';
import {usePickerHaptics} from '../../hooks/useHaptics';
import {Theme} from '../../theme';

export const DEFAULT_TYPING_HOURS = 6;
const MIN_HOURS = 1;
const MAX_HOURS = 24;
const HOURS = Array.from({length: MAX_HOURS}, (_, index) => index + MIN_HOURS);
const TYPING_WPM = 40;
const DICTATION_WPM = 150;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = MINUTES_PER_HOUR * 24;
const SCROLL_SETTLE_MS = 120;
const SCROLL_HAPTIC_INTERVAL_MS = 48;

type CalculateValueProps = OnboardingStepProps & {
  typingHours: number;
  onTypingHoursChange: (hours: number) => void;
  onContinue: () => void;
};

function formatHoursAndMinutes(minutes: number) {
  const total = Math.round(minutes);
  const hours = Math.floor(total / MINUTES_PER_HOUR);
  const remainder = total % MINUTES_PER_HOUR;
  return [hours && `${hours} hr`, remainder && `${remainder} min`]
    .filter(Boolean)
    .join(' ');
}

type HoursPickerProps = Pick<
  CalculateValueProps,
  'typingHours' | 'onTypingHoursChange'
> & {rowHeight: number; onHoursSettled: (hours: number) => void};

function HoursPicker({
  typingHours,
  onTypingHoursChange,
  onHoursSettled,
  rowHeight,
}: HoursPickerProps) {
  const picker = useRef<ScrollViewInstance>(null);
  const selected = useRef(typingHours);
  const trackingScroll = useRef(false);
  const dragging = useRef(false);
  const momentum = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrollHaptic = useRef(-Infinity);
  const initialOffset = useRef({
    x: 0,
    y: (typingHours - MIN_HOURS) * rowHeight,
  });
  const playHaptic = usePickerHaptics();

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  function updateHours(hours: number, scrolling = false) {
    if (hours !== selected.current) {
      selected.current = hours;
      onTypingHoursChange(hours);
      const now = Date.now();
      if (
        !scrolling ||
        now - lastScrollHaptic.current >= SCROLL_HAPTIC_INTERVAL_MS
      ) {
        lastScrollHaptic.current = now;
        playHaptic(findNodeHandle(picker.current) ?? null);
      }
    }
  }

  function scrollToHours(hours: number) {
    clearTimeout(settleTimer.current);
    trackingScroll.current = false;
    dragging.current = false;
    momentum.current = false;
    updateHours(hours);
    picker.current?.scrollTo({
      y: (hours - MIN_HOURS) * rowHeight,
      animated: false,
    });
    onHoursSettled(hours);
  }

  function finishScroll() {
    clearTimeout(settleTimer.current);
    if (trackingScroll.current) {
      trackingScroll.current = false;
      onHoursSettled(selected.current);
    }
  }

  function scheduleScrollFinish() {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(finishScroll, SCROLL_SETTLE_MS);
  }

  function handleScroll({
    nativeEvent,
  }: NativeSyntheticEvent<NativeScrollEvent>) {
    if (trackingScroll.current) {
      const hours =
        MIN_HOURS + Math.round(nativeEvent.contentOffset.y / rowHeight);
      updateHours(Math.min(MAX_HOURS, Math.max(MIN_HOURS, hours)), true);
      if (!dragging.current && !momentum.current) {
        scheduleScrollFinish();
      }
    }
  }

  function adjustHours({nativeEvent}: AccessibilityActionEvent) {
    const hours = selected.current;
    if (nativeEvent.actionName === 'increment' && hours < MAX_HOURS) {
      scrollToHours(hours + 1);
    } else if (nativeEvent.actionName === 'decrement' && hours > MIN_HOURS) {
      scrollToHours(hours - 1);
    }
  }

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Hours spent typing per day"
      accessibilityValue={{
        min: MIN_HOURS,
        max: MAX_HOURS,
        now: typingHours,
        text: `${typingHours} ${typingHours === 1 ? 'hour' : 'hours'}`,
      }}
      accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
      onAccessibilityAction={adjustHours}
      style={styles.wheel}>
      <View
        pointerEvents="none"
        style={[styles.selection, {top: rowHeight, height: rowHeight}]}
      />
      <ScrollView
        ref={picker}
        nestedScrollEnabled
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        contentOffset={initialOffset.current}
        style={{height: rowHeight * 3}}
        contentContainerStyle={{paddingVertical: rowHeight}}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => {
          clearTimeout(settleTimer.current);
          trackingScroll.current = true;
          dragging.current = true;
          momentum.current = false;
          lastScrollHaptic.current = -Infinity;
        }}
        onScrollEndDrag={event => {
          handleScroll(event);
          dragging.current = false;
          scheduleScrollFinish();
        }}
        onMomentumScrollBegin={() => {
          momentum.current = true;
          clearTimeout(settleTimer.current);
        }}
        onScroll={handleScroll}
        onMomentumScrollEnd={event => {
          handleScroll(event);
          momentum.current = false;
          finishScroll();
        }}>
        {HOURS.map(hours => (
          <Pressable
            key={hours}
            onPress={() => scrollToHours(hours)}
            style={({pressed}) => [
              styles.hour,
              {height: rowHeight},
              pressed && styles.pressedHour,
            ]}>
            <Text
              style={[
                styles.hourText,
                hours === typingHours && styles.selectedHour,
              ]}>
              {hours}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export default function CalculateValueScreen({
  typingHours,
  onTypingHoursChange,
  onContinue,
  ...stepProps
}: CalculateValueProps) {
  const {fontScale, height, width} = useWindowDimensions();
  const [settledHours, setSettledHours] = useState(typingHours);
  const compact = width < 350;
  const stackedEstimates = compact || fontScale >= 1.3;
  const artHeight = Math.min(
    300,
    Math.max(220, Math.round(height * (compact ? 0.34 : 0.38))),
  );
  const rowHeight = PixelRatio.roundToNearestPixel(
    Math.max(48, 24 * fontScale + 16),
  );
  const typingMinutes = typingHours * MINUTES_PER_HOUR;
  const dailyWords = typingMinutes * TYPING_WPM;
  const dailySavings = typingMinutes - dailyWords / DICTATION_WPM;
  const savings = [
    {period: 'a day', duration: formatHoursAndMinutes(dailySavings)},
    {period: 'a week', duration: formatHoursAndMinutes(dailySavings * 7)},
    {period: 'a month', duration: formatHoursAndMinutes(dailySavings * 30)},
  ];
  const daysPerYear = Math.round((dailySavings * 365) / MINUTES_PER_DAY);

  return (
    <OnboardingFrame
      {...stepProps}
      continueLabel="Unlock Productivity"
      contentStyle={compact ? styles.compactContent : undefined}
      onContinue={onContinue}>
      <Text accessibilityRole="header" style={styles.title}>
        You could save
      </Text>
      <View style={{minHeight: artHeight}}>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}>
          <TimeSpoolingArt settledHours={settledHours} />
        </View>
        <View style={[styles.annualSlot, compact && styles.compactAnnualSlot]}>
          <View
            accessible
            accessibilityLabel={`About ${daysPerYear} days a year`}
            style={styles.annualEstimate}>
            <Text style={styles.annualQualifier}>About</Text>
            <Text
              adjustsFontSizeToFit
              minimumFontScale={0.65}
              numberOfLines={1}
              style={[
                styles.annualNumber,
                compact && styles.compactAnnualNumber,
              ]}>
              {daysPerYear}
            </Text>
            <Text style={styles.annualPeriod}>days a year</Text>
          </View>
        </View>
      </View>
      <View
        style={[styles.estimates, stackedEstimates && styles.stackedEstimates]}>
        {savings.map(({period, duration}) => (
          <View
            key={period}
            accessible
            accessibilityLabel={`${duration} ${period}`}
            style={[
              styles.estimate,
              stackedEstimates && styles.stackedEstimate,
            ]}>
            <Text
              adjustsFontSizeToFit={!stackedEstimates}
              minimumFontScale={0.8}
              numberOfLines={stackedEstimates ? undefined : 1}
              style={[
                styles.duration,
                !stackedEstimates && width < 390 && styles.compactDuration,
              ]}>
              {duration}
            </Text>
            <Text style={styles.period}>{period}</Text>
          </View>
        ))}
      </View>
      <View style={styles.pickerSection}>
        <View style={styles.pickerLabel}>
          <Text style={styles.pickerTitle}>Hours you spend typing</Text>
          <Text style={styles.period}>Per day</Text>
        </View>
        <HoursPicker
          key={rowHeight}
          typingHours={typingHours}
          onTypingHoursChange={onTypingHoursChange}
          onHoursSettled={setSettledHours}
          rowHeight={rowHeight}
        />
      </View>
      <Text style={styles.assumptions}>
        Estimate based on {TYPING_WPM} WPM typing and {DICTATION_WPM} WPM
        dictation, every day.
      </Text>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  compactContent: {paddingTop: Theme.spacing.lg},
  title: {
    color: Theme.colors.textPrimary,
    fontFamily: Theme.typography.anton,
    fontSize: 36,
    marginBottom: Theme.spacing.md,
  },
  annualSlot: {
    flexGrow: 1,
    flexShrink: 0,
    marginLeft: '34%',
    marginRight: '15%',
    paddingTop: 78,
    paddingBottom: 38,
    justifyContent: 'center',
  },
  annualEstimate: {alignItems: 'flex-start'},
  compactAnnualSlot: {paddingTop: 64, paddingBottom: 32},
  annualQualifier: {
    color: '#563D29',
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 13,
  },
  annualNumber: {
    color: Theme.colors.background,
    fontFamily: Theme.typography.anton,
    fontSize: 68,
    letterSpacing: -1.4,
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
  compactAnnualNumber: {fontSize: 60},
  annualPeriod: {
    color: Theme.colors.background,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 15,
  },
  estimates: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Theme.colors.border,
    borderTopColor: Theme.colors.border,
  },
  stackedEstimates: {flexDirection: 'column'},
  estimate: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.xs,
  },
  stackedEstimate: {
    flex: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: Theme.spacing.md,
    paddingVertical: Theme.spacing.xs,
  },
  duration: {
    color: Theme.colors.textPrimary,
    fontFamily: Theme.typography.anton,
    fontSize: 19,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  compactDuration: {fontSize: 17},
  period: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
    fontSize: 14,
  },
  assumptions: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.inter,
    fontSize: 13,
    lineHeight: 20,
    marginTop: Theme.spacing.md,
  },
  pickerSection: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Theme.spacing.lg,
    marginTop: Theme.spacing.xl,
  },
  pickerLabel: {flex: 1, minWidth: 108, gap: Theme.spacing.xs},
  pickerTitle: {
    color: Theme.colors.textPrimary,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
  },
  wheel: {
    width: 104,
    borderRadius: Theme.borderRadius.default,
    backgroundColor: Theme.colors.surface,
    overflow: 'hidden',
  },
  selection: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: Theme.colors.surfaceSecondary,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.colors.border,
  },
  hour: {alignItems: 'center', justifyContent: 'center'},
  pressedHour: {backgroundColor: Theme.colors.surfaceSecondary},
  hourText: {
    color: Theme.colors.textSecondary,
    fontFamily: Theme.typography.interMedium,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  selectedHour: {
    color: Theme.colors.orange,
    fontFamily: Theme.typography.interSemiBold,
  },
});
