import assert from 'node:assert/strict';

import {
  createUserGameRoom,
  fillPracticeBotsInUserGameRoom,
  getLiveGameOnlineCounts,
  joinUserGameRoom,
  kickPlayerFromGameRoom,
  needsPracticeBotTurn,
  processUserGameAction,
  serializeGameRoomForUser,
  startUserGameRoom,
  toggleGameRoomLock,
  toggleGameRoomVoice,
  transferGameRoomHost,
  updateGameRoomSettings,
  useKartRaceItem,
} from '../server/gameRoomsService';
import {
  createChessState,
  executeChessMove,
  getLiveChessRemainingClocks,
} from '../server/chessEngine';
import { createCarromState, simulateCarromShot } from '../server/carromEngine';
import { getStore, getWallet } from '../server/store';
import {
  PLAY_TOGETHER_GAMES,
  QUIZ_BATTLE_QUESTIONS,
} from '../src/config/gamesConfig';
import type { RivoUserRecord } from '../src/types/rivo';

function seedUser(uid: string, username: string, balance = 10_000): RivoUserRecord {
  const now = new Date().toISOString();
  const store = getStore();
  const user: RivoUserRecord = {
    uid,
    rivoId: `RV-${uid.toUpperCase()}`,
    email: `${uid}@gmail.com`,
    emailVerified: true,
    username,
    avatarUrl: 'https://example.com/a.png',
    coverImageUrl: '',
    bio: '',
    signature: '',
    gender: 'UNDISCLOSED',
    countryCode: 'IN',
    countryName: 'India',
    frameId: 'default',
    nameColor: '#FFFFFF',
    backgroundId: 'obsidian',
    entranceEffectId: 'none',
    ownedCosmetics: ['default', 'obsidian', 'none'],
    vipLevel: 0,
    vipPoints: 0,
    vipCoinRemainder: 0,
    vipStartedAt: null,
    vipExpiresAt: null,
    vipSubscriptionStatus: 'NONE',
    vipActivePlanId: null,
    charmPoints: 0,
    charmTier: 'STAR',
    charmLevel: 1,
    guardPoints: 0,
    userLevel: 1,
    levelPoints: 0,
    userLevelPoints: 0,
    levelCoinRemainder: 0,
    followersCount: 0,
    followingCount: 0,
    giftsReceivedCount: 0,
    achievements: [],
    privacyAllowMessages: true,
    privacyShowRelationships: true,
    privacyShowMoments: true,
    privacyOnlineVisible: true,
    status: 'ACTIVE',
    isOnline: true,
    activeMarriageId: null,
    ownedRingIds: [],
    adminRole: null,
    createdAt: now,
    updatedAt: now,
  };
  store.users[uid] = user;
  store.wallets[uid] = {
    uid,
    balance,
    totalRecharged: balance,
    totalSpent: 0,
    updatedAt: now,
  };
  return user;
}

