import {Linking} from 'react-native';
import {getStateFromPath} from '@react-navigation/native';
import {isKeyboardSignUpUrl, linking} from '../src/navigation/linking';

describe('floating pill notification deep link', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps the repair URL to the FloatingPillRepair screen', () => {
    const state = getStateFromPath('floating-pill-repair', linking.config);
    expect(state?.routes[0].name).toBe('FloatingPillRepair');
  });

  it('maps the home URL to the MainApp screen', () => {
    const state = getStateFromPath('home', linking.config);
    expect(state?.routes[0].name).toBe('MainApp');
  });

  it('opens subscription directly with Home below it for Back', () => {
    const state = linking.getStateFromPath?.('subscription', linking.config);
    expect(state?.routes.map(route => route.name)).toEqual(['MainApp', 'Subscription']);
    expect(state?.index).toBe(1);
  });

  it('reserves the keyboard sign-up link for the public authentication screen', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('humm://signup');
    expect(isKeyboardSignUpUrl('humm://signup')).toBe(true);
    expect(isKeyboardSignUpUrl('humm://subscription')).toBe(false);
    await expect(linking.getInitialURL?.()).resolves.toBeNull();
  });

  it('uses the humm scheme', () => {
    expect(linking.prefixes).toContain('humm://');
  });

  it('falls back to the launch URL', async () => {
    jest
      .spyOn(Linking, 'getInitialURL')
      .mockResolvedValue('humm://floating-pill-repair');

    await expect(linking.getInitialURL?.()).resolves.toBe(
      'humm://floating-pill-repair',
    );
  });
});
