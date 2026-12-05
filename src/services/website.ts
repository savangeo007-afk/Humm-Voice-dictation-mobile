import {NativeModules} from 'react-native';

const developmentWebsite = __DEV__
  ? NativeModules.HummBridge?.developmentWebsiteUrl
  : undefined;
const productionWebsite = !__DEV__
  ? NativeModules.HummBridge?.productionWebsiteUrl
  : undefined;
const configuredWebsite = developmentWebsite || productionWebsite;

export const HUMM_WEBSITE =
  typeof configuredWebsite === 'string' && configuredWebsite
    ? configuredWebsite.replace(/\/$/, '')
    : 'https://humm.co.in';

export const websiteRequestHeaders: Record<string, string> =
  configuredWebsite &&
  new URL(HUMM_WEBSITE).hostname.endsWith('.ngrok-free.dev')
    ? {'ngrok-skip-browser-warning': '1'}
    : {};
