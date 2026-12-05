import React, {useCallback, useRef, useState} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {Check} from 'lucide-react-native';
import MorphicButton from '../../components/MorphicButton';
import MorphicCard from '../../components/MorphicCard';
import MorphicInput from '../../components/MorphicInput';
import SettingsPage from '../../components/settings/SettingsPage';
import InviteConfettiCannon from '../../components/settings/InviteConfettiCannon';
import type {RootStackParamList} from '../../navigation/types';
import {writeAndVerifyClipboard} from '../../services/clipboard';
import {
  createInvitation,
  getInviteOffers,
  INVITE_SHARE_URL,
  listInvitations,
  newInvitationAttempt,
  type Invitation,
  type InviteOffer,
} from '../../services/invitations';
import {Theme} from '../../theme';

type Snapshot =
  | {status: 'loading' | 'disabled' | 'failed'}
  | {status: 'ready'; invitations: Invitation[]; offers: InviteOffer[]};

const invitationStatus: Record<Invitation['status'], string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  converted: 'Converted',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

const offerStatus: Record<InviteOffer['status'], string> = {
  available: 'Available',
  queued: 'Queued',
  reserved: 'Reserved',
};

const shareMessage = `I invited you to Humm. Sign up with the email I used for your invitation. Start as low as $0.18 per 1,000 words. ${INVITE_SHARE_URL}`;

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString();
}

