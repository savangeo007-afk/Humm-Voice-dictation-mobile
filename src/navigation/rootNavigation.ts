import {createNavigationContainerRef} from '@react-navigation/native';
import type {RootStackParamList} from './types';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function resetToHome(): void {
  if (navigationRef.isReady()) {
    navigationRef.resetRoot({index: 0, routes: [{name: 'MainApp'}]});
  }
}
