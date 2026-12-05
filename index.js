/**
 * @format
 */

import 'fast-text-encoding';
import {AppRegistry} from 'react-native';
import notifee from '@notifee/react-native';
import App from './App';
import {name as appName} from './app.json';
import {handleBackgroundNotificationEvent} from './src/services/notifications';

import {startAndroidDictation} from './src/services/androidDictation';

notifee.onBackgroundEvent(handleBackgroundNotificationEvent);
startAndroidDictation();

AppRegistry.registerComponent(appName, () => App);
