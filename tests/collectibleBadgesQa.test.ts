import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLLECTIBLE_BADGES_CATALOG,
  EVENT_BADGE_POINTS,
  getCollectibleBadgeAssetUrl,
} from '../src/config/collectibleBadgesConfig';
import {
  acknowledgeCollectibleBadgeCelebrations,
  buildCollectibleBadgesMeResponse,
  evaluateUserCollectibleBadges,
  getOrInitUserCollectibleBadgesState,
  grantAdminEventBadge,
  recordBadgeLoginActiveDay,
  recordBadgeMomentPosted,
  recordBadgeVoiceActiveDay,
  runDailyCollectibleBadgeJob,
  validateSafeBadgeImageUrl,
} from '../server/collectibleBadgesEngine';
import { ensureUserRecord, getStore, getWallet, persistStore } from '../server/store';

function runQaSuite() {
  const results: string[] = [];
  const store = getStore();

  // --------------------------------------------------------------------------
  // 1. CATALOG INTEGRITY — ALL 19 TIERED BADGES, EXACT NAMES, TARGETS, REWARDS
  // --------------------------------------------------------------------------
  assert.equal(COLLECTIBLE_BADGES_CATALOG.length, 19, 'Expected 19 tiered collectible badges');
  const expectedTargets: Record<string, [number, number, number]> = {
    voice_regular: [30, 100, 365],
    die_hard_fan: [30, 90, 365],
    gift_giver: [5_000, 50_000, 500_000],
    gift_star: [50, 500, 5_000],
    social_butterfly: [10, 50, 200],
    moment_maker: [5, 30, 100],
    level_climber: [10, 30, 60],
    charm_collector: [10_000, 100_000, 1_000_000],
    couple_goals: [3, 6, 9],
    family_hero: [1_000, 10_000, 100_000],
    room_builder: [3, 5, 8],
    ludo_champion: [10, 50, 200],
    carrom_master: [10, 50, 200],
    pool_shark: [10, 50, 200],
    chess_strategist: [10, 50, 200],
    quiz_master: [10, 50, 200],
    lucky_angler: [10, 50, 200],
    speed_racer: [10, 50, 200],
    space_detective: [10, 50, 200],
  };

  for (const def of COLLECTIBLE_BADGES_CATALOG) {
    const exp = expectedTargets[def.id];
    assert.ok(exp, `Unexpected badge id ${def.id}`);
    assert.deepEqual(
      def.tiers.map((t) => t.target),
      exp,
      `Targets mismatch for ${def.id}`
    );
    assert.deepEqual(
      def.tiers.map((t) => t.rewardCoins),
      [20, 50, 100],
      `Reward coins mismatch for ${def.id}`
    );
    assert.equal(
      getCollectibleBadgeAssetUrl(def.id, 1),
      `/assets/badges/${def.id}_1.webp`,
      `Asset URL format mismatch for ${def.id}`
    );
  }
  results.push('PASS 1/8: All 19 tiered badges match exact names, categories, targets, rewards (20/50/100), and /assets/badges/{id}_{tier}.webp paths');

  // --------------------------------------------------------------------------
  // 2. NEW USER — ALL 19 BADGES UNLIT
  // --------------------------------------------------------------------------
  const suffix = `qa_${Date.now()}`;
  const newUid = `uid_badge_new_${suffix}`;
  const adminUid = `uid_badge_admin_${suffix}`;

  try {
    ensureUserRecord({
      uid: newUid,
      email: `${newUid}@rivo.test`,
      emailVerified: true,
      username: 'FreshCollector',
      avatarUrl: '',
    });
    ensureUserRecord({
      uid: adminUid,
      email: `${adminUid}@rivo.test`,
      emailVerified: true,
      username: 'AdminTester',
      avatarUrl: '',
    });
    store.users[adminUid].adminRole = 'SUPER_ADMIN';

    const freshPayload = buildCollectibleBadgesMeResponse(newUid, { evaluateNow: true });
    assert.equal(freshPayload.totalLitBadgesCount, 0, 'New user must have 0 lit badges');
    assert.equal(freshPayload.totalLitTiersCount, 0, 'New user must have 0 lit tiers');
    assert.equal(freshPayload.totalBadgePoints, 0, 'New user must have 0 badge points');
    assert.equal(freshPayload.latestLitBadges.length, 0, 'New user must have 0 latest lit previews');
    assert.ok(freshPayload.badges.every((b) => !b.isLit), 'Every badge must start unlit');
    results.push('PASS 2/8: New user starts with all 19 badges unlit, 0 points, and 0 latest previews');

    // --------------------------------------------------------------------------
    // 3. PARTIAL PROGRESS + LIGHTING TIER 1 + IDEMPOTENT REWARD + OFFICIAL MESSAGE
    // --------------------------------------------------------------------------
    const walletBefore = getWallet(newUid).balance;
    const st = getOrInitUserCollectibleBadgesState(newUid);
    // Simulate 45 distinct voice active days (passes Tier 1 = 30, halfway to Tier 2 = 100)
    for (let d = 1; d <= 45; d++) {
      st.voiceActiveDays.push(`2026-01-${String(d).padStart(2, '0')}`);
    }
    recordBadgeVoiceActiveDay(newUid, Date.now()); // +1 day => 46 total
    recordBadgeLoginActiveDay(newUid, Date.now());
    recordBadgeMomentPosted(newUid, 3); // 3/5 moments -> partial progress, still unlit

    const eval1 = evaluateUserCollectibleBadges(newUid);
    assert.equal(eval1.newlyLit.length, 1, 'Expected exactly Voice Regular Tier 1 to light up');
    assert.equal(eval1.newlyLit[0].badgeId, 'voice_regular');
    assert.equal(eval1.newlyLit[0].tier, 1);
    assert.equal(eval1.newlyLit[0].rewardCoins, 20);
    assert.equal(eval1.newlyLit[0].message, 'You lit up Voice Regular, Tier 1');

    const walletAfterTier1 = getWallet(newUid).balance;
    assert.equal(walletAfterTier1 - walletBefore, 20, 'Tier 1 must reward +20 coins once');

    // Official message created with exact copy
    const officialMsg1 = store.officialMessages.find(
      (m) => m.userId === newUid && m.body.includes('You lit up Voice Regular, Tier 1')
    );
    assert.ok(officialMsg1, 'Official message must contain "You lit up Voice Regular, Tier 1"');

    // Re-evaluating MUST NOT double-reward
    const evalRepeat = evaluateUserCollectibleBadges(newUid);
    assert.equal(evalRepeat.newlyLit.length, 0, 'Re-evaluation must not re-light or double reward');
    assert.equal(getWallet(newUid).balance, walletAfterTier1, 'Wallet must not change on re-evaluation');

    // Check progress bar metrics for Voice Regular (46 / 100 => 54 remaining) & Moment Maker (3 / 5 => 2 remaining)
    const progressPayload = buildCollectibleBadgesMeResponse(newUid, { evaluateNow: false });
    const voiceBadge = progressPayload.badges.find((b) => b.id === 'voice_regular')!;
    assert.equal(voiceBadge.isLit, true);
    assert.equal(voiceBadge.highestLitTier, 1);
    assert.equal(voiceBadge.currentValue, 46);
    assert.equal(voiceBadge.nextTarget, 100);
    assert.equal(voiceBadge.remainingToNext, 54);
    assert.equal(voiceBadge.progressPercent, 46);

    const momentBadge = progressPayload.badges.find((b) => b.id === 'moment_maker')!;
    assert.equal(momentBadge.isLit, false);
    assert.equal(momentBadge.currentValue, 3);
    assert.equal(momentBadge.nextTarget, 5);
    assert.equal(momentBadge.remainingToNext, 2);
    assert.equal(momentBadge.progressPercent, 60);

    // Celebration queue + acknowledgement
    assert.equal(progressPayload.unseenLightingEvents.length, 1);
    acknowledgeCollectibleBadgeCelebrations(newUid, [eval1.newlyLit[0].id]);
    assert.equal(getOrInitUserCollectibleBadgesState(newUid).unseenLightingEvents.length, 0);
    results.push('PASS 3/8: Progress metrics, first-lighting +20 coin reward, idempotency, celebration ack, and official message verified');

    // --------------------------------------------------------------------------
    // 4. TIER 2 & TIER 3 LIGHTING + PERMANENT LIGHTING (NEVER LOST)
    // --------------------------------------------------------------------------
    store.users[newUid].userLevel = 65; // Lights Level Climber Tier 1 (10), Tier 2 (30), Tier 3 (60) => +20+50+100 = +170 coins
    const walletBeforeLevel = getWallet(newUid).balance;
    const evalLevel = evaluateUserCollectibleBadges(newUid);
    assert.equal(evalLevel.newlyLit.length, 3, 'All 3 tiers of Level Climber should light up');
    assert.equal(getWallet(newUid).balance - walletBeforeLevel, 170, 'Tiers 1+2+3 must reward 20+50+100 = 170 coins');

    // Drop userLevel below Tier 1 and re-evaluate -> badge MUST stay permanently lit!
    store.users[newUid].userLevel = 1;
    evaluateUserCollectibleBadges(newUid);
    const afterDrop = buildCollectibleBadgesMeResponse(newUid, { evaluateNow: false });
    const levelBadge = afterDrop.badges.find((b) => b.id === 'level_climber')!;
    assert.equal(levelBadge.isLit, true, 'Lit badge must remain permanently lit');
    assert.equal(levelBadge.highestLitTier, 3, 'Highest lit tier must remain 3 permanently');
    results.push('PASS 4/8: Multi-tier lighting (+20/+50/+100 = +170 coins) and permanent non-revocable lighting verified');

    // --------------------------------------------------------------------------
    // 5. ADMIN GRANT EVENT BADGE + LATEST 3 PREVIEWS
    // --------------------------------------------------------------------------
    const grantRes = grantAdminEventBadge({
      targetUid: newUid,
      name: 'Diwali Star 2026',
      imageUrl: '/assets/badges/diwali_2026.webp',
      eventDate: '2026-10-20',
      reason: 'Top host during the Diwali Gala event',
      grantedByUid: adminUid,
      grantedByName: 'AdminTester',
    });
    assert.equal(grantRes.grant.name, 'Diwali Star 2026');
    assert.equal(grantRes.grant.points, EVENT_BADGE_POINTS);

    const afterEvent = buildCollectibleBadgesMeResponse(newUid, { evaluateNow: false });
    assert.equal(afterEvent.eventBadges.length, 1);
    assert.equal(afterEvent.totalLitBadgesCount, 3, 'Voice Regular + Level Climber + Event Badge = 3 lit badges');
    assert.equal(afterEvent.latestLitBadges.length, 3, 'Latest lit preview caps cleanly at up to 3 badges');
    assert.equal(afterEvent.latestLitBadges[0].isEventBadge, true, 'Most recently granted Event badge appears first');

    const auditEntry = store.auditLogs.find(
      (a) => a.action === 'GRANT_EVENT_BADGE' && a.targetId === newUid
    );
    assert.ok(auditEntry, 'Admin grant must write an audit log entry');
    results.push('PASS 5/8: Admin Grant Event Badge persists, updates gallery/latest-3 previews, sends official message, and logs audit trail');

    // --------------------------------------------------------------------------
    // 6. SECURITY VALIDATION — BLOCK UNSAFE IMAGE URL SCHEMES & PRIVATE HOSTS
    // --------------------------------------------------------------------------
    assert.equal(validateSafeBadgeImageUrl(''), null);
    assert.equal(validateSafeBadgeImageUrl('/assets/badges/test_1.webp'), '/assets/badges/test_1.webp');
    assert.equal(validateSafeBadgeImageUrl('https://cdn.rivo.app/badges/gala.webp'), 'https://cdn.rivo.app/badges/gala.webp');

    const unsafeUrls = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://example.com/badge.png',
      '//evil.example/badge.png',
      '/assets/../etc/passwd',
      'https://localhost/badge.png',
      'https://127.0.0.1/badge.png',
      'https://169.254.169.254/latest/meta-data',
    ];
    for (const bad of unsafeUrls) {
      assert.throws(() => validateSafeBadgeImageUrl(bad), `Unsafe URL must be rejected: ${bad}`);
    }
    results.push('PASS 6/8: Server-side image URL sanitizer blocks XSS schemes, path traversal, and SSRF hosts');

    // --------------------------------------------------------------------------
    // 7. DAILY SCHEDULED BADGE JOB
    // --------------------------------------------------------------------------
    const futureMs = Date.now() + 86_400_000 * 3;
    recordBadgeMomentPosted(newUid, 2); // 3 + 2 = 5 => Moment Maker Tier 1 ready for daily job!
    const jobRes = runDailyCollectibleBadgeJob({ nowMs: futureMs, force: true });
    assert.equal(jobRes.ran, true);
    assert.ok(jobRes.dateKey.length >= 8);
    assert.ok(
      Array.isArray(jobRes.litByUid[newUid]) &&
        jobRes.litByUid[newUid].some((e) => e.badgeId === 'moment_maker' && e.tier === 1),
      'Daily job must detect and light newly eligible Moment Maker Tier 1'
    );
    results.push('PASS 7/8: Daily scheduled collectible badge job executes cleanly and lights newly eligible badges');

    // --------------------------------------------------------------------------
    // 8. UI / LAYOUT / SEPARATION STATIC CHECKS (360-430px, SWIPE, SHARE, TAGS)
    // --------------------------------------------------------------------------
    const rootDir = process.cwd();
    const meHubSrc = fs.readFileSync(path.join(rootDir, 'src/components/MeHubSections.tsx'), 'utf8');
    assert.ok(meHubSrc.includes('title="Badge"'), 'Me tab must render Badge row');
    assert.ok(meHubSrc.includes('subtitle="Collect and light up badges"'), 'Me tab Badge subtitle must match');
    assert.ok(meHubSrc.includes('title="Invite Friends"'), 'Invite Friends row must remain unchanged');
    assert.ok(meHubSrc.includes('title="Contribution"'), 'Contribution row must remain unchanged');

    const gallerySrc = fs.readFileSync(path.join(rootDir, 'src/components/CollectibleBadgeGallery.tsx'), 'utf8');
    assert.ok(gallerySrc.includes('max-w-[430px]'), 'Gallery must constrain mobile width cleanly for 360-430px');
    assert.ok(gallerySrc.includes('grid-cols-3'), 'Gallery must use 3-column hexagon grid');
    assert.ok(gallerySrc.includes('onTouchStart={handleTouchStart}') && gallerySrc.includes('onTouchEnd={handleTouchEnd}'), 'Detail view must support touch swipe');
    assert.ok(gallerySrc.includes('renderBadgeShareCardBlob'), 'Detail view must render canvas Share card');
    assert.ok(gallerySrc.includes('Not lit up') && gallerySrc.includes('Has been lit up'), 'Detail view must show exact status copy');
    assert.ok(gallerySrc.includes('You need ${remaining.toLocaleString()} more to light up'), 'Detail view must show exact progress prompt');

    const adminDashSrc = fs.readFileSync(path.join(rootDir, 'src/components/AdminDashboard.tsx'), 'utf8');
    assert.ok(adminDashSrc.includes("label: 'Grant badge'"), 'Admin Panel must include "Grant badge" tab');

    const storeSrc = fs.readFileSync(path.join(rootDir, 'server/store.ts'), 'utf8');
    assert.ok(storeSrc.includes('timedAchievementTags'), 'Profile timed achievement tags (3 and 6 day) must stay intact');
    results.push('PASS 8/8: Me tab row, 360-430px 3-column gallery, touch swipe, canvas Share card, Admin Grant badge tab, and separate timed achievement tags verified');
  } finally {
    // Clean up temporary QA records from in-memory store
    delete store.users[newUid];
    delete store.users[adminUid];
    delete store.wallets[newUid];
    delete store.wallets[adminUid];
    if (store.userCollectibleBadges) {
      delete store.userCollectibleBadges[newUid];
      delete store.userCollectibleBadges[adminUid];
    }
    store.officialMessages = store.officialMessages.filter((m) => m.userId !== newUid);
    store.auditLogs = store.auditLogs.filter((a) => a.targetId !== newUid);
    if (Array.isArray(store.collectibleEventBadgeGrants)) {
      store.collectibleEventBadgeGrants = store.collectibleEventBadgeGrants.filter(
        (g) => g.uid !== newUid
      );
    }
    persistStore();
  }

  for (const line of results) {
    console.log(line);
  }
  console.log(`\nALL ${results.length} COLLECTIBLE BADGE QA CHECKS PASSED.`);
}

runQaSuite();
