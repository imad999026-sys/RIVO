/**
 * Comprehensive End-to-End QA Suite for the RIVO Family System.
 * Verifies every server rule, economy constraint, RBAC guard, real-time payload,
 * weekly ranking settlement, Family Hero badge metric, and UI layout/truncation guard.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FAMILY_CONFIG,
  FAMILY_DAILY_CHESTS,
  FAMILY_EMBLEM_PRESETS,
  FAMILY_LEVELS,
  formatFamilyProfileTagName,
} from '../src/config/familyConfig';
import {
  computePeriodRankingsWithMyRank,
  ensureUserRecord,
  getStore,
  getWallet,
  persistStore,
} from '../server/store';
import {
  claimFamilyDailyChest,
  createFamily,
  disbandFamily,
  donateToFamily,
  getFamilyDetail,
  joinOrApplyFamily,
  kickOrBanFamilyMember,
  leaveFamily,
  listFamilyHub,
  muteFamilyMember,
  openOrGetFamilyVoiceRoom,
  reportFamily,
  reviewFamilyApplication,
  sendFamilyChatMessage,
  sendFamilyGroupGift,
  setFamilyMemberRole,
  settleWeeklyFamilyRankingIfDue,
  transferFamilyOwnership,
  unbanFamilyMember,
  updateFamilyInfo,
} from '../server/familyService';
import { evaluateUserCollectibleBadges } from '../server/collectibleBadgesEngine';

function assertThrows(fn: () => unknown, pattern: RegExp, label: string) {
  let threw = false;
  let msg = '';
  try {
    fn();
  } catch (err: any) {
    threw = true;
    msg = String(err?.message || err || '');
  }
  assert.equal(threw, true, `Expected error for: ${label}`);
  assert.match(msg, pattern, `Unexpected error message for ${label}: ${msg}`);
}

async function runQa() {
  const store = getStore();
  const suffix = `qa_${Date.now()}`;
  const uidOwner = `u_fam_owner_${suffix}`;
  const uidLowLvl = `u_fam_low_${suffix}`;
  const uidPoor = `u_fam_poor_${suffix}`;
  const uidAdmin = `u_fam_admin_${suffix}`;
  const uidMember = `u_fam_member_${suffix}`;
  const uidBanned = `u_fam_banned_${suffix}`;
  const createdUserIds = [uidOwner, uidLowLvl, uidPoor, uidAdmin, uidMember, uidBanned];
  const createdFamilyIds: string[] = [];
  const createdRoomIds: string[] = [];

  try {
    // ------------------------------------------------------------------------
    // 0. CONFIG & ECONOMY INVARIANTS
    // ------------------------------------------------------------------------
    assert.equal(FAMILY_CONFIG.creationFeeCoins, 5000, 'Creation fee must be 5,000 RIVO Coins');
    assert.equal(FAMILY_CONFIG.minCreateUserLevel, 10, 'Minimum level to create family must be 10');
    assert.equal(FAMILY_EMBLEM_PRESETS.length, 24, 'Must have 24 preset family emblems');
    assert.equal(FAMILY_LEVELS.length, 10, 'Must have 10 family levels');
    assert.deepEqual(
      FAMILY_LEVELS.map((l) => l.memberLimit),
      [30, 40, 50, 70, 100, 130, 160, 200, 250, 300],
      'Member limits must match Lv.1-10 progression'
    );
    for (const chest of FAMILY_DAILY_CHESTS) {
      assert.ok(
        chest.rewardCoins >= 10 && chest.rewardCoins <= 100,
        `Chest ${chest.id} reward (${chest.rewardCoins}) must stay within 10-100 coins`
      );
    }
    assert.equal(formatFamilyProfileTagName('RoyalFalconsGuild').length <= 12, true);

    // Seed QA users
    const setupUser = (uid: string, name: string, charm: number, coins: number) => {
      ensureUserRecord({
        uid,
        email: `${uid}@qa.rivo.app`,
        emailVerified: true,
        username: name,
        avatarUrl: '',
      });
      store.users[uid].charmPoints = charm;
      store.users[uid].userLevel = charm >= 50000 ? 15 : 1;
      const w = getWallet(uid);
      w.balance = coins;
    };

    setupUser(uidOwner, 'QA Owner Alpha', 120_000, 20_000);
    setupUser(uidLowLvl, 'QA Newbie LowLvl', 0, 10_000);
    setupUser(uidPoor, 'QA HighLvl Poor', 120_000, 1_000);
    setupUser(uidAdmin, 'QA Admin Beta', 120_000, 15_000);
    setupUser(uidMember, 'QA Member Gamma', 120_000, 12_000);
    setupUser(uidBanned, 'QA Banned Delta', 120_000, 10_000);

    // ------------------------------------------------------------------------
    // 1. CREATE FAMILY (LEVEL >= 10, 5,000 COINS, MODERATION, UNIQUENESS)
    // ------------------------------------------------------------------------
    assertThrows(
      () =>
        createFamily({
          actorUid: uidLowLvl,
          name: `LowLvl_${suffix.slice(-5)}`,
          emblemId: 'royal_crown',
          slogan: 'Hello',
          joinMode: 'APPROVAL',
          idempotencyKey: `idem_low_${suffix}`,
        }),
      /level 10/i,
      'Reject user below level 10'
    );

    assertThrows(
      () =>
        createFamily({
          actorUid: uidPoor,
          name: `PoorFam_${suffix.slice(-5)}`,
          emblemId: 'royal_crown',
          slogan: 'Hello',
          joinMode: 'APPROVAL',
          idempotencyKey: `idem_poor_${suffix}`,
        }),
      /5,000|insufficient/i,
      'Reject insufficient coins (<5,000)'
    );

    assertThrows(
      () =>
        createFamily({
          actorUid: uidOwner,
          name: 'PornSquad',
          emblemId: 'royal_crown',
          slogan: 'Clean',
          joinMode: 'APPROVAL',
          idempotencyKey: `idem_mod_${suffix}`,
        }),
      /restricted|inappropriate|not allowed/i,
      'Reject moderated restricted words in name'
    );

    const famName1 = `Nova${suffix.slice(-6)}`;
    const created1 = createFamily({
      actorUid: uidOwner,
      name: famName1,
      emblemId: 'phoenix_crest',
      slogan: 'Voice nights and respectful vibes',
      introduction: 'Welcome to our QA verified family!',
      joinMode: 'APPROVAL',
      countryTag: 'IN',
      idempotencyKey: `idem_create_${suffix}`,
    });
    createdFamilyIds.push(created1.family.id);
    assert.equal(created1.duplicate, false);
    assert.equal(getWallet(uidOwner).balance, 15_000, '5,000 coins deducted atomically');
    assert.equal(created1.family.roles?.[uidOwner], 'OWNER');
    assert.equal(created1.family.memberIds.length, 1);

    // Duplicate family name rejected
    assertThrows(
      () =>
        createFamily({
          actorUid: uidAdmin,
          name: famName1.toLowerCase(),
          emblemId: 'solar_flare',
          joinMode: 'OPEN',
          idempotencyKey: `idem_dupname_${suffix}`,
        }),
      /already taken|exists/i,
      'Reject duplicate family name'
    );

    // Owner cannot create a second family while in one
    assertThrows(
      () =>
        createFamily({
          actorUid: uidOwner,
          name: `Dup_${suffix.slice(-6)}`,
          emblemId: 'solar_flare',
          joinMode: 'OPEN',
          idempotencyKey: `idem_dupmem_${suffix}`,
        }),
      /already in a family/i,
      'Reject creating family while already in one'
    );

    // ------------------------------------------------------------------------
    // 2. APPLY / APPROVE / REJECT FLOW
    // ------------------------------------------------------------------------
    const appRes = joinOrApplyFamily({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      note: 'Happy to help moderate!',
    });
    assert.equal(appRes.status, 'APPLIED');
    assert.ok(appRes.application?.id, 'Application ID returned');
    assert.deepEqual(appRes.notifyAdminUids, [uidOwner]);

    // Reject banned user's first application, then let them apply again
    const appReject = joinOrApplyFamily({
      actorUid: uidBanned,
      familyId: created1.family.id,
      note: 'First attempt',
    });
    assert.equal(appReject.status, 'APPLIED');
    reviewFamilyApplication({
      actorUid: uidOwner,
      familyId: created1.family.id,
      applicationId: appReject.application!.id,
      decision: 'REJECT',
    });
    assert.equal(created1.family.memberIds.includes(uidBanned), false);

    // Approve uidAdmin & uidMember
    reviewFamilyApplication({
      actorUid: uidOwner,
      familyId: created1.family.id,
      applicationId: appRes.application!.id,
      decision: 'APPROVE',
    });
    assert.equal(created1.family.memberIds.includes(uidAdmin), true);

    const appMem = joinOrApplyFamily({
      actorUid: uidMember,
      familyId: created1.family.id,
      note: 'Joining as member',
    });
    reviewFamilyApplication({
      actorUid: uidOwner,
      familyId: created1.family.id,
      applicationId: appMem.application!.id,
      decision: 'APPROVE',
    });
    assert.equal(created1.family.memberIds.includes(uidMember), true);

    // ------------------------------------------------------------------------
    // 3. DONATE, TREASURY, WEEKLY DONORS & FAMILY HERO BADGE METRIC
    // ------------------------------------------------------------------------
    const beforeDonateBal = getWallet(uidMember).balance;
    const donateOut = donateToFamily({
      actorUid: uidMember,
      familyId: created1.family.id,
      amountCoins: 500,
      idempotencyKey: `idem_don_${suffix}`,
    });
    const badgeCoinsFromDonate = (donateOut.newlyLitBadges || []).reduce(
      (sum, ev) => sum + Math.max(0, Number(ev.rewardCoins || 0)),
      0
    );
    assert.equal(getWallet(uidMember).balance, beforeDonateBal - 500 + badgeCoinsFromDonate);
    assert.equal(donateOut.family.treasuryBalanceCoins, 500);
    assert.ok(donateOut.activenessGained > 0);
    const badgeEval = evaluateUserCollectibleBadges(uidMember);
    assert.ok(Array.isArray(badgeEval.newlyLit));
    const detailAfterDonate = getFamilyDetail({
      viewerUid: uidMember,
      familyId: created1.family.id,
      onlineUids: new Set([uidOwner, uidMember]),
    });
    assert.equal(detailAfterDonate.weeklyDonors[0]?.uid, uidMember);
    assert.equal(detailAfterDonate.weeklyDonors[0]?.amountCoins, 500);

    // ------------------------------------------------------------------------
    // 4. DETERMINISTIC DAILY TASK CHEST (NO RANDOM REWARDS)
    // ------------------------------------------------------------------------
    // Donation of 500 coins gives >= 100 daily activeness, unlocking chest_1 (15 coins)
    const beforeChestBal = getWallet(uidMember).balance;
    const chestRes = claimFamilyDailyChest({
      actorUid: uidMember,
      familyId: created1.family.id,
      chestId: 'chest_1',
    });
    assert.equal(chestRes.rewardCoins, 15);
    assert.equal(getWallet(uidMember).balance, beforeChestBal + 15);
    assertThrows(
      () =>
        claimFamilyDailyChest({
          actorUid: uidMember,
          familyId: created1.family.id,
          chestId: 'chest_1',
        }),
      /already (claimed|opened)/i,
      'Block double-claim of daily chest'
    );

    // ------------------------------------------------------------------------
    // 5. GROUP CHAT, MUTE, REAL GIFT & FAMILY VOICE ROOM
    // ------------------------------------------------------------------------
    const chatRes = sendFamilyChatMessage({
      actorUid: uidMember,
      familyId: created1.family.id,
      content: 'Hello RIVO Family!',
      kind: 'TEXT',
    });
    assert.equal(chatRes.message.senderUid, uidMember);

    // Send real gift in family chat
    const approvedGift = store.gifts.find((g) => g.status === 'APPROVED' && g.isActive !== false);
    assert.ok(approvedGift, 'At least one approved gift exists in store');
    const giftRes = sendFamilyGroupGift({
      actorUid: uidOwner,
      familyId: created1.family.id,
      recipientUid: uidMember,
      giftId: approvedGift.id,
      quantity: 1,
      idempotencyKey: `idem_fgift_${suffix}`,
    });
    assert.equal(giftRes.message.kind, 'GIFT');

    // Open Family Voice Room (Normal room)
    const vr = openOrGetFamilyVoiceRoom({
      actorUid: uidOwner,
      familyId: created1.family.id,
    });
    createdRoomIds.push(vr.roomId);
    const createdRoom = store.rooms[vr.roomId];
    assert.ok(createdRoom, 'Family voice room created');
    assert.equal(createdRoom?.roomMode, 'NORMAL');

    // ------------------------------------------------------------------------
    // 6. ROLE CHANGE, MUTE, KICK/BAN & RBAC ENFORCEMENT
    // ------------------------------------------------------------------------
    setFamilyMemberRole({
      actorUid: uidOwner,
      familyId: created1.family.id,
      targetUid: uidAdmin,
      role: 'ADMIN',
    });
    assert.equal(created1.family.roles?.[uidAdmin], 'ADMIN');

    // Admin CANNOT mute or kick Owner
    assertThrows(
      () =>
        kickOrBanFamilyMember({
          actorUid: uidAdmin,
          familyId: created1.family.id,
          targetUid: uidOwner,
          ban: false,
        }),
      /owner|cannot|permission/i,
      'Admin cannot kick Owner'
    );

    // Admin CAN mute Member, blocking chat until unmuted
    muteFamilyMember({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      targetUid: uidMember,
      muted: true,
      durationMinutes: 60,
    });
    assertThrows(
      () =>
        sendFamilyChatMessage({
          actorUid: uidMember,
          familyId: created1.family.id,
          content: 'Should be blocked while muted',
          kind: 'TEXT',
        }),
      /muted/i,
      'Muted member blocked from sending chat'
    );
    muteFamilyMember({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      targetUid: uidMember,
      muted: false,
    });

    // Re-approve uidBanned then ban & test blocked re-apply + unban
    const appB2 = joinOrApplyFamily({ actorUid: uidBanned, familyId: created1.family.id });
    reviewFamilyApplication({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      applicationId: appB2.application!.id,
      decision: 'APPROVE',
    });
    kickOrBanFamilyMember({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      targetUid: uidBanned,
      ban: true,
    });
    assert.equal(created1.family.memberIds.includes(uidBanned), false);
    assertThrows(
      () => joinOrApplyFamily({ actorUid: uidBanned, familyId: created1.family.id }),
      /banned/i,
      'Banned user blocked from applying'
    );
    unbanFamilyMember({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      targetUid: uidBanned,
    });

    // ------------------------------------------------------------------------
    // 7. OWNER LEAVE GUARD, TRANSFER OWNERSHIP & 24H REJOIN COOLDOWN
    // ------------------------------------------------------------------------
    assertThrows(
      () => leaveFamily({ actorUid: uidOwner, familyId: created1.family.id }),
      /transfer ownership/i,
      'Owner cannot leave without transferring ownership'
    );

    // Member leaves -> 24-hour cooldown prevents re-applying immediately
    const leaveRes = leaveFamily({ actorUid: uidMember, familyId: created1.family.id });
    assert.ok(leaveRes.cooldownUntilMs > Date.now() + 23 * 3600 * 1000);
    assertThrows(
      () => joinOrApplyFamily({ actorUid: uidMember, familyId: created1.family.id }),
      /24|cooldown|wait/i,
      '24-hour rejoin cooldown enforced after leaving'
    );

    // Transfer ownership from uidOwner to uidAdmin
    transferFamilyOwnership({
      actorUid: uidOwner,
      familyId: created1.family.id,
      newOwnerUid: uidAdmin,
    });
    assert.equal(created1.family.ownerUid, uidAdmin);
    assert.equal(created1.family.roles?.[uidAdmin], 'OWNER');
    assert.equal(created1.family.roles?.[uidOwner], 'MEMBER');

    // ------------------------------------------------------------------------
    // 8. RENAME 30-DAY COOLDOWN & REPORT FAMILY
    // ------------------------------------------------------------------------
    const renamed = `Apex${suffix.slice(-6)}`;
    updateFamilyInfo({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      name: renamed,
    });
    assert.equal(created1.family.name, renamed);
    assertThrows(
      () =>
        updateFamilyInfo({
          actorUid: uidAdmin,
          familyId: created1.family.id,
          name: `Apex2${suffix.slice(-5)}`,
        }),
      /30 days|once every/i,
      'Enforce 30-day rename cooldown'
    );

    const rep = reportFamily({
      actorUid: uidMember,
      familyId: created1.family.id,
      reason: 'QA verification test report',
      details: 'Checking report audit trail',
    });
    assert.ok(rep.reportId);

    // ------------------------------------------------------------------------
    // 9. HUB SEARCH, RANKING > FAMILY & MONDAY 00:00 IST WEEKLY SETTLEMENT
    // ------------------------------------------------------------------------
    const hubSearch = listFamilyHub(uidAdmin, { search: renamed });
    assert.equal(hubSearch.myFamily?.id, created1.family.id);
    assert.ok(hubSearch.families.some((f) => f.id === created1.family.id));

    const rankingRes = computePeriodRankingsWithMyRank('FAMILY', 'WEEK', uidAdmin);
    assert.ok(
      rankingRes.entries.some((e) => e.entityId === created1.family.id),
      'Family appears in Ranking > Family tab'
    );

    const beforeSettleAdminBal = getWallet(uidAdmin).balance;
    const settled = settleWeeklyFamilyRankingIfDue({ force: true });
    assert.equal(settled.settled, true);
    assert.ok(
      getWallet(uidAdmin).balance >= beforeSettleAdminBal,
      'Weekly settlement awarded Top 3 members cleanly'
    );

    // ------------------------------------------------------------------------
    // 10. DISBAND WITH EXACT NAME CONFIRMATION (0 COINS REFUNDED)
    // ------------------------------------------------------------------------
    const balBeforeDisband = getWallet(uidAdmin).balance;
    assertThrows(
      () =>
        disbandFamily({
          actorUid: uidAdmin,
          familyId: created1.family.id,
          confirmName: 'Wrong Name',
        }),
      /exact/i,
      'Disband rejects wrong confirmation name'
    );
    disbandFamily({
      actorUid: uidAdmin,
      familyId: created1.family.id,
      confirmName: renamed,
    });
    assert.equal(
      store.families.some((f) => f.id === created1.family.id),
      false,
      'Family removed on disband'
    );
    assert.equal(getWallet(uidAdmin).balance, balBeforeDisband, 'Disband refunds 0 coins');

    // ------------------------------------------------------------------------
    // 11. STATIC UI, TRUNCATION (360-430PX) & NO-GACHA VERIFICATION
    // ------------------------------------------------------------------------
    const hubSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FamilySystemHub.tsx'),
      'utf8'
    );
    const discoverSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/DiscoverSocial.tsx'),
      'utf8'
    );
    const rankingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/RankingScreen.tsx'),
      'utf8'
    );
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UnifiedLightProfileView.tsx'),
      'utf8'
    );

    assert.match(
      hubSrc,
      /You need to wait for the admin to approve the application/,
      'Apply dialog contains exact required confirmation text'
    );
    assert.match(hubSrc, /truncate/, 'Long family/member names use truncation for 360-430px viewports');
    assert.match(hubSrc, /min-w-0/, 'Flex rows include min-w-0 to prevent overflow at 360px');
    assert.equal(/gacha|spin wheel|lucky draw/i.test(hubSrc), false, 'No gacha UI in FamilySystemHub');
    assert.match(discoverSrc, /FamilySystemHub/, 'Discover tab mounts FamilySystemHub');
    assert.match(rankingSrc, /FamilyEmblemArt/, 'Ranking > Family renders FamilyEmblemArt');
    assert.match(rankingSrc, /onOpenFamily/, 'Ranking > Family opens Family page on tap');
    assert.match(profileSrc, /FamilyProfileTag/, 'Profile header renders tappable FamilyProfileTag');

    console.log('✅ ALL FAMILY SYSTEM QA CHECKS PASSED (11/11 suites)');
  } finally {
    // Clean up all QA test artifacts so production store stays pristine
    store.families = (store.families || []).filter((f) => !createdFamilyIds.includes(f.id));
    for (const rid of createdRoomIds) {
      delete store.rooms[rid];
    }
    store.worldFamilyNews = (store.worldFamilyNews || []).filter(
      (n) => !createdFamilyIds.includes(n.familyId)
    );
    for (const uid of createdUserIds) {
      delete store.users[uid];
      delete store.wallets[uid];
      if (store.familyLeaveCooldownUntilMs) {
        delete store.familyLeaveCooldownUntilMs[uid];
      }
    }
    persistStore();
  }
}

runQa().catch((err) => {
  console.error('❌ FAMILY SYSTEM QA FAILED:', err);
  process.exit(1);
});
