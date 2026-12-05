import React from 'react';
import {Pressable, Share, TextInput} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {RootStackParamList} from '../src/navigation/types';
import InvitationsScreen from '../src/screens/settings/InvitationsScreen';
import {getSession} from '../src/services/auth';
import {writeAndVerifyClipboard} from '../src/services/clipboard';
import {isInvitesEnabled} from '../src/services/invitations';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void) =>
    require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('lucide-react-native', () => ({
  Check: () => null,
  ChevronLeft: () => null,
  PartyPopper: () => null,
}));
jest.mock('../src/services/auth', () => ({getSession: jest.fn()}));
jest.mock('../src/services/clipboard', () => ({
  writeAndVerifyClipboard: jest.fn().mockResolvedValue({success: true}),
}));
jest.mock('../src/services/database', () => ({
  newAccountId: jest.fn(() => '3cc37421-d88b-484d-8a2b-258b5e87d31a'),
}));

const origin = 'https://humm.co.in';
const invitation = {
  id: 'invite-1',
  email: 'friend@example.test',
  status: 'pending',
  createdAt: '2026-12-02T00:00:00Z',
  expiresAt: '2027-01-02T00:00:00Z',
};
const offer = {
  id: 'offer-1',
  kind: 'invitee',
  status: 'available',
  createdAt: '2026-12-02T00:00:00Z',
  baseRateMinor: 22,
  offerRateMinor: 18,
};
const session = {
  access_token: 'test-access-token',
  user: {email_confirmed_at: '2026-12-01T00:00:00Z'},
} as Awaited<ReturnType<typeof getSession>>;

function json(data: unknown, status = 200) {
  return {ok: status < 400, status, json: async () => data};
}

jest.setTimeout(20000);

describe('Android invitations', () => {
  const realFetch = global.fetch;
  const fetchStub = jest.fn();
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    fetchStub.mockReset();
    global.fetch = fetchStub;
    jest.mocked(getSession).mockResolvedValue(session);
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer?.unmount());
      renderer = undefined;
    }
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  async function render() {
    const props = {
      navigation: {goBack: jest.fn()},
    } as unknown as NativeStackScreenProps<RootStackParamList, 'Invitations'>;
    await act(async () => {
      renderer = create(<InvitationsScreen {...props} />);
    });
  }

  function button(label: string) {
    return renderer!.root
      .findAllByType(Pressable)
      .find(node => node.props.accessibilityLabel === label);
  }

  it('probes availability without running offer matching', async () => {
    fetchStub.mockResolvedValueOnce(json({enabled: false, offers: []}));
    await expect(isInvitesEnabled()).resolves.toBe(false);
    expect(fetchStub).toHaveBeenCalledWith(
      `${origin}/api/offers?availability=1`,
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-access-token',
        }),
      }),
    );
  });

  it('fails closed before requesting access for an unconfirmed account', async () => {
    jest.mocked(getSession).mockResolvedValue({
      ...session,
      user: {},
    } as Awaited<ReturnType<typeof getSession>>);
    await expect(isInvitesEnabled()).rejects.toThrow('confirmed email');
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('skips invitation history when offers are disabled', async () => {
    fetchStub.mockResolvedValueOnce(json({enabled: false, offers: []}));
    await render();
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(button('Invite a friend')).toBeUndefined();
  });

  it('reuses the request key on retry and shares a link without checkout or recipient data', async () => {
    fetchStub
      .mockResolvedValueOnce(json({enabled: true, offers: [offer]}))
      .mockResolvedValueOnce(json({invitations: []}))
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce(json({invitation}));
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({action: Share.sharedAction});

    await render();
    expect(button('Claim')).toBeUndefined();
    expect(button('Checkout')).toBeUndefined();
    act(() => button('Invite a friend')?.props.onPress());

    const input = renderer!.root.findByType(TextInput);
    act(() => input.props.onChangeText(' FRIEND@EXAMPLE.TEST '));
    await act(async () => button('Create invitation')?.props.onPress());
    expect(fetchStub).toHaveBeenCalledTimes(2);

    const checkbox = renderer!.root
      .findAllByType(Pressable)
      .find(node => node.props.accessibilityRole === 'checkbox')!;
    act(() => checkbox.props.onPress());
    await act(async () => button('Create invitation')?.props.onPress());
    await act(async () => button('Create invitation')?.props.onPress());

    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
      `${origin}/api/offers`,
      `${origin}/api/invitations`,
      `${origin}/api/invitations`,
      `${origin}/api/invitations`,
    ]);
    expect(fetchStub.mock.calls[2][1]).toEqual(fetchStub.mock.calls[3][1]);
    expect(JSON.parse(fetchStub.mock.calls[3][1].body)).toEqual({
      email: invitation.email,
      acknowledged: true,
    });

    await act(async () => button('Share invitation')?.props.onPress());
    expect(share).toHaveBeenCalledWith({
      message: expect.stringContaining(`${origin}/invite`),
    });
    expect(share.mock.calls[0][0]).toEqual({
      message: expect.not.stringContaining(invitation.email),
    });
    await act(async () => button('Copy invitation')?.props.onPress());
    expect(writeAndVerifyClipboard).toHaveBeenCalledWith(share.mock.calls[0][0].message);
  });
});