async function run() {
  const store = getStore();
  const p1 = seedUser('mp_u1', 'AlphaPlayer', 5000);
  const p2 = seedUser('mp_u2', 'BravoPlayer', 5000);
  const p3 = seedUser('mp_u3', 'CharliePlayer', 5000);
  const p4 = seedUser('mp_u4', 'DeltaPlayer', 5000);

  // 1. Verify all 8 games exist and online counts reflect zero fake numbers
  assert.equal(PLAY_TOGETHER_GAMES.length, 8);
  const counts = getLiveGameOnlineCounts();
  for (const g of PLAY_TOGETHER_GAMES) {
    assert.equal(typeof counts[g.id], 'number');
    assert.equal(counts[g.id], 0, `Expected 0 real players initially for ${g.id}`);
  }

  // 2. Verify bots are permanently disabled
  const ludoRoom = createUserGameRoom({
    host: p1,
    gameId: 'ludo_royale',
    mode: 'FREE',
    entryFeeCoins: 0,
    maxPlayers: 4,
    isPrivate: false,
  });
  assert.throws(() => fillPracticeBotsInUserGameRoom(ludoRoom, p1.uid), /disabled/i);
  assert.equal(needsPracticeBotTurn(ludoRoom), false);

  // 3. Host room permissions: lock, voice toggle, settings update, transfer host, kick
  toggleGameRoomLock(ludoRoom, p1.uid, true);
  assert.equal(ludoRoom.isLocked, true);
  assert.throws(() => joinUserGameRoom({ room: ludoRoom, player: p2 }), /locked/i);
  toggleGameRoomLock(ludoRoom, p1.uid, false);

  joinUserGameRoom({ room: ludoRoom, player: p2 });
  updateGameRoomSettings(ludoRoom, p1.uid, {
    settings: { ludoExitRule: 'ONE_OR_SIX', ludoFastCaptureBonus: true },
  });
  assert.equal(ludoRoom.settings?.ludoExitRule, 'ONE_OR_SIX');
  assert.equal(ludoRoom.settings?.ludoFastCaptureBonus, true);

  toggleGameRoomVoice(ludoRoom, p1.uid, false);
  assert.equal(ludoRoom.voiceEnabled, false);

  // Non-host cannot kick or transfer
  assert.throws(() => kickPlayerFromGameRoom(ludoRoom, p2.uid, p1.uid), /host/i);
  transferGameRoomHost(ludoRoom, p1.uid, p2.uid);
  assert.equal(ludoRoom.hostUid, p2.uid);
  transferGameRoomHost(ludoRoom, p2.uid, p1.uid);
  assert.equal(ludoRoom.hostUid, p1.uid);

  kickPlayerFromGameRoom(ludoRoom, p1.uid, p2.uid);
  assert.equal(ludoRoom.players.length, 1);
  assert.throws(() => joinUserGameRoom({ room: ludoRoom, player: p2 }), /removed/i);

  // Blocked players cannot join each other's room
  store.blockedUsers[p1.uid] = [p3.uid];
  assert.throws(() => joinUserGameRoom({ room: ludoRoom, player: p3 }), /block/i);
  delete store.blockedUsers[p1.uid];

  const readyAll = (room: { players: { isReady: boolean }[] }) => {
    for (const pl of room.players) pl.isReady = true;
  };

  // Settings lock after match starts (and verify ready-check gate)
  joinUserGameRoom({ room: ludoRoom, player: p3 });
  assert.throws(() => startUserGameRoom(ludoRoom, p1.uid), /Ready/i);
  readyAll(ludoRoom);
  startUserGameRoom(ludoRoom, p1.uid);
  assert.equal(ludoRoom.status, 'PLAYING');
  assert.throws(
    () => updateGameRoomSettings(ludoRoom, p1.uid, { settings: { ludoExitRule: 'SIX_ONLY' } }),
    /cannot be changed|locked|waiting|started/i
  );

  // 4. Chess FIDE engine verification
  const chess = createChessState({
    whiteUid: p1.uid,
    blackUid: p2.uid,
    timeControlId: 'BLITZ_3M',
  });
  const mv1 = executeChessMove(chess, p1.uid, 'e2', 'e4');
  assert.equal(mv1.san, 'e4');
  assert.equal(chess.turn, 'b');
  const liveClocks = getLiveChessRemainingClocks(chess);
  assert.ok(liveClocks.w <= 182_000 && liveClocks.b <= 180_000, `Unexpected clocks: ${JSON.stringify(liveClocks)}`);
  // Check out-of-turn / illegal move rejected
  assert.throws(() => executeChessMove(chess, p1.uid, 'd2', 'd4'), /turn/i);
  assert.throws(() => executeChessMove(chess, p2.uid, 'e7', 'e4'), /Illegal/i);
  // Check undoStack hidden from serialized client view
  const chessRoom = createUserGameRoom({ host: p1, gameId: 'chess_duel', mode: 'FREE', entryFeeCoins: 0, maxPlayers: 2, isPrivate: false });
  joinUserGameRoom({ room: chessRoom, player: p2 });
  readyAll(chessRoom);
  startUserGameRoom(chessRoom, p1.uid);
  const chessView = serializeGameRoomForUser(chessRoom, p1.uid) as any;
  assert.ok(chessView.chess);
  assert.equal(chessView.chess.undoStack, undefined, 'undoStack must not leak to client');

  // 5. Carrom 19-coin physics verification
  const carrom = createCarromState([
    { uid: p1.uid, username: p1.username },
    { uid: p2.uid, username: p2.username },
  ]);
  assert.equal(carrom.coins.length, 19);
  const shot = simulateCarromShot(carrom, p1.uid, 0.5, 0, 85);
  assert.equal(typeof shot.keepTurn, 'boolean');
  assert.equal(typeof shot.scratched, 'boolean');
  assert.equal(carrom.coins.length, 19);

  // 6. Quiz Battle — category/difficulty/no answer leak
  assert.ok(QUIZ_BATTLE_QUESTIONS.length >= 36);
  const quizRoom = createUserGameRoom({
    host: p1,
    gameId: 'quiz_battle',
    mode: 'FREE',
    entryFeeCoins: 0,
    maxPlayers: 2,
    isPrivate: false,
  });
  updateGameRoomSettings(quizRoom, p1.uid, {
    settings: { quizCategory: 'Science', quizDifficulty: 'MEDIUM', dailyChallenge: true },
  });
  joinUserGameRoom({ room: quizRoom, player: p2 });
  readyAll(quizRoom);
  startUserGameRoom(quizRoom, p1.uid);
  const qView = serializeGameRoomForUser(quizRoom, p1.uid) as any;
  assert.ok(qView.quiz);
  assert.equal(qView.quiz.correctIndex, undefined, 'correctIndex must not leak while answering');
  assert.equal(qView.quiz.dailyChallenge, true);

  // 7. Lucky Fishing — timing accuracy & encyclopedia record
  const fishRoom = createUserGameRoom({ host: p1, gameId: 'lucky_fishing', mode: 'FREE', entryFeeCoins: 0, maxPlayers: 2, isPrivate: false });
  joinUserGameRoom({ room: fishRoom, player: p2 });
  readyAll(fishRoom);
  startUserGameRoom(fishRoom, p1.uid);
  processUserGameAction(fishRoom, p1.uid, { type: 'CAST', timingAccuracy: 0.96, targetId: 'fish_1' });
  const gp1 = store.gameProfiles?.[p1.uid];
  assert.ok(gp1 && Object.keys(gp1.fishingRecords || {}).length >= 1, 'Expected fishing encyclopedia record saved');

  // 8. Kart Smash — item boxes & power-up activation
  const kartRoom = createUserGameRoom({ host: p1, gameId: 'kart_smash', mode: 'FREE', entryFeeCoins: 0, maxPlayers: 2, isPrivate: false });
  updateGameRoomSettings(kartRoom, p1.uid, { settings: { trackId: 'neon_harbor' } });
  joinUserGameRoom({ room: kartRoom, player: p2 });
  readyAll(kartRoom);
  startUserGameRoom(kartRoom, p1.uid);
  assert.equal(kartRoom.kartRace?.trackId, 'neon_harbor');
  assert.equal(kartRoom.kartRace?.itemBoxes.length, 5);
  kartRoom.kartRace!.racers[p1.uid].heldItem = 'TURBO';
  const used = useKartRaceItem(kartRoom, p1.uid);
  assert.equal(used.usedItem, 'TURBO');
  assert.equal(kartRoom.kartRace!.racers[p1.uid].heldItem, null);

  // 9. Space Traitor — 4–10 player requirement & role secrecy
  const stRoom = createUserGameRoom({ host: p1, gameId: 'space_traitor', mode: 'FREE', entryFeeCoins: 0, maxPlayers: 6, isPrivate: false });
  joinUserGameRoom({ room: stRoom, player: p2 });
  joinUserGameRoom({ room: stRoom, player: p3 });
  readyAll(stRoom);
  assert.throws(() => startUserGameRoom(stRoom, p1.uid), /4/);
  joinUserGameRoom({ room: stRoom, player: p4 });
  readyAll(stRoom);
  startUserGameRoom(stRoom, p1.uid);
  const stView = serializeGameRoomForUser(stRoom, p1.uid) as any;
  assert.ok(stView.spaceTraitor);
  assert.equal(stView.spaceTraitor.roleByUid, undefined, 'roleByUid map must never leak');
  assert.equal(stView.spaceTraitor.tasksGoal > 0, true);

  // 10. Paid room escrow sanity check (no wallet leak)
  const balBefore = getWallet(p1.uid).balance;
  const paidRoom = createUserGameRoom({ host: p1, gameId: 'pool_8ball', mode: 'PAID', entryFeeCoins: 100, maxPlayers: 2, isPrivate: false });
  assert.equal(getWallet(p1.uid).balance, balBefore - 100);
  joinUserGameRoom({ room: paidRoom, player: p2 });
  kickPlayerFromGameRoom(paidRoom, p1.uid, p2.uid);
  assert.equal(getWallet(p2.uid).balance, 5000, 'Kicked paid player must be fully refunded');

  console.log('PASS: multiplayerGamesUpgrade suite (all 8 games, host controls, blocking, anti-leak, zero bots, refunds)');
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
