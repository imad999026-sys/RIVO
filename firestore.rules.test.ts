/**
 * RIVO Firestore Security Rules Verification Suite (Dirty Dozen Adversarial Tests)
 *
 * Run against the Firebase Emulator Suite (`firebase emulators:exec "npx tsx firestore.rules.test.ts"`)
 * after installing `@firebase/rules-unit-testing` in a CI or local emulator environment.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: { uid: string; email: string; email_verified: boolean };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'PII Snooping on another user private doc',
    operation: 'get',
    path: 'users/victim_1/private/account',
    actor: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified admin email spoof',
    operation: 'create',
    path: 'admin_roles/attacker_1',
    actor: { uid: 'attacker_1', email: 'i43644464@gmail.com', email_verified: false },
    payload: { uid: 'attacker_1', role: 'SUPER_ADMIN', assignedBy: 'attacker_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'VIP and Charm self-inflation on profile create',
    operation: 'create',
    path: 'users/attacker_1',
    actor: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'attacker_1',
      rivoId: 'RV-123456',
      username: 'Spoofer',
      vipLevel: 15,
      charmPoints: 999999,
      userLevel: 99,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection (isAdmin: true) on profile update',
    operation: 'update',
    path: 'users/attacker_1',
    actor: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    payload: { bio: 'legit', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Non-admin self-granting SUPER_ADMIN role',
    operation: 'create',
    path: 'admin_roles/attacker_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: { uid: 'attacker_1', role: 'SUPER_ADMIN', assignedBy: 'attacker_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path variable ID poisoning with invalid characters',
    operation: 'create',
    path: 'moments/invalid$id!@#',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: { authorId: 'attacker_1', content: 'test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Identity spoofing in Direct Message senderId',
    operation: 'create',
    path: 'direct_messages/msg_spoof_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: {
      threadId: 'victim_1__target_2',
      senderId: 'victim_1',
      receiverId: 'target_2',
      messageType: 'TEXT',
      content: 'Forged message',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-user Direct Message scraping',
    operation: 'get',
    path: 'direct_messages/private_msg_between_others',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Non-member community chat message injection',
    operation: 'create',
    path: 'communities/comm_1/messages/msg_1',
    actor: { uid: 'outsider_1', email: 'outsider@example.com', email_verified: true },
    payload: {
      communityId: 'comm_1',
      senderId: 'outsider_1',
      senderName: 'Outsider',
      content: 'Unauthorized message',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal state bypass on REJECTED relationship',
    operation: 'update',
    path: 'relationships/rel_rejected_1',
    actor: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: { status: 'ACTIVE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Backdated createdAt timestamp forgery',
    operation: 'create',
    path: 'moments/moment_backdate_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: {
      authorId: 'attacker_1',
      authorName: 'Attacker',
      content: 'Fake time',
      mediaType: 'NONE',
      isStory: false,
      likesCount: 0,
      commentsCount: 0,
      visibility: 'PUBLIC',
      createdAt: new Date('2020-01-01T00:00:00Z'),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value poisoning oversized bio string',
    operation: 'update',
    path: 'users/attacker_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: { bio: 'A'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Client self-editing coins and charmReceived on profile update',
    operation: 'update',
    path: 'users/attacker_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: { coins: 999999, charmReceived: 999999, userLevel: 100 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Client forging giftTransactions receipt directly',
    operation: 'create',
    path: 'giftTransactions/gtx_fake_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: {
      senderId: 'attacker_1',
      receiverId: 'attacker_1',
      giftId: 'gift_rose',
      quantity: 99,
      coins: 0,
      charm: 999999,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Non-admin tampering with gifts catalog pricing',
    operation: 'update',
    path: 'gifts/gift_rose',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: { price: 0, charmValue: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Cross-user safety report snooping',
    operation: 'get',
    path: 'reports/rep_other_user_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 17,
    name: 'SUPPORT_STAFF blocked from reading/modifying sensitive wallets',
    operation: 'get',
    path: 'wallets/victim_1',
    actor: { uid: 'support_1', email: 'support@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 18,
    name: 'Notification with mismatched recipientId field instead of userId',
    operation: 'create',
    path: 'notifications/notif_bad_1',
    actor: { uid: 'attacker_1', email: 'user@example.com', email_verified: true },
    payload: {
      recipientId: 'victim_1',
      type: 'SYSTEM',
      title: 'Fake Alert',
      body: 'Bad schema',
      isRead: false,
    },
    expected: 'PERMISSION_DENIED',
  },
];