export default function InvitationsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'Invitations'>) {
  const [snapshot, setSnapshot] = useState<Snapshot>({status: 'loading'});
  const [refresh, setRefresh] = useState(0);
  const [form, setForm] = useState<'closed' | 'invite' | 'success'>('closed');
  const [email, setEmail] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef<ReturnType<typeof newInvitationAttempt> | undefined>(
    undefined,
  );
  const submitting = useRef(false);
  const refreshVersion = useRef(refresh);
  refreshVersion.current = refresh;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function load(requestVersion: number) {
        setSnapshot({status: 'loading'});
        try {
          const {enabled, offers} = await getInviteOffers();
          if (!enabled) {
            if (active && requestVersion === refreshVersion.current) {
              setSnapshot({status: 'disabled'});
            }
            return;
          }
          const invitations = await listInvitations();
          if (active && requestVersion === refreshVersion.current) {
            setSnapshot({status: 'ready', invitations, offers});
          }
        } catch {
          if (active && requestVersion === refreshVersion.current) {
            setSnapshot({status: 'failed'});
          }
        }
      }
      void load(refresh);
      return () => {
        active = false;
      };
    }, [refresh]),
  );

  function closeForm() {
    if (!submitting.current) {
      setMessage('');
      setForm('closed');
    }
  }

  async function send() {
    if (submitting.current) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setMessage('Enter a valid email address.');
      return;
    }
    if (!acknowledged) {
      setMessage('Confirm that your friend wants this invitation.');
      return;
    }

    if (pending.current?.email !== normalizedEmail) {
      pending.current = newInvitationAttempt(normalizedEmail);
    }
    submitting.current = true;
    setSending(true);
    setMessage('');
    try {
      const invitation = await createInvitation(pending.current);
      setSnapshot(previous =>
        previous.status === 'ready'
          ? {
              ...previous,
              invitations: [
                invitation,
                ...previous.invitations.filter(
                  item => item.id !== invitation.id,
                ),
              ],
            }
          : previous,
      );
      pending.current = undefined;
      setEmail('');
      setAcknowledged(false);
      setForm('success');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Try again.');
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  async function shareInvitation() {
    setMessage('');
    try {
      await Share.share({message: shareMessage});
    } catch {
      setMessage('Could not open sharing. Try again.');
    }
  }

  async function copyInvitation() {
    const result = await writeAndVerifyClipboard(shareMessage);
    setMessage(result.success ? 'Invitation copied.' : 'Could not copy the invitation. Try again.');
  }

  return (
    <>
      <SettingsPage title="Invite a friend and earn" onBack={navigation.goBack}>
        {snapshot.status === 'loading' && (
          <ActivityIndicator
            color={Theme.colors.orange}
            accessibilityLabel="Loading invitations"
          />
        )}
        {snapshot.status === 'disabled' && (
          <Text style={styles.body}>
            Invitations are currently unavailable.
          </Text>
        )}
        {snapshot.status === 'failed' && (
          <View style={styles.section}>
            <Text accessibilityLiveRegion="polite" style={styles.body}>
              Could not load invitations.
            </Text>
            <MorphicButton
              label="Try again"
              onPress={() => setRefresh(value => value + 1)}
            />
          </View>
        )}
        {snapshot.status === 'ready' && (
          <View style={styles.section}>
            <MorphicButton
              label="Invite a friend"
              onPress={() => setForm('invite')}
            />
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.heading}>
                Invitations
              </Text>
              {snapshot.invitations.length === 0 && (
                <Text style={styles.body}>No invitations yet.</Text>
              )}
              {snapshot.invitations.map(item => (
                <MorphicCard key={item.id} style={styles.card}>
                  <Text style={styles.heading}>{item.email}</Text>
                  <Text style={styles.body}>
                    {invitationStatus[item.status]}
                  </Text>
                  <Text style={styles.body}>
                    Created {formatDate(item.createdAt)} · Expires{' '}
                    {formatDate(item.expiresAt)}
                  </Text>
                </MorphicCard>
              ))}
            </View>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.heading}>
                Your offers
              </Text>
              {snapshot.offers.length === 0 && (
                <Text style={styles.body}>No offers yet.</Text>
              )}
              {snapshot.offers.map(offer => (
                <MorphicCard key={offer.id} style={styles.card}>
                  <Text style={styles.heading}>
                    {offer.kind === 'invitee'
                      ? 'Welcome offer'
                      : 'Invitation reward'}
                  </Text>
                  <Text style={styles.body}>
                    {offerStatus[offer.status]} · $
                    {(offer.offerRateMinor / 100).toFixed(2)} per 1,000 words
                  </Text>
                </MorphicCard>
              ))}
              <Text style={styles.body}>
                Use your offers in Humm on Windows or on the website.
              </Text>
            </View>
          </View>
        )}
      </SettingsPage>

      <Modal
        transparent
        animationType="fade"
        visible={form !== 'closed'}
        onRequestClose={closeForm}>
        <KeyboardAvoidingView behavior="height" style={styles.backdrop}>
          <View accessibilityViewIsModal style={styles.dialog}>
            {form === 'invite' ? (
              <>
                <Text accessibilityRole="header" style={styles.heading}>
                  Invite a friend
                </Text>
                <MorphicInput
                  label="Friend’s email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  maxLength={254}
                  editable={!sending}
                />
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{
                    checked: acknowledged,
                    disabled: sending,
                  }}
                  disabled={sending}
                  onPress={() => setAcknowledged(value => !value)}
                  style={styles.acknowledgement}>
                  <View style={styles.checkbox}>
                    {acknowledged && (
                      <Check size={16} color={Theme.colors.orange} />
                    )}
                  </View>
                  <Text style={styles.acknowledgementText}>
                    My friend wants this invitation.
                  </Text>
                </Pressable>
                <MorphicButton
                  label={sending ? 'Creating invitation' : 'Create invitation'}
                  disabled={sending}
                  onPress={send}
                />
              </>
            ) : (
              <>
                <View style={styles.successCelebration}>
                  <InviteConfettiCannon />
                  <View style={styles.successMark}>
                    <Check color="#D2EFB3" size={42} strokeWidth={2.7} />
                  </View>
                </View>
                <Text accessibilityRole="header" style={styles.heading}>
                  Invitation ready
                </Text>
                <Text style={styles.body}>
                  Share the link with your friend.
                </Text>
                <MorphicButton
                  label="Share invitation"
                  onPress={shareInvitation}
                />
                <MorphicButton
                  label="Copy invitation"
                  variant="ghost"
                  onPress={copyInvitation}
                />
              </>
            )}
            {message ? (
              <Text accessibilityLiveRegion="polite" style={styles.error}>
                {message}
              </Text>
            ) : null}
            <MorphicButton
              label={form === 'success' ? 'Done' : 'Cancel'}
              variant="ghost"
              disabled={sending}
              onPress={closeForm}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  section: {gap: Theme.spacing.lg},
  card: {gap: Theme.spacing.xs},
  heading: {
    color: Theme.colors.white,
    fontFamily: Theme.typography.interSemiBold,
    fontSize: 16,
  },
  body: {color: Theme.colors.textSecondary, fontFamily: Theme.typography.inter},
  error: {color: Theme.colors.error},
  backdrop: {
    flex: 1,
    backgroundColor: Theme.colors.overlay,
    justifyContent: 'center',
    padding: Theme.spacing.xl,
  },
  dialog: {
    gap: Theme.spacing.lg,
    backgroundColor: Theme.colors.surface,
    borderRadius: Theme.borderRadius.large,
    padding: Theme.spacing.xl,
  },
  successCelebration: {
    position: 'relative',
    alignSelf: 'center',
    width: 104,
    height: 104,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  successMark: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 1,
    borderColor: '#718E51',
    backgroundColor: '#2C3925',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#B1DC83',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 4,
  },
  acknowledgement: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Theme.spacing.sm,
    minHeight: 44,
  },
  acknowledgementText: {
    flex: 1,
    color: Theme.colors.white,
    fontFamily: Theme.typography.inter,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 5,
    borderColor: Theme.colors.textSecondary,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
