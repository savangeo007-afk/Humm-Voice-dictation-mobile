import notifee, {
  AndroidImportance,
  EventType,
  type InitialNotification,
  type Event,
  type Notification,
} from '@notifee/react-native';
import {Platform} from 'react-native';
import {checkNotificationPermission} from '../utils/permissions';
import {storage} from './storage';

const CHANNEL_ID = 'humm-alerts';
const HOME_ACTION_ID = 'open-home';
const PENDING_REASON_KEY = 'pendingNotificationReason';

type NotificationReason = 'paste_failed' | 'transcription_failed';
type NotificationPressHandler = (reason: NotificationReason) => void;

let isInitialized = false;
let pressHandler: NotificationPressHandler | null = null;

function getReason(notification?: Notification): NotificationReason | null {
  const reason = notification?.data?.reason;
  return reason === 'paste_failed' || reason === 'transcription_failed'
    ? reason
    : null;
}

function savePendingReason(reason: NotificationReason): void {
  storage.set(PENDING_REASON_KEY, reason);
}

function deliverReason(reason: NotificationReason): void {
  if (pressHandler) {
    pressHandler(reason);
  } else {
    savePendingReason(reason);
  }
}

async function canNotify(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  return checkNotificationPermission();
}

export async function initializeNotifications(): Promise<void> {
  if (Platform.OS !== 'android' || isInitialized) {
    return;
  }

  await notifee.createChannel({
    id: CHANNEL_ID,
    name: 'Humm Alerts',
    importance: AndroidImportance.HIGH,
  });

  notifee.onForegroundEvent(({type, detail}) => {
    if (type !== EventType.PRESS && type !== EventType.ACTION_PRESS) {
      return;
    }

    if (
      type === EventType.ACTION_PRESS &&
      detail.pressAction?.id !== HOME_ACTION_ID
    ) {
      return;
    }

    const reason = getReason(detail.notification);
    if (reason) {
      deliverReason(reason);
    }
  });

  isInitialized = true;
}

export function setNotificationPressHandler(
  handler: NotificationPressHandler | null,
): void {
  pressHandler = handler;
}

export async function handleInitialNotificationPress(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  const initial: InitialNotification | null =
    await notifee.getInitialNotification();
  const reason = getReason(initial?.notification);
  if (reason) {
    deliverReason(reason);
  }
}

export function handleBackgroundNotificationEvent(event: Event): Promise<void> {
  const {type, detail} = event;
  if (type !== EventType.PRESS && type !== EventType.ACTION_PRESS) {
    return Promise.resolve();
  }

  if (
    type === EventType.ACTION_PRESS &&
    detail.pressAction?.id !== HOME_ACTION_ID
  ) {
    return Promise.resolve();
  }

  const reason = getReason(detail.notification);
  if (reason) {
    savePendingReason(reason);
  }
  return Promise.resolve();
}

export function consumePendingNotificationReason(): NotificationReason | null {
  const reason = storage.getString(PENDING_REASON_KEY);
  storage.remove(PENDING_REASON_KEY);
  return reason === 'paste_failed' || reason === 'transcription_failed'
    ? reason
    : null;
}

export async function showPasteFailedNotification(): Promise<void> {
  if (!(await canNotify())) {
    return;
  }

  await notifee.displayNotification({
    title: 'Transcription saved',
    body: "Humm couldn't paste the transcription. It is stored and you can view it in the app.",
    data: {
      target: 'home',
      reason: 'paste_failed',
    },
    android: {
      channelId: CHANNEL_ID,
      smallIcon: 'ic_launcher',
      pressAction: {
        id: HOME_ACTION_ID,
        launchActivity: 'default',
      },
      actions: [
        {
          title: 'Open Home',
          pressAction: {
            id: HOME_ACTION_ID,
            launchActivity: 'default',
          },
        },
      ],
    },
  });
}

export async function showTranscriptionFailedNotification(): Promise<void> {
  if (!(await canNotify())) {
    return;
  }

  await notifee.displayNotification({
    title: 'Transcription failed',
    body: 'Transcription failed, try again.',
    data: {
      target: 'home',
      reason: 'transcription_failed',
    },
    android: {
      channelId: CHANNEL_ID,
      smallIcon: 'ic_launcher',
      pressAction: {
        id: HOME_ACTION_ID,
        launchActivity: 'default',
      },
      actions: [
        {
          title: 'Open Home',
          pressAction: {
            id: HOME_ACTION_ID,
            launchActivity: 'default',
          },
        },
      ],
    },
  });
}
