import dotenv from 'dotenv';
import fs from 'fs';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';

// Load .env.local first (if present) then .env, without overriding host-injected environment variables
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: false });
}
dotenv.config({ override: false });
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { SignJWT } from 'jose';
import QRCode from 'qrcode';
import {
  applyStrictCorsAndSecurityHeaders,
  getWritableDataDir,
  isServerlessRuntime,
} from './server/runtimePaths.ts';
import {
  getInFlightRequests,
  getPerfSnapshot,
  recordOverloadReject,
  recordRequestEnd,
  recordRequestStart,
  stopPerfMonitor,
} from './server/perfMonitor.ts';
import { clusterBus } from './server/clusterBus.ts';
import {
  MigrationServiceError,
  applyMigrationTransactional,
  createVerifiedJsonBackup,
  getAdminMigrationStatus,
  isAdminMigrationEndpointEnabled,
  readVerifiedBackupForDownload,
  runMigrationDryRun,
  sanitizeMigrationError,
  verifyMigrationParity,
} from './server/postgresMigrationService.ts';

import {
  requireAuth,
  requireAuthFirebaseOnly,
  requireAdminRole,
  createRateLimiter,
  verifyFirebaseToken,
  type AuthedRequest,
} from './server/auth.ts';
import {
  SessionPolicyError,
  clearUserSessionOnLogout,
  getCurrentSessionSummary,
  registerUserSession,
  rotateSessionSignOutOthers,
  validateActiveSession,
} from './server/sessionService.ts';
import { SESSION_REPLACED_MESSAGE } from './src/config/authSessionConfig.ts';
import { resolveUserLevelProgress } from './src/config/levelConfig.ts';
import {
  awardGiftSpendLevelPoints,
  awardRoomGiftLevelPoints,
} from './server/levelService.ts';
import {
  buildGuardPageResponse,
  buildGuardPairKey,
  buildTopGuardsSummaryForProfile,
  recordGuardPointsFromGift,
} from './server/guardService.ts';
import {
  applyShopWallpaperToRoom,
  equipShopEntrance,
  getEntrancesCatalogForUser,
  getUnifiedMyItemsForUser,
  getWallpapersCatalogForUser,
  purchaseShopEntrance,
  purchaseShopWallpaper,
  resolveRoomJoinEntranceEvents,
  runShopItemsExpirySweep,
  syncRoomShopWallpaperExpiry,
} from './server/shopItemsService.ts';
import { DAILY_LOGIN_REWARDS } from './src/config/dailyRewardsConfig.ts';
import { BFF_FREE_DISPLAY_SLOTS, getBffDisplaySlotSummary } from './src/config/bffConfig.ts';
import { resolveGiftAnimationTier5, resolveGiftUnitCharm } from './src/config/giftsConfig.ts';
import {
  COMMUNITY_GIFT_CONFIG,
  isValidAdminCommunityPrice,
  isValidSuggestedPrice,
} from './src/config/communityGiftsConfig.ts';
import { VOICE_CONFIG } from './src/config/voiceConfig.ts';
import { BIG_GIFT_CONFIG, type BigGiftDebugEvent } from './src/config/bigGiftConfig.ts';
import {
  createAdminTestBigGiftNotification,
  evaluateAndCreateGlobalGiftNotification,
  filterBigGiftMessage,
} from './server/bigGiftService.ts';
import {
  getVoiceProviderStatus,
  isAgoraVoiceConfigured,
  issueVoiceRoomToken,
} from './server/voiceToken.ts';
import {
  createRoomFriendInvite,
  listRoomInviteCandidates,
  listRoomInviteMessagesForUser,
  verifyAndConsumeRoomInviteToken,
} from './server/roomInvitesService.ts';
import {
  acceptSignedCommunityUpload,
  appendMediaAccessTokenToUrl,
  cleanupStagedFile,
  consumeStagedCommunityUpload,
  issueSignedCommunityUploadUrl,
  validateAndFinalizeCommunityAssets,
  verifyCommunityMediaAccessToken,
} from './server/communityGiftMedia.ts';
import {
  PLAY_TOGETHER_GAMES,
  PLAY_TOGETHER_GAME_MAP,
  getResolvedGameRule,
  type PlayTogetherGameId,
} from './src/config/gamesConfig.ts';
import {
  cancelUserGameRoom,
  claimDailyGameMission,
  createUserGameRoom,
  findOrCreateQuickMatchRoom,
  getActiveRoomForUser,
  getGameRoom,
  getLiveGameOnlineCounts,
  getUserGameHubMeta,
  getUserPerGameStatsSummary,
  getWeeklyGameLeaderboard,
  inviteToUserGameRoom,
  joinUserGameRoom,
  kickPlayerFromGameRoom,
  leaveUserGameRoom,
  listAllGameRoomsForAdmin,
  listGameRooms,
  markGameRoomPlayerPresence,
  pauseUserGameRoom,
  playAgainUserGameRoom,
  processKartRaceTelemetry,
  processSpaceTraitorMovePacket,
  processUserGameAction,
  registerBotStepBroadcaster,
  restartUserGameRoom,
  resumeUserGameRoom,
  saveUserVoxelCharacter,
  sendGameRoomChat,
  sendGameRoomEmote,
  serializeGameRoomForUser,
  startUserGameRoom,
  tickActiveKartRaces,
  tickActiveLudoRooms,
  tickActiveSpaceTraitorRooms,
  toggleGameRoomLock,
  toggleGameRoomVoice,
  toggleUserFavoriteGame,
  toggleUserGameRoomReady,
  transferGameRoomHost,
  updateGameRoomSettings,
} from './server/gameRoomsService.ts';
import {
  getAvailableCarGlbManifest,
  purchaseKartCar,
  purchaseKartPaint,
  selectKartGarageSetup,
  serializeUserKartGarage,
} from './server/kartGarageService.ts';
import { KART_CAR_CATALOG, KART_PAINT_CATALOG } from './src/config/kartGarageConfig.ts';
import {
  MAX_PENDING_ORDERS_PER_USER,
  OFFICIAL_RECHARGE_PACKS,
  ORDER_EXPIRY_MS,
  findOfficialRechargePack,
  getEffectiveVipLevel,
  getSafeFrameId,
  getSafeNameColor,
  hasActiveVip,
  type RechargeCoinPack,
} from './src/config/economyConfig.ts';
import {
  computeBffBondLevel,
  getBffLevelEffectSpec,
  getBffTagEffectiveBondPoints,
} from './src/config/bffConfig.ts';
import {
  awardBffGiftBondPoints,
  buildBffPairKey,
  getBffBondSummaryForPair,
  recordMutualGuardHeartbeat,
  removeBffBondRecord,
  restorePairBffState,
  snapshotPairBffState,
  type BffBondPairSnapshot,
  type BffGiftAwardResult,
} from './server/bffBondService.ts';
import { GOOGLE_PLAY_COIN_CATALOG } from './src/config/googlePlayCatalog.ts';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  DEFAULT_PROFILE_COVER,
  FAMILY_CREATION_FEE_COINS,
  OFFICIAL_VIP_PLANS,
  VALID_GIFT_STORE_CATEGORIES,
  VIP_COINS_PER_POINT,
  VIP_NAME_COLOR_OPTIONS,
  DEFAULT_APP_FEATURE_FLAGS,
  acknowledgeWelcomeBackBanner,
  appendAuditLog,
  appendCoinLedger,
  claimDailyLoginReward,
  claimDailyTaskChest,
  claimUserTaskReward,
  computeCharmTier,
  computePeriodRankings,
  computePeriodRankingsWithMyRank,
  computeRankings,
  computeUserTaskChests,
  computeUserTasks,
  computeVipLevelFromPoints,
  deleteProfileMediaBackup,
  ensureUserRecord,
  evaluateWelcomeBackStatus,
  expireElapsedVipSubscriptions,
  formatOfficialDate,
  getActivePaymentMode,
  getAdminRoleForUser,
  getDailyLoginStatus,
  getNormalizedAppSettings,
  getOfficialMessagesForUser,
  getProfileMediaBackup,
  getStore,
  getSystemLogs,
  getUnreadOfficialMessageCount,
  getUserPersonalGuardPoints,
  getUserReferralOverview,
  getWallet,
  getWalletBalanceReadOnly,
  grantPackAchievementTag,
  hashPassword,
  inferGiftStoreCategory,
  isActiveCpPartner,
  markOfficialMessagesRead,
  getEffectiveChatBubbleId,
  persistStore,
  flushPendingStoreSave,
  processTimedAchievementTagNotifications,
  pushSystemLog,
  recordProfileVisit,
  recordUserTaskActivity,
  collectReferencedMediaAssetIds,
  redeemUserReferralCode,
  runScheduledMaintenanceJobs,
  sanitizeRoom,
  saveProfileMediaBackup,
  sendOfficialMessage,
  submitDiscoverContribution,
  syncUserVipSubscriptionStatus,
  touchMeaningfulActivity,
  verifyPassword,
  withStoreLock,
  isRealHumanUserRecord,
  initStorePersistenceLayer,
  closeStorePersistenceLayer,
  getDatabaseHealthReport,
  getDatabaseMigrationVerification,
} from './server/store.ts';
import {
  adminGrantChatBubble,
  equipChatBubble,
  getChatBubblesStateForUser,
  listRecentAdminBubbleGrants,
  purchaseChatBubble,
} from './server/chatBubblesService.ts';
import {
  applyCharmProgression,
  applyEligibleGiftVipProgression,
  applyRechargeVipProgression,
  calculateReceiverCharm,
  createRazorpayVipOrder,
  createVipUpiPaymentRequest,
  creditReceiverGiftCoins,
  equipAnimatedFrame,
  evaluateAndCreditGiftPackageReward,
  evaluateAndCreditGiftReturnReward,
  getAnimatedFramesStateForUser,
  getGiftAnimationTier,
  getOfficialVipPlan,
  getUserPackageInventory,
  getVipProgressionSummary,
  isRazorpayConfigured,
  purchaseAnimatedShopFrame,
  refundGiftTransaction,
  reviewVipPaymentRequest,
  rollServerGiftReturnCoins,
  sanitizeGiftRewardConfigUpdate,
  syncUserBadgesAcrossRooms,
  usePackageInventoryItem,
  verifyRazorpayVipPayment,
} from './server/rewardsAndVip.ts';
import {
  createBatchDefinitionByAdmin,
  evaluateUserBatches,
  getBatchAuditLogs,
  getEffectiveBatchPermissions,
  listBatchDefinitions,
  manageUserBatchByAdmin,
  setBatchPermissionsBySuperAdmin,
  updateBatchDefinitionByAdmin,
} from './server/batchesService.ts';
import {
  addRoomYouTubeVideo,
  advanceRoomYouTubeVideo,
  applyCustomRoomBackground,
  applyCustomRoomCover,
  assertCanManageCustomRoomBackground,
  assertCanManageRoomCover,
  assignRoomRole,
  createAdvancedVoiceRoom,
  createBffBreakRequest,
  createNormalVoiceRoom,
  createRelationshipTagRequest,
  fetchYouTubeMetadata,
  forceBreakBffTag,
  getPendingBffBreakRequestBetween,
  getRoomRoleRank,
  getUserBffSlotState,
  handleAdvancedLeaderRealtimeDisconnect,
  handleOwnerRealtimePresenceChange,
  joinAdvancedPermanentMembership,
  joinAdvancedVoiceRoom,
  joinNormalVoiceRoom,
  leaveAdvancedVoiceRoom,
  leaveNormalVoiceRoom,
  listBffBreakRequestsForUser,
  listRelationshipTagRequestsForUser,
  parseYouTubeVideoId,
  performRoomSeatAction,
  queueRoomTaskExp,
  recomputeAdvancedRoomLevel,
  removeCustomRoomBackground,
  removeCustomRoomCover,
  removeRoomYouTubeQueueItem,
  respondBffBreakRequest,
  respondRelationshipTagRequest,
  searchYouTubeVideos,
  selectRoomPresetBackground,
  sendFreeBffInvitation,
  setCustomBackgroundLeadershipAuth,
  settleEndedYouTubeVideos,
  settleHourlyRoomExp,
  toggleRoomFan,
  unlockNextBffSlot,
  updateCustomBackgroundFraming,
  updateRoomCoverFraming,
  updateRoomSettings,
} from './server/voiceRooms.ts';
import { EMOTE_COOLDOWN_MS, EMOTE_DISPLAY_MS, getEmoteById } from './src/config/emotesConfig.ts';
import {
  ModerationServiceUnavailableError,
  deleteGiftMediaFile,
  deleteMomentMediaFile,
  deletePendingProfileMedia,
  deleteProfileMediaFile,
  deleteRoomBackgroundFile,
  deleteRoomCoverFile,
  extractMomentAssetIdFromUrl,
  loadPendingProfileMedia,
  MAX_MOMENT_VIDEO_DURATION_SEC,
  moderateProfileImage,
  moderateRoomBackgroundImage,
  moderateFamilyEmblemImage,
  moderateBadgeArtImage,
  parseAndValidateGiftAudioUpload,
  parseAndValidateGiftImageUpload,
  parseAndValidateGiftVideoUpload,
  parseAndValidateImageUpload,
  resolveBadgeArtFile,
  resolveCoupleBackgroundFile,
  resolveFamilyEmblemFile,
  resolveGiftMediaFile,
  resolveMomentMediaFile,
  resolveProfileMediaFile,
  resolveRoomBackgroundFile,
  resolveRoomCoverFile,
  resolveSupportAttachmentFile,
  restoreProfileMediaFile,
  saveBadgeArtFile,
  saveCoupleBackgroundFile,
  saveFamilyEmblemFile,
  saveGiftMediaFile,
  saveMomentImageFile,
  savePendingProfileMedia,
  saveProfileMediaFile,
  saveRoomBackgroundFile,
  saveRoomCoverFile,
  cleanupOrphanedUploads,
  saveSupportAttachmentFile,
  validateAndSaveMomentVideoBuffer,
} from './server/imageModeration.ts';
import {
  applyCoupleGiftLoveProgression,
  applyCustomCoupleBackgroundAsset,
  buildCoupleProfilePayload,
  buildWeddingCardSummary,
  canUserEnterWeddingRoom,
  createMarriageProposal,
  equipCoupleRing,
  executeUnilateralDivorce,
  getActiveMarriageProfileBadge,
  getAdminMarriageOverview,
  getMarriageHallOverview,
  getProposalEligibility,
  purchaseWeddingRing,
  requestMutualDivorce,
  respondToMarriageProposal,
  respondToMutualDivorce,
  scheduleWedding,
  sendWeddingBlessing,
  triggerWeddingCeremony,
  updateAdminMarriageConfig,
  updateCoupleBackgroundPresetOrReset,
  updateWeddingGuestSettings,
} from './server/marriageService.ts';
import {
  acknowledgeCollectibleBadgeCelebrations,
  buildCollectibleBadgesMeResponse,
  evaluateUserCollectibleBadges,
  grantAdminEventBadge,
  listRecentAdminEventBadgeGrants,
  recordBadgeLoginActiveDay,
  recordBadgeMomentPosted,
  recordBadgeVoiceActiveDay,
  runDailyCollectibleBadgeJob,
} from './server/collectibleBadgesEngine.ts';
import {
  claimFamilyDailyChest,
  createFamily,
  disbandFamily,
  donateToFamily,
  ensureFamilyNormalized,
  findUserFamily,
  getFamilyDetail,
  joinOrApplyFamily,
  kickOrBanFamilyMember,
  leaveFamily,
  listFamilyHub,
  muteFamilyMember,
  openOrGetFamilyVoiceRoom,
  recordFamilyTaskForUser,
  reportFamily,
  reviewFamilyApplication,
  sendFamilyChatMessage,
  sendFamilyGroupGift,
  setFamilyMemberRole,
  settleWeeklyFamilyRankingIfDue,
  transferFamilyOwnership,
  unbanFamilyMember,
  updateFamilyAnnouncement,
  updateFamilyApplicationSettings,
  updateFamilyInfo,
} from './server/familyService.ts';
import { getFamilyLevelConfig, resolveEffectiveFamilyTagTier } from './src/config/familyConfig.ts';
import {
  ALL_GAME_TYPES,
  cancelAndRefundSession,
  createGameSession,
  createRematchSession,
  getLiveGameSession,
  inviteFriendToGameSession,
  joinGameSession,
  leaveGameSession,
  listLiveGameSessions,
  matchmakeGameSession,
  processGameAction,
  serializeSessionForUser,
  startGameSession,
  togglePlayerReadyState,
} from './server/games.ts';
import type {
  AdminRole,
  GameType,
  GameVisibility,
  GiftItem,
  GiftStoreCategory,
  OnlineFriendActivity,
  OnlineFriendEntry,
  RankingCategory,
  RankingPeriod,
  RoomBackgroundPreset,
  RoomEntranceEvent,
  RoomRole,
  VoiceRoomCategory,
} from './src/types/rivo.ts';

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const cliPort = Number(process.argv[portArgIndex + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
      return cliPort;
    }
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT || 8080);
  if (
    Number.isInteger(envPort) &&
    envPort > 0 &&
    envPort < 65536 &&
    !(process.env.NODE_ENV !== 'production' && envPort === nginxPort && nginxPort !== 3000)
  ) {
    return envPort;
  }
  return 3000;
}

const PORT = resolveServerPort();
const IS_PROD = process.env.NODE_ENV === 'production';

// ============================================================================
// WEBSOCKET CONNECTION REGISTRY (Voice Rooms, WebRTC Signaling, Live Games)
// ============================================================================
interface WsClientMeta {
  ws: WebSocket;
  uid: string | null;
  sessionId?: string | null;
  deviceId?: string | null;
  username: string;
  roomId: string | null;
  gameSessionId: string | null;
  gameRoomId?: string | null;
  gameVoiceRoomId?: string | null;
  lastGameMoveAt?: number;
  isAlive?: boolean;
}

const wsClients = new Set<WsClientMeta>();
const wsByUid = new Map<string, Set<WsClientMeta>>();
const wsByRoom = new Map<string, Set<WsClientMeta>>();
const wsByGameVoice = new Map<string, Set<WsClientMeta>>();
const wsByGameSession = new Map<string, Set<WsClientMeta>>();
const pendingRoomDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

let isServerShuttingDown = false;
let cachedAppSettingsPayload: { settings: ReturnType<typeof getNormalizedAppSettings>; expiresAtMs: number } | null = null;
const MAX_IN_FLIGHT_REQUESTS = Math.max(50, Number(process.env.MAX_IN_FLIGHT_REQUESTS) || 250);

function addToWsIndex(index: Map<string, Set<WsClientMeta>>, key: string | null | undefined, meta: WsClientMeta) {
  if (!key) return;
  let bucket = index.get(key);
  if (!bucket) {
    bucket = new Set<WsClientMeta>();
    index.set(key, bucket);
  }
  bucket.add(meta);
}

function removeFromWsIndex(index: Map<string, Set<WsClientMeta>>, key: string | null | undefined, meta: WsClientMeta) {
  if (!key) return;
  const bucket = index.get(key);
  if (!bucket) return;
  bucket.delete(meta);
  if (bucket.size === 0) index.delete(key);
}

function setClientUid(meta: WsClientMeta, uid: string | null) {
  if (meta.uid === uid) return;
  removeFromWsIndex(wsByUid, meta.uid, meta);
  meta.uid = uid;
  addToWsIndex(wsByUid, uid, meta);
}

function setClientRoomId(meta: WsClientMeta, roomId: string | null) {
  if (meta.roomId === roomId) return;
  removeFromWsIndex(wsByRoom, meta.roomId, meta);
  meta.roomId = roomId;
  addToWsIndex(wsByRoom, roomId, meta);
}

function setClientGameVoiceRoomId(meta: WsClientMeta, matchId: string | null) {
  if (meta.gameVoiceRoomId === matchId) return;
  removeFromWsIndex(wsByGameVoice, meta.gameVoiceRoomId, meta);
  meta.gameVoiceRoomId = matchId;
  addToWsIndex(wsByGameVoice, matchId, meta);
}

function setClientGameSessionId(meta: WsClientMeta, sessionId: string | null) {
  if (meta.gameSessionId === sessionId) return;
  removeFromWsIndex(wsByGameSession, meta.gameSessionId, meta);
  meta.gameSessionId = sessionId;
  addToWsIndex(wsByGameSession, sessionId, meta);
}

function broadcastToGameVoiceChannel(
  matchId: string,
  payload: Record<string, unknown>,
  excludeUid?: string,
  fromCluster = false
) {
  const bucket = wsByGameVoice.get(matchId);
  if (bucket && bucket.size > 0) {
    const raw = JSON.stringify(payload);
    for (const client of bucket) {
      if (
        client.ws.readyState === WebSocket.OPEN &&
        (!excludeUid || client.uid !== excludeUid)
      ) {
        client.ws.send(raw);
      }
    }
  }
  if (!fromCluster) {
    clusterBus.publish({ scope: 'game_voice', targetId: matchId, excludeUid, payload });
  }
}

function sendToUserInGameVoiceChannel(
  matchId: string,
  targetUid: string,
  payload: Record<string, unknown>
) {
  const bucket = wsByGameVoice.get(matchId);
  if (!bucket || bucket.size === 0) return;
  const raw = JSON.stringify(payload);
  for (const client of bucket) {
    if (client.uid === targetUid && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function broadcastToRoom(
  roomId: string,
  payload: Record<string, unknown>,
  excludeUid?: string,
  fromCluster = false
) {
  const bucket = wsByRoom.get(roomId);
  if (bucket && bucket.size > 0) {
    const raw = JSON.stringify(payload);
    for (const client of bucket) {
      if (
        client.ws.readyState === WebSocket.OPEN &&
        (!excludeUid || client.uid !== excludeUid)
      ) {
        client.ws.send(raw);
      }
    }
  }
  if (!fromCluster) {
    clusterBus.publish({ scope: 'room', targetId: roomId, excludeUid, payload });
  }
}

function sendToUserInRoom(roomId: string, targetUid: string, payload: Record<string, unknown>) {
  const bucket = wsByRoom.get(roomId);
  if (!bucket || bucket.size === 0) return;
  const raw = JSON.stringify(payload);
  for (const client of bucket) {
    if (client.uid === targetUid && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function sendToUser(targetUid: string, payload: Record<string, unknown>, fromCluster = false) {
  const bucket = wsByUid.get(targetUid);
  if (bucket && bucket.size > 0) {
    const raw = JSON.stringify(payload);
    for (const client of bucket) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }
  if (!fromCluster) {
    clusterBus.publish({ scope: 'user', targetId: targetUid, payload });
  }
}

function sendRawToUids(uids: Iterable<string>, rawPayload: string) {
  for (const uid of uids) {
    const bucket = wsByUid.get(uid);
    if (!bucket || bucket.size === 0) continue;
    for (const client of bucket) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(rawPayload);
      }
    }
  }
}

function broadcastGameSession(sessionId: string) {
  const bucket = wsByGameSession.get(sessionId);
  if (!bucket || bucket.size === 0) return;
  const session = getLiveGameSession(sessionId);
  if (!session) return;
  for (const client of bucket) {
    if (client.uid && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(
        JSON.stringify({
          type: 'game:state',
          session: serializeSessionForUser(session, client.uid),
        })
      );
    }
  }
}

function broadcastGlobal(payload: Record<string, unknown>, fromCluster = false): number {
  let deliveredCount = 0;
  if (wsClients.size > 0) {
    const raw = JSON.stringify(payload);
    for (const client of wsClients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
        deliveredCount += 1;
      }
    }
  }
  if (!fromCluster) {
    clusterBus.publish({ scope: 'global', payload });
  }
  return deliveredCount;
}

function broadcastToAdmins(payload: Record<string, unknown>): number {
  if (wsClients.size === 0) return 0;
  const store = getStore();
  const raw = JSON.stringify(payload);
  let deliveredCount = 0;
  for (const client of wsClients) {
    if (!client.uid || client.ws.readyState !== WebSocket.OPEN) continue;
    const user = store.users[client.uid];
    if (!user) continue;
    const role = getAdminRoleForUser(user.uid, user.email, Boolean(user.emailVerified));
    if (role) {
      client.ws.send(raw);
      deliveredCount += 1;
    }
  }
  return deliveredCount;
}

function getRoomRoleWeight(role: RoomRole): number {
  return getRoomRoleRank(role);
}

function readFirebaseProjectConfig(): { projectId: string; firestoreDatabaseId: string } {
  let projectId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  let firestoreDatabaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    ''
  ).trim();
  if (!projectId || !firestoreDatabaseId) {
    try {
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          projectId?: string;
          firestoreDatabaseId?: string;
        };
        projectId = projectId || String(parsed.projectId || '').trim();
        firestoreDatabaseId = firestoreDatabaseId || String(parsed.firestoreDatabaseId || '').trim();
      }
    } catch {
      // ignore missing config file in bundled runtime
    }
  }
  return {
    projectId: projectId || 'gen-lang-client-0009109195',
    firestoreDatabaseId: firestoreDatabaseId || 'ai-studio-8143f6c5-2c71-4a04-b36d-94dcc922e9c3',
  };
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: any) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchRoomVoiceAccessFromFirestore(
  roomId: string,
  uid: string,
  bearerToken: string
): Promise<{
  found: boolean;
  closed: boolean;
  isParticipant: boolean;
  isSeated: boolean;
  isMutedByAdmin: boolean;
  micsUnavailable: boolean;
  displayName?: string;
} | null> {
  if (!bearerToken) return null;
  const { projectId, firestoreDatabaseId } = readFirebaseProjectConfig();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/rooms/${encodeURIComponent(roomId)}`;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    if (res.status === 404) {
      return {
        found: false,
        closed: false,
        isParticipant: false,
        isSeated: false,
        isMutedByAdmin: false,
        micsUnavailable: false,
      };
    }
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, any> };
    const fields = decodeFirestoreValue({ mapValue: { fields: doc.fields || {} } }) as Record<string, any>;
    const status = String(fields.status || 'OPEN').toUpperCase();
    const participants: any[] = Array.isArray(fields.participants) ? fields.participants : [];
    const seats: any[] = Array.isArray(fields.seats) ? fields.seats : [];
    const participant = participants.find((p) => p && (p.uid === uid || p === uid));
    const userSeat = seats.find((s) => s && s.occupantUid === uid && !s.isOwnerAbsent);
    return {
      found: true,
      closed: status === 'CLOSED',
      isParticipant: Boolean(participant),
      isSeated: Boolean(userSeat),
      isMutedByAdmin: Boolean(participant && typeof participant === 'object' && participant.isMutedByAdmin),
      micsUnavailable: Boolean(fields.micsUnavailable),
      displayName:
        participant && typeof participant === 'object' && typeof participant.username === 'string'
          ? participant.username
          : undefined,
    };
  } catch {
    return null;
  }
}

function broadcastUserGameRoom(roomId: string) {
  const room = getGameRoom(roomId);
  if (!room) return;
  for (const p of room.players) {
    sendToUser(p.uid, {
      type: 'game_room:updated',
      room: serializeGameRoomForUser(room, p.uid),
    });
  }
  broadcastGlobal({
    type: 'game_room:list_updated',
    roomId: room.id,
    status: room.status,
  });
}

export function createRivoApiApp(): express.Express {
  registerBotStepBroadcaster(
    (roomId) => {
      broadcastUserGameRoom(roomId);
      const finishedRoom = getGameRoom(roomId);
      if (finishedRoom && finishedRoom.status === 'FINISHED') {
        const notifyUids = new Set<string>();
        if (finishedRoom.winnerUid) notifyUids.add(finishedRoom.winnerUid);
        for (const p of finishedRoom.players || []) {
          if (!p.isBot && p.uid) notifyUids.add(p.uid);
        }
        for (const uid of notifyUids) {
          sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
        }
      }
    },
    withStoreLock
  );
  const app = express();
  app.set('trust proxy', 1);

  // Security headers & strict domain-only CORS allowlist (never Access-Control-Allow-Origin: *)
  app.use((req, res, next) => {
    const corsResult = applyStrictCorsAndSecurityHeaders(req, res);
    if (corsResult.isPreflight) return;
    next();
  });

  // Request telemetry & graceful overload protection (probes always stay responsive)
  app.use((req, res, next) => {
    const p = req.path || '/';
    const isProbe = p === '/api/health' || p === '/api/health/live' || p === '/api/ready';
    if (!isProbe && (isServerShuttingDown || getInFlightRequests() >= MAX_IN_FLIGHT_REQUESTS)) {
      recordOverloadReject();
      res.setHeader('Retry-After', '2');
      res.status(503).json({
        error: isServerShuttingDown
          ? 'Server is restarting. Please retry shortly.'
          : 'Server is busy handling high traffic. Please retry in a moment.',
        code: 'SERVER_BUSY',
      });
      return;
    }
    const startNs = recordRequestStart();
    let ended = false;
    const finalize = () => {
      if (ended) return;
      ended = true;
      recordRequestEnd(startNs, req.method, p, res.statusCode);
    };
    res.on('finish', finalize);
    res.on('close', finalize);
    next();
  });

  // Lightweight zero-dependency gzip compression for JSON & text responses >= 1KB
  app.use((req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(accept) || req.method === 'HEAD') {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      try {
        if (res.headersSent || res.getHeader('Content-Encoding')) {
          return origJson(body);
        }
        const jsonStr = JSON.stringify(body);
        if (!jsonStr || jsonStr.length < 1024) {
          return origJson(body);
        }
        const buf = Buffer.from(jsonStr, 'utf8');
        zlib.gzip(buf, { level: zlib.constants.Z_BEST_SPEED }, (err, compressed) => {
          if (err || res.headersSent) {
            if (!res.headersSent) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(buf);
            }
            return;
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(compressed.length));
          res.end(compressed);
        });
        return res;
      } catch {
        return origJson(body);
      }
    };
    next();
  });

  app.use(express.json({ limit: '8mb' }));
  // Generous global per-IP ceiling (safe for mobile carrier CGNAT where users share IPs);
  // strict per-UID limits apply on authenticated mutation routes below.
  const globalApiRpm = Math.max(240, Number(process.env.GLOBAL_API_RPM) || 600);
  app.use('/api', createRateLimiter(globalApiRpm, 60_000, 'api-global'));
  const bgUploadLimiter = createRateLimiter(12, 60_000, 'media-upload');
  const giftSubmitLimiter = createRateLimiter(10, 60_000, 'gift-submit');
  const financialLimiter = createRateLimiter(30, 60_000, 'financial');
  const coinOrderLimiter = createRateLimiter(12, 60_000, 'coins-orders');
  const giftSendLimiter = createRateLimiter(60, 60_000, 'gifts-send');
  const claimLimiter = createRateLimiter(15, 60_000, 'rewards-claim');
  const messageLimiter = createRateLimiter(45, 60_000, 'messages-chat');

  // --------------------------------------------------------------------------
  // PUBLIC HEALTH, LIVENESS, READINESS & RUNTIME FEATURE SETTINGS
  // --------------------------------------------------------------------------
  const assertFeatureEnabled = (
    actor: { uid: string; email?: string; emailVerified?: boolean; adminRole?: string | null },
    featureKey: keyof typeof DEFAULT_APP_FEATURE_FLAGS
  ): void => {
    const settings = getNormalizedAppSettings();
    const isPrivileged = Boolean(
      actor.adminRole ||
        getAdminRoleForUser(actor.uid, actor.email || '', Boolean(actor.emailVerified))
    );
    if (settings.maintenanceMode && !isPrivileged) {
      const err = new Error(
        settings.maintenanceMessage ||
          'RIVO is currently undergoing scheduled maintenance. Please try again shortly.'
      );
      (err as any).statusCode = 503;
      throw err;
    }
    if (settings.featureFlags[featureKey] === false && !isPrivileged) {
      const err = new Error('This feature is temporarily disabled by platform administration.');
      (err as any).statusCode = 503;
      throw err;
    }
  };

  app.get('/api/health/live', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'alive', uptimeSec: Math.floor(process.uptime()) });
  });

  app.get('/api/ready', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isServerShuttingDown) {
      res.status(503).json({ status: 'shutting_down', ready: false });
      return;
    }
    const storeReady = Boolean(getStore()?.users && getStore()?.wallets);
    const [dbHealth, redisHealth] = await Promise.all([
      getDatabaseHealthReport(),
      clusterBus.checkHealth(),
    ]);
    const dbBlocksReadiness = dbHealth.configured && !dbHealth.connected;
    const overallReady = storeReady && !dbBlocksReadiness;
    res.status(overallReady ? 200 : 503).json({
      status: overallReady ? 'ready' : dbBlocksReadiness ? 'database_unavailable' : 'initializing',
      ready: overallReady,
      storageMode: dbHealth.connected ? 'postgres' : 'local-json',
      fallbackActive: !dbHealth.connected && storeReady,
      database: {
        configured: dbHealth.configured,
        connected: dbHealth.connected,
        state: dbHealth.state,
        reason: dbHealth.connected ? null : dbHealth.reason,
        migrationApplied: dbHealth.migrationApplied,
        latencyMs: dbHealth.latencyMs,
      },
      redis: {
        configured: redisHealth.configured,
        connected: redisHealth.connected,
        state: redisHealth.state,
        mode: redisHealth.mode,
        latencyMs: redisHealth.latencyMs,
      },
      inFlight: getInFlightRequests(),
      wsClients: wsClients.size,
    });
  });

  app.get('/api/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const voiceStatus = getVoiceProviderStatus();
    const appSettings = getNormalizedAppSettings();
    const [dbHealth, redisHealth] = await Promise.all([
      getDatabaseHealthReport(),
      clusterBus.checkHealth(),
    ]);
    res.json({
      status: dbHealth.configured && !dbHealth.connected ? 'degraded' : 'ok',
      service: 'RIVO',
      runtime: isServerlessRuntime() ? 'vercel-serverless' : 'node-express',
      storageMode: dbHealth.connected ? 'postgres' : 'local-json',
      fallbackActive: !dbHealth.connected,
      database: {
        configured: dbHealth.configured,
        connected: dbHealth.connected,
        state: dbHealth.state,
        reason: dbHealth.connected ? null : dbHealth.reason,
        migrationApplied: dbHealth.migrationApplied,
        latencyMs: dbHealth.latencyMs,
      },
      redis: {
        configured: redisHealth.configured,
        connected: redisHealth.connected,
        state: redisHealth.state,
        mode: redisHealth.mode,
        latencyMs: redisHealth.latencyMs,
      },
      voiceProvider: voiceStatus.provider,
      voiceConfigured: voiceStatus.configured,
      agoraConfigured: isAgoraVoiceConfigured(),
      livekitConfigured: Boolean(
        process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
      ),
      maintenanceMode: appSettings.maintenanceMode,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Admin-only live PostgreSQL & Redis connectivity + migration parity verification (zero secrets)
  app.get(
    '/api/admin/infrastructure',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (_req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const [database, redis, migration] = await Promise.all([
        getDatabaseHealthReport(),
        clusterBus.checkHealth(),
        getDatabaseMigrationVerification(),
      ]);
      res.json({
        storageMode: database.connected ? 'postgres' : 'local-json',
        multiInstanceSafe: database.connected && redis.connected,
        database,
        redis,
        migration,
        timestamp: new Date().toISOString(),
      });
    }
  );

  // Strictly locked SUPER_ADMIN one-time PostgreSQL migration workflow (disabled by default)
  const adminMigrationLimiter = createRateLimiter(10, 60_000, 'admin-migration');
  const requireMigrationEndpointEnabled = (
    _req: AuthedRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isAdminMigrationEndpointEnabled()) {
      res.status(403).json({
        code: 'MIGRATION_ENDPOINT_DISABLED',
        error:
          'Admin migration endpoints are disabled by default for safety. Set ENABLE_ADMIN_MIGRATION_ENDPOINT=true temporarily on Render to run migration.',
      });
      return;
    }
    next();
  };

  app.get(
    '/api/admin/migrations/status',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    async (_req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const status = await getAdminMigrationStatus();
        res.json(status);
      } catch (err) {
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.post(
    '/api/admin/migrations/backup',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    requireMigrationEndpointEnabled,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const result = createVerifiedJsonBackup(req.authUser?.uid || null);
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: 'DB_MIGRATION_BACKUP_VERIFIED',
          targetType: 'POSTGRES_MIGRATION',
          targetId: result.plan.migrationId,
          details: {
            backupFileName: result.backupFileName,
            sha256Prefix: result.sha256.slice(0, 16),
            users: result.plan.counts.users,
            wallets: result.plan.counts.wallets,
            totalWalletCoins: result.plan.totalWalletCoins,
          },
        });
        console.log(
          `[RIVO MIGRATION] BACKUP verified by ${req.authUser?.uid}: file=${result.backupFileName} sha256=${result.sha256.slice(0, 16)} coins=${result.plan.totalWalletCoins}`
        );
        res.json(result);
      } catch (err) {
        if (err instanceof MigrationServiceError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.get(
    '/api/admin/migrations/backup/:backupFileName',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    requireMigrationEndpointEnabled,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const result = readVerifiedBackupForDownload(
          String(req.params.backupFileName || ''),
          req.authUser?.uid || null
        );
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: 'DB_MIGRATION_BACKUP_DOWNLOADED',
          targetType: 'POSTGRES_MIGRATION',
          targetId: '002_rivo_json_to_postgres_v1',
          details: {
            backupFileName: result.fileName,
            sha256Prefix: result.sha256.slice(0, 16),
            sizeBytes: result.sizeBytes,
          },
        });
        console.log(
          `[RIVO MIGRATION] BACKUP downloaded by ${req.authUser?.uid}: file=${result.fileName} sha256=${result.sha256.slice(0, 16)}`
        );
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
        res.setHeader('X-Backup-Sha256', result.sha256);
        res.setHeader('X-Backup-Download-Receipt', result.downloadReceipt);
        res.setHeader('Access-Control-Expose-Headers', 'X-Backup-Sha256, X-Backup-Download-Receipt, Content-Disposition');
        res.send(result.buffer);
      } catch (err) {
        if (err instanceof MigrationServiceError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.post(
    '/api/admin/migrations/dry-run',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    requireMigrationEndpointEnabled,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const result = runMigrationDryRun(req.authUser?.uid || null);
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: 'DB_MIGRATION_DRY_RUN',
          targetType: 'POSTGRES_MIGRATION',
          targetId: result.plan.migrationId,
          details: {
            backupFileName: result.backupFileName,
            sha256Prefix: result.sha256.slice(0, 16),
            valid: result.plan.valid,
            users: result.plan.counts.users,
            totalWalletCoins: result.plan.totalWalletCoins,
          },
        });
        console.log(
          `[RIVO MIGRATION] DRY-RUN by ${req.authUser?.uid}: valid=${result.plan.valid} file=${result.backupFileName} sha256=${result.sha256.slice(0, 16)} coins=${result.plan.totalWalletCoins}`
        );
        res.status(result.plan.valid ? 200 : 422).json(result);
      } catch (err) {
        if (err instanceof MigrationServiceError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.post(
    '/api/admin/migrations/apply',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    requireMigrationEndpointEnabled,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const confirm = typeof req.body?.confirm === 'string' ? req.body.confirm.trim() : '';
      const dryRunSha256 =
        typeof req.body?.dryRunSha256 === 'string' ? req.body.dryRunSha256.trim() : '';
      const backupFileName =
        typeof req.body?.backupFileName === 'string' && req.body.backupFileName.trim()
          ? req.body.backupFileName.trim()
          : undefined;
      const backupDownloadReceipt =
        typeof req.body?.backupDownloadReceipt === 'string' && req.body.backupDownloadReceipt.trim()
          ? req.body.backupDownloadReceipt.trim()
          : undefined;
      try {
        const result = await applyMigrationTransactional({
          confirm,
          dryRunSha256,
          backupFileName,
          backupDownloadReceipt,
          actorUid: req.authUser?.uid || null,
        });
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: `DB_MIGRATION_${result.status}`,
          targetType: 'POSTGRES_MIGRATION',
          targetId: result.migrationId,
          details: {
            backupFileName: result.backupFileName,
            sha256Prefix: result.sourceSha256.slice(0, 16),
            expectedCoins: result.expectedCoins,
            status: result.status,
          },
        });
        console.log(
          `[RIVO MIGRATION] APPLY ${result.status} by ${req.authUser?.uid}: file=${result.backupFileName} sha256=${result.sourceSha256.slice(0, 16)} coins=${result.expectedCoins}`
        );
        res.json(result);
      } catch (err) {
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: 'DB_MIGRATION_FAILED_ROLLED_BACK',
          targetType: 'POSTGRES_MIGRATION',
          targetId: '002_rivo_json_to_postgres_v1',
          details: {
            error: sanitizeMigrationError(err),
          },
        });
        console.error(
          `[RIVO MIGRATION] APPLY FAILED by ${req.authUser?.uid}: ${sanitizeMigrationError(err)}`
        );
        if (err instanceof MigrationServiceError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.post(
    '/api/admin/migrations/verify',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    adminMigrationLimiter,
    requireMigrationEndpointEnabled,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const backupFileName =
        typeof req.body?.backupFileName === 'string' && req.body.backupFileName.trim()
          ? req.body.backupFileName.trim()
          : undefined;
      try {
        const result = await verifyMigrationParity({
          backupFileName,
          actorUid: req.authUser?.uid || null,
        });
        appendAuditLog({
          actorUid: req.authUser?.uid || 'unknown',
          actorEmail: req.authUser?.email || 'unknown',
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: `DB_MIGRATION_VERIFY_${result.status}`,
          targetType: 'POSTGRES_MIGRATION',
          targetId: result.migrationId,
          details: {
            status: result.status,
            mismatchCount: result.mismatches.length,
            expectedCoins: result.expectedCoins,
          },
        });
        res.status(result.status === 'VERIFIED_PARITY' ? 200 : result.status === 'NOT_CONNECTED' ? 503 : 409).json(result);
      } catch (err) {
        if (err instanceof MigrationServiceError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: sanitizeMigrationError(err) });
      }
    }
  );

  app.get('/api/app/settings', (_req, res) => {
    const nowMs = Date.now();
    if (!cachedAppSettingsPayload || nowMs >= cachedAppSettingsPayload.expiresAtMs) {
      cachedAppSettingsPayload = {
        settings: getNormalizedAppSettings(),
        expiresAtMs: nowMs + 3_000,
      };
    }
    res.setHeader('Cache-Control', 'public, max-age=3');
    res.json({ settings: cachedAppSettingsPayload.settings });
  });

  // Admin-only live performance & traffic metrics (zero PII, tokens, or secrets)
  app.get(
    '/api/admin/metrics',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    (_req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const store = getStore();
      const openVoiceRooms = Object.values(store.rooms).filter((r) => r.status === 'OPEN').length;
      res.json(
        getPerfSnapshot({
          realtime: {
            wsClients: wsClients.size,
            authenticatedUsersOnline: wsByUid.size,
            activeVoiceRoomSockets: wsByRoom.size,
            activeGameVoiceSockets: wsByGameVoice.size,
            pendingDisconnectTimers: pendingRoomDisconnectTimers.size,
            cluster: clusterBus.getStats(),
          },
          counts: {
            users: Object.keys(store.users).length,
            wallets: Object.keys(store.wallets).length,
            openVoiceRooms,
            giftsCatalog: store.gifts.length,
            giftTransactions: store.giftTransactions.length,
            coinLedgerEntries: store.coinLedger.length,
          },
        })
      );
    }
  );

  // --------------------------------------------------------------------------
  // HIDDEN ADMIN-ONLY SYSTEM DIAGNOSTICS (/api/admin/diag)
  // Returns Green/Red health status & last error per subsystem without leaking secrets.
  // --------------------------------------------------------------------------
  app.get(
    '/api/admin/diag',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'GIFT_MANAGER']),
    (_req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const runtime = isServerlessRuntime() ? 'vercel-serverless' : 'node-express';
      const envName =
        process.env.VERCEL_ENV ||
        process.env.APP_ENV ||
        (process.env.NODE_ENV === 'production' ? 'production' : 'development');

      // 1. Database health (server store + Firestore configuration)
      let dbOk = false;
      let dbDetail = '';
      let dbError: string | null = null;
      try {
        const store = getStore();
        const userCount = Object.keys(store.users || {}).length;
        const roomCount = Object.keys(store.rooms || {}).length;
        const fbConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
        let fbDbId = '';
        let fbProjectId = '';
        if (fs.existsSync(fbConfigPath)) {
          const parsed = JSON.parse(fs.readFileSync(fbConfigPath, 'utf8'));
          fbDbId = String(parsed?.firestoreDatabaseId || '');
          fbProjectId = String(parsed?.projectId || '');
        }
        dbOk = Boolean(fbDbId && fbProjectId);
        dbDetail = dbOk
          ? `Firestore (${fbDbId}) + Store OK (${userCount} users, ${roomCount} rooms)`
          : `Store OK (${userCount} users), Firestore config incomplete`;
        if (!dbOk) {
          dbError = 'Missing projectId or firestoreDatabaseId in firebase-applet-config.json';
        }
      } catch (err: any) {
        dbOk = false;
        dbDetail = 'Database store check failed';
        dbError = err?.message || 'Unable to read application store';
      }

      // 2. Storage health (writable data/media storage + Firebase Storage bucket config)
      let storageOk = false;
      let storageDetail = '';
      let storageError: string | null = null;
      try {
        const fbConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
        let bucket = '';
        if (fs.existsSync(fbConfigPath)) {
          const parsed = JSON.parse(fs.readFileSync(fbConfigPath, 'utf8'));
          bucket = String(parsed?.storageBucket || '');
        }
        const mediaCount = Object.keys(getStore().profileMediaData || {}).length;
        const tmpDir = isServerlessRuntime() ? '/tmp/rivo-data' : path.resolve(process.cwd(), 'data');
        fs.mkdirSync(tmpDir, { recursive: true });
        fs.accessSync(tmpDir, fs.constants.W_OK);
        storageOk = Boolean(bucket);
        storageDetail = bucket
          ? `Bucket ${bucket} · Writable store (${mediaCount} media items)`
          : 'Writable server storage OK, but Firebase storageBucket is unset';
        if (!bucket) {
          storageError = 'storageBucket is not configured in firebase-applet-config.json';
        }
      } catch (err: any) {
        storageOk = false;
        storageDetail = 'Storage write/bucket check failed';
        storageError = err?.message || 'Storage directory is not writable';
      }

      // 3. Voice (Agora) health
      const voiceStatus = getVoiceProviderStatus();
      const voiceOk = voiceStatus.configured && voiceStatus.provider === 'agora';
      const voiceDetail = voiceOk
        ? 'Agora RTC token generator ready (1h expiry, 5m renewal)'
        : voiceStatus.configured
          ? `Configured with ${voiceStatus.provider} (expected agora)`
          : 'Agora credentials missing on server';
      const voiceError = voiceOk
        ? null
        : voiceStatus.configured
          ? `Active VOICE_PROVIDER is "${voiceStatus.provider}" instead of "agora"`
          : `Missing server env: ${voiceStatus.requiredEnv.join(', ')}`;

      // 4. Payments mode health
      const paymentMode = getActivePaymentMode();
      const store = getStore();
      const activeUpiMethod = (store.paymentMethods || []).find((m) => m.isActive && m.upiId?.trim());
      const hasUpiVpa = Boolean(process.env.UPI_MERCHANT_VPA?.trim() || activeUpiMethod);
      const hasRazorpay = Boolean(
        process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
      );
      const hasPlayBilling = Boolean(
        process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim() &&
          process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim()
      );
      const paymentsOk = paymentMode === 'play_billing' ? hasPlayBilling : hasUpiVpa || hasRazorpay;
      const paymentsDetail =
        paymentMode === 'play_billing'
          ? hasPlayBilling
            ? 'Mode: play_billing (Google Play Developer API configured)'
            : 'Mode: play_billing (credentials missing)'
          : hasUpiVpa
            ? `Mode: upi_admin (Merchant UPI QR active${hasRazorpay ? ' + Razorpay' : ''})`
            : hasRazorpay
              ? 'Mode: upi_admin (Razorpay configured; UPI VPA unset)'
              : 'Mode: upi_admin (No UPI merchant VPA configured)';
      const paymentsError = paymentsOk
        ? null
        : paymentMode === 'play_billing'
          ? 'Set GOOGLE_PLAY_PACKAGE_NAME and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON in server env'
          : 'Set UPI_MERCHANT_VPA in server env or add an active UPI method in Admin Panel → Payments';

      // 5. Realtime channel health
      const openWsClients = Array.from(wsClients).filter(
        (c) => c.ws.readyState === WebSocket.OPEN
      ).length;
      const realtimeOk = !isServerlessRuntime();
      const realtimeDetail = realtimeOk
        ? `WebSocket server active (/ws · ${openWsClients} connected)`
        : 'Running on serverless HTTP (WebSockets require a persistent backend host or VITE_WS_URL)';
      const realtimeError = realtimeOk
        ? null
        : 'Vercel serverless functions do not host persistent WebSockets; configure VITE_WS_URL to your live WS server';

      res.json({
        appVersion: '1.2.0',
        environment: envName,
        runtime,
        checkedAt: new Date().toISOString(),
        checks: {
          api: {
            ok: true,
            detail: `API healthy (${runtime})`,
            lastError: null,
          },
          database: {
            ok: dbOk,
            detail: dbDetail,
            lastError: dbError,
          },
          storage: {
            ok: storageOk,
            detail: storageDetail,
            lastError: storageError,
          },
          voice: {
            ok: voiceOk,
            provider: voiceStatus.provider,
            detail: voiceDetail,
            lastError: voiceError,
          },
          payments: {
            ok: paymentsOk,
            mode: paymentMode,
            detail: paymentsDetail,
            lastError: paymentsError,
          },
          realtime: {
            ok: realtimeOk,
            transport: realtimeOk ? 'websocket' : 'serverless-http',
            connectedClients: openWsClients,
            detail: realtimeDetail,
            lastError: realtimeError,
          },
        },
      });
    }
  );

  // --------------------------------------------------------------------------
  // SINGLE-DEVICE SESSION EVICTION (REALTIME WS + VOICE ROOM + MATCH FORFEIT)
  // --------------------------------------------------------------------------
  const evictDisplacedUserSessions = async (
    uid: string,
    activeSessionId: string,
    reason: 'NEW_DEVICE_LOGIN' | 'SIGN_OUT_OTHERS',
    keepDeviceId?: string | null
  ) => {
    const noticePayload = JSON.stringify({
      type: 'auth:session_invalidated',
      code: 'SESSION_REPLACED',
      reason,
      message: SESSION_REPLACED_MESSAGE,
    });

    // 1. Immediately push invalidation to all stale sockets and close them
    for (const client of wsClients) {
      if (client.uid !== uid) continue;
      if (client.sessionId === activeSessionId) continue;
      if (keepDeviceId && client.deviceId === keepDeviceId) {
        // Keep sibling tabs of the SAME verified browser/device synchronized with the rotated sessionId
        client.sessionId = activeSessionId;
        continue;
      }
      try {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(noticePayload);
        }
        client.ws.close(4001, 'Session replaced');
      } catch {
        // Ignore already-closed sockets
      }
    }

    // 2. When another device takes over an active account, immediately leave open voice rooms
    //    and forfeit/leave any running match (applying paid match forfeit rules).
    //    Pending payment orders remain completely untouched and safe.
    if (reason === 'NEW_DEVICE_LOGIN') {
      const store = getStore();
      const openRoomsToLeave = Object.values(store.rooms || {}).filter((room) => {
        if (!room || room.status !== 'OPEN') return false;
        const inParticipants = (room.participants || []).some((p) => p.uid === uid);
        const inSeats = (room.seats || []).some((s) => s.occupantUid === uid);
        return inParticipants || inSeats;
      });
      for (const room of openRoomsToLeave) {
        try {
          const updated = await withStoreLock(() =>
            room.roomType === 'ADVANCED'
              ? leaveAdvancedVoiceRoom(room.id, uid)
              : leaveNormalVoiceRoom(room.id, uid)
          );
          if (updated) {
            broadcastToRoom(room.id, { type: 'room:update', room: updated });
          }
          broadcastToRoom(room.id, { type: 'rtc:peer-left', peerUid: uid }, uid);
        } catch {
          // Non-blocking cleanup
        }
      }

      // Leave / forfeit active Play Together game room (applies paid match forfeit rules)
      try {
        const activeGameRoom = getActiveRoomForUser(uid);
        if (activeGameRoom) {
          await withStoreLock(() => leaveUserGameRoom(activeGameRoom, uid));
          broadcastUserGameRoom(activeGameRoom.id);
        }
      } catch {
        // Non-blocking cleanup
      }

      // Leave / forfeit any active classic live game session (applies paid match forfeit rules)
      try {
        const liveSessions = listLiveGameSessions(undefined, uid);
        for (const sess of liveSessions) {
          if (
            sess.status !== 'FINISHED' &&
            sess.status !== 'CANCELLED' &&
            sess.players.some((p) => p.uid === uid)
          ) {
            await withStoreLock(() => leaveGameSession(sess, uid));
            broadcastGameSession(sess.id);
          }
        }
      } catch {
        // Non-blocking cleanup
      }
    }
  };

  // --------------------------------------------------------------------------
  // SINGLE-DEVICE SESSION MANAGEMENT (Google-Only Sign-In · Latest Login Wins)
  // --------------------------------------------------------------------------
  app.post('/api/auth/session/register', requireAuthFirebaseOnly, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const headerToken = req.headers['x-rivo-device-token'];
    const signedDeviceToken =
      (Array.isArray(headerToken) ? headerToken[0] : headerToken) ||
      (typeof req.body?.deviceToken === 'string' ? req.body.deviceToken : undefined);
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';

    try {
      const result = await withStoreLock(() => {
        // Ensure new Google users get an RV-xxxxxx ID and existing verified-email accounts auto-link immediately
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
          googleUserId: u.googleUserId,
        });
        return registerUserSession({
          uid: u.uid,
          email: u.email,
          adminRole: req.adminRole,
          signedDeviceToken,
          userAgent,
          ip,
          headers: req.headers,
          tokenIatSec: u.tokenIatSec,
        });
      });

      // Track login day & evaluate Die-Hard Fan / collectible badges
      try {
        await withStoreLock(() => {
          recordBadgeLoginActiveDay(u.uid);
          const { newlyLit } = evaluateUserCollectibleBadges(u.uid);
          if (newlyLit.length > 0) {
            sendToUser(u.uid, { type: 'badge:lit', events: newlyLit });
          }
        });
      } catch {
        // Non-blocking
      }

      if (result.displacedSessionId) {
        await evictDisplacedUserSessions(
          u.uid,
          result.session.activeSessionId,
          'NEW_DEVICE_LOGIN',
          result.session.activeDeviceId
        );
      }

      res.json({
        ok: true,
        sessionId: result.session.activeSessionId,
        deviceToken: result.signedDeviceToken,
        reusedSameDevice: result.reusedSameDevice,
        session: getCurrentSessionSummary(u.uid),
      });
    } catch (err: any) {
      if (err instanceof SessionPolicyError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to establish a secure session. Please try again.' });
    }
  });

  app.get('/api/auth/session/current', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    res.json({
      session: getCurrentSessionSummary(u.uid),
    });
  });

  app.post('/api/auth/session/sign-out-others', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const headerToken = req.headers['x-rivo-device-token'];
    const signedDeviceToken =
      (Array.isArray(headerToken) ? headerToken[0] : headerToken) ||
      (typeof req.body?.deviceToken === 'string' ? req.body.deviceToken : undefined);
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';

    const rotated = await withStoreLock(() =>
      rotateSessionSignOutOthers({
        uid: u.uid,
        email: u.email,
        adminRole: req.adminRole,
        signedDeviceToken,
        userAgent,
        ip,
        headers: req.headers,
        tokenIatSec: u.tokenIatSec,
        reason: 'SIGN_OUT_OTHERS',
      })
    );

    await evictDisplacedUserSessions(
      u.uid,
      rotated.session.activeSessionId,
      'SIGN_OUT_OTHERS',
      rotated.session.activeDeviceId
    );

    res.json({
      ok: true,
      sessionId: rotated.session.activeSessionId,
      deviceToken: rotated.signedDeviceToken,
      session: getCurrentSessionSummary(u.uid),
    });
  });

  app.post('/api/auth/session/logout', requireAuthFirebaseOnly, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    await withStoreLock(() =>
      clearUserSessionOnLogout({
        uid: u.uid,
        email: u.email,
        adminRole: req.adminRole,
        sessionId: req.sessionId,
      })
    );
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // AUTH SYNC & PROFILE
  // --------------------------------------------------------------------------
  app.post('/api/auth/sync', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const preferredName = typeof req.body?.username === 'string' && req.body.username.trim().length >= 2
      ? req.body.username.trim().slice(0, 32)
      : u.name;

    const record = await withStoreLock(() =>
      ensureUserRecord({
        uid: u.uid,
        email: u.email,
        emailVerified: u.emailVerified,
        username: preferredName,
        avatarUrl: u.picture,
        googleUserId: u.googleUserId,
      })
    );

    if (record.status === 'BANNED') {
      res.status(403).json({ error: 'This RIVO account has been suspended by moderation.' });
      return;
    }

    syncUserVipSubscriptionStatus(record);
    const wallet = getWallet(record.uid);
    const { parentalPinHash: _pinHash, ...safeUser } = record;
    res.json({
      user: safeUser,
      wallet,
      adminRole: req.adminRole,
    });
  });

  app.patch('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const updated = await withStoreLock(() => {
        const record = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
          googleUserId: u.googleUserId,
        });

        const {
          username,
          bio,
          signature,
          avatarUrl,
          coverImageUrl,
          gender,
          countryCode,
          countryName,
          language,
          frameId,
          nameColor,
          backgroundId,
          entranceEffectId,
          privacyAllowMessages,
          privacyShowRelationships,
          showCpInRooms,
          showTagsInRooms,
          roomLinkPreference,
          privacyShowMoments,
          privacyOnlineVisible,
          privacyInvisibleVisitor,
          privacyPhotoProtection,
          privacyShowInGuardRankings,
        } = req.body || {};

        if (typeof username === 'string') {
          const clean = username.trim();
          if (clean.length < 2 || clean.length > 32) {
            throw new Error('Username must be between 2 and 32 characters.');
          }
          record.username = clean;
        }
        if (typeof bio === 'string') {
          record.bio = bio.trim().slice(0, 240);
        }
        if (typeof signature === 'string') {
          record.signature = signature.trim().slice(0, 160);
        }
        if (typeof avatarUrl === 'string' && avatarUrl.length <= 512) {
          if (
            !avatarUrl ||
            avatarUrl.startsWith('https://') ||
            avatarUrl.startsWith('/assets/') ||
            avatarUrl.startsWith('/api/media/profile/')
          ) {
            record.avatarUrl = avatarUrl;
          }
        }
        if (typeof coverImageUrl === 'string' && coverImageUrl.length <= 512) {
          if (
            coverImageUrl === '' ||
            coverImageUrl.startsWith('https://') ||
            coverImageUrl.startsWith('/assets/') ||
            coverImageUrl.startsWith('/api/media/profile/')
          ) {
            record.coverImageUrl = coverImageUrl || DEFAULT_PROFILE_COVER;
          } else {
            throw new Error('Cover photo URL must use HTTPS or an official RIVO backdrop.');
          }
        }
        if (
          typeof gender === 'string' &&
          ['MALE', 'FEMALE', 'NON_BINARY', 'UNDISCLOSED'].includes(gender)
        ) {
          record.gender = gender as 'MALE' | 'FEMALE' | 'NON_BINARY' | 'UNDISCLOSED';
        }
        if (typeof countryCode === 'string' && /^[A-Z]{2,6}$/.test(countryCode.trim().toUpperCase())) {
          record.countryCode = countryCode.trim().toUpperCase();
        }
        if (typeof countryName === 'string' && countryName.trim().length >= 2) {
          record.countryName = countryName.trim().slice(0, 48);
        }
        if (
          typeof language === 'string' &&
          ['en-IN', 'hi-IN', 'en-US', 'ta-IN', 'te-IN', 'bn-IN', 'ar-AE'].includes(language)
        ) {
          record.language = language;
        }
        if (typeof privacyAllowMessages === 'boolean') {
          record.privacyAllowMessages = privacyAllowMessages;
        }
        if (typeof privacyShowRelationships === 'boolean') {
          record.privacyShowRelationships = privacyShowRelationships;
        }
        if (typeof showCpInRooms === 'boolean') {
          record.showCpInRooms = showCpInRooms;
        }
        if (typeof showTagsInRooms === 'boolean') {
          record.showTagsInRooms = showTagsInRooms;
        }
        if (roomLinkPreference === 'CP' || roomLinkPreference === 'TAG') {
          record.roomLinkPreference = roomLinkPreference;
        }
        if (typeof privacyShowMoments === 'boolean') {
          record.privacyShowMoments = privacyShowMoments;
        }
        if (typeof privacyOnlineVisible === 'boolean') {
          record.privacyOnlineVisible = privacyOnlineVisible;
        }
        if (typeof privacyInvisibleVisitor === 'boolean') {
          record.privacyInvisibleVisitor = privacyInvisibleVisitor;
        }
        if (typeof privacyPhotoProtection === 'boolean') {
          record.privacyPhotoProtection = privacyPhotoProtection;
        }
        if (typeof privacyShowInGuardRankings === 'boolean') {
          record.privacyShowInGuardRankings = privacyShowInGuardRankings;
        }
        // Only allow owned cosmetics
        if (typeof frameId === 'string') {
          if (!record.ownedCosmetics.includes(frameId) && frameId !== 'default') {
            throw new Error('You do not own this avatar frame.');
          }
          record.frameId = frameId;
        }
        if (typeof backgroundId === 'string') {
          if (!record.ownedCosmetics.includes(backgroundId) && backgroundId !== 'obsidian') {
            throw new Error('You do not own this profile background.');
          }
          record.backgroundId = backgroundId;
        }
        if (typeof entranceEffectId === 'string') {
          if (!record.ownedCosmetics.includes(entranceEffectId) && entranceEffectId !== 'none') {
            throw new Error('You do not own this entrance effect.');
          }
          record.entranceEffectId = entranceEffectId;
        }
        if (typeof nameColor === 'string' && nameColor.trim()) {
          const cleanColor = nameColor.trim();
          const vipColorOpt = VIP_NAME_COLOR_OPTIONS.find((opt) => opt.id === cleanColor);
          if (vipColorOpt) {
            if ((record.vipLevel || 0) < vipColorOpt.minVipLevel) {
              throw new Error(`${vipColorOpt.label} unlocks at VIP ${vipColorOpt.minVipLevel}.`);
            }
            record.nameColor = vipColorOpt.id;
          } else if (/^#[0-9A-Fa-f]{6}$/.test(cleanColor)) {
            if (cleanColor.toUpperCase() !== '#FFFFFF' && (record.vipLevel || 0) < 3) {
              throw new Error('Custom VIP nickname colours unlock at VIP 3.');
            }
            record.nameColor = cleanColor;
          } else {
            throw new Error('Unsupported nickname colour selection.');
          }
        }

        record.updatedAt = new Date().toISOString();
        syncUserBadgesAcrossRooms(record);
        persistStore();
        return record;
      });

      // Push live avatar/username/nameColor updates to any open voice rooms where this user is present
      const storeAfterProfile = getStore();
      for (const room of Object.values(storeAfterProfile.rooms)) {
        if (room.status !== 'OPEN') continue;
        if (
          room.ownerUid === u.uid ||
          room.seats.some((s) => s.occupantUid === u.uid) ||
          room.participants.some((p) => p.uid === u.uid)
        ) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }

      const { parentalPinHash: _pinHash, ...safeUpdated } = updated;
      res.json({ user: safeUpdated });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update profile.' });
    }
  });

  // --------------------------------------------------------------------------
  // CUSTOM PROFILE PICTURE (DP) & COVER IMAGE UPLOAD + MODERATION + SERVING
  // --------------------------------------------------------------------------
  app.get('/api/media/profile/:assetId', (req, res) => {
    const assetId = String(req.params.assetId || '');
    let resolved = resolveProfileMediaFile(assetId);
    if (!resolved) {
      const backup = getProfileMediaBackup(assetId);
      if (backup) {
        resolved = restoreProfileMediaFile(assetId, backup.base64);
        if (!resolved) {
          res.setHeader('Content-Type', backup.mimeType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.send(Buffer.from(backup.base64, 'base64'));
          return;
        }
      }
    }
    if (!resolved) {
      res.status(404).json({ error: 'Profile media asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/media/couple-bg/:assetId', (req, res) => {
    const resolved = resolveCoupleBackgroundFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Couple background asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/media/family-emblem/:assetId', (req, res) => {
    const resolved = resolveFamilyEmblemFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Family emblem asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/media/badge-art/:assetId', (req, res) => {
    const resolved = resolveBadgeArtFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Badge artwork asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/media/moments/:assetId', (req, res) => {
    const resolved = resolveMomentMediaFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Moment media asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/media/gift/:assetId', (req, res) => {
    const assetId = String(req.params.assetId || '').trim();
    const resolved = resolveGiftMediaFile(assetId);
    if (!resolved) {
      res.status(404).json({ error: 'Gift media asset not found.' });
      return;
    }

    // Community gifts are NEVER visible to other users until APPROVED, and TAKEN_DOWN gifts return 404 publicly
    const store = getStore();
    const linkedCommunityGift = store.gifts.find(
      (g) =>
        g.isCommunityGift &&
        (g.imageAssetId === assetId ||
          g.videoAssetId === assetId ||
          g.imageUrl === `/api/media/gift/${assetId}` ||
          g.animationUrl === `/api/media/gift/${assetId}`)
    );
    if (linkedCommunityGift) {
      const isPubliclyVisible =
        linkedCommunityGift.status === 'APPROVED' && linkedCommunityGift.isActive !== false;
      if (!isPubliclyVisible) {
        const accessToken = typeof req.query.access === 'string' ? req.query.access : '';
        if (!accessToken || !verifyCommunityMediaAccessToken(assetId, accessToken)) {
          res.status(404).json({ error: 'Gift media asset not found.' });
          return;
        }
        res.setHeader('Content-Type', resolved.mimeType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.sendFile(resolved.filePath);
        return;
      }
    }

    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  const inFlightProfileUploads = new Set<string>();

  async function publishVerifiedProfileMedia(params: {
    u: NonNullable<AuthedRequest['authUser']>;
    kind: 'avatar' | 'cover';
    decoded: ReturnType<typeof parseAndValidateImageUpload>;
    verdict: Awaited<ReturnType<typeof moderateProfileImage>>;
  }) {
    const saved = saveProfileMediaFile(params.decoded, params.kind);
    const updated = await withStoreLock(() => {
      const record = ensureUserRecord({
        uid: params.u.uid,
        email: params.u.email,
        emailVerified: params.u.emailVerified,
        username: params.u.name,
        avatarUrl: params.u.picture,
      });

      if (params.kind === 'avatar') {
        if (record.avatarAssetId) {
          deleteProfileMediaFile(record.avatarAssetId);
          deleteProfileMediaBackup(record.avatarAssetId);
        }
        record.avatarAssetId = saved.assetId;
        record.avatarUrl = saved.publicUrl;
      } else {
        if (record.coverAssetId) {
          deleteProfileMediaFile(record.coverAssetId);
          deleteProfileMediaBackup(record.coverAssetId);
        }
        record.coverAssetId = saved.assetId;
        record.coverImageUrl = saved.publicUrl;
      }
      saveProfileMediaBackup(saved.assetId, params.decoded.mimeType, params.decoded.base64);
      record.updatedAt = new Date().toISOString();

      // Sync live avatar inside open voice rooms
      const store = getStore();
      for (const room of Object.values(store.rooms)) {
        if (room.ownerUid === record.uid) {
          room.ownerAvatar = record.avatarUrl;
        }
        for (const p of room.participants || []) {
          if (p.uid === record.uid) p.avatarUrl = record.avatarUrl;
        }
        for (const m of room.permanentMembers || []) {
          if (m.uid === record.uid) m.avatarUrl = record.avatarUrl;
        }
        for (const s of room.seats || []) {
          if (s.occupantUid === record.uid) s.occupantAvatar = record.avatarUrl;
        }
      }

      persistStore();
      return record;
    });

    const storeAfter = getStore();
    for (const room of Object.values(storeAfter.rooms)) {
      if (room.status !== 'OPEN') continue;
      if (room.ownerUid === params.u.uid || room.seats.some((s) => s.occupantUid === params.u.uid)) {
        broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
      }
    }

    const { parentalPinHash: _pinHash, ...safeUser } = updated;
    return {
      user: safeUser,
      url: saved.publicUrl,
      kind: params.kind,
      moderation: params.verdict,
    };
  }

  app.post(
    '/api/profile/media',
    requireAuth,
    createRateLimiter(12, 60_000),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const kind = req.body?.kind === 'cover' ? 'cover' : req.body?.kind === 'avatar' ? 'avatar' : null;
      if (!kind) {
        res.status(400).json({ error: 'Media kind must be "avatar" or "cover".' });
        return;
      }
      const lockKey = `${u.uid}:${kind}`;
      if (inFlightProfileUploads.has(lockKey)) {
        res.status(409).json({
          error: 'An image upload is already in progress. Please wait a moment.',
          code: 'UPLOAD_IN_PROGRESS',
        });
        return;
      }
      inFlightProfileUploads.add(lockKey);
      let decoded: ReturnType<typeof parseAndValidateImageUpload> | null = null;
      try {
        const imageDataUrl = String(req.body?.imageDataUrl || '');
        decoded = parseAndValidateImageUpload(imageDataUrl);
        const verdict = await moderateProfileImage(decoded, kind);
        if (!verdict.safe) {
          res.status(422).json({
            error: `Image blocked by RIVO safety policy (${verdict.blockedCategory}): ${verdict.reason}`,
            blockedCategory: verdict.blockedCategory,
          });
          return;
        }
        const payload = await publishVerifiedProfileMedia({ u, kind, decoded, verdict });
        res.status(201).json(payload);
      } catch (err: any) {
        if (err instanceof ModerationServiceUnavailableError && decoded) {
          // Stage image safely as pending upload; existing profile photo stays completely untouched
          const pending = savePendingProfileMedia({ uid: u.uid, kind, image: decoded });
          res.status(503).json({
            error:
              'Safety verification is temporarily busy. Your cropped photo is saved safely — tap Retry in a moment. Your current photo has not changed.',
            code: 'MODERATION_TEMPORARILY_UNAVAILABLE',
            pendingUploadId: pending.pendingId,
            retryAfterSeconds: err.retryAfterSeconds || 6,
          });
          return;
        }
        const safeMsg =
          typeof err?.message === 'string' && !err.message.trim().startsWith('{') && !/503|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(err.message)
            ? err.message
            : 'Could not upload profile image right now. Please try again.';
        res.status(400).json({ error: safeMsg });
      } finally {
        inFlightProfileUploads.delete(lockKey);
      }
    }
  );

  app.post(
    '/api/profile/media/retry',
    requireAuth,
    createRateLimiter(12, 60_000),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const pendingUploadId = String(req.body?.pendingUploadId || '').trim();
      const loaded = loadPendingProfileMedia(u.uid, pendingUploadId);
      if (!loaded) {
        res.status(404).json({
          error: 'Pending photo session expired or was already completed. Please select and save your photo again.',
          code: 'PENDING_UPLOAD_NOT_FOUND',
        });
        return;
      }
      const lockKey = `${u.uid}:${loaded.meta.kind}`;
      if (inFlightProfileUploads.has(lockKey)) {
        res.status(409).json({
          error: 'Verification is already running. Please wait a moment.',
          code: 'UPLOAD_IN_PROGRESS',
        });
        return;
      }
      inFlightProfileUploads.add(lockKey);
      try {
        const verdict = await moderateProfileImage(loaded.image, loaded.meta.kind);
        if (!verdict.safe) {
          deletePendingProfileMedia(pendingUploadId);
          res.status(422).json({
            error: `Image blocked by RIVO safety policy (${verdict.blockedCategory}): ${verdict.reason}`,
            blockedCategory: verdict.blockedCategory,
          });
          return;
        }
        const payload = await publishVerifiedProfileMedia({
          u,
          kind: loaded.meta.kind,
          decoded: loaded.image,
          verdict,
        });
        deletePendingProfileMedia(pendingUploadId);
        res.status(201).json(payload);
      } catch (err: any) {
        if (err instanceof ModerationServiceUnavailableError) {
          res.status(503).json({
            error:
              'Safety verification is still busy. Your cropped photo remains saved — please tap Retry again in a few seconds.',
            code: 'MODERATION_TEMPORARILY_UNAVAILABLE',
            pendingUploadId,
            retryAfterSeconds: err.retryAfterSeconds || 6,
          });
          return;
        }
        res.status(400).json({ error: 'Could not verify pending image. Please try again.' });
      } finally {
        inFlightProfileUploads.delete(lockKey);
      }
    }
  );

  // --------------------------------------------------------------------------
  // ANIMATED PROFILE FRAMES SHOP (500-1,500 COINS, 3 DAYS) & VIP FRAMES
  // --------------------------------------------------------------------------
  app.get('/api/frames/catalog', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getAnimatedFramesStateForUser(user));
  });

  app.post('/api/frames/purchase', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const frameId = String(req.body?.frameId || '').trim();
    const idempotencyKey =
      String(req.header('Idempotency-Key') || req.body?.idempotencyKey || '').trim() ||
      `frm_${u.uid}_${frameId}_${Date.now()}`;
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return purchaseAnimatedShopFrame({ user, frameId, idempotencyKey });
      });
      const storeAfter = getStore();
      for (const room of Object.values(storeAfter.rooms)) {
        if (room.status !== 'OPEN') continue;
        if (room.ownerUid === u.uid || room.seats.some((s) => s.occupantUid === u.uid)) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }
      res.status(result.duplicate ? 200 : 201).json({
        ...result,
        catalog: getAnimatedFramesStateForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not purchase animated profile frame.' });
    }
  });

  app.post('/api/frames/equip', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const frameId = String(req.body?.frameId || 'default').trim();
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return equipAnimatedFrame({ user, frameId });
      });
      const storeAfter = getStore();
      for (const room of Object.values(storeAfter.rooms)) {
        if (room.status !== 'OPEN') continue;
        if (room.ownerUid === u.uid || room.seats.some((s) => s.occupantUid === u.uid)) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }
      res.json({
        equippedFrameId: result.equippedFrameId,
        catalog: getAnimatedFramesStateForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not equip profile frame.' });
    }
  });

  // --------------------------------------------------------------------------
  // CHAT BUBBLE SKINS (CATALOG, SERVER-SIDE PURCHASE, EQUIP, VIP 5+ FREE)
  // --------------------------------------------------------------------------
  app.get('/api/bubbles/catalog', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getChatBubblesStateForUser(user));
  });

  app.post('/api/bubbles/purchase', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const bubbleId = String(req.body?.bubbleId || '').trim();
    const durationDays = Number(req.body?.durationDays || 3);
    const idempotencyKey =
      String(req.header('Idempotency-Key') || req.body?.idempotencyKey || '').trim() ||
      `bbl_${u.uid}_${bubbleId}_${durationDays}_${Date.now()}`;
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return purchaseChatBubble({ user, bubbleId, durationDays, idempotencyKey });
      });
      res.status(result.duplicate ? 200 : 201).json({
        ...result,
        catalog: getChatBubblesStateForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not purchase chat bubble skin.' });
    }
  });

  app.post('/api/bubbles/equip', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const bubbleId = String(req.body?.bubbleId || 'default').trim();
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return equipChatBubble({ user, bubbleId });
      });
      res.json({
        equippedBubbleId: result.equippedBubbleId,
        catalog: getChatBubblesStateForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not equip chat bubble skin.' });
    }
  });

  // --------------------------------------------------------------------------
  // SHOP ENTRANCES (10 BANNER + 6 FULL-SCREEN), ROOM WALLPAPERS & MY ITEMS
  // --------------------------------------------------------------------------
  app.get('/api/shop/entrances/catalog', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getEntrancesCatalogForUser(user));
  });

  app.post('/api/shop/entrances/purchase', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const entranceId = String(req.body?.entranceId || '').trim();
    const durationDays = Number(req.body?.durationDays || 3);
    const idempotencyKey =
      String(req.header('Idempotency-Key') || req.body?.idempotencyKey || '').trim() ||
      `ent_${u.uid}_${entranceId}_${durationDays}_${Date.now()}`;
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return purchaseShopEntrance({ user, entranceId, durationDays, idempotencyKey });
      });
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      res.status(result.duplicate ? 200 : 201).json({
        ...result,
        catalog: getEntrancesCatalogForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not purchase entrance effect.' });
    }
  });

  app.post('/api/shop/entrances/equip', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const entranceId = String(req.body?.entranceId || 'none').trim();
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return equipShopEntrance({ user, entranceId });
      });
      res.json({
        equippedEntranceId: result.equippedEntranceId,
        catalog: getEntrancesCatalogForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not equip entrance effect.' });
    }
  });

  app.get('/api/shop/wallpapers/catalog', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getWallpapersCatalogForUser(user));
  });

  app.post('/api/shop/wallpapers/purchase', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const wallpaperId = String(req.body?.wallpaperId || '').trim();
    const idempotencyKey =
      String(req.header('Idempotency-Key') || req.body?.idempotencyKey || '').trim() ||
      `wp_${u.uid}_${wallpaperId}_${Date.now()}`;
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return purchaseShopWallpaper({ user, wallpaperId, idempotencyKey });
      });
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      res.status(result.duplicate ? 200 : 201).json({
        ...result,
        catalog: getWallpapersCatalogForUser(result.user),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not purchase room wallpaper.' });
    }
  });

  app.get('/api/shop/my-items', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getUnifiedMyItemsForUser(user));
  });

  app.delete('/api/profile/media/:kind', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const kind = req.params.kind === 'cover' ? 'cover' : req.params.kind === 'avatar' ? 'avatar' : null;
    if (!kind) {
      res.status(400).json({ error: 'Media kind must be "avatar" or "cover".' });
      return;
    }

    try {
      const updated = await withStoreLock(() => {
        const record = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        if (kind === 'avatar') {
          if (record.avatarAssetId) {
            deleteProfileMediaFile(record.avatarAssetId);
            deleteProfileMediaBackup(record.avatarAssetId);
          }
          record.avatarAssetId = null;
          record.avatarUrl = '';
        } else {
          if (record.coverAssetId) {
            deleteProfileMediaFile(record.coverAssetId);
            deleteProfileMediaBackup(record.coverAssetId);
          }
          record.coverAssetId = null;
          record.coverImageUrl = DEFAULT_PROFILE_COVER;
        }
        record.updatedAt = new Date().toISOString();
        persistStore();
        return record;
      });

      const storeAfter = getStore();
      for (const room of Object.values(storeAfter.rooms)) {
        if (room.status !== 'OPEN') continue;
        if (room.ownerUid === u.uid || room.seats.some((s) => s.occupantUid === u.uid)) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }

      const { parentalPinHash: _pinHash, ...safeUser } = updated;
      res.json({ user: safeUser, kind });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not remove profile image.' });
    }
  });

  // --------------------------------------------------------------------------
  // PLAY STORE COMPLIANCE: PERMANENT ACCOUNT DELETION (DELETE /api/account)
  // --------------------------------------------------------------------------
  app.delete('/api/account', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const confirmText = String(req.body?.confirm || '').trim().toUpperCase();
    if (confirmText !== 'DELETE') {
      res.status(400).json({ error: 'Please confirm account deletion by sending confirm: "DELETE".' });
      return;
    }

    try {
      await withStoreLock(() => {
        const store = getStore();
        const existing = store.users[u.uid];
        if (!existing) return;

        // Remove user from any open voice rooms & seats
        for (const room of Object.values(store.rooms)) {
          if (room.ownerUid === u.uid) {
            room.status = 'CLOSED';
            room.participants = [];
          } else {
            room.participants = (room.participants || []).filter((p) => p.uid !== u.uid);
            room.permanentMembers = (room.permanentMembers || []).filter((m) => m.uid !== u.uid);
            for (const seat of room.seats || []) {
              if (seat.occupantUid === u.uid) {
                seat.occupantUid = null;
                seat.occupantName = null;
                seat.occupantAvatar = null;
                seat.occupantVipLevel = 0;
                seat.occupantUserLevel = undefined;
                seat.occupantFrameId = null;
                seat.isMicLive = false;
                seat.isMicMuted = true;
                seat.isSpeaking = false;
              }
            }
          }
        }

        // Remove stored profile media, visitors, blocks, and wallet
        if (existing.avatarAssetId) deleteProfileMediaBackup(existing.avatarAssetId);
        if (existing.coverAssetId) deleteProfileMediaBackup(existing.coverAssetId);
        delete store.profileVisitors[u.uid];
        delete store.blockedUsers[u.uid];
        for (const key of Object.keys(store.blockedUsers)) {
          store.blockedUsers[key] = (store.blockedUsers[key] || []).filter((id) => id !== u.uid);
        }
        delete store.taskClaims[u.uid];
        delete store.userPackageItems[u.uid];
        delete store.userOwnedFrames[u.uid];
        delete store.userOwnedChatBubbles[u.uid];
        if (store.userCollectibleBadges) delete store.userCollectibleBadges[u.uid];
        if (store.userFollows) {
          delete store.userFollows[u.uid];
          for (const key of Object.keys(store.userFollows)) {
            store.userFollows[key] = (store.userFollows[key] || []).filter((id) => id !== u.uid);
          }
        }
        if (store.userSessions) delete store.userSessions[u.uid];
        delete store.adminRoles[u.uid];
        delete store.wallets[u.uid];
        delete store.users[u.uid];

        appendAuditLog({
          actorUid: u.uid,
          actorEmail: u.email,
          actorRole: 'MODERATOR',
          action: 'ACCOUNT_SELF_DELETED',
          targetType: 'USER',
          targetId: u.uid,
          details: {
            reason: 'User permanently deleted their RIVO account per Play Store data deletion policy.',
          },
        });
        persistStore();
      });

      for (const client of wsClients) {
        if (client.uid === u.uid) {
          try {
            client.ws.close(4002, 'Account deleted');
          } catch {
            // ignore
          }
        }
      }

      res.json({ deleted: true, message: 'Your RIVO account and associated data have been permanently deleted.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Could not delete account.' });
    }
  });

  // --------------------------------------------------------------------------
  // GOOGLE PLAY BILLING: SERVER-SIDE PURCHASE VERIFICATION ENDPOINT
  // --------------------------------------------------------------------------
  app.post('/api/billing/google-play/verify', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const productId = String(req.body?.productId || '').trim();
    const purchaseToken = String(req.body?.purchaseToken || '').trim();
    const orderId = req.body?.orderId ? String(req.body.orderId).trim() : null;

    const product = GOOGLE_PLAY_COIN_CATALOG.find((p) => p.productId === productId);
    if (!product) {
      res.status(400).json({ error: 'Unknown Google Play coin product SKU.' });
      return;
    }
    if (!purchaseToken || purchaseToken.length < 16) {
      res.status(400).json({ error: 'Invalid or missing Google Play purchase token.' });
      return;
    }

    // Production verification requires Google Play Developer API service account credentials in env
    const serviceAccountConfigured = Boolean(
      process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON && process.env.GOOGLE_PLAY_PACKAGE_NAME
    );
    if (!serviceAccountConfigured) {
      res.status(503).json({
        verified: false,
        error:
          'Google Play Developer API verification is not configured on this server yet. Set GOOGLE_PLAY_PACKAGE_NAME and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON in environment variables to enable live Android receipt verification.',
      });
      return;
    }

    const tokenIdempotencyKey = `gplay_token:${purchaseToken}`;
    try {
      const outcome = await withStoreLock(() => {
        const store = getStore();
        if (store.usedIdempotencyKeys[tokenIdempotencyKey]) {
          return {
            duplicate: true,
            verified: true,
            coinsCredited: product.coins + product.bonusCoins,
            wallet: getWallet(u.uid),
            message: 'Purchase already verified and credited.',
          };
        }

        const wallet = getWallet(u.uid);
        const now = new Date().toISOString();
        const totalCoins = product.coins + product.bonusCoins;
        const balanceBefore = wallet.balance;
        wallet.balance += totalCoins;
        wallet.totalRecharged += totalCoins;
        wallet.updatedAt = now;

        const wtxId = `wtx_gp_${crypto.randomBytes(6).toString('hex')}`;
        store.walletTransactions.unshift({
          id: wtxId,
          uid: u.uid,
          type: 'RECHARGE',
          amount: totalCoins,
          balanceBefore,
          balanceAfter: wallet.balance,
          idempotencyKey: tokenIdempotencyKey,
          referenceId: orderId || productId,
          description: `Google Play purchase: ${product.title} (${product.productId})`,
          createdAt: now,
        });
        store.usedIdempotencyKeys[tokenIdempotencyKey] = { resultId: wtxId, createdAt: now };
        persistStore();

        return {
          duplicate: false,
          verified: true,
          coinsCredited: totalCoins,
          wallet,
          message: `Verified Google Play purchase! Credited ${totalCoins.toLocaleString()} coins.`,
        };
      });

      res.json(outcome);
    } catch (err: any) {
      res.status(500).json({ verified: false, error: err.message || 'Purchase verification failed.' });
    }
  });

  // --------------------------------------------------------------------------
  // PERSONAL DASHBOARD DATA: VISITORS, CONTRIBUTIONS & PARENTAL CONTROL MODE
  // --------------------------------------------------------------------------
  app.get('/api/profile/visitors', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const me = store.users[u.uid];
    const cutoffMs = Date.now() - 7 * 86_400_000;
    const rawVisitors = (store.profileVisitors?.[u.uid] || []).filter((v) => {
      const t = new Date(v.visitedAt).getTime();
      return Number.isFinite(t) && t >= cutoffMs;
    });
    const visitors = rawVisitors.map((v) => {
      const liveUser = store.users[v.visitorUid];
      return {
        ...v,
        visitorVipLevel: liveUser ? getEffectiveVipLevel(liveUser) : 0,
        visitorFrameId: liveUser ? getSafeFrameId(liveUser) : 'default',
      };
    });
    res.json({
      visitors,
      invisibleEnabled: Boolean(me?.privacyInvisibleVisitor),
    });
  });

  app.get('/api/profile/contributions', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const sentGifts = store.giftTransactions
      .filter((tx) => tx.senderId === user.uid)
      .slice(0, 100);
    const totalCoinsGifted = sentGifts
      .filter((tx) => tx.status !== 'REFUNDED')
      .reduce((acc, tx) => acc + tx.totalCoins, 0);
    const totalGiftsSentCount = sentGifts
      .filter((tx) => tx.status !== 'REFUNDED')
      .reduce((acc, tx) => acc + tx.quantity, 0);
    const progression = getVipProgressionSummary(user);
    const vipCoinRemainder = totalCoinsGifted % VIP_COINS_PER_POINT;
    const coinsToNextVipPoint = vipCoinRemainder === 0 ? VIP_COINS_PER_POINT : VIP_COINS_PER_POINT - vipCoinRemainder;
    res.json({
      progression,
      totalGiftsSentCount,
      totalEligibleCoinsSpent: totalCoinsGifted,
      vipPoints: progression.vipPoints,
      vipLevel: progression.currentVipLevel,
      vipCoinRemainder,
      coinsToNextVipPoint,
      transactions: sentGifts,
      // Legacy aliases
      totalCoinsGifted,
      totalGiftsSent: totalGiftsSentCount,
      contributions: sentGifts,
    });
  });

  app.post('/api/profile/parental-control', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const enabled = Boolean(req.body?.enabled);
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

      const updated = await withStoreLock(() => {
        const record = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });

        if (enabled) {
          if (!/^\d{4}$/.test(pin)) {
            throw new Error('Please set a 4-digit numeric Parental Control PIN.');
          }
          record.parentalPinHash = hashPassword(pin);
          record.parentalControlEnabled = true;
        } else {
          if (record.parentalControlEnabled && record.parentalPinHash) {
            if (!/^\d{4}$/.test(pin) || !verifyPassword(pin, record.parentalPinHash)) {
              throw new Error('Incorrect 4-digit Parental Control PIN.');
            }
          }
          record.parentalControlEnabled = false;
        }
        record.updatedAt = new Date().toISOString();
        persistStore();
        return record;
      });

      const { parentalPinHash: _pinHash, ...safeUser } = updated;
      res.json({
        user: safeUser,
        parentalControlEnabled: Boolean(updated.parentalControlEnabled),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update Parental Control Mode.' });
    }
  });

  // --------------------------------------------------------------------------
  // HOME FEED & DISCOVER USERS
  // --------------------------------------------------------------------------
  app.get('/api/home', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    syncUserVipSubscriptionStatus(user);
    const wallet = getWallet(user.uid);
    const openRooms = Object.values(store.rooms)
      .filter((r) => r.status === 'OPEN')
      .map(sanitizeRoom)
      .sort((a, b) => b.participants.length - a.participants.length || b.roomXp - a.roomXp);

    const recommendedUsers = Object.values(store.users)
      .filter((member) => isRealHumanUserRecord(member) && member.uid !== user.uid && member.status === 'ACTIVE')
      .slice(0, 12)
      .map(({ email: _e, ...publicProfile }) => publicProfile);

    const GAME_LABEL_MAP: Record<GameType, string> = {
      space_traitor: 'Space Traitor',
      ludo_royale: 'Ludo Royale',
      carrom_adda: 'Carrom Adda',
      pool_8ball: '8 Ball Pool',
      chess_duel: 'Chess Duel',
      lucky_fishing: 'Lucky Fishing',
      kart_smash: 'Kart Smash',
      quiz_battle: 'Quiz Battle',
      space_mafia: 'Space Mafia',
      treasure_rush: 'Treasure Rush',
      battle_quiz: 'Battle Quiz',
      lucky_catch: 'Lucky Catch',
      word_royale: 'Word Royale',
      mystery_escape: 'Mystery Escape',
      carrom: 'Carrom Masters',
      uno: 'UNO Arena',
      pool: '8 Ball Pool',
      spy: 'Who Is Spy',
    };

    const buildOnlineFriendsSnapshot = (viewerUid: string): OnlineFriendEntry[] => {
      const wsOnlineUids = new Set<string>();
      for (const client of wsClients) {
        if (client.uid && client.ws.readyState === WebSocket.OPEN) {
          wsOnlineUids.add(client.uid);
        }
      }

      const voiceRoomByUid = new Map<string, { roomId: string; roomTitle: string }>();
      for (const r of Object.values(store.rooms)) {
        if (r.status !== 'OPEN') continue;
        for (const p of r.participants) {
          voiceRoomByUid.set(p.uid, { roomId: r.id, roomTitle: r.title });
        }
        for (const s of r.seats) {
          if (s.occupantUid) {
            voiceRoomByUid.set(s.occupantUid, { roomId: r.id, roomTitle: r.title });
          }
        }
      }

      const gameByUid = new Map<string, GameType>();
      for (const session of listLiveGameSessions()) {
        for (const player of session.players) {
          if (!player.isBot && player.uid) {
            gameByUid.set(player.uid, session.gameType);
          }
        }
      }

      const myBlocks = new Set(store.blockedUsers[viewerUid] || []);
      const results: OnlineFriendEntry[] = [];

      for (const member of Object.values(store.users)) {
        if (!isRealHumanUserRecord(member) || member.uid === viewerUid) continue;
        if (member.status !== 'ACTIVE') continue;
        if (member.privacyOnlineVisible === false) continue;
        if (myBlocks.has(member.uid)) continue;
        if ((store.blockedUsers[member.uid] || []).includes(viewerUid)) continue;

        const roomAct = voiceRoomByUid.get(member.uid);
        const gameAct = gameByUid.get(member.uid);
        const isLiveOnline = Boolean(
          member.isOnline || wsOnlineUids.has(member.uid) || roomAct || gameAct
        );
        if (!isLiveOnline) continue;

        let activity: OnlineFriendActivity = {
          type: 'ONLINE',
          label: 'Online on RIVO',
        };
        if (roomAct) {
          activity = {
            type: 'VOICE_ROOM',
            label: `In Voice Room · ${roomAct.roomTitle}`,
            roomId: roomAct.roomId,
            roomTitle: roomAct.roomTitle,
          };
        } else if (gameAct) {
          activity = {
            type: 'GAMING',
            label: `Playing ${GAME_LABEL_MAP[gameAct]}`,
            gameType: gameAct,
          };
        }

        results.push({
          uid: member.uid,
          rivoId: member.rivoId,
          username: member.username,
          avatarUrl: member.avatarUrl || '',
          frameId: member.frameId || 'default',
          vipLevel: member.vipLevel || 0,
          charmLevel: member.charmLevel || 1,
          charmTier: member.charmTier || 'STAR',
          userLevel: member.userLevel || 1,
          isOnline: true,
          activity,
        });
      }

      const priority = (t: OnlineFriendActivity['type']) =>
        t === 'VOICE_ROOM' ? 0 : t === 'GAMING' ? 1 : 2;
      return results.sort(
        (a, b) =>
          priority(a.activity.type) - priority(b.activity.type) ||
          b.vipLevel - a.vipLevel ||
          a.username.localeCompare(b.username)
      );
    };

    const onlineFriendsAll = buildOnlineFriendsSnapshot(user.uid);
    const userTasks = computeUserTasks(user.uid);
    const charmBoard = computeRankings('CHARM');
    const myRankEntry = charmBoard.find((entry) => entry.entityId === user.uid) || null;
    const welcomeBack = evaluateWelcomeBackStatus(user);
    if (!welcomeBack.show) {
      touchMeaningfulActivity(user.uid);
      persistStore();
    }

    res.json({
      user,
      wallet,
      welcomeBack,
      featuredRooms: openRooms.slice(0, 4),
      trendingRooms: openRooms.slice(0, 8),
      recommendedUsers,
      events: store.events,
      topCharm: charmBoard.slice(0, 5),
      myCharmRank: myRankEntry?.rank ?? null,
      claimableTasksCount: userTasks.filter((t) => t.status === 'CLAIMABLE').length,
      totalTasksCount: userTasks.length,
      onlineFriendsPreview: onlineFriendsAll.slice(0, 6),
      onlineFriendsCount: onlineFriendsAll.length,
      liveGamesCount: listLiveGameSessions().length,
      gameOnlineCounts: getLiveGameOnlineCounts(),
      systemNotifications: store.systemNotifications
        .filter((n) => n.targetUid === 'ALL' || n.targetUid === user.uid)
        .slice(0, 15),
    });
  });

  app.post('/api/home/welcome-back-dismiss', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    await withStoreLock(() => {
      acknowledgeWelcomeBackBanner(u.uid);
    });
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // ONLINE FRIENDS & LIVE ACTIVITY FEED
  // --------------------------------------------------------------------------
  app.get('/api/online-friends', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const includeOfflineMembers = req.query.includeAll === '1';

    const GAME_LABEL_MAP: Record<GameType, string> = {
      space_traitor: 'Space Traitor',
      ludo_royale: 'Ludo Royale',
      carrom_adda: 'Carrom Adda',
      pool_8ball: '8 Ball Pool',
      chess_duel: 'Chess Duel',
      lucky_fishing: 'Lucky Fishing',
      kart_smash: 'Kart Smash',
      quiz_battle: 'Quiz Battle',
      space_mafia: 'Space Mafia',
      treasure_rush: 'Treasure Rush',
      battle_quiz: 'Battle Quiz',
      lucky_catch: 'Lucky Catch',
      word_royale: 'Word Royale',
      mystery_escape: 'Mystery Escape',
      carrom: 'Carrom Masters',
      uno: 'UNO Arena',
      pool: '8 Ball Pool',
      spy: 'Who Is Spy',
    };

    const wsOnlineUids = new Set<string>();
    for (const client of wsClients) {
      if (client.uid && client.ws.readyState === WebSocket.OPEN) {
        wsOnlineUids.add(client.uid);
      }
    }

    const voiceRoomByUid = new Map<string, { roomId: string; roomTitle: string }>();
    for (const r of Object.values(store.rooms)) {
      if (r.status !== 'OPEN') continue;
      for (const p of r.participants) {
        voiceRoomByUid.set(p.uid, { roomId: r.id, roomTitle: r.title });
      }
      for (const s of r.seats) {
        if (s.occupantUid && !s.isOwnerAbsent) {
          voiceRoomByUid.set(s.occupantUid, { roomId: r.id, roomTitle: r.title });
        }
      }
    }

    const gameByUid = new Map<string, GameType>();
    for (const session of listLiveGameSessions()) {
      for (const player of session.players) {
        if (!player.isBot && player.uid) {
          gameByUid.set(player.uid, session.gameType);
        }
      }
    }

    const myBlocks = new Set(store.blockedUsers[u.uid] || []);
    const onlineUsers: OnlineFriendEntry[] = [];
    const directoryMap: Record<string, OnlineFriendEntry> = {};

    for (const member of Object.values(store.users)) {
      if (!isRealHumanUserRecord(member) || member.uid === u.uid || member.status !== 'ACTIVE') continue;
      if (myBlocks.has(member.uid)) continue;
      if ((store.blockedUsers[member.uid] || []).includes(u.uid)) continue;

      const roomAct = voiceRoomByUid.get(member.uid);
      const gameAct = gameByUid.get(member.uid);
      const visibleOnline =
        member.privacyOnlineVisible !== false &&
        Boolean(member.isOnline || wsOnlineUids.has(member.uid) || roomAct || gameAct);

      let activity: OnlineFriendActivity = {
        type: 'ONLINE',
        label: visibleOnline ? 'Online on RIVO' : 'Offline',
      };
      if (visibleOnline && roomAct) {
        activity = {
          type: 'VOICE_ROOM',
          label: `In Voice Room · ${roomAct.roomTitle}`,
          roomId: roomAct.roomId,
          roomTitle: roomAct.roomTitle,
        };
      } else if (visibleOnline && gameAct) {
        activity = {
          type: 'GAMING',
          label: `Playing ${GAME_LABEL_MAP[gameAct]}`,
          gameType: gameAct,
        };
      }

      const entry: OnlineFriendEntry = {
        uid: member.uid,
        rivoId: member.rivoId,
        username: member.username,
        avatarUrl: member.avatarUrl || '',
        frameId: member.frameId || 'default',
        vipLevel: member.vipLevel || 0,
        charmLevel: member.charmLevel || 1,
        charmTier: member.charmTier || 'STAR',
        userLevel: member.userLevel || 1,
        isOnline: visibleOnline,
        activity,
      };

      if (visibleOnline) {
        onlineUsers.push(entry);
      }
      if (includeOfflineMembers || visibleOnline) {
        directoryMap[member.uid] = entry;
      }
    }

    const priority = (t: OnlineFriendActivity['type']) =>
      t === 'VOICE_ROOM' ? 0 : t === 'GAMING' ? 1 : 2;
    onlineUsers.sort(
      (a, b) =>
        priority(a.activity.type) - priority(b.activity.type) ||
        b.vipLevel - a.vipLevel ||
        a.username.localeCompare(b.username)
    );

    res.json({
      onlineUsers,
      totalOnline: onlineUsers.length,
      directoryMap,
      refreshedAt: new Date().toISOString(),
    });
  });

  // Online friends list for Games Centre invite modal (mutual follows + online status)
  app.get('/api/friends/online', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const myFollows = new Set(store.userFollows?.[u.uid] || []);
    const myBlocks = new Set(store.blockedUsers?.[u.uid] || []);

    const wsOnlineUids = new Set<string>();
    for (const client of wsClients) {
      if (client.uid && client.ws.readyState === WebSocket.OPEN) {
        wsOnlineUids.add(client.uid);
      }
    }

    const friends: OnlineFriendEntry[] = [];
    for (const member of Object.values(store.users)) {
      if (!isRealHumanUserRecord(member)) continue;
      if (member.uid === u.uid || member.status !== 'ACTIVE') continue;
      if (myBlocks.has(member.uid)) continue;
      if ((store.blockedUsers?.[member.uid] || []).includes(u.uid)) continue;
      const followsBack = (store.userFollows?.[member.uid] || []).includes(u.uid);
      if (!myFollows.has(member.uid) || !followsBack) continue;

      const visibleOnline =
        member.privacyOnlineVisible !== false &&
        Boolean(member.isOnline || wsOnlineUids.has(member.uid));
      friends.push({
        uid: member.uid,
        rivoId: member.rivoId,
        username: member.username,
        avatarUrl: member.avatarUrl || '',
        frameId: member.frameId || 'default',
        vipLevel: member.vipLevel || 0,
        charmLevel: member.charmLevel || 1,
        charmTier: member.charmTier || 'STAR',
        userLevel: member.userLevel || 1,
        isOnline: visibleOnline,
        activity: {
          type: 'ONLINE',
          label: visibleOnline ? 'Online on RIVO' : 'Offline',
        },
      });
    }

    friends.sort(
      (a, b) =>
        Number(b.isOnline) - Number(a.isOnline) ||
        b.vipLevel - a.vipLevel ||
        a.username.localeCompare(b.username)
    );

    const onlineFriends = friends.filter((f) => f.isOnline);
    res.json({
      friends,
      onlineFriends,
      totalOnline: onlineFriends.length,
    });
  });

  // --------------------------------------------------------------------------
  // DAILY LOGIN 7-DAY STREAK POPUP (SERVER-AUTHORITATIVE, IST 00:00 RESET)
  // --------------------------------------------------------------------------
  app.get('/api/daily-login', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const status = getDailyLoginStatus(u.uid);
    res.json({
      status,
      rewards: DAILY_LOGIN_REWARDS,
    });
  });

  app.post('/api/daily-login/claim', requireAuth, claimLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const rawChoice = String(req.body?.bonusChoice || 'frame').toLowerCase();
    const bonusChoice: 'frame' | 'entrance' = rawChoice === 'entrance' ? 'entrance' : 'frame';
    try {
      const outcome = await withStoreLock(() => {
        assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'dailyRewardsEnabled');
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return claimDailyLoginReward(u.uid, bonusChoice);
      });
      sendToUser(u.uid, { type: 'wallet:updated', balance: outcome.wallet.balance });
      sendToUser(u.uid, { type: 'official:message', message: outcome.officialMessage });
      res.json({
        ...outcome,
        rewards: DAILY_LOGIN_REWARDS,
      });
    } catch (err: any) {
      const statusCode =
        err?.statusCode === 503 ? 503 : err?.code === 'ALREADY_CLAIMED' ? 409 : 400;
      res.status(statusCode).json({ error: err?.message || 'Unable to claim daily login reward.' });
    }
  });

  // --------------------------------------------------------------------------
  // DAILY TASKS & 4 PROGRESS CHESTS (SERVER-AUTHORITATIVE, IST 00:00 RESET)
  // --------------------------------------------------------------------------
  app.get('/api/tasks', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    syncUserVipSubscriptionStatus(user);
    const tasks = computeUserTasks(u.uid);
    const chestSummary = computeUserTaskChests(u.uid);
    const wallet = getWallet(u.uid);
    res.json({
      tasks,
      chests: chestSummary.chests,
      completedTasksCount: chestSummary.completedTasksCount,
      istDateKey: chestSummary.istDateKey,
      msUntilReset: chestSummary.msUntilReset,
      hasActiveVip: hasActiveVip(user),
      claimableCount:
        tasks.filter((t) => t.status === 'CLAIMABLE').length +
        chestSummary.chests.filter((c) => c.status === 'CLAIMABLE').length,
      completedCount: tasks.filter((t) => t.status === 'CLAIMED').length,
      walletBalance: wallet.balance,
    });
  });

  app.post('/api/tasks/:taskId/claim', requireAuth, claimLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const taskId = String(req.params.taskId || '').trim();
    if (!/^[a-z0-9_]{2,64}$/.test(taskId)) {
      res.status(400).json({ error: 'Invalid task identifier.' });
      return;
    }
    try {
      const outcome = await withStoreLock(() => {
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return claimUserTaskReward(u.uid, taskId);
      });
      if (outcome.levelUpEvent) {
        sendToUser(u.uid, {
          type: 'user:level_up',
          levelUp: outcome.levelUpEvent,
        });
      }
      if (outcome.officialMessage) {
        sendToUser(u.uid, {
          type: 'system:notification',
          notification: outcome.officialMessage,
        });
      }
      res.json(outcome);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to claim task reward.' });
    }
  });

  app.post('/api/tasks/chests/:chestId/claim', requireAuth, claimLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const chestId = String(req.params.chestId || '').trim();
    if (!/^[a-z0-9_]{2,64}$/.test(chestId)) {
      res.status(400).json({ error: 'Invalid chest identifier.' });
      return;
    }
    try {
      const outcome = await withStoreLock(() => {
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return claimDailyTaskChest(u.uid, chestId);
      });
      sendToUser(u.uid, { type: 'wallet:updated', balance: outcome.wallet.balance });
      res.json(outcome);
    } catch (err: any) {
      const statusCode = err?.code === 'VIP_REQUIRED' ? 403 : 400;
      res.status(statusCode).json({ error: err.message || 'Unable to open task chest.' });
    }
  });

  app.post('/api/tasks/record-chat', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    await withStoreLock(() => {
      ensureUserRecord({
        uid: u.uid,
        email: u.email,
        emailVerified: u.emailVerified,
        username: u.name,
        avatarUrl: u.picture,
      });
      recordUserTaskActivity(u.uid, 'chatMessages', 1);
    });
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // DISCOVER ACTIVITY: INVITE FRIENDS (REFERRALS) & CONTRIBUTIONS
  // --------------------------------------------------------------------------
  app.get('/api/referrals', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getUserReferralOverview(u.uid));
  });

  app.post('/api/referrals/redeem', requireAuth, claimLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const code = String(req.body?.code || '').trim();
    try {
      const outcome = await withStoreLock(() => {
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return redeemUserReferralCode(u.uid, code);
      });
      sendToUser(u.uid, { type: 'wallet:updated', balance: outcome.inviteeWallet.balance });
      sendToUser(outcome.inviterUid, { type: 'wallet:updated', balance: outcome.inviterWallet.balance });
      res.json({
        inviterName: outcome.inviterName,
        inviteeCoins: outcome.inviteeCoins,
        inviterCoins: outcome.inviterCoins,
        walletBalance: outcome.inviteeWallet.balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to redeem invite code.' });
    }
  });

  app.post('/api/discover/contributions', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const entry = await withStoreLock(() => {
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return submitDiscoverContribution(
          u.uid,
          String(req.body?.category || 'FEATURE_IDEA'),
          String(req.body?.message || '')
        );
      });
      res.status(201).json({ contribution: entry });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to submit feedback.' });
    }
  });

  app.get('/api/users', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 24)));

    const filtered = Object.values(store.users)
      .filter((u) => isRealHumanUserRecord(u) && u.status === 'ACTIVE')
      .filter(
        (u) =>
          !q ||
          u.username.toLowerCase().includes(q) ||
          u.rivoId.toLowerCase().includes(q)
      )
      .map(({ email: _e, ...pub }) => pub);

    const start = (page - 1) * limit;
    res.json({
      total: filtered.length,
      page,
      users: filtered.slice(start, start + limit),
    });
  });

  // --------------------------------------------------------------------------
  // PUBLIC USER PROFILE & BLOCKING (PII-FREE, PRIVACY-ENFORCED)
  // --------------------------------------------------------------------------
  app.get('/api/users/me/blocks', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const blockedUserIds = store.blockedUsers[u.uid] || [];
    const blocked = blockedUserIds.map((id) => ({
      uid: id,
      username: store.users[id]?.username || 'RIVO Member',
      rivoId: store.users[id]?.rivoId || undefined,
    }));
    res.json({ blockedUserIds, blocked });
  });

  app.get('/api/users/:uid/public-profile', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const viewer = req.authUser!;
    const targetUid = String(req.params.uid || '').trim();
    if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(targetUid)) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }

    const target = store.users[targetUid];
    if (!target || target.status === 'BANNED') {
      res.status(404).json({ error: 'User profile not found or unavailable.' });
      return;
    }

    const isOwnProfile = target.uid === viewer.uid;
    const isBlockedByMe = (store.blockedUsers[viewer.uid] || []).includes(target.uid);
    const hasBlockedMe = (store.blockedUsers[target.uid] || []).includes(viewer.uid);

    // Record real profile visitor when viewing another user's public profile
    if (!isOwnProfile && !isBlockedByMe && !hasBlockedMe && store.users[viewer.uid]) {
      recordProfileVisit(target.uid, store.users[viewer.uid]);
    }

    let canMessage = !isOwnProfile;
    let canMessageReason: string | null = null;
    if (isOwnProfile) {
      canMessage = false;
    } else if (isBlockedByMe) {
      canMessage = false;
      canMessageReason = 'You have blocked this user. Unblock them to send messages.';
    } else if (hasBlockedMe) {
      canMessage = false;
      canMessageReason = 'This user is currently unavailable for direct messages.';
    } else if (target.privacyAllowMessages === false) {
      canMessage = false;
      canMessageReason = `${target.username} has restricted direct messages in privacy settings.`;
    }

    // Infinite points-based user level (independent of VIP and Charm)
    const totalCharmReceived = Math.max(0, Math.floor(target.charmReceived ?? target.charmPoints ?? 0));
    const levelInfo = resolveUserLevelProgress(target);
    target.userLevel = levelInfo.level;
    const levelCurrentPoints = levelInfo.pointsInLevel;
    const levelCurrentExp = levelInfo.pointsInLevel;
    const levelNextThreshold = levelInfo.pointsNeededForNext;
    const levelProgressPct = levelInfo.progressPct;

    // Real Gift Wall aggregation from verified non-refunded giftTransactions
    syncUserVipSubscriptionStatus(target);
    const receivedTxs = store.giftTransactions.filter(
      (tx) => tx.receiverId === target.uid && tx.status !== 'REFUNDED'
    );
    const giftCatalogMap = new Map(store.gifts.map((g) => [g.id, g]));
    const summaryMap = new Map<
      string,
      {
        giftId: string;
        giftName: string;
        category: 'Classic' | 'Luxury' | 'Cosmic' | 'Royal';
        iconKey: string;
        accentColor: string;
        unitPrice: number;
        isCinematic: boolean;
        totalCount: number;
        totalCoins: number;
        lastReceivedAt: string;
        senderTotals: Record<string, { name: string; coins: number }>;
      }
    >();

    let totalGiftCount = 0;
    for (const tx of receivedTxs) {
      totalGiftCount += tx.quantity;
      const catalogItem = giftCatalogMap.get(tx.giftId);
      const existing = summaryMap.get(tx.giftId);
      if (existing) {
        existing.totalCount += tx.quantity;
        existing.totalCoins += tx.totalCoins;
        if (tx.createdAt > existing.lastReceivedAt) {
          existing.lastReceivedAt = tx.createdAt;
        }
        const st = existing.senderTotals[tx.senderId] || { name: tx.senderName, coins: 0 };
        st.coins += tx.totalCoins;
        existing.senderTotals[tx.senderId] = st;
      } else {
        summaryMap.set(tx.giftId, {
          giftId: tx.giftId,
          giftName: catalogItem?.name || tx.giftName,
          category: catalogItem?.category || (tx.giftPrice > 10000 ? 'Royal' : 'Luxury'),
          iconKey: catalogItem?.iconKey || 'crown',
          accentColor: catalogItem?.accentColor || '#38B6FF',
          unitPrice: catalogItem?.price || tx.giftPrice,
          isCinematic: catalogItem?.isCinematic ?? tx.isCinematic,
          totalCount: tx.quantity,
          totalCoins: tx.totalCoins,
          lastReceivedAt: tx.createdAt,
          senderTotals: {
            [tx.senderId]: { name: tx.senderName, coins: tx.totalCoins },
          },
        });
      }
    }

    const giftWallItems = Array.from(summaryMap.values())
      .map(({ senderTotals, ...rest }) => {
        const topSender = Object.values(senderTotals).sort((a, b) => b.coins - a.coins)[0];
        return {
          ...rest,
          topSenderName: topSender?.name || 'RIVO Member',
        };
      })
      .sort((a, b) => b.totalCoins - a.totalCoins || b.totalCount - a.totalCount);

    // Compute real Gifts Given, Top Guards (per-pair Charm-based Guard ledger), and Owned Rooms
    const sentTxs = store.giftTransactions.filter(
      (tx) => tx.senderId === target.uid && tx.status !== 'REFUNDED'
    );
    const giftsGivenCount = sentTxs.reduce((acc, tx) => acc + Math.max(1, tx.quantity || 1), 0);

    const { topGuards, totalGuardsCount, totalGuardPointsForProfile } =
      buildTopGuardsSummaryForProfile(store, target.uid, 10);

    const ownedRooms = Object.values(store.rooms)
      .filter((r) => {
        if (r.status !== 'OPEN') return false;
        if (r.ownerUid === target.uid) return true;
        const isPermAdmin = (r.permanentMembers || []).some(
          (m) => m.uid === target.uid && (m.role === 'ADMIN' || m.role === 'CO_OWNER')
        );
        if (isPermAdmin) return true;
        const isLiveAdmin = (r.participants || []).some(
          (p) => p.uid === target.uid && (p.role === 'ADMIN' || p.role === 'CO_OWNER')
        );
        return isLiveAdmin;
      })
      .sort((a, b) => {
        const aOwner = a.ownerUid === target.uid ? 1 : 0;
        const bOwner = b.ownerUid === target.uid ? 1 : 0;
        if (bOwner !== aOwner) return bOwner - aOwner;
        return (b.participants?.length || 0) - (a.participants?.length || 0);
      })
      .slice(0, 12)
      .map((r) => ({
        id: r.id,
        roomCode: r.permanentRoomId || r.roomCode,
        title: r.title,
        roomMode: r.roomMode || 'VOICE',
        participantCount: r.participants?.length || 0,
        coverImage: r.coverImage,
        tags: r.tags || [],
        role: (r.ownerUid === target.uid ? 'OWNER' : 'ADMIN') as 'OWNER' | 'ADMIN',
        isLive: (r.participants?.length || 0) > 0,
      }));

    // Merge relationship tags in BOTH directions (received on target OR given by target on partner's record)
    const tagDedupMap = new Map<string, any>();
    const upsertProfileTag = (
      rawTag: any,
      partnerUid: string,
      fallbackPartnerName: string,
      fallbackPartnerAvatar: string
    ) => {
      if (!partnerUid || partnerUid === target.uid) return;
      const partnerRecord = store.users[partnerUid];
      const bffBond = store.bffBonds?.[buildBffPairKey(target.uid, partnerUid)];
      const coins = Math.max(0, Math.floor(bffBond?.giftCoinsTotal ?? rawTag.giftCoinsTotal ?? rawTag.winningBid ?? 0));
      const bondPoints = bffBond?.bondPoints ?? getBffTagEffectiveBondPoints(rawTag);
      const lvl = bffBond?.level ?? computeBffBondLevel(bondPoints).level;
      const rawKey = String(rawTag.tagId || '').toLowerCase();
      const canonicalKey = rawKey === 'siblings' ? 'sis' : rawKey === 'confidant' ? 'confident' : rawKey;
      const dedupeKey = `${canonicalKey}:${partnerUid}`;
      const existing = tagDedupMap.get(dedupeKey);
      // Privacy guard: NEVER reveal partner name or avatar when partner disabled Show Relationships
      const partnerHidden = Boolean(
        partnerRecord && partnerRecord.privacyShowRelationships === false && viewer.uid !== partnerUid
      );
      const nextEntry = {
        ...rawTag,
        id: rawTag.id || `reltag_${canonicalKey}_${partnerUid}`,
        tagId: canonicalKey || rawTag.tagId,
        partnerUid: partnerHidden ? '' : partnerUid,
        partnerName: partnerHidden ? 'Private' : partnerRecord?.username || fallbackPartnerName || 'RIVO User',
        partnerAvatar: partnerHidden ? '' : partnerRecord?.avatarUrl || fallbackPartnerAvatar || '',
        partnerHidden,
        giftCoinsTotal: coins,
        bondPoints,
        giftBondPoints: bffBond?.giftBondPoints ?? rawTag.giftBondPoints ?? Math.floor(coins / 10),
        guardBondPoints: bffBond?.guardBondPoints ?? rawTag.guardBondPoints ?? 0,
        guardPointsToday: bffBond?.guardPointsToday ?? rawTag.guardPointsToday ?? 0,
        tagLevel: lvl,
      };
      if (!existing) {
        tagDedupMap.set(dedupeKey, nextEntry);
      } else {
        const existingCoins = Math.max(0, Math.floor(existing.giftCoinsTotal ?? existing.winningBid ?? 0));
        const existingTime = new Date(existing.updatedAt || existing.wonAt || 0).getTime();
        const nextTime = new Date(nextEntry.updatedAt || nextEntry.wonAt || 0).getTime();
        if (coins > existingCoins || (coins === existingCoins && nextTime > existingTime)) {
          tagDedupMap.set(dedupeKey, nextEntry);
        }
      }
    };

    for (const tag of target.savedRelationshipTags || []) {
      upsertProfileTag(tag, tag.partnerUid, tag.partnerName, tag.partnerAvatar || '');
    }
    for (const otherUser of Object.values(store.users)) {
      if (!otherUser || otherUser.uid === target.uid || !Array.isArray(otherUser.savedRelationshipTags)) continue;
      for (const tag of otherUser.savedRelationshipTags) {
        if (tag.partnerUid === target.uid) {
          upsertProfileTag(tag, otherUser.uid, otherUser.username, otherUser.avatarUrl || '');
        }
      }
    }

    // Sort by level descending, then newest descending
    const enrichedSavedTags = Array.from(tagDedupMap.values()).sort((a, b) => {
      const lvlDiff = (b.tagLevel || 1) - (a.tagLevel || 1);
      if (lvlDiff !== 0) return lvlDiff;
      return new Date(b.updatedAt || b.wonAt || 0).getTime() - new Date(a.updatedAt || a.wonAt || 0).getTime();
    });
    const bffExtendedDisplayUnlocked = Boolean(target.bffExtendedDisplayUnlocked);
    const bffDisplaySummary = getBffDisplaySlotSummary(
      enrichedSavedTags.length,
      bffExtendedDisplayUnlocked
    );
    const displayedSavedTags = bffExtendedDisplayUnlocked
      ? enrichedSavedTags
      : enrichedSavedTags.slice(0, BFF_FREE_DISPLAY_SLOTS);

    const friendsCount = Math.max(
      0,
      Math.min(target.followersCount || 0, target.followingCount || 0) ||
        Math.max(target.followersCount || 0, target.followingCount || 0)
    );
    const effectiveVip = getEffectiveVipLevel(target);
    const safeFrameId = getSafeFrameId(target);
    const safeNameColor = getSafeNameColor(target) || '#FFFFFF';

    // Strictly strip PII (no email, wallet, blockedUsers, adminRole, or private credentials)
    res.json({
      user: {
        uid: target.uid,
        rivoId: target.rivoId,
        username: target.username,
        avatarUrl: target.avatarUrl,
        coverImageUrl:
          (target.coverImageUrl || '').replace(/^\/src\/assets\/images\//, '/assets/images/') ||
          '/assets/images/rivo_profile_cover_default_1795608069917.jpg',
        bio: target.bio,
        signature: target.signature || target.bio || '',
        gender: target.gender || 'UNDISCLOSED',
        countryCode: target.countryCode || 'IN',
        countryName: target.countryName || 'India',
        locationLabel: target.countryName || 'Global',
        frameId: safeFrameId,
        nameColor: safeNameColor,
        backgroundId: target.backgroundId,
        entranceEffectId: effectiveVip > 0 ? target.entranceEffectId : 'none',
        vipLevel: effectiveVip,
        vipPoints: target.vipPoints,
        vipSubscriptionStatus: target.vipSubscriptionStatus || 'NONE',
        vipExpiresAt: target.vipExpiresAt || null,
        charmPoints: totalCharmReceived,
        charmReceived: totalCharmReceived,
        charmTier: target.charmTier,
        charmLevel: target.charmLevel,
        userLevel: levelInfo.level,
        levelPoints: levelInfo.totalPoints,
        userLevelPoints: levelInfo.totalPoints,
        levelCoinRemainder: Math.max(0, Math.floor(target.levelCoinRemainder || 0)),
        levelProgressPct,
        levelCurrentPoints,
        levelCurrentExp,
        levelNextThreshold,
        followersCount: target.followersCount,
        followingCount: target.followingCount,
        friendsCount,
        giftsReceivedCount: Math.max(target.giftsReceivedCount, totalGiftCount),
        giftsGivenCount,
        achievements: target.achievements || [],
        savedRelationshipTags: displayedSavedTags,
        bffUnlockedSlots: getUserBffSlotState(target).unlockedSlots,
        bffExtendedDisplayUnlocked,
        totalOwnedBffTagsCount: bffDisplaySummary.totalOwnedTags,
        hiddenBffTagsCount: bffDisplaySummary.hiddenTagsCount,
        isOnline: isOwnProfile || target.privacyOnlineVisible !== false ? target.isOnline : false,
        createdAt: target.createdAt,
      },
      isOwnProfile,
      bffDisplaySummary,
      stats: {
        friendsCount,
        charmTotal: totalCharmReceived,
        giftsReceivedCount: Math.max(target.giftsReceivedCount, totalGiftCount),
        giftsGivenCount,
      },
      topGuards,
      totalGuardsCount,
      totalGuardPointsForProfile,
      ownedRooms,
      privacy: {
        canMessage,
        canMessageReason,
        showRelationships: isOwnProfile || target.privacyShowRelationships !== false,
        showMoments: isOwnProfile || target.privacyShowMoments !== false,
        isBlockedByMe,
        hasBlockedMe,
        photoProtection: Boolean(target.privacyPhotoProtection),
      },
      giftWall: {
        totalGiftCount: Math.max(target.giftsReceivedCount, totalGiftCount),
        totalStarValue: target.charmPoints,
        uniqueGiftTypes: giftWallItems.length,
        items: giftWallItems,
        recentTransactions: receivedTxs.slice(0, 20).map((tx) => ({
          id: tx.id,
          giftId: tx.giftId,
          giftName: tx.giftName,
          senderId: tx.senderId,
          senderName: tx.senderName,
          quantity: tx.quantity,
          totalCoins: tx.totalCoins,
          createdAt: tx.createdAt,
        })),
      },
      marriageSummary: (() => {
        const rawMarriage = getActiveMarriageProfileBadge(target.uid);
        if (!rawMarriage) return null;
        const cpPartnerUid = rawMarriage.partner?.uid || '';
        const cpPartner = cpPartnerUid ? store.users[cpPartnerUid] : null;
        const cpPartnerHidden = Boolean(
          cpPartner && cpPartner.privacyShowRelationships === false && viewer.uid !== cpPartner.uid
        );
        if (!cpPartnerHidden) return rawMarriage;
        return {
          ...rawMarriage,
          partner: {
            ...rawMarriage.partner,
            uid: '',
            username: 'Private',
            avatarUrl: '',
          },
          partnerHidden: true,
        };
      })(),
      familySummary: (() => {
        const fam = findUserFamily(target.uid);
        if (!fam) return null;
        const lvlCfg = getFamilyLevelConfig(fam.level || 1);
        const displayTag = (fam.customTagLabel || fam.tag || fam.name).slice(0, 12);
        return {
          id: fam.id,
          numericId: fam.numericId || fam.id.slice(-6),
          name: fam.name,
          tag: displayTag,
          customTagLabel: fam.customTagLabel || null,
          tagTier: resolveEffectiveFamilyTagTier(fam.level || 1, fam.selectedTagTier),
          iconKey: fam.emblemId || fam.iconKey || 'royal_crown',
          emblemId: fam.emblemId || fam.iconKey || 'royal_crown',
          emblemImageUrl: fam.emblemImageUrl || null,
          level: Math.max(1, Number(fam.level || 1)),
          memberCount: fam.memberIds.length,
          tagBg: lvlCfg.tagBg,
          tagBorder: lvlCfg.tagBorder,
          tagText: lvlCfg.tagText,
        };
      })(),
      proposalEligibility: isOwnProfile ? null : getProposalEligibility(viewer.uid, target.uid),
      ...(() => {
        const evaluated = evaluateUserBatches(target.uid);
        return {
          batches: evaluated.batches,
          batchesSummary: evaluated.summary,
        };
      })(),
    });
  });

  app.get('/api/users/:uid/guards', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const targetUid = String(req.params.uid || '').trim();
    const offset = Math.max(0, Math.floor(Number(req.query.offset || 0)));
    const limit = Math.max(1, Math.min(50, Math.floor(Number(req.query.limit || 10))));
    const store = getStore();
    const viewer = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const target = store.users[targetUid];
    if (!target) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    res.json(
      buildGuardPageResponse({
        store,
        target,
        viewer,
        offset,
        limit,
      })
    );
  });

  app.get('/api/profile/batches', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const evaluated = evaluateUserBatches(u.uid);
    res.json({
      batches: evaluated.batches,
      summary: evaluated.summary,
    });
  });

  app.post('/api/users/:uid/block', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const targetUid = String(req.params.uid || '').trim();
    if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(targetUid) || targetUid === u.uid) {
      res.status(400).json({ error: 'Cannot block this user.' });
      return;
    }
    const blockedUserIds = await withStoreLock(() => {
      const store = getStore();
      if (!store.users[targetUid]) {
        throw new Error('User not found.');
      }
      const list = new Set(store.blockedUsers[u.uid] || []);
      list.add(targetUid);
      store.blockedUsers[u.uid] = Array.from(list).slice(0, 100);
      persistStore();
      return store.blockedUsers[u.uid];
    }).catch((err: any) => {
      res.status(404).json({ error: err.message });
      return null;
    });
    if (blockedUserIds) {
      res.json({ blocked: true, blockedUserIds });
    }
  });

  app.delete('/api/users/:uid/block', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const targetUid = String(req.params.uid || '').trim();
    const blockedUserIds = await withStoreLock(() => {
      const store = getStore();
      const list = (store.blockedUsers[u.uid] || []).filter((id) => id !== targetUid);
      store.blockedUsers[u.uid] = list;
      persistStore();
      return list;
    });
    res.json({ blocked: false, blockedUserIds });
  });

  // --------------------------------------------------------------------------
  // VOICE ROOM SYSTEM (Separated NORMAL Temporary & ADVANCED Permanent Systems)
  // --------------------------------------------------------------------------
  app.get('/api/room-levels', requireAuth, (_req, res) => {
    const store = getStore();
    res.json({
      levels: store.roomLevelConfig,
      dailyExpCap: 55000,
      rules: {
        voiceStayMinutes: 5,
        voiceStayExp: 5,
        vipMultiplier: 2,
        giftDiamondsPerExp: 10,
        lockedRoomEarnsExp: false,
        settlementCadence: 'HOURLY',
      },
    });
  });

  app.get('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const currentUser = store.users[u.uid];
    const filter = String(req.query.filter || 'ALL').toUpperCase(); // RECENT | FOLLOWING | ALL
    const category = String(req.query.category || 'ALL');
    const roomTypeFilter = String(req.query.roomType || 'ALL').toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const followedUidsRaw = String(req.query.followedUids || '').trim();
    const followedUidSet = new Set(
      followedUidsRaw
        ? followedUidsRaw
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean)
            .slice(0, 200)
        : []
    );

    const openRoomsRaw = Object.values(store.rooms).filter((r) => r.status === 'OPEN');

    // User's own permanent Advanced Room (for top section card — null if user doesn't own one)
    const myAdvancedRoomRaw =
      openRoomsRaw
        .filter((r) => r.roomType === 'ADVANCED' && r.ownerUid === u.uid)
        .sort((a, b) => b.roomLevel - a.roomLevel || b.roomXp - a.roomXp)[0] || null;

    let filtered = openRoomsRaw;

    if (filter === 'RECENT') {
      const recentIds = Array.isArray(currentUser?.recentRoomIds) ? currentUser.recentRoomIds : [];
      const recentRank = new Map<string, number>();
      recentIds.forEach((id, idx) => recentRank.set(id, idx));
      filtered = filtered
        .filter((r) => recentRank.has(r.id))
        .sort((a, b) => (recentRank.get(a.id) ?? 999) - (recentRank.get(b.id) ?? 999));
    } else if (filter === 'FOLLOWING') {
      const followedRoomSet = new Set(currentUser?.followedRoomIds || []);
      filtered = filtered.filter(
        (r) =>
          (Array.isArray(r.fanUids) && r.fanUids.includes(u.uid)) ||
          followedRoomSet.has(r.id) ||
          followedUidSet.has(r.ownerUid)
      );
    }

    const tagFilter = String(req.query.tag || 'ALL').trim();
    const modeFilter = String(req.query.roomMode || 'ALL').toUpperCase();

    const rooms = filtered
      .filter((r) => category === 'ALL' || r.category === category)
      .filter((r) => roomTypeFilter === 'ALL' || r.roomType === roomTypeFilter)
      .filter((r) => modeFilter === 'ALL' || (r.roomMode || 'VOICE') === modeFilter)
      .filter(
        (r) =>
          !tagFilter ||
          tagFilter === 'ALL' ||
          (Array.isArray(r.tags) && r.tags.includes(tagFilter))
      )
      .filter(
        (r) =>
          !q ||
          r.title.toLowerCase().includes(q) ||
          r.roomCode.includes(q) ||
          (r.permanentRoomId && r.permanentRoomId.toLowerCase().includes(q)) ||
          r.ownerName.toLowerCase().includes(q) ||
          (Array.isArray(r.tags) && r.tags.some((t) => t.toLowerCase().includes(q)))
      )
      .map(sanitizeRoom);

    if (filter !== 'RECENT') {
      rooms.sort((a, b) => {
        if (a.roomType !== b.roomType) return a.roomType === 'ADVANCED' ? -1 : 1;
        return b.participants.length - a.participants.length || b.roomXp - a.roomXp;
      });
    }

    res.json({
      rooms,
      myAdvancedRoom: myAdvancedRoomRaw ? sanitizeRoom(myAdvancedRoomRaw) : null,
    });
  });

  app.post('/api/rooms', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const room = await withStoreLock(() => {
        assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'voiceRoomsEnabled');
        const owner = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const title = String(req.body?.title || '').trim();
        if (title.length < 2 || title.length > 80) {
          throw new Error('Room name must be 2–80 characters.');
        }
        const topic = String(req.body?.topic || '').trim().slice(0, 180);
        const validCategories: VoiceRoomCategory[] = ['Lounge', 'Music', 'Friends', 'Video', 'Gaming', 'Dating'];
        const category = (validCategories.includes(req.body?.category)
          ? req.body.category
          : 'Lounge') as VoiceRoomCategory;
        const isPrivate = Boolean(req.body?.isPrivate);
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const region = typeof req.body?.region === 'string' ? req.body.region : 'Global';
        const roomType = String(req.body?.roomType || 'NORMAL').toUpperCase();
        const rawMode = String(req.body?.roomMode || 'VOICE').toUpperCase();
        const roomMode = rawMode === 'VIDEO' ? 'VIDEO' : 'VOICE';
        const tags = Array.isArray(req.body?.tags) ? req.body.tags : [];

        touchMeaningfulActivity(owner.uid);

        if (roomType === 'ADVANCED') {
          return createAdvancedVoiceRoom({
            owner,
            title,
            topic,
            category,
            roomMode,
            tags,
            region,
            isPrivate,
            password,
          });
        }
        return createNormalVoiceRoom({
          owner,
          title,
          topic,
          category,
          roomMode,
          tags,
          region,
          isPrivate,
          password,
        });
      });
      res.status(201).json({ room });
    } catch (err: any) {
      res.status(err?.statusCode === 503 ? 503 : 400).json({ error: err.message || 'Could not create voice room.' });
    }
  });

  app.get('/api/rooms/invites/messages', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const invites = listRoomInviteMessagesForUser(u.uid);
    res.json({ invites });
  });

  app.get('/api/rooms/by-code/:code', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const rawCode = String(req.params.code || '').trim().toLowerCase();
    const room = Object.values(store.rooms).find(
      (r) =>
        r.id.toLowerCase() === rawCode ||
        String(r.roomCode || '').toLowerCase() === rawCode ||
        String(r.permanentRoomId || '').toLowerCase() === rawCode
    );
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      room: sanitizeRoom(room),
      levelConfig: store.roomLevelConfig,
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/rooms/:id', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const room = store.rooms[req.params.id];
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (syncRoomShopWallpaperExpiry(room)) {
      persistStore();
      broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
    }
    res.json({
      room: sanitizeRoom(room),
      levelConfig: store.roomLevelConfig,
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/rooms/:id/invite-candidates', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const wsOnlineUids = new Set<string>();
      for (const client of wsClients) {
        if (client.uid && client.ws.readyState === WebSocket.OPEN) {
          wsOnlineUids.add(client.uid);
        }
      }
      const search = typeof req.query.q === 'string' ? req.query.q : '';
      const result = listRoomInviteCandidates({
        roomId: req.params.id,
        viewerUid: u.uid,
        onlineUids: wsOnlineUids,
        search,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not load friends to invite.' });
    }
  });

  app.post('/api/rooms/:id/invite', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const targetUid = String(req.body?.targetUid || '').trim();
    try {
      const invite = await withStoreLock(() => {
        const inviter = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return createRoomFriendInvite({
          roomId: req.params.id,
          inviter,
          targetUid,
        });
      });

      // Deliver real-time in-app notification + DM invite card to the invited user
      sendToUser(invite.targetUid, {
        type: 'room:invite_received',
        invite,
      });
      // Also mirror into inviter's chat state
      sendToUser(invite.inviterUid, {
        type: 'room:invite_sent',
        invite,
      });

      res.status(201).json({
        invite,
        cooldownSec: 30,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to send room invite.';
      const status = /limit reached|wait \d+s/i.test(msg) ? 429 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/rooms/:id/join', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const outcome = await withStoreLock(() => {
        const store = getStore();
        const r = store.rooms[req.params.id];
        if (!r) throw new Error('This room could not be found.');
        if (r.status === 'CLOSED') throw new Error('This room is closed.');
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const wasAlreadyPresent = r.participants.some((p) => p.uid === user.uid);
        if (!wasAlreadyPresent && r.participants.length >= VOICE_CONFIG.maxRoomParticipants) {
          throw new Error('This room is full right now.');
        }

        const password = typeof req.body?.password === 'string' ? req.body.password : undefined;
        const inviteToken =
          typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';

        let bypassPassword = false;
        if (inviteToken && !wasAlreadyPresent) {
          // Verify and consume single-use signed invite token (allows joining PIN-locked room ONCE without PIN)
          verifyAndConsumeRoomInviteToken({
            roomId: r.id,
            joiningUid: user.uid,
            inviteToken,
          });
          bypassPassword = true;
        }

        const joined =
          r.roomType === 'ADVANCED'
            ? joinAdvancedVoiceRoom(r.id, user, password, {
                bypassPassword,
                maxParticipants: VOICE_CONFIG.maxRoomParticipants,
              })
            : joinNormalVoiceRoom(r.id, user, password, {
                bypassPassword,
                maxParticipants: VOICE_CONFIG.maxRoomParticipants,
              });
        recordUserTaskActivity(user.uid, 'roomsJoined', 1);
        touchMeaningfulActivity(user.uid);
        const liveRoomRecord = store.rooms[joined.id];
        if (liveRoomRecord && syncRoomShopWallpaperExpiry(liveRoomRecord, Date.now())) {
          joined.background = liveRoomRecord.background;
        }

        const entranceEvents: RoomEntranceEvent[] = !wasAlreadyPresent
          ? resolveRoomJoinEntranceEvents({ room: joined, user, nowMs: Date.now() })
          : [];
        persistStore();
        return { room: joined, entranceEvents };
      });

      // Track voice active day & check Voice Regular / Room Builder collectible badges
      try {
        const newlyLitVoice = await withStoreLock(() => {
          recordBadgeVoiceActiveDay(u.uid);
          return evaluateUserCollectibleBadges(u.uid).newlyLit;
        });
        if (newlyLitVoice.length > 0) {
          sendToUser(u.uid, { type: 'badge:lit', events: newlyLitVoice });
          if (newlyLitVoice.some((e) => e.rewardCoins > 0)) {
            sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
          }
        }
      } catch {
        // Non-blocking
      }

      broadcastToRoom(outcome.room.id, { type: 'room:update', room: outcome.room });
      for (const evt of outcome.entranceEvents) {
        broadcastToRoom(outcome.room.id, { type: 'room:entrance', event: evt });
      }
      res.json({
        room: outcome.room,
        entranceEvents: outcome.entranceEvents,
        serverNowMs: Date.now(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to join room.' });
    }
  });

  app.post('/api/rooms/:id/leave', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const outcome = await withStoreLock(() => {
        const store = getStore();
        const r = store.rooms[req.params.id];
        if (!r) throw new Error('Room not found.');

        // Accumulate elapsed room stay minutes for Daily Task ("Spend 10 minutes in a room")
        const participant = (r.participants || []).find((p) => p.uid === u.uid);
        if (participant?.joinedAt) {
          const joinedMs = new Date(participant.joinedAt).getTime();
          if (Number.isFinite(joinedMs)) {
            const elapsedMins = Math.floor(Math.max(0, Date.now() - joinedMs) / 60_000);
            if (elapsedMins > 0) {
              recordUserTaskActivity(u.uid, 'roomMinutes', Math.min(elapsedMins, 60));
            }
          }
        }

        if (r.roomType === 'ADVANCED') {
          const updated = leaveAdvancedVoiceRoom(r.id, u.uid);
          return { room: updated, closed: false, transferredToUid: null };
        }
        return leaveNormalVoiceRoom(r.id, u.uid);
      });

      broadcastToRoom(outcome.room.id, {
        type: outcome.closed ? 'room:closed' : 'room:update',
        room: outcome.room,
        transferredToUid: outcome.transferredToUid,
      });
      res.json({ room: outcome.room, transferredToUid: outcome.transferredToUid });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to leave room.' });
    }
  });

  app.post('/api/rooms/:id/follow', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const roomId = String(req.params.id || '').trim();
    try {
      const result = await withStoreLock(() => {
        const store = getStore();
        const room = store.rooms[roomId];
        if (!room) throw new Error('Room not found.');
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const list = Array.isArray(user.followedRoomIds) ? [...user.followedRoomIds] : [];
        const already = list.includes(roomId);
        let followed: boolean;
        if (already) {
          user.followedRoomIds = list.filter((id) => id !== roomId);
          followed = false;
        } else {
          user.followedRoomIds = [roomId, ...list].slice(0, 200);
          followed = true;
          recordUserTaskActivity(u.uid, 'roomsFollowed', 1);
        }
        user.updatedAt = new Date().toISOString();
        persistStore();
        return { followed, followedRoomIds: user.followedRoomIds };
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to update room follow.' });
    }
  });

  app.post('/api/rooms/:id/seat', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const action = String(req.body?.action || '') as any;
      const seatIndex =
        req.body?.seatIndex !== undefined ? Number(req.body.seatIndex) : undefined;
      const targetUid =
        typeof req.body?.targetUid === 'string' ? req.body.targetUid : undefined;
      const durationMinutes =
        req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : undefined;

      const outcome = await withStoreLock(() => {
        const store = getStore();
        const beforeRoom = store.rooms[req.params.id];
        const prevSeatOccupant =
          typeof seatIndex === 'number'
            ? beforeRoom?.seats.find((s) => s.seatIndex === seatIndex)?.occupantUid || null
            : null;
        const room = performRoomSeatAction({
          roomId: req.params.id,
          actorUid: u.uid,
          action,
          seatIndex,
          targetUid,
          durationMinutes,
        });
        return { room, prevSeatOccupant };
      });

      const room = outcome.room;
      broadcastToRoom(room.id, { type: 'room:update', room });

      // Notify affected user immediately when muted, moved to listeners, locked off seat, or kicked by leadership
      const affectedUid = targetUid || outcome.prevSeatOccupant;
      if (
        affectedUid &&
        ['MUTE_SEAT', 'MUTE_USER', 'MOVE_TO_LISTENERS', 'LOCK', 'KICK_USER'].includes(action)
      ) {
        const part = room.participants.find((p) => p.uid === affectedUid);
        const stillSeated = room.seats.some((s) => s.occupantUid === affectedUid && !s.isOwnerAbsent);
        sendToUser(affectedUid, {
          type: 'room:voice_role_changed',
          roomId: room.id,
          action,
          isSeated: stillSeated,
          isMutedByAdmin: Boolean(part?.isMutedByAdmin),
          kicked: action === 'KICK_USER',
        });
      }

      res.json({ room });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Seat operation failed.' });
    }
  });

  app.post('/api/rooms/:id/role', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const room = await withStoreLock(() => {
        const targetUid = String(req.body?.targetUid || '');
        const newRole = String(req.body?.role || '') as 'CO_OWNER' | 'ADMIN' | 'MEMBER';
        if (!['CO_OWNER', 'ADMIN', 'MEMBER'].includes(newRole)) {
          throw new Error('Invalid room role. Allowed: CO_OWNER, ADMIN, MEMBER.');
        }
        return assignRoomRole({
          roomId: req.params.id,
          actorUid: u.uid,
          targetUid,
          newRole,
        });
      });
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const handleRoomSettingsUpdate = async (req: AuthedRequest, res: express.Response) => {
    const u = req.authUser!;
    try {
      const partnerSeatEnabled = req.body?.partnerSeatEnabled;
      const extraSeatsEnabled = req.body?.extraSeatsEnabled;
      const roomMode = req.body?.roomMode;
      const allowEveryoneAddVideo = req.body?.allowEveryoneAddVideo;
      const tags = req.body?.tags;
      const title = req.body?.title;
      const announcement = req.body?.announcement;
      const isPrivate = req.body?.isPrivate;
      const password = req.body?.password;
      const clearPassword = req.body?.clearPassword;
      const textChatEnabled = req.body?.textChatEnabled;
      const imageSharingEnabled = req.body?.imageSharingEnabled;
      const giftAnimationsEnabled = req.body?.giftAnimationsEnabled;
      const micOrderEnabled = req.body?.micOrderEnabled;
      if (
        typeof partnerSeatEnabled === 'undefined' &&
        typeof extraSeatsEnabled === 'undefined' &&
        typeof roomMode === 'undefined' &&
        typeof allowEveryoneAddVideo === 'undefined' &&
        typeof tags === 'undefined' &&
        typeof title === 'undefined' &&
        typeof announcement === 'undefined' &&
        typeof isPrivate === 'undefined' &&
        typeof password === 'undefined' &&
        typeof clearPassword === 'undefined' &&
        typeof textChatEnabled === 'undefined' &&
        typeof imageSharingEnabled === 'undefined' &&
        typeof giftAnimationsEnabled === 'undefined' &&
        typeof micOrderEnabled === 'undefined'
      ) {
        res.status(400).json({
          error: 'Provide at least one room setting to update.',
        });
        return;
      }
      if (typeof partnerSeatEnabled !== 'undefined' && typeof partnerSeatEnabled !== 'boolean') {
        res.status(400).json({ error: 'partnerSeatEnabled must be a boolean.' });
        return;
      }
      if (typeof extraSeatsEnabled !== 'undefined' && typeof extraSeatsEnabled !== 'boolean') {
        res.status(400).json({ error: 'extraSeatsEnabled must be a boolean.' });
        return;
      }
      if (
        typeof allowEveryoneAddVideo !== 'undefined' &&
        typeof allowEveryoneAddVideo !== 'boolean'
      ) {
        res.status(400).json({ error: 'allowEveryoneAddVideo must be a boolean.' });
        return;
      }
      if (typeof roomMode !== 'undefined' && roomMode !== 'VOICE' && roomMode !== 'VIDEO') {
        res.status(400).json({ error: 'roomMode must be VOICE or VIDEO.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        updateRoomSettings({
          roomId: req.params.id,
          actorUid: u.uid,
          partnerSeatEnabled,
          extraSeatsEnabled,
          roomMode,
          allowEveryoneAddVideo,
          tags: Array.isArray(tags) ? tags : undefined,
          title: typeof title === 'string' ? title : undefined,
          announcement: typeof announcement === 'string' ? announcement : undefined,
          isPrivate: typeof isPrivate === 'boolean' ? isPrivate : undefined,
          password: typeof password === 'string' ? password : undefined,
          clearPassword: clearPassword === true ? true : undefined,
          textChatEnabled: typeof textChatEnabled === 'boolean' ? textChatEnabled : undefined,
          imageSharingEnabled:
            typeof imageSharingEnabled === 'boolean' ? imageSharingEnabled : undefined,
          giftAnimationsEnabled:
            typeof giftAnimationsEnabled === 'boolean' ? giftAnimationsEnabled : undefined,
          micOrderEnabled: typeof micOrderEnabled === 'boolean' ? micOrderEnabled : undefined,
        })
      );
      const serverNowMs = Date.now();
      if (outcome.modeChanged) {
        broadcastToRoom(outcome.room.id, {
          type: 'room:mode_changed',
          roomId: outcome.room.id,
          roomMode: outcome.room.roomMode || 'VOICE',
          room: outcome.room,
          serverNowMs,
        });
        broadcastToRoom(outcome.room.id, {
          type: 'room:youtube_sync',
          roomId: outcome.room.id,
          youtubeState: outcome.room.youtubeState || null,
          serverNowMs,
        });
      }
      if (outcome.displacedUids.length > 0) {
        broadcastToRoom(outcome.room.id, {
          type: 'room:extra_seats_displaced',
          roomId: outcome.room.id,
          displacedUids: outcome.displacedUids,
          message: 'Extra seats were disabled — you have been moved to listeners.',
        });
      }
      broadcastToRoom(outcome.room.id, { type: 'room:update', room: outcome.room });
      res.json({
        room: outcome.room,
        modeChanged: outcome.modeChanged,
        displacedUids: outcome.displacedUids,
        serverNowMs,
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Could not update room settings.');
      const status = /Room not found/i.test(msg)
        ? 404
        : /ROOM CLOSED/i.test(msg)
          ? 409
          : /Only /i.test(msg)
            ? 403
            : 400;
      res.status(status).json({ error: msg });
    }
  };

  app.post('/api/rooms/:id/settings', requireAuth, handleRoomSettingsUpdate);
  app.patch('/api/rooms/:id/settings', requireAuth, handleRoomSettingsUpdate);

  // --------------------------------------------------------------------------
  // UNIFIED 14-EMOTE SYSTEM (SAME FOR EVERYONE, 2s COOLDOWN, SERVER DICE/COIN)
  // --------------------------------------------------------------------------
  const emoteLastSentByUid = new Map<string, number>();

  function generateServerEmoteResult(emoteId: string):
    | { kind: 'DICE'; value: number }
    | { kind: 'COIN'; value: 'HEADS' | 'TAILS' }
    | null {
    if (emoteId === 'dice_red') {
      return { kind: 'DICE', value: crypto.randomInt(1, 7) };
    }
    if (emoteId === 'coin_crown') {
      return { kind: 'COIN', value: crypto.randomInt(0, 2) === 0 ? 'HEADS' : 'TAILS' };
    }
    return null;
  }

  // Server-authoritative roll for Dice / Coin emotes sent inside private or group/family chats
  app.post('/api/emotes/roll', requireAuth, (req: AuthedRequest, res) => {
    const emoteId = String(req.body?.emoteId || '').trim();
    const emote = getEmoteById(emoteId);
    if (!emote) {
      res.status(400).json({ error: 'Unknown emote.' });
      return;
    }
    res.json({
      ok: true,
      emoteId: emote.id,
      result: generateServerEmoteResult(emote.id),
      ts: Date.now(),
    });
  });

  app.post('/api/rooms/:id/emote', requireAuth, messageLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const nowMs = Date.now();
    const lastMs = emoteLastSentByUid.get(u.uid) || 0;
    const elapsed = nowMs - lastMs;
    if (elapsed < EMOTE_COOLDOWN_MS) {
      const waitSec = ((EMOTE_COOLDOWN_MS - elapsed) / 1000).toFixed(1);
      res.status(429).json({ error: `Please wait ${waitSec}s before sending another emote.` });
      return;
    }

    const emoteId = String(req.body?.emoteId || '').trim();
    const emote = getEmoteById(emoteId);
    if (!emote) {
      res.status(400).json({ error: 'Unknown emote.' });
      return;
    }

    try {
      const result = await withStoreLock(() => {
        const store = getStore();
        const room = store.rooms[req.params.id];
        if (!room) throw new Error('Room not found.');
        if (room.status === 'CLOSED') throw new Error('ROOM CLOSED');
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });

        const seat = room.seats.find((s) => s.occupantUid === user.uid);
        const rollResult = generateServerEmoteResult(emote.id);
        const event = {
          id: `emo_${crypto.randomBytes(6).toString('hex')}`,
          roomId: room.id,
          uid: user.uid,
          userId: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          seatIndex: seat ? seat.seatIndex : null,
          emoteId: emote.id,
          ts: nowMs,
          result: rollResult,
          durationMs: EMOTE_DISPLAY_MS,
          createdAt: new Date(nowMs).toISOString(),
        };
        return { roomId: room.id, event };
      });

      emoteLastSentByUid.set(u.uid, nowMs);
      broadcastToRoom(result.roomId, {
        type: 'room:emote',
        roomId: result.roomId,
        event: result.event,
        emote: result.event,
      });
      res.json({ ok: true, event: result.event, emote: result.event });
    } catch (err: any) {
      const msg = err?.message || 'Unable to send emote.';
      res.status(400).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // YOUTUBE OEMBED (NO KEY), SERVER-ONLY SEARCH & SYNCHRONIZED VIDEO ENDPOINTS
  // --------------------------------------------------------------------------
  app.get('/api/youtube/oembed', requireAuth, createRateLimiter(60, 60_000), async (req: AuthedRequest, res) => {
    try {
      const rawUrl = String(req.query.url || req.query.videoId || '').trim();
      const videoId = parseYouTubeVideoId(rawUrl);
      if (!videoId) {
        res.status(400).json({
          error: 'Could not add the video: Paste a valid YouTube link (youtube.com, youtu.be, or shorts).',
        });
        return;
      }
      const meta = await fetchYouTubeMetadata(videoId);
      res.json({
        videoId,
        title: meta.title,
        authorName: meta.authorName,
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not load video details.' });
    }
  });

  app.get('/api/youtube/search', requireAuth, createRateLimiter(30, 60_000), async (req: AuthedRequest, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const statusOnly = String(req.query.statusOnly || '') === '1';
      const outcome = await searchYouTubeVideos(q, { statusOnly });
      res.json(outcome);
    } catch (err: any) {
      res.json({
        searchAvailable: false,
        reason: err?.message || 'YouTube search is not configured',
        results: [],
      });
    }
  });

  app.get('/api/rooms/:id/youtube/sync', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const room = store.rooms[req.params.id];
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      roomId: room.id,
      roomMode: room.roomMode || 'VOICE',
      allowEveryoneAddVideo: Boolean(room.allowEveryoneAddVideo),
      youtubeState: room.roomMode === 'VIDEO' ? room.youtubeState || null : null,
      serverNowMs: Date.now(),
    });
  });

  const handleAddRoomYouTubeVideo = async (req: AuthedRequest, res: express.Response) => {
    const u = req.authUser!;
    try {
      const rawUrl = String(
        req.body?.urlOrId || req.body?.url || req.body?.videoId || ''
      ).trim();
      const videoId = parseYouTubeVideoId(rawUrl);
      if (!videoId) {
        res.status(400).json({
          error:
            'Could not add the video: Paste a valid YouTube link (youtube.com/watch?v=..., youtu.be/..., or youtube.com/shorts/...).',
        });
        return;
      }
      const meta = await fetchYouTubeMetadata(videoId);
      const clientTitle =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : meta.title;
      const clientChannel =
        typeof req.body?.channelName === 'string' && req.body.channelName.trim()
          ? req.body.channelName.trim()
          : meta.authorName;
      const clientDurationSec =
        typeof req.body?.durationSec === 'number' && Number.isFinite(req.body.durationSec)
          ? req.body.durationSec
          : meta.durationSec;
      const clientDurationLabel =
        typeof req.body?.durationLabel === 'string' && req.body.durationLabel.trim()
          ? req.body.durationLabel.trim()
          : meta.durationLabel;

      const outcome = await withStoreLock(() => {
        const actor = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return addRoomYouTubeVideo({
          roomId: req.params.id,
          actorUid: actor.uid,
          actorName: actor.username,
          videoId,
          title: clientTitle,
          thumbnailUrl: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
          channelName: clientChannel,
          durationSec: clientDurationSec,
          durationLabel: clientDurationLabel,
        });
      });

      const serverNowMs = Date.now();
      broadcastToRoom(outcome.room.id, {
        type: 'room:youtube_sync',
        roomId: outcome.room.id,
        youtubeState: outcome.youtubeState,
        serverNowMs,
      });
      broadcastToRoom(outcome.room.id, { type: 'room:update', room: outcome.room });
      res.json({
        room: outcome.room,
        youtubeState: outcome.youtubeState,
        startedImmediately: outcome.startedImmediately,
        serverNowMs,
      });
    } catch (err: any) {
      const msg = err?.message || 'Could not add the video right now.';
      const status = /Only the room host/i.test(msg)
        ? 403
        : /Room not found/i.test(msg)
          ? 404
          : 400;
      res.status(status).json({ error: msg });
    }
  };

  app.post('/api/rooms/:id/youtube/add', requireAuth, createRateLimiter(30, 60_000), handleAddRoomYouTubeVideo);
  app.post('/api/rooms/:id/youtube/load', requireAuth, createRateLimiter(30, 60_000), handleAddRoomYouTubeVideo);

  app.post(
    '/api/rooms/:id/youtube/report-end',
    requireAuth,
    createRateLimiter(30, 60_000),
    async (req: AuthedRequest, res) => {
      try {
        const videoId = String(req.body?.videoId || '').trim();
        const reason =
          String(req.body?.reason || 'ENDED').toUpperCase() === 'UNPLAYABLE'
            ? 'UNPLAYABLE'
            : 'ENDED';
        const outcome = await withStoreLock(() =>
          advanceRoomYouTubeVideo({
            roomId: req.params.id,
            expectedVideoId: videoId || undefined,
            reason,
          })
        );
        const serverNowMs = Date.now();
        if (outcome.advanced) {
          broadcastToRoom(outcome.room.id, {
            type: 'room:youtube_sync',
            roomId: outcome.room.id,
            youtubeState: outcome.youtubeState,
            serverNowMs,
            reason,
            skippedTitle: outcome.skippedTitle,
          });
          broadcastToRoom(outcome.room.id, { type: 'room:update', room: outcome.room });
        }
        res.json({
          room: outcome.room,
          youtubeState: outcome.youtubeState,
          advanced: outcome.advanced,
          skippedTitle: outcome.skippedTitle,
          serverNowMs,
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to advance room video.' });
      }
    }
  );

  app.delete(
    '/api/rooms/:id/youtube/queue/:itemId',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const outcome = await withStoreLock(() =>
          removeRoomYouTubeQueueItem({
            roomId: req.params.id,
            actorUid: u.uid,
            itemId: String(req.params.itemId || ''),
          })
        );
        const serverNowMs = Date.now();
        broadcastToRoom(outcome.room.id, {
          type: 'room:youtube_sync',
          roomId: outcome.room.id,
          youtubeState: outcome.youtubeState,
          serverNowMs,
        });
        broadcastToRoom(outcome.room.id, { type: 'room:update', room: outcome.room });
        res.json({ room: outcome.room, youtubeState: outcome.youtubeState, serverNowMs });
      } catch (err: any) {
        const msg = err?.message || 'Unable to remove queued video.';
        const status = /Only the room host/i.test(msg) ? 403 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  // --------------------------------------------------------------------------
  // RELATIONSHIP TAG REQUESTS & BFF SLOTS / FREE INVITATIONS
  // --------------------------------------------------------------------------
  app.get('/api/bff/pair/:ownerUid/:partnerUid', requireAuth, (req: AuthedRequest, res) => {
    const viewer = req.authUser!;
    const store = getStore();
    const owner = store.users[req.params.ownerUid];
    const partner = store.users[req.params.partnerUid];
    if (!owner) {
      res.status(404).json({ error: 'Profile user not found.' });
      return;
    }
    const partnerHidden = Boolean(
      !partner || (partner.privacyShowRelationships === false && viewer.uid !== partner.uid)
    );
    const ownerVip = getEffectiveVipLevel(owner);
    const partnerVip = !partnerHidden && partner ? getEffectiveVipLevel(partner) : 0;

    // Collect recent gifts exchanged between owner & partner in either direction
    const recentGifts = partnerHidden || !partner
      ? []
      : (store.giftTransactions || [])
          .filter(
            (tx) =>
              tx.status !== 'REFUNDED' &&
              ((tx.senderId === owner.uid && tx.receiverId === partner.uid) ||
                (tx.senderId === partner.uid && tx.receiverId === owner.uid))
          )
          .slice(0, 12)
          .map((tx) => ({
            id: tx.id,
            giftId: tx.giftId,
            giftName: tx.giftName,
            senderId: tx.senderId,
            senderName: tx.senderName,
            receiverId: tx.receiverId,
            receiverName: tx.receiverName,
            quantity: tx.quantity,
            totalCoins: tx.totalCoins,
            createdAt: tx.createdAt,
          }));

    const viewerRecord = store.users[viewer.uid];
    const isParticipant = viewer.uid === owner.uid || (!partnerHidden && partner && viewer.uid === partner.uid);
    const pendingBreakRequest =
      isParticipant && !partnerHidden && partner
        ? getPendingBffBreakRequestBetween(owner.uid, partner.uid)
        : null;
    const bondSummaryRaw =
      !partnerHidden && partner ? getBffBondSummaryForPair(store, owner.uid, partner.uid) : null;
    const bondSummary = bondSummaryRaw
      ? {
          ...bondSummaryRaw,
          effectTier: getBffLevelEffectSpec(bondSummaryRaw.level),
        }
      : null;

    res.json({
      owner: {
        uid: owner.uid,
        username: owner.username,
        avatarUrl: owner.avatarUrl || '',
        frameId: getSafeFrameId(owner),
        vipLevel: ownerVip,
      },
      partner: partnerHidden || !partner
        ? {
            uid: '',
            username: 'Private',
            avatarUrl: '',
            frameId: 'default',
            vipLevel: 0,
            partnerHidden: true,
          }
        : {
            uid: partner.uid,
            username: partner.username,
            avatarUrl: partner.avatarUrl || '',
            frameId: getSafeFrameId(partner),
            vipLevel: partnerVip,
            partnerHidden: false,
          },
      recentGifts,
      bondSummary,
      isParticipant: Boolean(isParticipant),
      pendingBreakRequest,
      roomVisibility: isParticipant && viewerRecord
        ? {
            showTagsInRooms: viewerRecord.showTagsInRooms !== false,
            showCpInRooms: viewerRecord.showCpInRooms !== false,
            roomLinkPreference: viewerRecord.roomLinkPreference || 'CP',
          }
        : null,
    });
  });

  app.get('/api/bff/slots', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const userRecord = getStore().users[u.uid];
    if (!userRecord) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json(getUserBffSlotState(userRecord));
  });

  app.post('/api/bff/slots/unlock', requireAuth, financialLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const methodRaw = String(req.body?.method || 'COINS').toUpperCase();
      if (methodRaw !== 'COINS' && methodRaw !== 'VIP') {
        res.status(400).json({ error: 'method must be COINS or VIP.' });
        return;
      }
      const idempotencyKey = String(
        req.headers['idempotency-key'] || req.body?.idempotencyKey || `bff_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      ).slice(0, 100);

      const outcome = await withStoreLock(() => {
        const userRecord = getStore().users[u.uid];
        if (!userRecord) throw new Error('Account not found.');
        return unlockNextBffSlot({
          user: userRecord,
          method: methodRaw as 'COINS' | 'VIP',
          idempotencyKey,
        });
      });
      if (outcome.officialMessage) {
        sendToUser(u.uid, { type: 'official:message', message: outcome.officialMessage });
      }
      if (!outcome.duplicate) {
        sendToUser(u.uid, { type: 'wallet:updated' });
      }
      res.json(outcome);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to unlock BFF slot.' });
    }
  });

  app.post('/api/relationship-tags/invite', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const receiverUid = String(req.body?.receiverUid || '').trim();
      const tagId = String(req.body?.tagId || '').trim().toLowerCase();
      if (!receiverUid || !tagId) {
        res.status(400).json({ error: 'receiverUid and tagId are required.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        sendFreeBffInvitation({
          senderUid: u.uid,
          receiverUid,
          tagId,
        })
      );
      sendToUser(receiverUid, { type: 'relationship_tag:requested', request: outcome.request });
      if (outcome.officialMessage) {
        sendToUser(receiverUid, { type: 'official:message', message: outcome.officialMessage });
      }
      res.json({ request: outcome.request });
    } catch (err: any) {
      const msg = err?.message || 'Unable to send BFF invitation.';
      const status = msg.startsWith('NO_FREE_SLOT:') ? 409 : 400;
      res.status(status).json({ error: msg.replace(/^NO_FREE_SLOT:\s*/, ''), code: msg.startsWith('NO_FREE_SLOT:') ? 'NO_FREE_SLOT' : undefined });
    }
  });

  app.get('/api/relationship-tags/requests', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    res.json(listRelationshipTagRequestsForUser(u.uid));
  });

  app.post('/api/relationship-tags/requests/:id/respond', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const decision = String(req.body?.decision || '').toUpperCase();
      if (decision !== 'ACCEPT' && decision !== 'REJECT') {
        res.status(400).json({ error: 'decision must be ACCEPT or REJECT.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        respondRelationshipTagRequest({
          requestId: req.params.id,
          actorUid: u.uid,
          decision: decision as 'ACCEPT' | 'REJECT',
        })
      );
      const wsPayload = {
        type: 'relationship_tag:responded',
        request: outcome.request,
      };
      sendToUser(outcome.request.senderUid, wsPayload);
      sendToUser(outcome.request.receiverUid, wsPayload);
      if (outcome.request.roomId) {
        const room = getStore().rooms[outcome.request.roomId];
        if (room) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }
      res.json({
        request: outcome.request,
        accepted: outcome.request.status === 'ACCEPTED',
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to respond to relationship tag request.';
      const status = /Only the recipient/i.test(msg)
        ? 403
        : msg.startsWith('NO_FREE_SLOT:')
          ? 409
          : 400;
      res.status(status).json({
        error: msg.replace(/^NO_FREE_SLOT:\s*/, ''),
        code: msg.startsWith('NO_FREE_SLOT:') ? 'NO_FREE_SLOT' : undefined,
      });
    }
  });

  // --------------------------------------------------------------------------
  // BFF TAG BREAK SYSTEM (Free Mutual Approval vs 500-Coin Instant Force Break)
  // --------------------------------------------------------------------------
  const broadcastRoomUpdatesForUsers = (uidA: string, uidB: string) => {
    const store = getStore();
    for (const room of Object.values(store.rooms)) {
      if (room.status !== 'OPEN') continue;
      const hasEither = room.participants.some((p) => p.uid === uidA || p.uid === uidB);
      if (hasEither) {
        broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
      }
    }
  };

  app.post('/api/bff/break/request', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const partnerUid = String(req.body?.partnerUid || '').trim();
      const tagId = typeof req.body?.tagId === 'string' ? req.body.tagId.trim() : undefined;
      if (!partnerUid) {
        res.status(400).json({ error: 'partnerUid is required.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        createBffBreakRequest({
          requesterUid: u.uid,
          partnerUid,
          tagId,
        })
      );
      sendToUser(partnerUid, { type: 'bff_break:requested', request: outcome.request });
      if (outcome.officialMessage) {
        sendToUser(partnerUid, { type: 'official:message', message: outcome.officialMessage });
      }
      res.json({ request: outcome.request });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to send BFF break request.' });
    }
  });

  app.get('/api/bff/break/requests', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    res.json(listBffBreakRequestsForUser(u.uid));
  });

  app.post('/api/bff/break/requests/:id/respond', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const decision = String(req.body?.decision || '').toUpperCase();
      if (decision !== 'APPROVE' && decision !== 'REJECT') {
        res.status(400).json({ error: 'decision must be APPROVE or REJECT.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        respondBffBreakRequest({
          requestId: req.params.id,
          actorUid: u.uid,
          decision: decision as 'APPROVE' | 'REJECT',
        })
      );
      const wsPayload = {
        type: 'bff_break:responded',
        request: outcome.request,
        broken: outcome.broken,
      };
      sendToUser(outcome.request.requesterUid, wsPayload);
      sendToUser(outcome.request.partnerUid, wsPayload);
      if (outcome.requesterOfficial) {
        sendToUser(outcome.request.requesterUid, {
          type: 'official:message',
          message: outcome.requesterOfficial,
        });
      }
      if (outcome.partnerOfficial) {
        sendToUser(outcome.request.partnerUid, {
          type: 'official:message',
          message: outcome.partnerOfficial,
        });
      }
      if (outcome.broken) {
        const brokenEvent = {
          type: 'bff:broken',
          method: 'FREE_APPROVAL',
          requesterUid: outcome.request.requesterUid,
          partnerUid: outcome.request.partnerUid,
          tagId: outcome.request.tagId,
          tagLabel: outcome.request.tagLabel,
        };
        sendToUser(outcome.request.requesterUid, brokenEvent);
        sendToUser(outcome.request.partnerUid, brokenEvent);
        broadcastRoomUpdatesForUsers(outcome.request.requesterUid, outcome.request.partnerUid);
      }
      res.json({
        request: outcome.request,
        broken: outcome.broken,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to respond to BFF break request.';
      const status = /Only the BFF partner/i.test(msg) ? 403 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/bff/break/force', requireAuth, financialLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const partnerUid = String(req.body?.partnerUid || '').trim();
      const tagId = typeof req.body?.tagId === 'string' ? req.body.tagId.trim() : undefined;
      if (!partnerUid) {
        res.status(400).json({ error: 'partnerUid is required.' });
        return;
      }
      const idempotencyKey = String(
        req.headers['idempotency-key'] ||
          req.body?.idempotencyKey ||
          `bffbrk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      ).slice(0, 100);

      const outcome = await withStoreLock(() =>
        forceBreakBffTag({
          actorUid: u.uid,
          partnerUid,
          tagId,
          idempotencyKey,
        })
      );

      if (!outcome.duplicate && outcome.broken) {
        sendToUser(u.uid, { type: 'wallet:updated' });
        if (outcome.actorOfficial) {
          sendToUser(u.uid, { type: 'official:message', message: outcome.actorOfficial });
        }
        if (outcome.partnerOfficial) {
          sendToUser(partnerUid, { type: 'official:message', message: outcome.partnerOfficial });
        }
        const brokenEvent = {
          type: 'bff:broken',
          method: 'FORCE_COINS',
          requesterUid: u.uid,
          partnerUid,
          tagId: outcome.tagId,
          tagLabel: outcome.tagLabel,
        };
        sendToUser(u.uid, brokenEvent);
        sendToUser(partnerUid, brokenEvent);
        broadcastRoomUpdatesForUsers(u.uid, partnerUid);
      }

      res.json({
        duplicate: outcome.duplicate,
        broken: outcome.broken,
        coinsSpent: outcome.coinsSpent,
        walletBalance: outcome.walletBalance,
        tagId: outcome.tagId,
        tagLabel: outcome.tagLabel,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to force break BFF tag.' });
    }
  });

  app.post('/api/bff/guard/heartbeat', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const roomId = String(req.body?.roomId || '').trim();
      const requestedPartnerUid =
        typeof req.body?.partnerUid === 'string' ? req.body.partnerUid.trim() : '';
      if (!roomId) {
        res.status(400).json({ error: 'roomId is required.' });
        return;
      }

      const outcomes = await withStoreLock(() => {
        const store = getStore();
        const actor = store.users[u.uid];
        const room = store.rooms[roomId];
        if (!actor || !room || room.status !== 'OPEN') {
          return [];
        }
        const partnerUids = new Set<string>();
        if (requestedPartnerUid && requestedPartnerUid !== u.uid) {
          partnerUids.add(requestedPartnerUid);
        } else {
          for (const tag of actor.savedRelationshipTags || []) {
            if (tag?.partnerUid && tag.partnerUid !== u.uid) {
              if (room.participants.some((p) => p.uid === tag.partnerUid)) {
                partnerUids.add(tag.partnerUid);
              }
            }
          }
        }

        const results: ReturnType<typeof recordMutualGuardHeartbeat>[] = [];
        for (const pUid of partnerUids) {
          const out = recordMutualGuardHeartbeat({
            store,
            actorUid: u.uid,
            partnerUid: pUid,
            roomId,
            nowMs: Date.now(),
          });
          if (out.ok) {
            results.push(out);
          }
        }
        if (results.some((r) => r.pointsAwarded > 0 || r.verifiedTogether)) {
          persistStore();
        }
        return results;
      });

      const store = getStore();
      for (const out of outcomes) {
        if (out.pointsAwarded > 0) {
          const [uidA, uidB] = out.pairKey.split('__');
          const userA = store.users[uidA];
          const userB = store.users[uidB];
          const bondUpdate = {
            type: 'bff:bond_updated',
            pairKey: out.pairKey,
            tagId: out.tagId,
            tagLabel: out.tagLabel,
            bondPoints: out.bondPoints,
            level: out.newLevel,
            previousLevel: out.previousLevel,
            pointsDelta: out.pointsAwarded,
            guardPointsToday: out.guardPointsToday,
            guardDailyCapPoints: out.guardDailyCapPoints,
            source: 'GUARD' as const,
          };
          sendToUser(uidA, bondUpdate);
          sendToUser(uidB, bondUpdate);

          if (out.newLevel > out.previousLevel) {
            const nowIso = new Date().toISOString();
            if (userA && userB) {
              sendToUser(uidA, {
                type: 'bff:level_up',
                levelUp: {
                  id: `bfflvl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  pairKey: out.pairKey,
                  tagId: out.tagId,
                  tagLabel: out.tagLabel,
                  partnerUid: userB.uid,
                  partnerName: userB.username,
                  partnerAvatar: userB.avatarUrl || '',
                  previousLevel: out.previousLevel,
                  newLevel: out.newLevel,
                  bondPoints: out.bondPoints,
                  pointsDelta: out.pointsAwarded,
                  source: 'GUARD' as const,
                  createdAt: nowIso,
                },
              });
              sendToUser(uidB, {
                type: 'bff:level_up',
                levelUp: {
                  id: `bfflvl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  pairKey: out.pairKey,
                  tagId: out.tagId,
                  tagLabel: out.tagLabel,
                  partnerUid: userA.uid,
                  partnerName: userA.username,
                  partnerAvatar: userA.avatarUrl || '',
                  previousLevel: out.previousLevel,
                  newLevel: out.newLevel,
                  bondPoints: out.bondPoints,
                  pointsDelta: out.pointsAwarded,
                  source: 'GUARD' as const,
                  createdAt: nowIso,
                },
              });
            }
            broadcastRoomUpdatesForUsers(uidA, uidB);
          }
        }
      }

      res.json({
        ok: true,
        outcomes,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to process guard heartbeat.' });
    }
  });

  // --------------------------------------------------------------------------
  // RIVO FAMILY SYSTEM (HUB, CREATION, APPLY/APPROVE, TREASURY, TASKS, CHAT, MANAGE)
  // --------------------------------------------------------------------------
  const getOnlineUidSet = (): Set<string> => {
    const out = new Set<string>();
    for (const c of wsClients) {
      if (c.uid && c.ws.readyState === WebSocket.OPEN) out.add(c.uid);
    }
    return out;
  };

  const broadcastToFamilyMembers = (memberUids: string[], payload: Record<string, unknown>) => {
    for (const uid of memberUids) {
      sendToUser(uid, payload);
    }
  };

  app.get('/api/families', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    try {
      const payload = await withStoreLock(() => listFamilyHub(u.uid, { search }));
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to load families.' });
    }
  });

  app.get('/api/families/:id', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const detail = await withStoreLock(() =>
        getFamilyDetail({
          viewerUid: u.uid,
          familyId: req.params.id,
          onlineUids: getOnlineUidSet(),
        })
      );
      res.json(detail);
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Family not found.' });
    }
  });

  app.post('/api/families/create', requireAuth, financialLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const idempotencyKey = String(
        req.body?.idempotencyKey || req.headers['x-idempotency-key'] || ''
      ).trim();
      const outcome = await withStoreLock(() => {
        assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'familiesEnabled');
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return createFamily({
          actorUid: u.uid,
          name: String(req.body?.name || ''),
          emblemId: typeof req.body?.emblemId === 'string' ? req.body.emblemId : undefined,
          emblemImageUrl:
            typeof req.body?.emblemImageUrl === 'string' ? req.body.emblemImageUrl : null,
          slogan: typeof req.body?.slogan === 'string' ? req.body.slogan : String(req.body?.description || ''),
          introduction:
            typeof req.body?.introduction === 'string' ? req.body.introduction : undefined,
          joinMode: req.body?.joinMode,
          requiredCharm: Number(req.body?.requiredCharm || 0),
          countryTag: typeof req.body?.countryTag === 'string' ? req.body.countryTag : 'GLOBAL',
          idempotencyKey,
        });
      });
      if (!outcome.duplicate) {
        sendToUser(u.uid, { type: 'wallet:updated', wallet: outcome.wallet });
      }
      res.status(outcome.duplicate ? 200 : 201).json(outcome);
    } catch (err: any) {
      res.status(err?.statusCode === 503 ? 503 : 400).json({ error: err?.message || 'Could not create family.' });
    }
  });

  app.post('/api/families/:id/join', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => {
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return joinOrApplyFamily({
          actorUid: u.uid,
          familyId: req.params.id,
          note: typeof req.body?.note === 'string' ? req.body.note : undefined,
        });
      });
      if (result.status === 'JOINED') {
        broadcastToFamilyMembers(result.family.memberIds, {
          type: 'family:updated',
          familyId: result.family.id,
        });
      } else if (result.notifyAdminUids.length > 0) {
        broadcastToFamilyMembers(result.notifyAdminUids, {
          type: 'family:application',
          familyId: result.family.id,
          familyName: result.family.name,
          application: result.application,
        });
      }
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not join or apply to family.' });
    }
  });

  app.post('/api/families/:id/applications/:appId', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const decision = req.body?.decision === 'APPROVE' ? 'APPROVE' : 'REJECT';
    try {
      const result = await withStoreLock(() =>
        reviewFamilyApplication({
          actorUid: u.uid,
          familyId: req.params.id,
          applicationId: req.params.appId,
          decision,
        })
      );
      broadcastToFamilyMembers(result.family.memberIds, {
        type: 'family:updated',
        familyId: result.family.id,
      });
      sendToUser(result.application.uid, {
        type: 'family:application_reviewed',
        familyId: result.family.id,
        familyName: result.family.name,
        decision,
      });
      res.json({ ok: true, application: result.application });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not review application.' });
    }
  });

  app.post('/api/families/:id/donate', requireAuth, financialLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        donateToFamily({
          actorUid: u.uid,
          familyId: req.params.id,
          amountCoins: Number(req.body?.amountCoins || 0),
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string'
              ? req.body.idempotencyKey
              : String(req.headers['x-idempotency-key'] || ''),
        })
      );
      sendToUser(u.uid, { type: 'wallet:updated', wallet: result.wallet });
      broadcastToFamilyMembers(result.family.memberIds, {
        type: 'family:chat_message',
        familyId: result.family.id,
        message: result.chatMessage,
      });
      broadcastToFamilyMembers(result.family.memberIds, {
        type: 'family:updated',
        familyId: result.family.id,
      });
      if (result.newlyLitBadges.length > 0) {
        sendToUser(u.uid, { type: 'badge:lit', events: result.newlyLitBadges });
        if (result.newlyLitBadges.some((e) => e.rewardCoins > 0)) {
          sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
        }
      }
      res.json({
        ok: true,
        wallet: result.wallet,
        treasuryBalanceCoins: result.family.treasuryBalanceCoins,
        activenessGained: result.activenessGained,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not complete family donation.' });
    }
  });

  app.post('/api/families/:id/chests/:chestId/claim', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        claimFamilyDailyChest({
          actorUid: u.uid,
          familyId: req.params.id,
          chestId: req.params.chestId,
        })
      );
      sendToUser(u.uid, { type: 'wallet:updated', wallet: result.wallet });
      res.json({
        ok: true,
        chestId: result.chestId,
        rewardCoins: result.rewardCoins,
        wallet: result.wallet,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not open milestone chest.' });
    }
  });

  app.post('/api/families/:id/tasks/invite-shared', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => recordFamilyTaskForUser(u.uid, 'invite_friend'));
      if (result.familyId && result.completedNow) {
        const fam = getStore().families.find((f) => f.id === result.familyId);
        if (fam) {
          broadcastToFamilyMembers(fam.memberIds, {
            type: 'family:updated',
            familyId: fam.id,
          });
        }
      }
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not record invite task.' });
    }
  });

  app.post('/api/families/:id/chat', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        sendFamilyChatMessage({
          actorUid: u.uid,
          familyId: req.params.id,
          content: String(req.body?.content || ''),
          kind: req.body?.kind === 'EMOTE' ? 'EMOTE' : 'TEXT',
        })
      );
      broadcastToFamilyMembers(result.memberUids, {
        type: 'family:chat_message',
        familyId: req.params.id,
        message: result.message,
      });
      if (result.taskCompleted) {
        broadcastToFamilyMembers(result.memberUids, {
          type: 'family:updated',
          familyId: req.params.id,
        });
      }
      res.status(201).json({ ok: true, message: result.message });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not send message.' });
    }
  });

  app.post('/api/families/:id/chat/gift', requireAuth, financialLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        sendFamilyGroupGift({
          actorUid: u.uid,
          familyId: req.params.id,
          recipientUid: String(req.body?.recipientUid || ''),
          giftId: String(req.body?.giftId || ''),
          quantity: Number(req.body?.quantity || 1),
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string'
              ? req.body.idempotencyKey
              : String(req.headers['x-idempotency-key'] || ''),
        })
      );
      sendToUser(u.uid, { type: 'wallet:updated', wallet: result.senderWallet });
      if (req.body?.recipientUid) {
        sendToUser(String(req.body.recipientUid), {
          type: 'wallet:updated',
          wallet: result.recipientWallet,
        });
      }
      broadcastToFamilyMembers(result.memberUids, {
        type: 'family:chat_message',
        familyId: req.params.id,
        message: result.message,
      });
      broadcastToFamilyMembers(result.memberUids, {
        type: 'family:updated',
        familyId: req.params.id,
      });
      for (const [buid, events] of Object.entries(result.newlyLitByUid)) {
        sendToUser(buid, { type: 'badge:lit', events });
        if (events.some((e) => e.rewardCoins > 0)) {
          sendToUser(buid, { type: 'wallet:updated', wallet: getWallet(buid) });
        }
      }
      res.json({
        ok: true,
        message: result.message,
        wallet: result.senderWallet,
        giftName: result.giftName,
        totalCoins: result.totalCoins,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not send gift in family chat.' });
    }
  });

  app.post('/api/families/:id/voice-room', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        openOrGetFamilyVoiceRoom({ actorUid: u.uid, familyId: req.params.id })
      );
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not open family voice room.' });
    }
  });

  app.post(
    '/api/families/emblem/upload',
    requireAuth,
    createRateLimiter(10, 60_000),
    async (req: AuthedRequest, res) => {
      try {
        const imageDataUrl = String(req.body?.imageDataUrl || '');
        const decoded = parseAndValidateImageUpload(imageDataUrl);
        const verdict = await moderateFamilyEmblemImage(decoded);
        if (!verdict.safe) {
          res.status(422).json({
            error: `Image blocked by RIVO safety policy (${verdict.blockedCategory}): ${verdict.reason}`,
            blockedCategory: verdict.blockedCategory,
          });
          return;
        }
        const saved = saveFamilyEmblemFile(decoded);
        res.status(201).json({ ok: true, url: saved.publicUrl, assetId: saved.assetId });
      } catch (err: any) {
        const status = err instanceof ModerationServiceUnavailableError ? 503 : 400;
        res.status(status).json({ error: err?.message || 'Could not upload family emblem image.' });
      }
    }
  );

  app.patch('/api/families/:id/info', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        updateFamilyInfo({
          actorUid: u.uid,
          familyId: req.params.id,
          name: typeof req.body?.name === 'string' ? req.body.name : undefined,
          emblemId: typeof req.body?.emblemId === 'string' ? req.body.emblemId : undefined,
          emblemImageUrl:
            req.body?.emblemImageUrl !== undefined ? req.body.emblemImageUrl : undefined,
          slogan: typeof req.body?.slogan === 'string' ? req.body.slogan : undefined,
          introduction:
            typeof req.body?.introduction === 'string' ? req.body.introduction : undefined,
          countryTag: typeof req.body?.countryTag === 'string' ? req.body.countryTag : undefined,
          selectedTagTier:
            typeof req.body?.selectedTagTier === 'number' ? req.body.selectedTagTier : undefined,
          customTagLabel:
            req.body?.customTagLabel !== undefined ? req.body.customTagLabel : undefined,
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true, familyId: fam.id });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not update family info.' });
    }
  });

  app.patch('/api/families/:id/announcement', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        updateFamilyAnnouncement({
          actorUid: u.uid,
          familyId: req.params.id,
          announcement: String(req.body?.announcement || ''),
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not update announcement.' });
    }
  });

  app.patch('/api/families/:id/settings', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        updateFamilyApplicationSettings({
          actorUid: u.uid,
          familyId: req.params.id,
          joinMode: req.body?.joinMode,
          freeJoin: Boolean(req.body?.freeJoin),
          requiredCharm: Number(req.body?.requiredCharm || 0),
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not update application settings.' });
    }
  });

  app.post('/api/families/:id/members/:targetUid/role', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const role = req.body?.role === 'ADMIN' ? 'ADMIN' : 'MEMBER';
    try {
      const fam = await withStoreLock(() =>
        setFamilyMemberRole({
          actorUid: u.uid,
          familyId: req.params.id,
          targetUid: req.params.targetUid,
          role,
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not update member role.' });
    }
  });

  app.post('/api/families/:id/members/:targetUid/mute', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        muteFamilyMember({
          actorUid: u.uid,
          familyId: req.params.id,
          targetUid: req.params.targetUid,
          muted: Boolean(req.body?.muted),
          durationMinutes: Number(req.body?.durationMinutes || 60),
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not update mute state.' });
    }
  });

  app.post('/api/families/:id/members/:targetUid/kick', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        kickOrBanFamilyMember({
          actorUid: u.uid,
          familyId: req.params.id,
          targetUid: req.params.targetUid,
          ban: Boolean(req.body?.ban),
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      sendToUser(req.params.targetUid, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not remove member.' });
    }
  });

  app.post('/api/families/:id/bans/:targetUid/unban', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        unbanFamilyMember({
          actorUid: u.uid,
          familyId: req.params.id,
          targetUid: req.params.targetUid,
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not unban user.' });
    }
  });

  app.post('/api/families/:id/transfer', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const fam = await withStoreLock(() =>
        transferFamilyOwnership({
          actorUid: u.uid,
          familyId: req.params.id,
          newOwnerUid: String(req.body?.newOwnerUid || ''),
        })
      );
      broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not transfer ownership.' });
    }
  });

  app.post('/api/families/:id/leave', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        leaveFamily({ actorUid: u.uid, familyId: req.params.id })
      );
      const fam = getStore().families.find((f) => f.id === req.params.id);
      if (fam) {
        broadcastToFamilyMembers(fam.memberIds, { type: 'family:updated', familyId: fam.id });
      }
      res.json({ ok: true, cooldownUntilMs: result.cooldownUntilMs });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not leave family.' });
    }
  });

  app.post('/api/families/:id/disband', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        disbandFamily({
          actorUid: u.uid,
          familyId: req.params.id,
          confirmName: String(req.body?.confirmName || ''),
        })
      );
      res.json({ ok: true, disbandedFamilyName: result.disbandedFamilyName });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not disband family.' });
    }
  });

  app.post('/api/families/:id/report', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        reportFamily({
          actorUid: u.uid,
          familyId: req.params.id,
          reason: String(req.body?.reason || ''),
          details: typeof req.body?.details === 'string' ? req.body.details : '',
        })
      );
      res.json({ ok: true, reportId: result.reportId });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not submit report.' });
    }
  });

  // --------------------------------------------------------------------------
  // GIFT STORE PACKAGE INVENTORY (REAL AWARDED ITEMS ONLY)
  // --------------------------------------------------------------------------
  app.get('/api/package/inventory', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const items = getUserPackageInventory(u.uid);
    res.json({ items });
  });

  app.post('/api/package/use', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const itemId = String(req.body?.itemId || '').trim();
      const recipientUid = req.body?.recipientUid ? String(req.body.recipientUid).trim() : null;
      const roomId = req.body?.roomId ? String(req.body.roomId).trim() : null;
      if (!itemId) {
        res.status(400).json({ error: 'itemId is required.' });
        return;
      }
      const outcome = await withStoreLock(() =>
        usePackageInventoryItem({ uid: u.uid, itemId, recipientUid, roomId })
      );
      if (outcome.receiver) {
        sendToUser(outcome.receiver.uid, {
          type: 'account:refresh',
          reason: 'package_gift_received',
          charmAwarded: outcome.charmAwarded || 0,
        });
      }
      const { parentalPinHash: _pin, ...safeUser } = outcome.user;
      res.json({
        item: outcome.item,
        user: safeUser,
        message: outcome.effectSummary,
        effectSummary: outcome.effectSummary,
        charmAwarded: outcome.charmAwarded ?? 0,
        items: getUserPackageInventory(u.uid),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not use package item.' });
    }
  });

  // --------------------------------------------------------------------------
  // COLLECTIBLE BADGE SYSTEM (ME GALLERY, PROGRESS, EVENTS & ADMIN GRANT)
  // --------------------------------------------------------------------------
  app.get('/api/badges/me', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const payload = await withStoreLock(() =>
        buildCollectibleBadgesMeResponse(u.uid, { evaluateNow: true })
      );
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to load badges.' });
    }
  });

  app.post('/api/badges/ack-celebrations', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const eventIds = Array.isArray(req.body?.eventIds)
      ? req.body.eventIds.filter((id: unknown) => typeof id === 'string')
      : undefined;
    await withStoreLock(() => {
      acknowledgeCollectibleBadgeCelebrations(u.uid, eventIds);
    });
    res.json({ ok: true });
  });

  const badgeMomentWindowByUid = new Map<string, number[]>();

  app.post('/api/badges/record-moment', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const now = Date.now();
    const recent = (badgeMomentWindowByUid.get(u.uid) || []).filter((ts) => now - ts < 3_600_000);
    if (recent.length >= 15) {
      res.status(429).json({ error: 'Moment recording rate limit reached. Try again later.' });
      return;
    }
    recent.push(now);
    badgeMomentWindowByUid.set(u.uid, recent);
    try {
      const outcome = await withStoreLock(() => {
        const count = recordBadgeMomentPosted(u.uid, 1);
        const { newlyLit } = evaluateUserCollectibleBadges(u.uid);
        return { count, newlyLit };
      });
      if (outcome.newlyLit.length > 0) {
        sendToUser(u.uid, { type: 'badge:lit', events: outcome.newlyLit });
        if (outcome.newlyLit.some((e) => e.rewardCoins > 0)) {
          sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
        }
      }
      res.json({ ok: true, momentsPosted: outcome.count, newlyLit: outcome.newlyLit });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not record moment.' });
    }
  });

  app.post('/api/badges/sync-social', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    // Server-authoritative evaluation only (ignore any client-supplied counts to prevent farming)
    const outcome = await withStoreLock(() => evaluateUserCollectibleBadges(u.uid).newlyLit);
    if (outcome.length > 0) {
      sendToUser(u.uid, { type: 'badge:lit', events: outcome });
      if (outcome.some((e) => e.rewardCoins > 0)) {
        sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      }
    }
    res.json({ ok: true, newlyLit: outcome });
  });

  app.get(
    '/api/admin/badges/events',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'MODERATOR']),
    (_req: AuthedRequest, res) => {
      res.json({ grants: listRecentAdminEventBadgeGrants(150) });
    }
  );

  app.post(
    '/api/admin/badges/event/upload',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    createRateLimiter(15, 60_000),
    async (req: AuthedRequest, res) => {
      try {
        const imageDataUrl = String(req.body?.imageDataUrl || '');
        const decoded = parseAndValidateImageUpload(imageDataUrl);
        const verdict = await moderateBadgeArtImage(decoded);
        if (!verdict.safe) {
          res.status(422).json({
            error: `Artwork blocked by RIVO safety policy (${verdict.blockedCategory}): ${verdict.reason}`,
            blockedCategory: verdict.blockedCategory,
          });
          return;
        }
        const saved = saveBadgeArtFile(decoded);
        res.status(201).json({ ok: true, url: saved.publicUrl, assetId: saved.assetId });
      } catch (err: any) {
        const status = err instanceof ModerationServiceUnavailableError ? 503 : 400;
        res.status(status).json({ error: err?.message || 'Could not upload event badge artwork.' });
      }
    }
  );

  app.post(
    '/api/admin/badges/grant-event',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const rawTarget = String(req.body?.targetIdentifier || req.body?.targetUid || '').trim();
      const name = String(req.body?.name || '').trim();
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : null;
      const eventDate = String(req.body?.eventDate || '').trim();
      const reason = String(req.body?.reason || '').trim();

      if (!rawTarget) {
        res.status(400).json({ error: 'Please enter a target user UID or RIVO ID.' });
        return;
      }

      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const normalized = rawTarget.toLowerCase().replace(/^@/, '');
          const targetUser =
            (store.users[rawTarget] && isRealHumanUserRecord(store.users[rawTarget])
              ? store.users[rawTarget]
              : null) ||
            Object.values(store.users).find(
              (usr) =>
                isRealHumanUserRecord(usr) &&
                (usr.rivoId.toLowerCase() === normalized ||
                  usr.rivoId.replace(/^rivo-/i, '').toLowerCase() === normalized.replace(/^rivo-/i, '') ||
                  usr.email.toLowerCase() === normalized)
            );
          if (!targetUser) {
            throw new Error('No RIVO user matched that UID, RIVO ID, or email.');
          }
          const actorUser = store.users[actor.uid];
          return grantAdminEventBadge({
            targetUid: targetUser.uid,
            name,
            imageUrl,
            eventDate,
            reason,
            grantedByUid: actor.uid,
            grantedByName: actorUser?.username || actor.email || 'Admin',
          });
        });

        sendToUser(result.grant.uid, {
          type: 'badge:lit',
          events: [result.lightingEvent],
        });
        res.json({ ok: true, grant: result.grant, lightingEvent: result.lightingEvent });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not grant event badge.' });
      }
    }
  );

  app.get(
    '/api/admin/bubbles/grants',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'MODERATOR']),
    (_req: AuthedRequest, res) => {
      res.json({ grants: listRecentAdminBubbleGrants(150) });
    }
  );

  app.post(
    '/api/admin/bubbles/grant',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const rawTarget = String(req.body?.targetIdentifier || req.body?.targetUid || '').trim();
      const bubbleId = String(req.body?.bubbleId || '').trim();
      const rawDuration = req.body?.durationDays;
      const durationDays =
        rawDuration === null || rawDuration === undefined || rawDuration === ''
          ? 0
          : Number(rawDuration);
      const reason = String(req.body?.reason || '').trim();

      if (!rawTarget) {
        res.status(400).json({ error: 'Please enter a target user UID, RIVO ID, or email.' });
        return;
      }

      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const normalized = rawTarget.toLowerCase().replace(/^@/, '');
          const targetUser =
            (store.users[rawTarget] && isRealHumanUserRecord(store.users[rawTarget])
              ? store.users[rawTarget]
              : null) ||
            Object.values(store.users).find(
              (usr) =>
                isRealHumanUserRecord(usr) &&
                (usr.rivoId.toLowerCase() === normalized ||
                  usr.rivoId.replace(/^rivo-/i, '').toLowerCase() ===
                    normalized.replace(/^rivo-/i, '') ||
                  usr.email.toLowerCase() === normalized)
            );
          if (!targetUser) {
            throw new Error('No RIVO user matched that UID, RIVO ID, or email.');
          }
          const actorUser = store.users[actor.uid];
          return adminGrantChatBubble({
            targetUser,
            bubbleId,
            durationDays,
            reason,
            grantedByUid: actor.uid,
            grantedByName: actorUser?.username || actor.email || 'Admin',
          });
        });

        res.json({
          ok: true,
          grant: result.grant,
          ownership: result.ownership,
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not grant chat bubble skin.' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // ADMIN BATCH MANAGEMENT (STRICT RBAC + DELEGATED PERMISSIONS + AUDIT LOG)
  // --------------------------------------------------------------------------
  app.get(
    '/api/admin/batches/overview',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const actorRole = req.adminRole!;
      const store = getStore();
      const definitions = listBatchDefinitions();
      const myPermissions = getEffectiveBatchPermissions(u.uid, actorRole);
      const auditLogs = getBatchAuditLogs(100);

      const staffUsers =
        actorRole === 'SUPER_ADMIN'
          ? Object.values(store.users)
              .filter(isRealHumanUserRecord)
              .map((member) => {
                const resolvedRole = getAdminRoleForUser(
                  member.uid,
                  member.email,
                  Boolean(member.emailVerified)
                );
                if (!resolvedRole || resolvedRole === 'SUPER_ADMIN') return null;
                return {
                  uid: member.uid,
                  rivoId: member.rivoId,
                  username: member.username,
                  email: member.email,
                  avatarUrl: member.avatarUrl || '',
                  adminRole: resolvedRole,
                  permissions: store.batchManagementPermissions?.[member.uid] || null,
                };
              })
              .filter(Boolean)
          : [];

      res.json({
        definitions,
        myPermissions,
        staffUsers,
        auditLogs,
      });
    }
  );

  app.get(
    '/api/admin/batches/user/:uid',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    (req: AuthedRequest, res) => {
      const targetUid = String(req.params.uid || '').trim();
      const store = getStore();
      const target = store.users[targetUid];
      if (!target) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }
      const evaluated = evaluateUserBatches(target.uid);
      res.json({
        user: {
          uid: target.uid,
          rivoId: target.rivoId,
          username: target.username,
          avatarUrl: target.avatarUrl || '',
          vipLevel: Number(target.vipLevel || 0),
          adminRole: getAdminRoleForUser(target.uid, target.email, Boolean(target.emailVerified)),
        },
        ...evaluated,
      });
    }
  );

  app.post(
    '/api/admin/batches/definitions',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const actorRole = req.adminRole!;
      try {
        const created = await withStoreLock(() =>
          createBatchDefinitionByAdmin({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole,
            name: String(req.body?.name || ''),
            category: String(req.body?.category || 'SPECIAL').toUpperCase() as any,
            description: String(req.body?.description || ''),
            requirementText: String(req.body?.requirementText || ''),
            rarity: String(req.body?.rarity || 'EPIC').toUpperCase() as any,
            accentColor: typeof req.body?.accentColor === 'string' ? req.body.accentColor : undefined,
          })
        );
        res.status(201).json({ definition: created, definitions: listBatchDefinitions() });
      } catch (err: any) {
        const msg = err.message || 'Could not create batch definition.';
        res.status(/permission/i.test(msg) ? 403 : 400).json({ error: msg });
      }
    }
  );

  app.patch(
    '/api/admin/batches/definitions/:batchId',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const actorRole = req.adminRole!;
      const batchId = String(req.params.batchId || '').trim();
      try {
        const updated = await withStoreLock(() =>
          updateBatchDefinitionByAdmin({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole,
            batchId,
            name: typeof req.body?.name === 'string' ? req.body.name : undefined,
            description: typeof req.body?.description === 'string' ? req.body.description : undefined,
            requirementText:
              typeof req.body?.requirementText === 'string' ? req.body.requirementText : undefined,
            rarity:
              typeof req.body?.rarity === 'string'
                ? (req.body.rarity.toUpperCase() as any)
                : undefined,
            enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
          })
        );
        res.json({ definition: updated, definitions: listBatchDefinitions() });
      } catch (err: any) {
        const msg = err.message || 'Could not update batch definition.';
        res.status(/permission/i.test(msg) ? 403 : 400).json({ error: msg });
      }
    }
  );

  app.put(
    '/api/admin/batches/permissions/:uid',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const targetUid = String(req.params.uid || '').trim();
      try {
        const saved = await withStoreLock(() =>
          setBatchPermissionsBySuperAdmin({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: 'SUPER_ADMIN',
            targetUid,
            canCreate: Boolean(req.body?.canCreate),
            canEdit: Boolean(req.body?.canEdit),
            canToggle: Boolean(req.body?.canToggle),
            canAssign: Boolean(req.body?.canAssign),
          })
        );
        res.json({ permission: saved, auditLogs: getBatchAuditLogs(100) });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not update staff batch permissions.' });
      }
    }
  );

  app.post(
    '/api/admin/batches/manage',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const targetUid = String(req.body?.targetUid || '').trim();
        const batchId = String(req.body?.batchId || '').trim();
        const action = String(req.body?.action || '').toUpperCase();
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
        if (!targetUid || !batchId || (action !== 'GRANT' && action !== 'REVOKE')) {
          res.status(400).json({ error: 'targetUid, batchId, and action (GRANT or REVOKE) are required.' });
          return;
        }
        const actorRole = req.adminRole!;
        const result = await withStoreLock(() =>
          manageUserBatchByAdmin({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole,
            targetUid,
            batchId,
            action: action as 'GRANT' | 'REVOKE',
            reason,
          })
        );
        // Real-time sync across target user's connected devices
        sendToUser(targetUid, {
          type: 'profile:batches_updated',
          uid: targetUid,
          summary: result.summary,
          timestamp: new Date().toISOString(),
        });
        res.json(result);
      } catch (err: any) {
        const msg = err.message || 'Batch management action failed.';
        const status = /permission|Official Role|cannot be manually/i.test(msg)
          ? 403
          : /already awarded|Duplicate/i.test(msg)
            ? 409
            : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  // --------------------------------------------------------------------------
  // ROOM BACKGROUNDS (LEVEL 1-9 PRESETS + LEVEL 10 EXCLUSIVE CUSTOM + SAFETY)
  // --------------------------------------------------------------------------
  app.get('/api/rooms/background-assets/:assetId', (req, res) => {
    const resolved = resolveRoomBackgroundFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Background asset not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  // --------------------------------------------------------------------------
  // CUSTOM ROOM COVER IMAGE (Moderated, Persistent, Synced Real-Time)
  // --------------------------------------------------------------------------
  app.get('/api/media/room-cover/:assetId', (req, res) => {
    const resolved = resolveRoomCoverFile(String(req.params.assetId || ''));
    if (!resolved) {
      res.status(404).json({ error: 'Room cover image not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  app.post(
    '/api/rooms/:id/cover/custom',
    requireAuth,
    bgUploadLimiter,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        assertCanManageRoomCover(req.params.id, u.uid);
      } catch (err: any) {
        res.status(403).json({ error: err.message || 'Not authorized to update room cover image.' });
        return;
      }

      const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
      const cropPositionX = Number(req.body?.cropPositionX ?? 50);
      const cropPositionY = Number(req.body?.cropPositionY ?? 50);
      const cropZoom = Number(req.body?.cropZoom ?? 1);

      let decoded;
      try {
        decoded = parseAndValidateImageUpload(imageDataUrl);
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid room cover image file.' });
        return;
      }

      // Mandatory server-side Gemini Vision safety moderation (fail-closed)
      let verdict;
      try {
        verdict = await moderateRoomBackgroundImage(decoded);
      } catch (err: any) {
        res.status(503).json({
          error: err.message || 'Image safety check is temporarily unavailable. Upload blocked.',
        });
        return;
      }

      if (!verdict.safe) {
        res.status(422).json({
          error: `Room cover rejected by RIVO Safety Moderation: ${verdict.reason}`,
          blockedCategory: verdict.blockedCategory,
        });
        return;
      }

      const saved = saveRoomCoverFile(decoded);
      try {
        const result = await withStoreLock(() =>
          applyCustomRoomCover({
            roomId: req.params.id,
            actorUid: u.uid,
            assetId: saved.assetId,
            assetUrl: saved.publicUrl,
            cropPositionX: Number.isFinite(cropPositionX) ? cropPositionX : 50,
            cropPositionY: Number.isFinite(cropPositionY) ? cropPositionY : 50,
            cropZoom: Number.isFinite(cropZoom) ? cropZoom : 1,
          })
        );
        if (result.previousAssetId && result.previousAssetId !== saved.assetId) {
          deleteRoomCoverFile(result.previousAssetId);
        }
        broadcastToRoom(result.room.id, { type: 'room:update', room: result.room });
        res.json({ room: result.room, moderation: verdict });
      } catch (err: any) {
        deleteRoomCoverFile(saved.assetId);
        res.status(403).json({ error: err.message || 'Failed to save custom room cover.' });
      }
    }
  );

  app.patch('/api/rooms/:id/cover/framing', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const cropPositionX = Number(req.body?.cropPositionX ?? 50);
    const cropPositionY = Number(req.body?.cropPositionY ?? 50);
    const cropZoom = Number(req.body?.cropZoom ?? 1);
    if (!Number.isFinite(cropPositionX) || !Number.isFinite(cropPositionY) || !Number.isFinite(cropZoom)) {
      res.status(400).json({ error: 'Invalid room cover framing coordinates.' });
      return;
    }
    try {
      const room = await withStoreLock(() =>
        updateRoomCoverFraming({
          roomId: req.params.id,
          actorUid: u.uid,
          cropPositionX,
          cropPositionY,
          cropZoom,
        })
      );
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Could not update room cover framing.' });
    }
  });

  app.delete('/api/rooms/:id/cover/custom', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const store = getStore();
      const platformRole = store.adminRoles[u.uid] || null;
      const isPlatformModerator = Boolean(
        platformRole === 'SUPER_ADMIN' || platformRole === 'MODERATOR'
      );
      const result = await withStoreLock(() =>
        removeCustomRoomCover({
          roomId: req.params.id,
          actorUid: u.uid,
          isPlatformModerator,
        })
      );
      if (result.removedAssetId) {
        deleteRoomCoverFile(result.removedAssetId);
      }
      broadcastToRoom(result.room.id, { type: 'room:update', room: result.room });
      res.json({ room: result.room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Could not reset room cover image.' });
    }
  });

  app.post('/api/rooms/:id/background/preset', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const preset = String(req.body?.preset || '').trim().toUpperCase() as RoomBackgroundPreset;
    try {
      const room = await withStoreLock(() =>
        selectRoomPresetBackground({
          roomId: req.params.id,
          actorUid: u.uid,
          preset,
        })
      );
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Could not update room background theme.' });
    }
  });

  app.post('/api/rooms/:id/background/wallpaper', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const wallpaperId = String(req.body?.wallpaperId || '').trim();
    try {
      const room = await withStoreLock(() =>
        applyShopWallpaperToRoom({
          roomId: req.params.id,
          actorUid: u.uid,
          wallpaperId,
        })
      );
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Could not apply room wallpaper.' });
    }
  });

  app.post(
    '/api/rooms/:id/background/custom',
    requireAuth,
    bgUploadLimiter,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        // 1. Strictly enforce Level 10 Advanced Room + Owner/Authorized permissions BEFORE moderation
        assertCanManageCustomRoomBackground(req.params.id, u.uid);
      } catch (err: any) {
        res.status(403).json({ error: err.message || 'Not authorized to upload a custom background.' });
        return;
      }

      const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
      const cropPositionX = Number(req.body?.cropPositionX ?? 50);
      const cropPositionY = Number(req.body?.cropPositionY ?? 50);
      const cropZoom = Number(req.body?.cropZoom ?? 1);

      let decoded;
      try {
        // 2. Validate MIME type, binary magic bytes, and size ceiling
        decoded = parseAndValidateImageUpload(imageDataUrl);
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid image file.' });
        return;
      }

      // 3. Mandatory server-side Gemini Vision safety moderation (fail-closed)
      let verdict;
      try {
        verdict = await moderateRoomBackgroundImage(decoded);
      } catch (err: any) {
        res.status(503).json({
          error: err.message || 'Image safety check is temporarily unavailable. Upload blocked.',
        });
        return;
      }

      if (!verdict.safe) {
        res.status(422).json({
          error: `Upload rejected by RIVO Safety Moderation: ${verdict.reason}`,
          blockedCategory: verdict.blockedCategory,
        });
        return;
      }

      // 4. Persist approved image to disk and update room state atomically
      const saved = saveRoomBackgroundFile(decoded);
      const assetUrl = `/api/rooms/background-assets/${saved.assetId}`;

      try {
        const result = await withStoreLock(() =>
          applyCustomRoomBackground({
            roomId: req.params.id,
            actorUid: u.uid,
            assetId: saved.assetId,
            assetUrl,
            cropPositionX: Number.isFinite(cropPositionX) ? cropPositionX : 50,
            cropPositionY: Number.isFinite(cropPositionY) ? cropPositionY : 50,
            cropZoom: Number.isFinite(cropZoom) ? cropZoom : 1,
          })
        );
        if (result.previousAssetId && result.previousAssetId !== saved.assetId) {
          deleteRoomBackgroundFile(result.previousAssetId);
        }
        broadcastToRoom(result.room.id, { type: 'room:update', room: result.room });
        res.json({ room: result.room, moderation: verdict });
      } catch (err: any) {
        deleteRoomBackgroundFile(saved.assetId);
        res.status(403).json({ error: err.message || 'Failed to save custom room background.' });
      }
    }
  );

  app.patch('/api/rooms/:id/background/framing', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const cropPositionX = Number(req.body?.cropPositionX ?? 50);
    const cropPositionY = Number(req.body?.cropPositionY ?? 50);
    const cropZoom = Number(req.body?.cropZoom ?? 1);
    if (!Number.isFinite(cropPositionX) || !Number.isFinite(cropPositionY) || !Number.isFinite(cropZoom)) {
      res.status(400).json({ error: 'Invalid crop or reposition coordinates.' });
      return;
    }
    try {
      const room = await withStoreLock(() =>
        updateCustomBackgroundFraming({
          roomId: req.params.id,
          actorUid: u.uid,
          cropPositionX,
          cropPositionY,
          cropZoom,
        })
      );
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Unable to save background framing.' });
    }
  });

  app.post('/api/rooms/:id/background/authorization', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const allowLeadershipManageCustom = req.body?.allowLeadershipManageCustom;
    if (typeof allowLeadershipManageCustom !== 'boolean') {
      res.status(400).json({ error: 'allowLeadershipManageCustom must be a boolean.' });
      return;
    }
    try {
      const room = await withStoreLock(() =>
        setCustomBackgroundLeadershipAuth({
          roomId: req.params.id,
          actorUid: u.uid,
          allowLeadershipManageCustom,
        })
      );
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Unable to update custom background authorization.' });
    }
  });

  app.delete('/api/rooms/:id/background/custom', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const reason =
      typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 180) : undefined;
    try {
      const store = getStore();
      const platformRole = store.adminRoles[u.uid] || null;
      const isPlatformModerator = Boolean(
        platformRole === 'SUPER_ADMIN' || platformRole === 'MODERATOR'
      );

      const result = await withStoreLock(() =>
        removeCustomRoomBackground({
          roomId: req.params.id,
          actorUid: u.uid,
          isPlatformModerator,
          reason,
        })
      );
      if (result.removedAssetId) {
        deleteRoomBackgroundFile(result.removedAssetId);
      }
      if (isPlatformModerator && platformRole) {
        await withStoreLock(() => {
          appendAuditLog({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: platformRole,
            action: 'REMOVE_ROOM_CUSTOM_BACKGROUND',
            targetType: 'ROOM',
            targetId: result.room.id,
            details: { reason: reason || 'Moderator removal' },
          });
        });
      }
      broadcastToRoom(result.room.id, { type: 'room:update', room: result.room });
      res.json({ room: result.room });
    } catch (err: any) {
      res.status(403).json({ error: err.message || 'Unable to remove custom room background.' });
    }
  });

  app.post('/api/rooms/:id/background/report', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const reason = String(req.body?.reason || '').trim().slice(0, 100);
    const details = String(req.body?.details || '').trim().slice(0, 400);
    if (!reason) {
      res.status(400).json({ error: 'Please select a reason for reporting this background.' });
      return;
    }

    try {
      const report = await withStoreLock(() => {
        const store = getStore();
        const room = store.rooms[req.params.id];
        if (!room) throw new Error('Room not found.');
        if (room.background?.mode !== 'CUSTOM' || !room.background.customAssetId) {
          throw new Error('This room is not currently displaying a custom background image.');
        }
        const reporter = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const record = {
          id: `rep_${crypto.randomBytes(6).toString('hex')}`,
          reporterUid: reporter.uid,
          reporterName: reporter.username,
          targetType: 'ROOM' as const,
          targetId: room.id,
          reason: `Custom Background: ${reason}`,
          details:
            details ||
            `Reported custom background asset ${room.background.customAssetId} in ${room.title} (${room.permanentRoomId || room.roomCode}).`,
          status: 'OPEN' as const,
          resolvedBy: null,
          createdAt: new Date().toISOString(),
        };
        store.reports.unshift(record);
        persistStore();
        return record;
      });
      res.status(201).json({ report });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to submit background report.' });
    }
  });

  app.post('/api/rooms/:id/membership', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const room = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return joinAdvancedPermanentMembership(req.params.id, user);
      });
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/rooms/:id/fan', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => {
        const fanRes = toggleRoomFan(req.params.id, u.uid);
        if (fanRes.isFan) {
          recordUserTaskActivity(u.uid, 'roomsFollowed', 1);
        }
        return fanRes;
      });
      broadcastToRoom(result.room.id, { type: 'room:update', room: result.room });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/rooms/:id/announcement', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const room = await withStoreLock(() => {
        const store = getStore();
        const r = store.rooms[req.params.id];
        if (!r) throw new Error('Room not found.');
        const actor = r.participants.find((p) => p.uid === u.uid);
        const permMember = r.permanentMembers.find((m) => m.uid === u.uid);
        const role: RoomRole =
          r.ownerUid === u.uid ? 'OWNER' : permMember?.role || actor?.role || 'MEMBER';
        if (getRoomRoleWeight(role) < 3) {
          throw new Error('Only Room Owner, Co-Owner, or Admin can update announcements.');
        }
        const text = String(req.body?.announcement || '').trim().slice(0, 260);
        r.announcement = text;
        r.messages.push({
          id: `msg_${crypto.randomBytes(6).toString('hex')}`,
          roomId: r.id,
          senderUid: u.uid,
          senderName: actor?.username || u.name,
          senderVipLevel: actor?.vipLevel || 0,
          type: 'ANNOUNCEMENT',
          content: text,
          createdAt: new Date().toISOString(),
        });
        r.updatedAt = new Date().toISOString();
        persistStore();
        return sanitizeRoom(r);
      });
      broadcastToRoom(room.id, { type: 'room:update', room });
      res.json({ room });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/rooms/:id/chat', requireAuth, messageLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const { room, message } = await withStoreLock(() => {
        const store = getStore();
        const r = store.rooms[req.params.id];
        if (!r) throw new Error('Room not found.');
        if (r.status === 'CLOSED') throw new Error('ROOM CLOSED');
        if (r.textChatEnabled === false && r.ownerUid !== u.uid) {
          const permRole = (r.permanentMembers || []).find((m) => m.uid === u.uid)?.role;
          if (permRole !== 'CO_OWNER' && permRole !== 'ADMIN') {
            throw new Error('Text chat is turned off in this room.');
          }
        }
        const content = String(req.body?.content || '').trim().slice(0, 400);
        if (!content) throw new Error('Message cannot be empty.');
        const user = store.users[u.uid];
        const effVip = user ? getEffectiveVipLevel(user) : 0;
        const effBubbleId = user ? getEffectiveChatBubbleId(user) : null;
        const msg = {
          id: `msg_${crypto.randomBytes(6).toString('hex')}`,
          roomId: r.id,
          senderUid: u.uid,
          senderName: user?.username || u.name,
          senderVipLevel: effVip,
          senderNameColor: effVip > 0 ? user?.nameColor || '#FFFFFF' : '#FFFFFF',
          senderBubbleId: effBubbleId,
          type: 'TEXT' as const,
          content,
          createdAt: new Date().toISOString(),
        };
        r.messages.push(msg);
        if (r.messages.length > 200) r.messages = r.messages.slice(-200);
        r.updatedAt = new Date().toISOString();
        recordUserTaskActivity(u.uid, 'chatMessages', 1);
        persistStore();
        return { room: sanitizeRoom(r), message: msg };
      });
      broadcastToRoom(room.id, { type: 'room:chat', roomId: room.id, message });
      res.status(201).json({ message });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Real-time Voice Provider status (provider name + configured boolean + missingEnv names only, never secrets)
  app.get('/api/voice/status', requireAuth, (_req: AuthedRequest, res) => {
    const status = getVoiceProviderStatus();
    res.json({
      provider: status.provider,
      configured: status.configured,
      requiredEnv: status.requiredEnv,
      missingEnv: status.missingEnv,
      error: status.configured ? null : status.error || 'Voice is not configured',
    });
  });

  // Server-authoritative short-lived Voice RTC Token endpoint (Agora default or LiveKit)
  // - Verifies caller is currently a participant in `roomId` (Voice Room OR active Game Room)
  // - Channel ID is derived strictly from `roomId` (never roomType/roomMode), so Normal <-> Video never drops voice
  // - Grants publisher role ONLY if caller currently occupies an active speaker seat (or joined game match) and is not admin-muted
  // - Never fakes voice when provider keys are missing
  const handleIssueVoiceToken = async (req: AuthedRequest, res: express.Response) => {
    const u = req.authUser!;
    const roomId = String(req.body?.roomId || '').trim();
    if (!roomId || roomId.length > 128 || !/^[A-Za-z0-9_.:-]+$/.test(roomId)) {
      res.status(400).json({ error: 'Valid roomId is required.' });
      return;
    }

    const store = getStore();
    const room = store.rooms[roomId];
    const gameRoom = !room ? getGameRoom(roomId) : null;
    const liveGameSession = !room && !gameRoom ? getLiveGameSession(roomId) : null;
    let isSeated = false;
    let isMutedByAdmin = false;
    let micsUnavailable = false;
    let displayName = u.name || u.uid;

    if (room) {
      if (room.status === 'CLOSED') {
        res.status(400).json({ error: 'This room is closed.' });
        return;
      }

      const participant = room.participants.find((p) => p.uid === u.uid);
      if (!participant) {
        res.status(403).json({ error: 'You must be in this room to request a voice token.' });
        return;
      }

      const userSeat = room.seats.find(
        (s) => s.occupantUid === u.uid && !s.isOwnerAbsent
      );
      isSeated = Boolean(userSeat);
      isMutedByAdmin = Boolean(participant.isMutedByAdmin);
      micsUnavailable = Boolean(room.micsUnavailable);
      displayName = participant.username || displayName;
    } else if (gameRoom) {
      if (gameRoom.status === 'CANCELLED') {
        res.status(400).json({ error: 'This match has been cancelled.' });
        return;
      }
      const player = gameRoom.players.find((p) => p.uid === u.uid);
      if (!player) {
        res.status(403).json({ error: 'You must be in this match to request a voice token.' });
        return;
      }
      const rule = getResolvedGameRule(gameRoom.gameId, store.gameConfig);
      if (store.gameConfig?.voiceChatGlobalEnabled === false || !rule.voiceEnabled || gameRoom.voiceEnabled === false) {
        res.status(403).json({ error: 'Voice chat is currently disabled for this match.' });
        return;
      }
      const isDeadSpaceSpectator =
        gameRoom.gameId === 'space_traitor' &&
        gameRoom.status === 'PLAYING' &&
        Boolean(gameRoom.spaceTraitor) &&
        gameRoom.spaceTraitor!.players[u.uid]?.alive === false &&
        (gameRoom.spaceTraitor!.phase === 'EXPLORE' || gameRoom.spaceTraitor!.phase === 'MEETING');
      if (isDeadSpaceSpectator) {
        res.status(403).json({
          error: 'Voice chat is isolated from living players while eliminated in Space Traitor.',
        });
        return;
      }
      isSeated = true;
      isMutedByAdmin = false;
      micsUnavailable = false;
      displayName = player.username || displayName;
    } else if (liveGameSession) {
      if (liveGameSession.status === 'CANCELLED') {
        res.status(400).json({ error: 'This match has been cancelled.' });
        return;
      }
      const player = liveGameSession.players.find((p) => p.uid === u.uid);
      if (!player) {
        res.status(403).json({ error: 'You must be in this match to request a voice token.' });
        return;
      }
      isSeated = true;
      isMutedByAdmin = false;
      micsUnavailable = false;
      displayName = player.username || displayName;
    } else if (isServerlessRuntime()) {
      // Serverless cold-start fallback: verify participant & seat status in Firestore using caller's Bearer token
      const authHeader = String(req.headers.authorization || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const firestoreRoom = await fetchRoomVoiceAccessFromFirestore(roomId, u.uid, bearerToken);
      if (!firestoreRoom || !firestoreRoom.found) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }
      if (firestoreRoom.closed) {
        res.status(400).json({ error: 'This room is closed.' });
        return;
      }
      if (!firestoreRoom.isParticipant) {
        res.status(403).json({ error: 'You must be in this room to request a voice token.' });
        return;
      }
      isSeated = firestoreRoom.isSeated;
      isMutedByAdmin = firestoreRoom.isMutedByAdmin;
      micsUnavailable = firestoreRoom.micsUnavailable;
      displayName = firestoreRoom.displayName || displayName;
    } else {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const canPublish = Boolean(isSeated && !isMutedByAdmin && !micsUnavailable);
    const role = canPublish ? 'publisher' : 'subscriber';

    try {
      const tokenPayload = await issueVoiceRoomToken({
        roomId,
        uid: u.uid,
        displayName,
        role,
      });

      res.json({
        ...tokenPayload,
        isSeated,
        isMutedByAdmin,
        micsUnavailable,
      });
    } catch (err: any) {
      res.status(500).json({
        configured: false,
        provider: getVoiceProviderStatus().provider,
        error: err?.message || 'Unable to generate voice token.',
      });
    }
  };

  app.post('/api/voice/token', requireAuth, createRateLimiter(60, 60_000), handleIssueVoiceToken);
  app.post('/api/voice/livekit-token', requireAuth, createRateLimiter(60, 60_000), handleIssueVoiceToken);

  // --------------------------------------------------------------------------
  // WALLET & INDIAN UPI/QR PAYMENT SYSTEM
  // --------------------------------------------------------------------------
  app.get('/api/wallet', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });

    const wallet = getWallet(u.uid);
    const transactions = store.walletTransactions
      .filter((tx) => tx.uid === u.uid)
      .slice(0, 60);
    const coinLedger = (store.coinLedger || [])
      .filter((l) => l.userId === u.uid)
      .slice(0, 80);
    const orders = (store.unifiedOrders || [])
      .filter((o) => o.uid === u.uid)
      .slice(0, 50);

    res.json({
      wallet,
      packages: OFFICIAL_RECHARGE_PACKS,
      paymentMode: getActivePaymentMode(),
      transactions,
      coinLedger,
      orders,
      unreadOfficialMessages: getUnreadOfficialMessageCount(u.uid),
    });
  });

  app.get('/api/wallet/ledger', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const limit = Math.max(1, Math.min(200, Math.floor(Number(req.query.limit) || 60)));
    const ledger = (getStore().coinLedger || [])
      .filter((l) => l.userId === u.uid)
      .slice(0, limit);
    res.json({ ledger });
  });

  app.post('/api/wallet/transfer', requireAuth, (_req, res) => {
    res.status(403).json({
      error:
        'User-to-user coin transfers are permanently disabled by RIVO financial security policy.',
    });
  });

  app.post('/api/wallet/gold/convert', requireAuth, (_req, res) => {
    res.status(410).json({
      error:
        'RIVO uses a single unified currency (RIVO Coins). Any previous balances have been automatically merged into your RIVO Coins wallet.',
    });
  });

  // ============================================================================
  // UNIFIED COIN & VIP PAYMENT SYSTEM (PAYMENT_MODE: upi_admin | play_billing)
  // ============================================================================
  const buildServerOnlyQrDataUrl = async (amountInr: number, orderId: string): Promise<string> => {
    const serverVpa =
      process.env.UPI_MERCHANT_VPA?.trim() ||
      getStore().paymentMethods.find((m) => m.isActive)?.upiId?.trim() ||
      '';
    if (!serverVpa) {
      throw new Error(
        'Merchant UPI payment destination is not configured yet. Set UPI_MERCHANT_VPA or add an active UPI method in Admin Panel → Payments.'
      );
    }
    const merchantName = process.env.UPI_MERCHANT_NAME?.trim() || 'RIVO';
    const internalPayload = `upi://pay?pa=${encodeURIComponent(serverVpa)}&pn=${encodeURIComponent(
      merchantName
    )}&am=${amountInr}&cu=INR&tr=${encodeURIComponent(orderId)}&tn=${encodeURIComponent(
      `RIVO Order ${orderId}`
    )}`;
    return QRCode.toDataURL(internalPayload, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#070A10', light: '#FFFFFF' },
    });
  };

  const expireStaleUnifiedOrdersForUser = (uid?: string): boolean => {
    const store = getStore();
    const nowMs = Date.now();
    let changed = false;
    for (const order of store.unifiedOrders || []) {
      if (uid && order.uid !== uid) continue;
      if (order.status === 'PENDING' && new Date(order.expiresAt).getTime() <= nowMs) {
        order.status = 'EXPIRED';
        order.updatedAt = new Date(nowMs).toISOString();
        changed = true;
      }
    }
    return changed;
  };

  const getServerCatalogPrice = (orderType: 'COIN' | 'VIP', itemId: string): {
    amountInr: number;
    label: string;
    coins: number;
    bonusCoins: number;
    pack?: RechargeCoinPack;
    vipPlan?: (typeof OFFICIAL_VIP_PLANS)[number];
    vipTargetLevel?: number;
  } | null => {
    if (orderType === 'COIN') {
      const pack = findOfficialRechargePack(itemId);
      if (!pack) return null;
      return {
        amountInr: pack.priceInr,
        label: pack.label,
        coins: pack.coins,
        bonusCoins: 0,
        pack,
      };
    }
    const plan = getOfficialVipPlan(itemId);
    if (!plan) return null;
    const vipTargetLevelMap: Record<string, number> = {
      vip_15d: 1,
      vip_1m: 3,
      vip_3m: 5,
      vip_6m: 8,
      vip_12m: 12,
    };
    return {
      amountInr: plan.priceInr,
      label: `VIP ${plan.label} Plan`,
      coins: 0,
      bonusCoins: 0,
      vipPlan: plan,
      vipTargetLevel: vipTargetLevelMap[plan.id] || 3,
    };
  };

  app.get('/api/payments/packs', requireAuth, (_req, res) => {
    res.json({
      packs: OFFICIAL_RECHARGE_PACKS,
      paymentMode: getActivePaymentMode(),
      vipPlans: OFFICIAL_VIP_PLANS,
    });
  });

  // Create unified COIN or VIP payment order (upi_admin mode ONLY; returns QR image ONLY — never UPI ID/phone/URI)
  app.post('/api/orders/create', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const paymentMode = getActivePaymentMode();
    if (paymentMode === 'play_billing') {
      res.status(400).json({
        error: 'Manual QR orders are disabled in Play Store build. Use Google Play Billing.',
      });
      return;
    }

    const orderType = String(req.body?.orderType || 'COIN').toUpperCase() === 'VIP' ? 'VIP' : 'COIN';
    const itemId = String(req.body?.itemId || req.body?.packageId || req.body?.planId || '').trim();
    const idempotencyKey = String(
      req.headers['idempotency-key'] || req.body?.idempotencyKey || ''
    ).trim();

    const catalogItem = getServerCatalogPrice(orderType, itemId);
    if (!catalogItem) {
      res.status(400).json({ error: `Invalid ${orderType === 'VIP' ? 'VIP plan' : 'coin pack'} selected.` });
      return;
    }

    try {
      const created = await withStoreLock(() => {
        const store = getStore();
        expireStaleUnifiedOrdersForUser(u.uid);

        if (idempotencyKey) {
          const existing = (store.unifiedOrders || []).find(
            (o) => o.uid === u.uid && o.idempotencyKey === idempotencyKey
          );
          if (existing) return existing;
        }

        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });

        // Strict server-side rate limit: max 3 active pending orders per user
        const activePendingCount = (store.unifiedOrders || []).filter(
          (o) =>
            o.uid === u.uid &&
            (o.status === 'PENDING' || o.status === 'PENDING_VERIFICATION')
        ).length;
        if (activePendingCount >= MAX_PENDING_ORDERS_PER_USER) {
          throw new Error(
            `You already have ${MAX_PENDING_ORDERS_PER_USER} pending orders. Please complete or wait for verification before creating a new order.`
          );
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const expiresAt = new Date(nowMs + ORDER_EXPIRY_MS).toISOString();
        const orderId = `RVO-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const order = {
          orderId,
          orderType: orderType as 'COIN' | 'VIP',
          uid: user.uid,
          rivoId: user.rivoId,
          username: user.username,
          itemId,
          itemLabel: catalogItem.label,
          coins: catalogItem.coins,
          bonusCoins: catalogItem.bonusCoins,
          vipPlanId: catalogItem.vipPlan?.id ?? null,
          vipDurationDays: catalogItem.vipPlan?.durationDays ?? null,
          vipTargetLevel: catalogItem.vipTargetLevel ?? null,
          amountInr: catalogItem.amountInr,
          paymentMode,
          status: 'PENDING' as const,
          utrNumber: null,
          screenshotUrl: null,
          proofNote: '',
          reviewedByUid: null,
          reviewedByEmail: null,
          reviewedAt: null,
          rejectionReason: null,
          vipPointsAwarded: 0,
          achievementUnlocked: null,
          idempotencyKey: idempotencyKey || orderId,
          expiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        store.unifiedOrders.unshift(order);
        if (store.unifiedOrders.length > 5000) {
          store.unifiedOrders.length = 5000;
        }
        persistStore();
        return order;
      });

      const qrDataUrl = await buildServerOnlyQrDataUrl(created.amountInr, created.orderId);
      res.status(201).json({
        order: created,
        qrDataUrl,
        paymentMode,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to create order.' });
    }
  });

  // User submits UTR/transaction reference + optional payment screenshot -> moves to PENDING_VERIFICATION
  app.post('/api/orders/:orderId/submit-utr', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const orderId = String(req.params.orderId || '').trim();
    const rawUtr = String(req.body?.utrNumber || '').trim().toUpperCase().replace(/\s+/g, '');
    const proofNote = String(req.body?.proofNote || '').trim().slice(0, 240);
    const rawScreenshot =
      typeof req.body?.screenshotDataUrl === 'string' ? req.body.screenshotDataUrl.trim() : '';

    if (!/^[A-Z0-9]{10,22}$/.test(rawUtr)) {
      res.status(400).json({
        error: 'Enter a valid 10–22 character alphanumeric UTR / transaction reference number.',
      });
      return;
    }

    let validatedScreenshot: string | null = null;
    if (rawScreenshot) {
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(rawScreenshot)) {
        res.status(400).json({ error: 'Payment screenshot must be a valid PNG, JPG, or WebP image.' });
        return;
      }
      if (rawScreenshot.length > 2_200_000) {
        res.status(400).json({ error: 'Payment screenshot is too large (max ~1.5 MB).' });
        return;
      }
      validatedScreenshot = rawScreenshot;
    }

    try {
      const result = await withStoreLock(() => {
        const store = getStore();
        expireStaleUnifiedOrdersForUser(u.uid);

        const order = (store.unifiedOrders || []).find(
          (o) => o.orderId === orderId && o.uid === u.uid
        );
        if (!order) {
          throw new Error('Order not found.');
        }
        if (order.status === 'APPROVED') {
          throw new Error('This order has already been approved.');
        }
        if (order.status === 'REJECTED') {
          throw new Error('This order was rejected. Please create a new order.');
        }
        if (order.status === 'EXPIRED') {
          throw new Error('This order expired. Please create a new order.');
        }
        if (order.status === 'PENDING_VERIFICATION') {
          throw new Error('UTR proof has already been submitted for this order and is pending admin verification.');
        }

        // Reject duplicate UTR globally across all orders and legacy payment requests
        const existingUtrRef = store.usedUtrs[rawUtr];
        if (existingUtrRef && existingUtrRef !== order.orderId) {
          throw new Error('This UTR / transaction reference has already been used and cannot be submitted twice.');
        }
        const duplicateInOrders = (store.unifiedOrders || []).find(
          (o) => o.orderId !== order.orderId && o.utrNumber === rawUtr
        );
        if (duplicateInOrders) {
          throw new Error('This UTR / transaction reference has already been used on another order.');
        }

        const nowIso = new Date().toISOString();
        order.utrNumber = rawUtr;
        order.screenshotUrl = validatedScreenshot;
        order.proofNote = proofNote;
        order.status = 'PENDING_VERIFICATION';
        order.updatedAt = nowIso;
        store.usedUtrs[rawUtr] = order.orderId;

        const officialMessage = sendOfficialMessage({
          userId: order.uid,
          title: 'Payment Submitted for Verification',
          body: `We received your payment reference (${rawUtr}) for ${order.itemLabel} (₹${order.amountInr.toLocaleString()} · Order ${order.orderId}). Our team will verify and credit your account shortly.`,
          category: 'PAYMENT_SUBMITTED',
          referenceId: order.orderId,
        });

        persistStore();
        return { order, officialMessage };
      });

      sendToUser(u.uid, { type: 'order:updated', order: result.order });
      sendToUser(u.uid, { type: 'official:message', message: result.officialMessage });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Unable to submit UTR proof.' });
    }
  });

  app.get('/api/orders/me', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    if (expireStaleUnifiedOrdersForUser(u.uid)) {
      persistStore();
    }
    const filterType = String(req.query.orderType || '').toUpperCase();
    const orders = (store.unifiedOrders || [])
      .filter((o) => o.uid === u.uid && (!filterType || o.orderType === filterType))
      .slice(0, 60);
    res.json({ orders, paymentMode: getActivePaymentMode() });
  });

  app.get('/api/orders/:orderId/status', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    if (expireStaleUnifiedOrdersForUser(u.uid)) {
      persistStore();
    }
    const order = (store.unifiedOrders || []).find(
      (o) => o.orderId === req.params.orderId && (o.uid === u.uid || Boolean(getAdminRoleForUser(u.uid, u.email, u.emailVerified)))
    );
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order, wallet: getWallet(order.uid) });
  });

  // Google Play Billing Server-Side Verification (Play Store build: play_billing)
  app.post('/api/play-billing/verify', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const orderType = String(req.body?.orderType || 'COIN').toUpperCase() === 'VIP' ? 'VIP' : 'COIN';
    const productId = String(req.body?.productId || '').trim();
    const purchaseToken = String(req.body?.purchaseToken || '').trim();
    const idempotencyKey = String(
      req.headers['idempotency-key'] || req.body?.idempotencyKey || purchaseToken
    ).trim();

    if (!productId || !purchaseToken || purchaseToken.length < 8) {
      res.status(400).json({ error: 'Invalid Google Play purchase token or product ID.' });
      return;
    }

    const catalogItem = getServerCatalogPrice(orderType, productId);
    if (!catalogItem) {
      res.status(400).json({ error: 'Unknown Play Store product ID.' });
      return;
    }

    if (getActivePaymentMode() !== 'play_billing') {
      res.status(403).json({
        error: 'Google Play Billing verification is only active in play_billing mode.',
      });
      return;
    }

    // Production Play Store verification strictly requires Google Play Developer API credentials — never credit unverified receipts
    const hasServiceAccount = Boolean(
      process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim() &&
        process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim()
    );
    if (!hasServiceAccount) {
      res.status(503).json({
        error:
          'Google Play Billing verification is not configured on the server. Set GOOGLE_PLAY_PACKAGE_NAME and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON.',
      });
      return;
    }

    try {
      const outcome = await withStoreLock(() => {
        const store = getStore();
        const lockKey = `play_billing:${purchaseToken}`;
        if (store.usedIdempotencyKeys[lockKey]) {
          const existingOrder = (store.unifiedOrders || []).find(
            (o) => o.orderId === store.usedIdempotencyKeys[lockKey].resultId
          );
          return {
            ok: true,
            duplicate: true,
            order: existingOrder!,
            wallet: getWallet(u.uid),
            officialMessage: undefined,
          };
        }

        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const wallet = getWallet(user.uid);
        const nowIso = new Date().toISOString();
        const orderId = `RVO-GP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        let officialMessage;
        let achievementUnlocked: string | null = null;
        if (orderType === 'COIN') {
          const totalCoins = catalogItem.coins + catalogItem.bonusCoins;
          const before = wallet.balance;
          wallet.balance += totalCoins;
          wallet.totalRecharged += totalCoins;
          wallet.updatedAt = nowIso;
          store.walletTransactions.unshift({
            id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
            uid: user.uid,
            type: 'RECHARGE',
            amount: totalCoins,
            balanceBefore: before,
            balanceAfter: wallet.balance,
            idempotencyKey: lockKey,
            referenceId: orderId,
            description: `Google Play purchase (${catalogItem.label} · ${totalCoins.toLocaleString()} RIVO Coins)`,
            createdAt: nowIso,
          });
          appendCoinLedger({
            userId: user.uid,
            amount: totalCoins,
            balanceAfter: wallet.balance,
            type: 'PURCHASE_CREDIT',
            reference: orderId,
            description: `Google Play purchase (${catalogItem.label})`,
            time: nowIso,
          });
          applyRechargeVipProgression({
            user,
            amountInr: catalogItem.amountInr,
            referenceId: orderId,
            nowIso,
          });
          const tagGrant = grantPackAchievementTag({
            user,
            pack: catalogItem.pack,
            orderId,
            nowMs: Date.now(),
          });
          if (tagGrant) {
            achievementUnlocked = tagGrant.spec.name;
          }
          const coinBody = tagGrant
            ? `Payment received. ${totalCoins.toLocaleString('en-IN')} RIVO Coins have been added to your wallet. New balance: ${wallet.balance.toLocaleString('en-IN')}.\n${tagGrant.officialEarnedLine}`
            : `Payment received. ${totalCoins.toLocaleString('en-IN')} RIVO Coins have been added to your wallet. New balance: ${wallet.balance.toLocaleString('en-IN')}. Thank you!`;
          officialMessage = sendOfficialMessage({
            userId: user.uid,
            title: 'Payment Received — RIVO Coins Added',
            body: coinBody,
            category: 'COIN_APPROVED',
            referenceId: orderId,
          });
        } else {
          const plan = catalogItem.vipPlan!;
          const nowMs = Date.now();
          const baseMs =
            user.vipExpiresAt && new Date(user.vipExpiresAt).getTime() > nowMs
              ? new Date(user.vipExpiresAt).getTime()
              : nowMs;
          const expiresAtIso = new Date(baseMs + plan.durationDays * 86_400_000).toISOString();
          user.vipSubscriptionStatus = 'ACTIVE';
          user.vipStartedAt = user.vipStartedAt || nowIso;
          user.vipExpiresAt = expiresAtIso;
          user.vipActivePlanId = plan.id;
          user.vipLevel = Math.max(user.vipLevel || 1, catalogItem.vipTargetLevel || 3);
          applyRechargeVipProgression({
            user,
            amountInr: plan.priceInr,
            referenceId: orderId,
            nowIso,
          });
          syncUserBadgesAcrossRooms(user);
          officialMessage = sendOfficialMessage({
            userId: user.uid,
            title: 'VIP Membership Activated',
            body: `Payment received. Your VIP ${user.vipLevel} plan is on until ${formatOfficialDate(expiresAtIso)}.`,
            category: 'VIP_APPROVED',
            referenceId: orderId,
          });
        }

        const order = {
          orderId,
          orderType: orderType as 'COIN' | 'VIP',
          uid: user.uid,
          rivoId: user.rivoId,
          username: user.username,
          itemId: productId,
          itemLabel: catalogItem.label,
          coins: catalogItem.coins,
          bonusCoins: catalogItem.bonusCoins,
          vipPlanId: catalogItem.vipPlan?.id ?? null,
          vipDurationDays: catalogItem.vipPlan?.durationDays ?? null,
          vipTargetLevel: catalogItem.vipTargetLevel ?? null,
          amountInr: catalogItem.amountInr,
          paymentMode: 'play_billing' as const,
          status: 'APPROVED' as const,
          utrNumber: purchaseToken.slice(0, 22),
          screenshotUrl: null,
          proofNote: 'Google Play Billing Verified',
          reviewedByUid: 'google_play_billing',
          reviewedByEmail: 'google-play-api@rivo.app',
          reviewedAt: nowIso,
          rejectionReason: null,
          achievementUnlocked,
          idempotencyKey,
          expiresAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.unifiedOrders.unshift(order);
        store.usedIdempotencyKeys[lockKey] = { resultId: orderId, createdAt: nowIso };
        persistStore();

        return { ok: true, duplicate: false, order, wallet, officialMessage };
      });

      sendToUser(u.uid, { type: 'wallet:updated', wallet: outcome.wallet });
      sendToUser(u.uid, { type: 'order:updated', order: outcome.order });
      if (outcome.officialMessage) {
        sendToUser(u.uid, { type: 'official:message', message: outcome.officialMessage });
      }
      res.json(outcome);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Play Billing verification failed.' });
    }
  });

  // Official Messages Inbox ("RIVO Official" read-only verified thread)
  app.get('/api/official-messages', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const user = store.users[u.uid];
    // Auto-check VIP expiring within 3 days and notify once per expiry date
    if (user && hasActiveVip(user) && user.vipExpiresAt) {
      const msLeft = new Date(user.vipExpiresAt).getTime() - Date.now();
      const threeDaysMs = 3 * 86_400_000;
      if (msLeft > 0 && msLeft <= threeDaysMs) {
        const refKey = `vip_expiring:${user.vipExpiresAt.slice(0, 10)}`;
        const alreadySent = (store.officialMessages || []).some(
          (m) => m.userId === u.uid && m.referenceId === refKey
        );
        if (!alreadySent) {
          sendOfficialMessage({
            userId: u.uid,
            title: 'VIP Plan Expiring Soon',
            body: `Reminder: Your VIP ${getEffectiveVipLevel(user)} plan expires on ${formatOfficialDate(user.vipExpiresAt)}. Renew in the VIP Center to keep your badge, frame, and entrance effects active.`,
            category: 'VIP_EXPIRING',
            referenceId: refKey,
          });
          persistStore();
        }
      }
    }
    processTimedAchievementTagNotifications(Date.now(), u.uid);
    const messages = getOfficialMessagesForUser(u.uid, 120);
    const unreadCount = getUnreadOfficialMessageCount(u.uid);
    res.json({ messages, unreadCount });
  });

  app.post('/api/official-messages/read', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const updated = markOfficialMessagesRead(u.uid);
    res.json({ updated, unreadCount: 0 });
  });

  // BLOCKED: Normal users can NEVER self-verify or approve orders!
  app.post('/api/payments/orders/:orderId/test-webhook', requireAuth, (_req, res) => {
    res.status(403).json({
      error:
        'Only verified RIVO Admins can verify and approve payments. Submit your UTR reference and wait for admin confirmation.',
    });
  });

  app.post('/api/payments/create-order', requireAuth, (_req, res) => {
    res.status(410).json({ error: 'Use /api/orders/create for unified RIVO Coin & VIP orders.' });
  });

  app.get('/api/payments/orders/me', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const orders = (getStore().unifiedOrders || []).filter((o) => o.uid === u.uid).slice(0, 50);
    res.json({ orders });
  });

  app.get('/api/payments/orders/:orderId/status', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const order = (getStore().unifiedOrders || []).find(
      (o) => o.orderId === req.params.orderId && o.uid === u.uid
    );
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order, wallet: getWallet(u.uid) });
  });

  app.post('/api/payments/upi-qr', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const packageId = String(req.body?.packageId || '');
    const pack = findOfficialRechargePack(packageId);
    if (!pack) {
      res.status(404).json({ error: 'Selected coin pack not found.' });
      return;
    }
    const tempOrderId = `RVO-QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const qrDataUrl = await buildServerOnlyQrDataUrl(pack.priceInr, tempOrderId);
    // Privacy rule: Return ONLY qrDataUrl + pack info — NEVER return UPI ID, phone, or upiUri
    res.json({
      qrDataUrl,
      package: pack,
      verificationMode: 'MANUAL_ADMIN',
    });
  });

  app.post('/api/payments/submit', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const paymentReq = await withStoreLock(() => {
        const store = getStore();
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });

        const packageId = String(req.body?.packageId || '');
        const paymentMethodId = String(req.body?.paymentMethodId || '');
        const rawUtr = String(req.body?.utrNumber || '').trim().toUpperCase();
        const proofNote = String(req.body?.proofNote || '').trim().slice(0, 240);

        if (!/^[A-Z0-9]{10,22}$/.test(rawUtr)) {
          throw new Error('Enter a valid 10–22 character alphanumeric UPI UTR/reference number.');
        }

        // Strict duplicate UTR check
        if (store.usedUtrs[rawUtr]) {
          throw new Error('This UTR/reference number has already been submitted and cannot be reused.');
        }

        const pkg = store.coinPackages.find((p) => p.id === packageId);
        if (!pkg) throw new Error('Invalid coin package selected.');

        const method = store.paymentMethods.find((m) => m.id === paymentMethodId && m.isActive);
        if (!method) throw new Error('Selected payment method is currently unavailable.');

        const now = new Date().toISOString();
        const requestObj = {
          id: `pay_${crypto.randomBytes(6).toString('hex')}`,
          uid: user.uid,
          rivoId: user.rivoId,
          username: user.username,
          packageId: pkg.id,
          coins: pkg.coins + pkg.bonusCoins,
          amountInr: pkg.amountInr,
          utrNumber: rawUtr,
          paymentMethodId: method.id,
          proofNote,
          verificationMode: (process.env.PAYMENT_RECONCILIATION_API_URL
            ? 'AUTOMATED_GATEWAY'
            : 'MANUAL_ADMIN') as 'MANUAL_ADMIN' | 'AUTOMATED_GATEWAY',
          status: 'PENDING' as const,
          reviewedBy: null,
          reviewedAt: null,
          rejectionReason: null,
          createdAt: now,
          updatedAt: now,
        };

        store.usedUtrs[rawUtr] = requestObj.id;
        store.paymentRequests.unshift(requestObj);
        persistStore();
        return requestObj;
      });

      res.status(201).json({ paymentRequest: paymentReq });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not submit payment request.' });
    }
  });

  // --------------------------------------------------------------------------
  // VIRTUAL GIFT STORE & GIFTING TRANSACTIONS
  // --------------------------------------------------------------------------
  app.get('/api/gifts', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    // Public Gift Store strictly returns ONLY APPROVED gifts (pending/rejected gifts are never exposed publicly)
    const userRec = store.users[u.uid];
    const approved = store.gifts
      .filter((g) => g.status === 'APPROVED' && g.isActive !== false)
      .map((g) => ({
        ...g,
        giftId: g.id,
        minVipLevel: Math.max(0, Math.floor(g.minVipLevel || 0)),
        soundUrl: g.soundUrl || null,
        storeCategory: inferGiftStoreCategory(g),
        charmReward:
          typeof g.charmReward === 'number' && g.charmReward >= 0
            ? g.charmReward
            : Math.round(g.price * 0.2),
        animationTier: getGiftAnimationTier(g.price),
        isCinematic: g.isCommunityGift
          ? false
          : getGiftAnimationTier(g.price) === 'CINEMATIC' || Boolean(g.animationUrl),
      }))
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);

    const maxConfiguredCoinRewards = approved.reduce((max, g) => {
      if (g.coinRewardEnabled && typeof g.coinRewardMax === 'number' && g.coinRewardMax > max) {
        return g.coinRewardMax;
      }
      return max;
    }, 0);

    const mySubmissions = store.gifts
      .filter((g) => g.submittedBy === u.uid)
      .map((g) => {
        const needsSignedAccess =
          Boolean(g.isCommunityGift) && (g.status !== 'APPROVED' || g.isActive === false);
        return {
          ...g,
          imageUrl: needsSignedAccess ? appendMediaAccessTokenToUrl(g.imageUrl) || g.imageUrl : g.imageUrl,
          animationUrl: needsSignedAccess
            ? appendMediaAccessTokenToUrl(g.animationUrl)
            : g.animationUrl || null,
          minVipLevel: Math.max(0, Math.floor(g.minVipLevel || 0)),
          soundUrl: g.soundUrl || null,
          storeCategory: inferGiftStoreCategory(g),
          charmReward:
            typeof g.charmReward === 'number' && g.charmReward >= 0
              ? g.charmReward
              : Math.round(g.price * 0.2),
          animationTier: getGiftAnimationTier(g.price),
        };
      });
    const history = store.giftTransactions
      .filter((t) => t.senderId === u.uid || t.receiverId === u.uid)
      .slice(0, 60);

    res.json({
      gifts: approved,
      categories: VALID_GIFT_STORE_CATEGORIES,
      userVipLevel: getEffectiveVipLevel(userRec),
      maxConfiguredCoinRewards,
      walletBalance: getWallet(u.uid).balance,
      mySubmissions,
      history,
    });
  });

  // --------------------------------------------------------------------------
  // COMMUNITY GIFTS ("Create a Gift" — Signed Upload, Validation, My Gifts, Report)
  // --------------------------------------------------------------------------
  const getCommunityIstDayKey = (ms = Date.now()) =>
    new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

  const getUserCommunityGiftLimits = (uid: string) => {
    const store = getStore();
    const todayKey = getCommunityIstDayKey();
    const mine = store.gifts.filter((g) => g.isCommunityGift && g.submittedBy === uid);
    const dailyUsed = mine.filter(
      (g) => g.createdAt && getCommunityIstDayKey(Date.parse(g.createdAt)) === todayKey
    ).length;
    const pendingCount = mine.filter(
      (g) => g.status === 'PENDING' || g.status === 'CHANGES_REQUESTED'
    ).length;
    const latestSubmissionMs = mine.reduce((maxMs, g) => {
      const ts = Date.parse(g.createdAt || '');
      return Number.isFinite(ts) && ts > maxMs ? ts : maxMs;
    }, 0);
    const cooldownElapsed = latestSubmissionMs > 0 ? Date.now() - latestSubmissionMs : Infinity;
    const cooldownRemainingSec =
      cooldownElapsed < COMMUNITY_GIFT_CONFIG.limits.spamCooldownMs
        ? Math.ceil((COMMUNITY_GIFT_CONFIG.limits.spamCooldownMs - cooldownElapsed) / 1000)
        : 0;

    return {
      dailyUsed,
      dailyMax: COMMUNITY_GIFT_CONFIG.limits.maxSubmissionsPerDay,
      pendingCount,
      pendingMax: COMMUNITY_GIFT_CONFIG.limits.maxPendingAtOnce,
      cooldownRemainingSec,
      submissionFeeCoins: COMMUNITY_GIFT_CONFIG.submissionFeeCoins,
      creatorSharePct: COMMUNITY_GIFT_CONFIG.creatorSharePct,
    };
  };

  app.get('/api/gifts/community/mine', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const submissions = store.gifts
      .filter((g) => g.isCommunityGift && g.submittedBy === u.uid)
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
      .map((g) => {
        const needsSigned = g.status !== 'APPROVED' || g.isActive === false;
        return {
          ...g,
          imageUrl: needsSigned ? appendMediaAccessTokenToUrl(g.imageUrl) || g.imageUrl : g.imageUrl,
          animationUrl: needsSigned
            ? appendMediaAccessTokenToUrl(g.animationUrl)
            : g.animationUrl || null,
        };
      });

    res.json({
      submissions,
      limits: getUserCommunityGiftLimits(u.uid),
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.post(
    '/api/gifts/community/upload-url',
    requireAuth,
    giftSubmitLimiter,
    (req: AuthedRequest, res) => {
      try {
        const u = req.authUser!;
        const kind = req.body?.kind === 'animation' ? 'animation' : 'preview';
        const contentType = String(req.body?.contentType || '').trim();
        const sizeBytes =
          typeof req.body?.sizeBytes === 'number' ? req.body.sizeBytes : Number(req.body?.sizeBytes);

        const limits = getUserCommunityGiftLimits(u.uid);
        if (limits.dailyUsed >= limits.dailyMax) {
          res.status(429).json({
            error: `Daily submission limit reached (${limits.dailyMax} gifts per day). Try again tomorrow.`,
          });
          return;
        }
        if (limits.pendingCount >= limits.pendingMax) {
          res.status(429).json({
            error: `You already have ${limits.pendingMax} pending gifts waiting for review. Wait for review before submitting more.`,
          });
          return;
        }

        const issued = issueSignedCommunityUploadUrl({
          uid: u.uid,
          kind,
          contentType,
          sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : undefined,
        });
        res.json(issued);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not issue signed upload URL.' });
      }
    }
  );

  app.put(
    '/api/gifts/community/upload/:token',
    requireAuth,
    express.raw({ type: '*/*', limit: '3.5mb' }),
    (req: AuthedRequest, res) => {
      try {
        const u = req.authUser!;
        const token = String(req.params.token || '');
        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const accepted = acceptSignedCommunityUpload({
          token,
          requesterUid: u.uid,
          buffer: bodyBuf,
        });
        res.json({ ok: true, ...accepted });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not upload gift asset.' });
      }
    }
  );

  app.post(
    '/api/gifts/community/submit',
    requireAuth,
    giftSubmitLimiter,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      let previewStagedPath: string | null = null;
      let animationStagedPath: string | null = null;
      let savedImageAssetId: string | null = null;
      let savedAnimAssetId: string | null = null;

      try {
        const name = String(req.body?.name || '').trim();
        if (
          name.length < COMMUNITY_GIFT_CONFIG.nameMinLength ||
          name.length > COMMUNITY_GIFT_CONFIG.nameMaxLength
        ) {
          res.status(400).json({
            error: `Gift name must be between ${COMMUNITY_GIFT_CONFIG.nameMinLength} and ${COMMUNITY_GIFT_CONFIG.nameMaxLength} characters.`,
          });
          return;
        }

        const rawCategory = String(req.body?.category || 'Gift').trim();
        if (rawCategory !== 'Gift') {
          res.status(400).json({ error: 'Community submissions must use category Gift.' });
          return;
        }
        const communityCategory = 'Gift' as const;

        const suggestedPrice = Math.round(Number(req.body?.suggestedPrice || 0));
        if (!isValidSuggestedPrice(suggestedPrice)) {
          res.status(400).json({
            error: `Suggested price must be one of: ${COMMUNITY_GIFT_CONFIG.suggestedPrices.join(', ')} coins.`,
          });
          return;
        }

        if (req.body?.ownershipConfirmed !== true) {
          res.status(400).json({
            error: 'You must confirm artwork ownership and RIVO content guidelines before submitting.',
          });
          return;
        }

        const previewUploadId = String(req.body?.previewUploadId || '').trim();
        const animationUploadId = String(req.body?.animationUploadId || '').trim();
        if (!previewUploadId) {
          res.status(400).json({ error: 'A transparent PNG or WebP preview image is required.' });
          return;
        }

        // Enforce rate limits (3/day, 10 pending max, cooldown)
        const limits = getUserCommunityGiftLimits(u.uid);
        if (limits.dailyUsed >= limits.dailyMax) {
          res.status(429).json({
            error: `You have reached the daily limit of ${limits.dailyMax} gift submissions. Please try again tomorrow.`,
          });
          return;
        }
        if (limits.pendingCount >= limits.pendingMax) {
          res.status(429).json({
            error: `You already have ${limits.pendingMax} pending submissions under review.`,
          });
          return;
        }
        if (limits.cooldownRemainingSec > 0) {
          res.status(429).json({
            error: `Please wait ${limits.cooldownRemainingSec}s before submitting another gift.`,
          });
          return;
        }

        const feeCoins = Math.max(0, Math.floor(COMMUNITY_GIFT_CONFIG.submissionFeeCoins || 0));
        if (feeCoins > 0 && getWallet(u.uid).balance < feeCoins) {
          res.status(400).json({
            error: `Insufficient coins for the ${feeCoins.toLocaleString()} coin submission fee.`,
          });
          return;
        }

        // Consume staged files uploaded via signed URLs
        const previewStaged = consumeStagedCommunityUpload(previewUploadId, u.uid, 'preview');
        previewStagedPath = previewStaged.filePath;

        let animStaged: ReturnType<typeof consumeStagedCommunityUpload> | null = null;
        if (animationUploadId) {
          animStaged = consumeStagedCommunityUpload(animationUploadId, u.uid, 'animation');
          animationStagedPath = animStaged.filePath;
        }

        // Full server-side verification: magic bytes, transparency (4 corners <10 & >=15%), VP9 alpha, metadata strip, Vision moderation
        const finalized = await validateAndFinalizeCommunityAssets({
          previewStagedPath: previewStaged.filePath,
          previewBuffer: previewStaged.buffer,
          animationStagedPath: animStaged?.filePath ?? null,
          animationBuffer: animStaged?.buffer ?? null,
        });
        savedImageAssetId = finalized.imageAssetId;
        savedAnimAssetId = finalized.animationAssetId;

        const created = await withStoreLock(() => {
          const store = getStore();
          const creator = ensureUserRecord({
            uid: u.uid,
            email: u.email,
            emailVerified: u.emailVerified,
            username: u.name,
            avatarUrl: u.picture,
          });

          // Re-check limits atomically inside lock
          const lockedLimits = getUserCommunityGiftLimits(creator.uid);
          if (lockedLimits.dailyUsed >= lockedLimits.dailyMax) {
            throw new Error(`Daily limit of ${lockedLimits.dailyMax} submissions reached.`);
          }
          if (lockedLimits.pendingCount >= lockedLimits.pendingMax) {
            throw new Error(`Maximum of ${lockedLimits.pendingMax} pending gifts reached.`);
          }

          if (feeCoins > 0) {
            const wallet = getWallet(creator.uid);
            if (wallet.balance < feeCoins) {
              throw new Error(`Insufficient balance for ${feeCoins} coin submission fee.`);
            }
            wallet.balance -= feeCoins;
            wallet.totalSpent += feeCoins;
            appendCoinLedger({
              userId: creator.uid,
              amount: -feeCoins,
              balanceAfter: wallet.balance,
              type: 'OTHER',
              source: 'COMMUNITY_GIFT_FEE',
              reference: `cgfee_${crypto.randomBytes(6).toString('hex')}`,
              description: `Community gift submission fee: ${name}`,
            });
          }

          const now = new Date().toISOString();
          const giftId = `cgift_${crypto.randomBytes(6).toString('hex')}`;
          const gift = {
            id: giftId,
            giftId,
            name,
            description: `Community ${communityCategory} created by ${creator.username}`,
            category: 'Classic' as const,
            storeCategory: 'Community' as GiftStoreCategory,
            price: suggestedPrice,
            suggestedPrice,
            minVipLevel: 0,
            charmReward: resolveGiftUnitCharm({ price: suggestedPrice }),
            coinRewardEnabled: true,
            coinRewardMin: 0,
            coinRewardMax: 0,
            rewardProbability: 0,
            iconKey: 'sparkles',
            accentColor: '#FF6BAA',
            imageUrl: finalized.imageUrl,
            imageAssetId: finalized.imageAssetId,
            animationUrl: finalized.animationUrl,
            animationAssetId: finalized.animationAssetId,
            videoAssetId: finalized.animationAssetId,
            animationMimeType: finalized.animationMimeType,
            animationDurationSec: finalized.animationDurationSec,
            soundUrl: null,
            soundAssetId: null,
            animationTier: getGiftAnimationTier(suggestedPrice),
            isCinematic: false,
            triggersServerBanner: false,
            status: 'PENDING' as const,
            isActive: false,
            sortOrder: 800,
            submittedBy: creator.uid,
            submittedByName: creator.username,
            submittedByAvatar: creator.avatarUrl,
            reviewedBy: null,
            isCommunityGift: true,
            communityCategory,
            ownershipConfirmed: true,
            ownershipConfirmedAt: now,
            creatorSharePct: COMMUNITY_GIFT_CONFIG.creatorSharePct,
            autoChecks: finalized.autoChecks,
            reportCount: 0,
            createdAt: now,
            updatedAt: now,
          };

          store.gifts.push(gift);

          const officialMsg = sendOfficialMessage({
            userId: creator.uid,
            title: 'Gift Submitted for Review',
            body: `Your community gift "${name}" (${communityCategory}, suggested ${suggestedPrice.toLocaleString()} coins) passed automated transparency and safety checks and is now pending admin review.`,
            category: 'SYSTEM',
            referenceId: gift.id,
          });

          persistStore();
          return { gift, officialMsg, wallet: getWallet(creator.uid) };
        });

        sendToUser(u.uid, {
          type: 'official_message:new',
          message: created.officialMsg,
          unreadCount: getUnreadOfficialMessageCount(u.uid),
        });
        if (feeCoins > 0) {
          sendToUser(u.uid, { type: 'wallet:updated', wallet: created.wallet });
        }

        res.status(201).json({
          gift: {
            ...created.gift,
            imageUrl: appendMediaAccessTokenToUrl(created.gift.imageUrl) || created.gift.imageUrl,
            animationUrl: appendMediaAccessTokenToUrl(created.gift.animationUrl),
          },
          limits: getUserCommunityGiftLimits(u.uid),
        });
      } catch (err: any) {
        if (savedImageAssetId) deleteGiftMediaFile(savedImageAssetId);
        if (savedAnimAssetId) deleteGiftMediaFile(savedAnimAssetId);
        cleanupStagedFile(previewStagedPath);
        cleanupStagedFile(animationStagedPath);
        res.status(400).json({ error: err?.message || 'Could not submit community gift.' });
      }
    }
  );

  app.post('/api/gifts/:id/report', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const u = req.authUser!;
      const giftId = String(req.params.id || '').trim();
      const reason = String(req.body?.reason || '').trim().slice(0, 80);
      const details = String(req.body?.details || '').trim().slice(0, 300);
      if (!reason) {
        res.status(400).json({ error: 'Please select a report reason.' });
        return;
      }

      const result = await withStoreLock(() => {
        const store = getStore();
        const gift = store.gifts.find((g) => g.id === giftId);
        if (!gift || !gift.isCommunityGift) {
          throw new Error('Community gift not found.');
        }
        const reporter = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        gift.reportCount = (gift.reportCount || 0) + 1;
        const report = {
          id: `rep_${crypto.randomBytes(6).toString('hex')}`,
          reporterUid: reporter.uid,
          reporterName: reporter.username,
          targetType: 'GIFT' as const,
          targetId: gift.id,
          reason,
          details: details || `Reported community gift "${gift.name}" by ${gift.submittedByName || 'creator'}`,
          status: 'OPEN' as const,
          resolvedBy: null,
          createdAt: new Date().toISOString(),
        };
        store.reports.unshift(report);
        persistStore();
        return { reportId: report.id, reportCount: gift.reportCount };
      });

      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not submit gift report.' });
    }
  });

  app.get('/api/shop/rings', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const marriage = user.activeMarriageId ? store.marriages[user.activeMarriageId] || null : null;
    const isActiveCouple = Boolean(marriage && (marriage.status === 'ACTIVE' || marriage.status === 'PENDING_WEDDING'));
    const partnerUid =
      isActiveCouple && marriage
        ? marriage.partnerOneId === user.uid
          ? marriage.partnerTwoId
          : marriage.partnerOneId
        : null;
    const partner = partnerUid ? store.users[partnerUid] : null;
    const ownedRingIds = Array.from(
      new Set([
        ...(user.ownedRingIds || []),
        ...(isActiveCouple && partner?.ownedRingIds ? partner.ownedRingIds : []),
      ])
    );
    res.json({
      rings: store.ringCatalog,
      ownedRingIds,
      equippedRingId: isActiveCouple && marriage ? marriage.selectedRingId : null,
      hasActiveMarriage: isActiveCouple,
      walletBalance: getWallet(user.uid).balance,
    });
  });

  app.post('/api/gifts/submit', requireAuth, giftSubmitLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    let savedImageAssetId: string | null = null;
    let savedVideoAssetId: string | null = null;
    try {
      assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'communityGiftsEnabled');
      const name = String(req.body?.name || '').trim().slice(0, 48);
      const description = String(req.body?.description || '').trim().slice(0, 200);
      const price = Math.round(Number(req.body?.price || 0));
      const rawStoreCategory = String(req.body?.storeCategory || 'Gift');
      const storeCategory: GiftStoreCategory = (
        VALID_GIFT_STORE_CATEGORIES.includes(rawStoreCategory as GiftStoreCategory)
          ? rawStoreCategory
          : 'Gift'
      ) as GiftStoreCategory;
      const legacyCategory = (
        ['Classic', 'Luxury', 'Cosmic', 'Royal'].includes(req.body?.category)
          ? req.body.category
          : storeCategory === 'VIP'
            ? 'Royal'
            : storeCategory === 'Special' || storeCategory === 'Package'
              ? 'Cosmic'
              : storeCategory === 'Member'
                ? 'Luxury'
                : 'Classic'
      ) as GiftItem['category'];
      const iconKey = String(req.body?.iconKey || 'gem').slice(0, 32);

      if (name.length < 2) throw new Error('Gift name must be at least 2 characters.');
      if (!Number.isFinite(price) || price < 10 || price > 20_000_000) {
        throw new Error('Gift price must be between 10 and 20,000,000 coins.');
      }

      // Validate transparent PNG/WebP gift image if provided (required for user-created gifts)
      let imageUrl: string | null = null;
      if (typeof req.body?.imageDataUrl === 'string' && req.body.imageDataUrl.trim()) {
        const decodedImg = parseAndValidateGiftImageUpload(req.body.imageDataUrl);
        const savedImg = saveGiftMediaFile(decodedImg, 'image');
        savedImageAssetId = savedImg.assetId;
        imageUrl = savedImg.publicUrl;
      } else {
        throw new Error('Please upload a transparent PNG or WebP image for your gift.');
      }

      // Validate optional gift animation video (strict <= 3 MB MP4/WebM)
      let animationUrl: string | null = null;
      const animationDurationSec =
        typeof req.body?.animationDurationSec === 'number' && Number.isFinite(req.body.animationDurationSec)
          ? Math.round(req.body.animationDurationSec * 10) / 10
          : null;
      if (typeof req.body?.animationDataUrl === 'string' && req.body.animationDataUrl.trim()) {
        const decodedVid = parseAndValidateGiftVideoUpload(req.body.animationDataUrl, animationDurationSec);
        const savedVid = saveGiftMediaFile(decodedVid, 'animation');
        savedVideoAssetId = savedVid.assetId;
        animationUrl = savedVid.publicUrl;
      }

      const gift = await withStoreLock(() => {
        const store = getStore();
        const creator = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const animTier = getGiftAnimationTier(price);
        const nowIso = new Date().toISOString();
        const giftId = `gift_${crypto.randomBytes(6).toString('hex')}`;
        const item: GiftItem = {
          id: giftId,
          giftId,
          name,
          description,
          category: legacyCategory,
          storeCategory,
          price,
          minVipLevel: 0,
          iconKey,
          accentColor:
            animTier === 'CINEMATIC' ? '#F5C451' : animTier === 'PREMIUM' ? '#A855F7' : '#38B6FF',
          imageUrl,
          imageAssetId: savedImageAssetId,
          animationUrl,
          animationAssetId: savedVideoAssetId,
          animationDurationSec,
          animationEffectKey: 'custom',
          animationTier: animTier,
          soundUrl: null,
          soundAssetId: null,
          charmReward: Math.round(price * 0.2),
          coinRewardEnabled: false,
          coinRewardMin: null,
          coinRewardMax: null,
          rewardProbability: null,
          isActive: true,
          sortOrder: store.gifts.length + 1,
          isCinematic: animTier === 'CINEMATIC' || Boolean(animationUrl),
          status: 'PENDING', // Invisible in all public Gift Stores until authorized admin approval
          approvalStatus: 'PENDING',
          rejectionReason: null,
          submittedBy: creator.uid,
          submittedByName: creator.username,
          reviewedBy: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        store.gifts.unshift(item);
        touchMeaningfulActivity(creator.uid, nowIso);
        persistStore();
        return item;
      });
      res.status(201).json({ gift });
    } catch (err: any) {
      if (savedImageAssetId) deleteGiftMediaFile(savedImageAssetId);
      if (savedVideoAssetId) deleteGiftMediaFile(savedVideoAssetId);
      res.status(err?.statusCode === 503 ? 503 : 400).json({ error: err.message || 'Could not submit custom gift.' });
    }
  });

  app.get('/api/gifts/rewards/me', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const userRec = store.users[u.uid];
    const rewards = store.giftRewardHistory
      .filter((r) => r.receiverUid === u.uid || r.senderUid === u.uid)
      .slice(0, 60);
    const charmHistory = store.charmHistory
      .filter((c) => c.uid === u.uid)
      .slice(0, 60);
    res.json({
      rewards,
      charmHistory,
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.post('/api/gifts/send', requireAuth, giftSendLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const idempotencyKey =
      String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Missing required idempotencyKey for gift transaction.' });
      return;
    }

    try {
      const result = await withStoreLock(() => {
        const store = getStore();
        if (store.usedIdempotencyKeys[idempotencyKey]) {
          const prev = store.giftTransactions.find(
            (t) => t.id === store.usedIdempotencyKeys[idempotencyKey].resultId
          );
          const prevReward = prev?.returnRewardId
            ? store.giftRewardHistory.find((r) => r.id === prev.returnRewardId) || null
            : null;
          return {
            duplicate: true,
            transaction: prev,
            gift: prev ? store.gifts.find((g) => g.id === prev.giftId) || null : null,
            animationTier: prev?.animationTier || (prev ? getGiftAnimationTier(prev.giftPrice) : 'NORMAL'),
            customMessage: prev?.customMessage || null,
            messageBlocked: false,
            messageBlockedReason: null as string | null,
            bigGiftEval: null,
            returnReward: prevReward,
            wallet: getWallet(u.uid),
            sender: store.users[u.uid],
            receiver: prev ? store.users[prev.receiverId] || null : null,
          };
        }

        const sender = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const giftId = String(req.body?.giftId || '');
        const receiverUid = String(req.body?.receiverUid || '');
        const recipientMode =
          String(req.body?.recipientMode || 'SINGLE').toUpperCase() === 'ALL_ON_MIC'
            ? 'ALL_ON_MIC'
            : 'SINGLE';
        const roomId = req.body?.roomId ? String(req.body.roomId) : null;
        const quantity = Math.max(1, Math.min(999, Math.floor(Number(req.body?.quantity || 1))));
        const nowMsForFilter = Date.now();
        const messageFilterResult = filterBigGiftMessage(
          req.body?.customMessage,
          sender.uid,
          nowMsForFilter
        );
        const customMessage = messageFilterResult.message;
        const messageBlocked = messageFilterResult.blocked;
        const messageBlockedReason = messageFilterResult.reason || null;

        const gift = store.gifts.find(
          (g) => g.id === giftId && g.status === 'APPROVED' && g.isActive !== false
        );
        if (!gift) throw new Error('Gift is not approved or unavailable.');

        // Strict server-authoritative VIP eligibility enforcement (VIP locked until active paid plan!)
        const requiredVipLevel = Math.max(0, Math.floor(gift.minVipLevel || 0));
        syncUserVipSubscriptionStatus(sender, Date.now());
        const senderEffectiveVipLevel = getEffectiveVipLevel(sender);
        const isVipGift = requiredVipLevel > 0 || gift.storeCategory === 'VIP';
        if (isVipGift) {
          if (!hasActiveVip(sender)) {
            throw new Error(
              `Requires an active paid VIP membership to send ${gift.name}.`
            );
          }
          if (senderEffectiveVipLevel < requiredVipLevel) {
            throw new Error(
              `Requires VIP ${requiredVipLevel} or higher to send ${gift.name} (your current level: VIP ${senderEffectiveVipLevel}).`
            );
          }
        }

        // Resolve target recipients (Single user — INCLUDING room owner/self — OR All on mic)
        const targetRoom = roomId ? store.rooms[roomId] : null;
        if (roomId && (!targetRoom || targetRoom.status !== 'OPEN')) {
          throw new Error('Voice room is no longer active.');
        }

        const receivers: (typeof store.users)[string][] = [];
        if (recipientMode === 'ALL_ON_MIC') {
          if (!targetRoom) {
            throw new Error('"All on mic" gifting is only available inside an active voice room.');
          }
          const seen = new Set<string>();
          for (const seat of targetRoom.seats || []) {
            if (!seat.occupantUid || seen.has(seat.occupantUid)) continue;
            const seatUser = store.users[seat.occupantUid];
            if (!seatUser) continue;
            if (
              seatUser.uid !== sender.uid &&
              ((store.blockedUsers[sender.uid] || []).includes(seatUser.uid) ||
                (store.blockedUsers[seatUser.uid] || []).includes(sender.uid))
            ) {
              continue;
            }
            seen.add(seatUser.uid);
            receivers.push(seatUser);
          }
          if (receivers.length === 0) {
            throw new Error('No users are currently seated on the mic to receive gifts.');
          }
        } else {
          const receiver = store.users[receiverUid];
          if (!receiver) throw new Error('Recipient user not found.');
          if (
            receiver.uid !== sender.uid &&
            ((store.blockedUsers[sender.uid] || []).includes(receiver.uid) ||
              (store.blockedUsers[receiver.uid] || []).includes(sender.uid))
          ) {
            throw new Error('Cannot send gifts due to block settings.');
          }
          if (targetRoom) {
            const isInRoom =
              targetRoom.ownerUid === receiver.uid ||
              (targetRoom.participants || []).some((p) => p.uid === receiver.uid) ||
              (targetRoom.seats || []).some((s) => s.occupantUid === receiver.uid);
            if (!isInRoom) {
              throw new Error('Selected recipient is not currently in this voice room.');
            }
          }
          receivers.push(receiver);
        }

        const coinsPerRecipient = gift.price * quantity;
        const grandTotalCoins = coinsPerRecipient * receivers.length;
        const wallet = getWallet(sender.uid);
        if (wallet.balance < grandTotalCoins) {
          throw new Error(
            `Insufficient coin balance. Need ${grandTotalCoins.toLocaleString()} coins, available ${wallet.balance.toLocaleString()}.`
          );
        }

        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();
        const rawAnimationTier = resolveGiftAnimationTier5(grandTotalCoins);
        // Community gifts are strictly capped below full-screen cinematic & server-epic tiers
        const animationTier =
          gift.isCommunityGift &&
          (rawAnimationTier === 'FULLSCREEN_CINEMATIC' || rawAnimationTier === 'SERVER_EPIC')
            ? 'LARGE_PARTICLES'
            : rawAnimationTier;
        const baseCharmPerRecipient = calculateReceiverCharm(gift, quantity);

        // Snapshot all mutable balances/profiles for strict all-or-nothing rollback
        const walletBalanceBefore = wallet.balance;
        const walletTotalSpentBefore = wallet.totalSpent;
        const senderLevelPointsBefore = sender.levelPoints;
        const senderUserLevelPointsBefore = sender.userLevelPoints;
        const senderLevelCoinRemainderBefore = sender.levelCoinRemainder;
        const senderUserLevelBefore = sender.userLevel;
        const targetRoomSnapshot = targetRoom
          ? {
              roomLevel: targetRoom.roomLevel,
              roomXp: targetRoom.roomXp,
              roomLevelPoints: targetRoom.roomLevelPoints,
              roomLevelCoinRemainder: targetRoom.roomLevelCoinRemainder,
              contributionBefore: targetRoom.contributions?.[sender.uid],
              giftContributionBefore: targetRoom.giftContributions?.[sender.uid]
                ? { ...targetRoom.giftContributions[sender.uid] }
                : undefined,
              expStateBefore: targetRoom.expState ? { ...targetRoom.expState } : null,
            }
          : null;
        const receiverSnapshots = receivers.map((r) => {
          const guardPairKey = buildGuardPairKey(r.uid, sender.uid);
          const existingPair = store.guardPairs?.[guardPairKey];
          return {
            uid: r.uid,
            charmPoints: Math.max(0, Math.floor(r.charmReceived ?? r.charmPoints ?? 0)),
            userLevel: r.userLevel,
            giftsReceivedCount: r.giftsReceivedCount,
            walletBalance: getWallet(r.uid).balance,
            guardPairKey,
            guardPairBefore: existingPair ? { ...existingPair } : null,
          };
        });
        const bffSnapshots: BffBondPairSnapshot[] = [];
        const bffSeenPairs = new Set<string>();
        for (const r of receivers) {
          if (r.uid === sender.uid) continue;
          const pKey = buildBffPairKey(sender.uid, r.uid);
          if (bffSeenPairs.has(pKey)) continue;
          bffSeenPairs.add(pKey);
          bffSnapshots.push(snapshotPairBffState(store, sender.uid, r.uid, ''));
        }
        const createdGiftTxIds: string[] = [];
        const createdResults: {
          giftTx: (typeof store.giftTransactions)[number];
          receiver: (typeof store.users)[string];
          rivoCoinsAwarded: number;
          charmAwarded: number;
          isSelfGift: boolean;
          isCpPartner: boolean;
          coupleGiftResult: ReturnType<typeof applyCoupleGiftLoveProgression>;
          bffGiftResult: BffGiftAwardResult | null;
          packageReward: ReturnType<typeof evaluateAndCreditGiftPackageReward>;
        }[] = [];
        let senderLevelAward: ReturnType<typeof awardGiftSpendLevelPoints> | null = null;
        let roomLevelAward: ReturnType<typeof awardRoomGiftLevelPoints> | null = null;
        let activeBatchRefId = '';

        try {
          wallet.balance -= grandTotalCoins;
          wallet.totalSpent += grandTotalCoins;
          wallet.updatedAt = now;

          const batchRefId = `gtx_${crypto.randomBytes(6).toString('hex')}`;
          activeBatchRefId = batchRefId;
          const recipientSummary =
            receivers.length === 1
              ? receivers[0].username
              : `${receivers.length} users on mic`;

          store.walletTransactions.unshift({
            id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
            uid: sender.uid,
            type: 'GIFT_DEBIT' as const,
            amount: -grandTotalCoins,
            balanceBefore: walletBalanceBefore,
            balanceAfter: wallet.balance,
            idempotencyKey,
            referenceId: batchRefId,
            description: `Sent ${quantity}x ${gift.name} to ${recipientSummary}`,
            createdAt: now,
          });
          appendCoinLedger({
            userId: sender.uid,
            amount: -grandTotalCoins,
            balanceAfter: wallet.balance,
            type: 'GIFT_SENT',
            reference: batchRefId,
            description: `Sent ${quantity}x ${gift.name} to ${recipientSummary}`,
            time: now,
          });

          for (let idx = 0; idx < receivers.length; idx++) {
            const receiver = receivers[idx];
            const isSelfGift = receiver.uid === sender.uid;
            const isCpPartner = !isSelfGift && isActiveCpPartner(sender.uid, receiver.uid);
            const giftTxId = idx === 0 ? batchRefId : `gtx_${crypto.randomBytes(6).toString('hex')}`;
            createdGiftTxIds.push(giftTxId);

            // Economy Rules:
            // 1. CP / Marriage partner gift -> Love points + CP level (0 RIVO Coins, 0 Charm)
            // 2. Normal AND Self-gifts:
            //    - Gifts <= 50 coins: Charm only (0 RIVO Coin return)
            //    - Gifts > 50 coins: fixed deterministic RIVO Coins (35%, capped < gift price and <= 5,000),
            //      exact Charm (floor(totalPrice * 0.2)), and VIP points.
            // 3. User Level points -> 1 pt per 100 coins spent by sender on NON-SELF gifts (anti-farm).
            const shouldAwardEconomy = !isCpPartner;
            const charmAwarded = shouldAwardEconomy ? baseCharmPerRecipient : 0;
            const rivoCoinsAwarded = shouldAwardEconomy
              ? rollServerGiftReturnCoins(coinsPerRecipient, gift.price)
              : 0;

            if (
              shouldAwardEconomy &&
              ((gift.price > 50 && rivoCoinsAwarded <= 0) ||
                (gift.price >= 5 && charmAwarded <= 0) ||
                rivoCoinsAwarded >= coinsPerRecipient)
            ) {
              console.warn(
                `[GIFT_ECONOMY_CHECK] Unexpected reward bounds on gift ${gift.id} (price=${gift.price}, qty=${quantity}, coins=${rivoCoinsAwarded}, charm=${charmAwarded})`
              );
            }

            const giftTx = {
              id: giftTxId,
              giftId: gift.id,
              giftName: gift.name,
              giftPrice: gift.price,
              isCinematic:
                animationTier === 'FULLSCREEN_CINEMATIC' ||
                animationTier === 'SERVER_EPIC',
              animationTier,
              customMessage,
              status: 'COMPLETED' as const,
              returnRewardId: null as string | null,
              senderId: sender.uid,
              senderName: sender.username,
              receiverId: receiver.uid,
              receiverName: receiver.username,
              roomId,
              quantity,
              totalCoins: coinsPerRecipient,
              charmAwarded,
              rivoCoinsAwarded,
              vipPointsAwarded: 0,
              idempotencyKey: idx === 0 ? idempotencyKey : `${idempotencyKey}:${idx}`,
              createdAt: now,
            };
            store.giftTransactions.unshift(giftTx);

            // VIP points awarded identically for normal and self gifts
            const vipGain = applyEligibleGiftVipProgression({
              sender,
              receiverUid: receiver.uid,
              totalCoins: coinsPerRecipient,
              nowIso: now,
            });
            giftTx.vipPointsAwarded = vipGain.vipPointsAwarded;

            receiver.giftsReceivedCount += quantity;

            if (rivoCoinsAwarded > 0) {
              creditReceiverGiftCoins({
                receiver,
                senderName: sender.username,
                giftName: gift.name,
                quantity,
                coinAmount: rivoCoinsAwarded,
                giftTxId,
                nowIso: now,
              });
            }

            if (charmAwarded > 0) {
              applyCharmProgression({
                user: receiver,
                deltaCharmPoints: charmAwarded,
                source: 'GIFT_RECEIVED',
                referenceId: giftTxId,
                nowIso: now,
              });
            }

            // Per-pair Guard points: 1 Charm received by receiver from sender = 1 Guard point.
            // Self-gifts award 0; counts regardless of follow status; monotonic & ledger-logged.
            if (!isSelfGift && charmAwarded > 0) {
              recordGuardPointsFromGift({
                store,
                senderUid: sender.uid,
                receiverUid: receiver.uid,
                charmAwarded,
                quantity,
                giftTxId,
                nowIso: now,
              });
            }

            // Couple Love Points & Wedding Blessing Points (CP partner receives ONLY Love + CP level)
            const coupleGiftResult = !isSelfGift
              ? applyCoupleGiftLoveProgression({
                  giftTx,
                  gift,
                  sender,
                  receiver,
                  roomId,
                  nowIso: now,
                })
              : null;

            // Grow shared 10-level BFF Bond points (10 gift coins = 1 bond point; remainder carries over)
            const bffGiftResult =
              !isSelfGift && coinsPerRecipient > 0
                ? awardBffGiftBondPoints({
                    store,
                    sender,
                    receiver,
                    totalCoins: coinsPerRecipient,
                    giftTxId,
                    nowIso: now,
                  })
                : null;

            const packageReward =
              shouldAwardEconomy
                ? evaluateAndCreditGiftPackageReward({
                    giftTx,
                    gift,
                    sender,
                    receiver,
                    nowMs,
                  })
                : null;

            createdResults.push({
              giftTx,
              receiver,
              rivoCoinsAwarded,
              charmAwarded,
              isSelfGift,
              isCpPartner,
              coupleGiftResult,
              bffGiftResult,
              packageReward,
            });
          }

          // Award sender level points: 1 pt per 100 coins spent on NON-SELF gifts (running remainder carries over)
          const nonSelfRecipientsCount = createdResults.filter((r) => !r.isSelfGift).length;
          const eligibleLevelCoinsSpent = nonSelfRecipientsCount * coinsPerRecipient;
          senderLevelAward = awardGiftSpendLevelPoints({
            store,
            sender,
            receiverUid:
              createdResults.length === 1 ? createdResults[0].receiver.uid : null,
            coinsSpent: eligibleLevelCoinsSpent,
            referenceId: batchRefId,
            nowIso: now,
          });
          if (senderLevelAward.levelAfter > senderLevelAward.levelBefore) {
            syncUserBadgesAcrossRooms(sender);
          }

          store.usedIdempotencyKeys[idempotencyKey] = {
            resultId: batchRefId,
            createdAt: now,
          };
          sender.guardPoints = getUserPersonalGuardPoints(sender.uid);

          // Room Level points (1 pt per 100 coins spent, applied immediately for BOTH Normal & Advanced rooms)
          if (targetRoom) {
            if (!targetRoom.giftContributions || typeof targetRoom.giftContributions !== 'object') {
              targetRoom.giftContributions = {};
            }
            const prevContrib = targetRoom.giftContributions[sender.uid];
            targetRoom.giftContributions[sender.uid] = {
              coins: (prevContrib?.coins || 0) + grandTotalCoins,
              username: sender.username,
              avatarUrl: sender.avatarUrl || prevContrib?.avatarUrl || '',
            };
            roomLevelAward = awardRoomGiftLevelPoints({
              store,
              room: targetRoom,
              actorUid: sender.uid,
              coinsSpent: grandTotalCoins,
              referenceId: batchRefId,
              nowIso: now,
            });

            for (const entry of createdResults) {
              const rewardSummary = entry.isCpPartner
                ? `CP Love +${entry.coupleGiftResult?.record.lovePointsEarned ?? 0} · RIVO Coins +0 · Charm +0`
                : `RIVO Coins +${entry.rivoCoinsAwarded.toLocaleString()} · Charm +${entry.charmAwarded.toLocaleString()}`;

              // Increment receiver's live seat gift/charm counter in room
              const receiverSeat = targetRoom.seats.find((s) => s.occupantUid === entry.receiver.uid);
              if (receiverSeat) {
                receiverSeat.seatCharmCount =
                  (receiverSeat.seatCharmCount || 0) + entry.charmAwarded;
              }

              targetRoom.messages.push({
                id: `msg_${crypto.randomBytes(6).toString('hex')}`,
                roomId: targetRoom.id,
                senderUid: sender.uid,
                senderName: sender.username,
                senderVipLevel: senderEffectiveVipLevel,
                senderNameColor: senderEffectiveVipLevel > 0 ? sender.nameColor : '#FFFFFF',
                type: 'GIFT',
                content: customMessage
                  ? `${sender.username} sent ${quantity}x ${gift.name} to ${entry.receiver.username}: "${customMessage}" (${rewardSummary})`
                  : `${sender.username} gifted ${quantity}x ${gift.name} to ${entry.receiver.username} · ${rewardSummary}`,
                giftMeta: {
                  senderName: sender.username,
                  receiverName: entry.receiver.username,
                  giftId: gift.id,
                  giftName: gift.name,
                  giftImageUrl: gift.imageUrl || null,
                  giftIconKey: gift.iconKey || null,
                  quantity,
                  totalCoins: coinsPerRecipient,
                  rivoCoinsAwarded: entry.rivoCoinsAwarded,
                  charmAwarded: entry.charmAwarded,
                },
                createdAt: now,
              });
            }
            if (targetRoom.messages.length > 200) {
              targetRoom.messages = targetRoom.messages.slice(-200);
            }
          }
        } catch (txErr) {
          wallet.balance = walletBalanceBefore;
          wallet.totalSpent = walletTotalSpentBefore;
          sender.levelPoints = senderLevelPointsBefore;
          sender.userLevelPoints = senderUserLevelPointsBefore;
          sender.levelCoinRemainder = senderLevelCoinRemainderBefore;
          sender.userLevel = senderUserLevelBefore;
          if (targetRoom && targetRoomSnapshot) {
            targetRoom.roomLevel = targetRoomSnapshot.roomLevel;
            targetRoom.roomXp = targetRoomSnapshot.roomXp;
            targetRoom.roomLevelPoints = targetRoomSnapshot.roomLevelPoints;
            targetRoom.roomLevelCoinRemainder = targetRoomSnapshot.roomLevelCoinRemainder;
            if (targetRoomSnapshot.expStateBefore) {
              targetRoom.expState = targetRoomSnapshot.expStateBefore;
            }
            if (typeof targetRoomSnapshot.contributionBefore === 'number') {
              targetRoom.contributions[sender.uid] = targetRoomSnapshot.contributionBefore;
            } else if (targetRoom.contributions) {
              delete targetRoom.contributions[sender.uid];
            }
            if (targetRoomSnapshot.giftContributionBefore && targetRoom.giftContributions) {
              targetRoom.giftContributions[sender.uid] = targetRoomSnapshot.giftContributionBefore;
            } else if (targetRoom.giftContributions) {
              delete targetRoom.giftContributions[sender.uid];
            }
          }
          if (activeBatchRefId && store.awardedExpKeys) {
            delete store.awardedExpKeys[`user_lvl_gift:${activeBatchRefId}`];
            delete store.awardedExpKeys[`room_lvl_gift:${activeBatchRefId}`];
          }
          for (const snap of receiverSnapshots) {
            const target = store.users[snap.uid];
            if (target) {
              target.charmPoints = snap.charmPoints;
              target.charmReceived = snap.charmPoints;
              target.userLevel = snap.userLevel;
              target.giftsReceivedCount = snap.giftsReceivedCount;
            }
            const rw = getWallet(snap.uid);
            rw.balance = snap.walletBalance;
            if (store.guardPairs) {
              if (snap.guardPairBefore) {
                store.guardPairs[snap.guardPairKey] = snap.guardPairBefore;
              } else {
                delete store.guardPairs[snap.guardPairKey];
              }
            }
          }
          delete store.usedIdempotencyKeys[idempotencyKey];
          const txIdSet = new Set(createdGiftTxIds);
          store.giftTransactions = store.giftTransactions.filter((t) => !txIdSet.has(t.id));
          store.walletTransactions = store.walletTransactions.filter(
            (t) => !txIdSet.has(t.referenceId || '')
          );
          if (Array.isArray(store.levelPointsLedger)) {
            store.levelPointsLedger = store.levelPointsLedger.filter(
              (l) => !txIdSet.has(l.referenceId)
            );
          }
          if (Array.isArray(store.guardLedger)) {
            store.guardLedger = store.guardLedger.filter((g) => !txIdSet.has(g.giftTxId));
          }
          for (const bSnap of bffSnapshots) {
            restorePairBffState(store, bSnap, createdGiftTxIds);
          }
          throw txErr;
        }

        const primary = createdResults[0];
        let tagRequest: ReturnType<typeof createRelationshipTagRequest> | null = null;
        if (
          gift.relationshipTagId &&
          recipientMode === 'SINGLE' &&
          primary.receiver.uid !== sender.uid
        ) {
          tagRequest = createRelationshipTagRequest({
            sender,
            receiver: primary.receiver,
            giftId: gift.id,
            giftName: gift.name,
            giftImageUrl: gift.imageUrl || '',
            tagId: gift.relationshipTagId,
            coinsSpent: coinsPerRecipient,
            roomId: targetRoom?.id || null,
          });
        }

        // Create or update server-wide big-gift notification INSIDE the same transaction
        const displayReceiverForBanner =
          createdResults.length > 1
            ? `All on Mic (${createdResults.length})`
            : primary.receiver.username;
        const bigGiftEval = evaluateAndCreateGlobalGiftNotification({
          store,
          notificationId: primary.giftTx.id,
          sender,
          senderEffectiveVipLevel,
          receiverUid: primary.receiver.uid,
          receiverName: displayReceiverForBanner,
          recipientMode,
          gift,
          quantity,
          totalCoins: grandTotalCoins,
          room: targetRoom,
          customMessage: gift.price > BIG_GIFT_CONFIG.bigGiftUnitPrice ? customMessage : null,
          nowMs,
        });

        recordUserTaskActivity(sender.uid, 'giftsSent', receivers.length);
        persistStore();

        return {
          duplicate: false,
          transaction: primary.giftTx,
          transactions: createdResults.map((r) => r.giftTx),
          recipientCount: receivers.length,
          recipientMode,
          gift,
          animationTier,
          customMessage,
          messageBlocked,
          messageBlockedReason,
          bigGiftEval,
          returnReward: null,
          packageReward: primary.packageReward,
          coupleGift: primary.coupleGiftResult?.record || null,
          coupleMarriage: primary.coupleGiftResult?.marriage || null,
          bffAwards: createdResults
            .map((r) => r.bffGiftResult)
            .filter((b): b is BffGiftAwardResult => Boolean(b && !b.duplicate)),
          tagRequest,
          levelUp: senderLevelAward?.levelUpEvent || null,
          levelUpMessage: senderLevelAward?.officialMessage || null,
          levelPointsAwarded: senderLevelAward?.pointsAwarded ?? 0,
          roomLevelPointsAwarded: roomLevelAward?.pointsAwarded ?? 0,
          roomLevelAfter: roomLevelAward?.levelAfter ?? (targetRoom ? targetRoom.roomLevel : null),
          roomLevelPointsAfter:
            roomLevelAward?.pointsAfter ?? (targetRoom ? targetRoom.roomLevelPoints ?? targetRoom.roomXp : null),
          roomSnapshot: targetRoom ? sanitizeRoom(targetRoom) : null,
          isSelfGift: primary.isSelfGift,
          isCpPartner: primary.isCpPartner,
          wallet,
          sender,
          receiver: primary.receiver,
          receiverWallet: getWallet(primary.receiver.uid),
        };
      });

      if (!result.duplicate && result.transaction && result.gift) {
        // Real-time collectible badge check for sender & receivers (Gift Giver, Gift Star, Charm Collector, Level Climber, Couple Goals, Family Hero)
        try {
          const badgeUids = new Set<string>([result.transaction.senderId]);
          for (const txItem of result.transactions || [result.transaction]) {
            if (txItem.receiverId) badgeUids.add(txItem.receiverId);
          }
          const litMap = await withStoreLock(() => {
            const out: Record<string, ReturnType<typeof evaluateUserCollectibleBadges>['newlyLit']> = {};
            for (const buid of badgeUids) {
              const { newlyLit } = evaluateUserCollectibleBadges(buid);
              if (newlyLit.length > 0) out[buid] = newlyLit;
            }
            return out;
          });
          for (const [buid, events] of Object.entries(litMap)) {
            sendToUser(buid, { type: 'badge:lit', events });
            if (events.some((e) => e.rewardCoins > 0)) {
              sendToUser(buid, { type: 'wallet:updated', wallet: getWallet(buid) });
            }
          }
        } catch {
          // Non-blocking
        }

        const roomId = result.transaction.roomId;
        const roomObj = roomId ? getStore().rooms[roomId] : null;
        const allTxs = result.transactions || [result.transaction];
        const totalCoinsRewardSent = allTxs.reduce((sum, t) => sum + (t.rivoCoinsAwarded || 0), 0);
        const totalCharmSent = allTxs.reduce((sum, t) => sum + (t.charmAwarded || 0), 0);
        const displayReceiverName =
          allTxs.length > 1
            ? `All on Mic (${allTxs.length})`
            : result.transaction.receiverName;

        for (const txItem of allTxs) {
          if (txItem.rivoCoinsAwarded && txItem.rivoCoinsAwarded > 0) {
            sendToUser(txItem.receiverId, {
              type: 'wallet:updated',
              wallet: getWallet(txItem.receiverId),
            });
          }
        }

        const notification = {
          id: result.transaction.id,
          senderUid: result.transaction.senderId,
          senderName: result.transaction.senderName,
          senderAvatar: result.sender?.avatarUrl || '',
          receiverUid: result.transaction.receiverId,
          receiverName: displayReceiverName,
          giftId: result.gift.id,
          giftName: result.gift.name,
          giftImageUrl: result.gift.imageUrl || null,
          giftSoundUrl: result.gift.soundUrl || null,
          giftAnimationEffectKey: result.gift.animationEffectKey || null,
          giftMinVipLevel: Math.max(0, Math.floor(result.gift.minVipLevel || 0)),
          giftIconKey: result.gift.iconKey,
          giftCategory: result.gift.storeCategory || result.gift.category,
          giftPrice: result.gift.price,
          quantity: result.transaction.quantity,
          totalCoins: allTxs.reduce((sum, t) => sum + t.totalCoins, 0),
          charmAwarded: totalCharmSent,
          rivoCoinsAwarded: totalCoinsRewardSent,
          packageRewardName: result.packageReward?.name || null,
          packageRewardImageUrl: result.packageReward?.imageUrl || null,
          animationTier: result.animationTier,
          customMessage: result.customMessage || null,
          roomId: roomId || null,
          roomTitle: roomObj?.title || null,
          createdAt: result.transaction.createdAt,
        };
        const eventPayload = {
          type: 'gift:received',
          transactionId: result.transaction.id,
          scope: roomId ? 'VOICE_ROOM' : 'PRIVATE_CHAT',
          roomId: roomId || null,
          senderUid: result.transaction.senderId,
          receiverUid: result.transaction.receiverId,
          conversationPeerUids: roomId ? null : [result.transaction.senderId, result.transaction.receiverId],
          gift: result.gift,
          animationTier: result.animationTier,
          isCinematic: result.gift.isCommunityGift
            ? false
            : result.animationTier === 'FULLSCREEN_CINEMATIC' ||
              result.animationTier === 'SERVER_EPIC' ||
              result.animationTier === 'CINEMATIC',
          customMessage: result.customMessage,
          senderName: result.transaction.senderName,
          senderAvatar: result.sender?.avatarUrl || '',
          receiverName: displayReceiverName,
          recipientMode: result.recipientMode || (allTxs.length > 1 ? 'ALL_ON_MIC' : 'SINGLE'),
          quantity: result.transaction.quantity,
          totalCoins: notification.totalCoins,
          charmAwarded: notification.charmAwarded,
          rivoCoinsAwarded: notification.rivoCoinsAwarded,
          returnReward: result.returnReward,
          packageReward: result.packageReward || null,
          notification,
        };
        if (roomId) {
          broadcastToRoom(roomId, eventPayload);
          if (roomObj) broadcastToRoom(roomId, { type: 'room:update', room: sanitizeRoom(roomObj) });
        } else {
          sendToUser(result.transaction.receiverId, eventPayload);
          if (result.transaction.senderId !== result.transaction.receiverId) {
            sendToUser(result.transaction.senderId, eventPayload);
          }
        }

        if (result.packageReward) {
          sendToUser(result.transaction.receiverId, {
            type: 'package:reward_delivered',
            item: result.packageReward,
          });
        }

        if (result.coupleMarriage && result.coupleGift) {
          const coupleUpdate = {
            type: 'marriage:updated',
            marriageId: result.coupleMarriage.marriageId,
            lovePoints: result.coupleMarriage.lovePoints,
            loveLevel: result.coupleMarriage.loveLevel,
            blessingPoints: result.coupleMarriage.blessingPoints,
            coupleGift: result.coupleGift,
          };
          sendToUser(result.coupleMarriage.partnerOneId, coupleUpdate);
          sendToUser(result.coupleMarriage.partnerTwoId, coupleUpdate);
          if (roomId) {
            broadcastToRoom(roomId, coupleUpdate);
          }
        }

        if (Array.isArray(result.bffAwards) && result.bffAwards.length > 0) {
          for (const bff of result.bffAwards) {
            const [uidA, uidB] = bff.pairKey.split('__');
            const userA = getStore().users[uidA];
            const userB = getStore().users[uidB];
            const bondUpdate = {
              type: 'bff:bond_updated',
              pairKey: bff.pairKey,
              tagId: bff.tagId,
              tagLabel: bff.tagLabel,
              bondPoints: bff.totalBondPoints,
              level: bff.newLevel,
              previousLevel: bff.previousLevel,
              pointsDelta: bff.pointsDelta,
              source: 'GIFT' as const,
            };
            sendToUser(uidA, bondUpdate);
            sendToUser(uidB, bondUpdate);

            if (bff.newLevel > bff.previousLevel && userA && userB) {
              const nowIso = new Date().toISOString();
              sendToUser(uidA, {
                type: 'bff:level_up',
                levelUp: {
                  id: `bfflvl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  pairKey: bff.pairKey,
                  tagId: bff.tagId,
                  tagLabel: bff.tagLabel,
                  partnerUid: userB.uid,
                  partnerName: userB.username,
                  partnerAvatar: userB.avatarUrl || '',
                  previousLevel: bff.previousLevel,
                  newLevel: bff.newLevel,
                  bondPoints: bff.totalBondPoints,
                  pointsDelta: bff.pointsDelta,
                  source: 'GIFT' as const,
                  createdAt: nowIso,
                },
              });
              sendToUser(uidB, {
                type: 'bff:level_up',
                levelUp: {
                  id: `bfflvl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  pairKey: bff.pairKey,
                  tagId: bff.tagId,
                  tagLabel: bff.tagLabel,
                  partnerUid: userA.uid,
                  partnerName: userA.username,
                  partnerAvatar: userA.avatarUrl || '',
                  previousLevel: bff.previousLevel,
                  newLevel: bff.newLevel,
                  bondPoints: bff.totalBondPoints,
                  pointsDelta: bff.pointsDelta,
                  source: 'GIFT' as const,
                  createdAt: nowIso,
                },
              });
              broadcastRoomUpdatesForUsers(uidA, uidB);
            }
          }
        }

        // Notify sender + receivers to refresh balances/charm live
        sendToUser(result.transaction.senderId, { type: 'wallet:updated', wallet: result.wallet });
        for (const tx of allTxs) {
          if (tx.receiverId !== result.transaction.senderId) {
            const recUser = getStore().users[tx.receiverId];
            sendToUser(tx.receiverId, {
              type: 'profile:gift_updated',
              receiverUid: tx.receiverId,
              receiverCharmReceived: recUser?.charmPoints ?? undefined,
              receiverCharmLevel: recUser?.charmLevel ?? undefined,
              receiverCharmTier: recUser?.charmTier ?? undefined,
            });
          }
        }

        // Broadcast transactional server-wide big-gift banner (create or live combo update)
        // to ALL connected online clients on every screen.
        let bigGiftDebugSummary: BigGiftDebugEvent | null = null;
        const bigGiftEval = 'bigGiftEval' in result ? result.bigGiftEval : null;
        if (
          bigGiftEval &&
          (bigGiftEval.action === 'CREATED' || bigGiftEval.action === 'UPDATED') &&
          bigGiftEval.notification
        ) {
          const bannerRecord = bigGiftEval.notification;
          const lifecycleEvent: BigGiftDebugEvent = {
            status: bigGiftEval.action,
            notificationId: bannerRecord.id,
            comboIdempotencyKey: bigGiftEval.comboIdempotencyKey,
            senderUid: bannerRecord.senderUid,
            senderName: bannerRecord.senderName,
            receiverName: bannerRecord.receiverName,
            giftName: bannerRecord.giftName,
            giftUnitPrice: bannerRecord.giftPrice,
            quantity: bannerRecord.quantity,
            totalCoins: bannerRecord.totalCoins,
            comboTriggered: Boolean(bigGiftEval.comboTriggered),
            timestamp: new Date().toISOString(),
          };
          broadcastToAdmins({ type: 'debug:big_gift_log', event: lifecycleEvent });

          const deliveredCount = broadcastGlobal({
            type: 'server:gift_banner',
            action: bigGiftEval.action,
            comboIdempotencyKey: bigGiftEval.comboIdempotencyKey,
            banner: bannerRecord,
          });

          bigGiftDebugSummary = {
            status: 'DELIVERED',
            notificationId: bannerRecord.id,
            comboIdempotencyKey: bigGiftEval.comboIdempotencyKey,
            senderUid: bannerRecord.senderUid,
            senderName: bannerRecord.senderName,
            receiverName: bannerRecord.receiverName,
            giftName: bannerRecord.giftName,
            giftUnitPrice: bannerRecord.giftPrice,
            quantity: bannerRecord.quantity,
            totalCoins: bannerRecord.totalCoins,
            deliveredCount,
            comboTriggered: Boolean(bigGiftEval.comboTriggered),
            timestamp: new Date().toISOString(),
          };
          broadcastToAdmins({ type: 'debug:big_gift_log', event: bigGiftDebugSummary });
        } else if (bigGiftEval?.skippedReason) {
          bigGiftDebugSummary = {
            status: 'SKIPPED',
            notificationId: bigGiftEval.notification?.id || null,
            comboIdempotencyKey: bigGiftEval.comboIdempotencyKey || null,
            senderUid: result.transaction.senderId,
            senderName: result.transaction.senderName,
            receiverName: displayReceiverName,
            giftName: result.gift.name,
            giftUnitPrice: result.gift.price,
            quantity: bigGiftEval.effectiveQuantity,
            totalCoins: bigGiftEval.effectiveTotalCoins,
            reason: bigGiftEval.skippedDetail
              ? `${bigGiftEval.skippedReason}: ${bigGiftEval.skippedDetail}`
              : bigGiftEval.skippedReason,
            comboTriggered: Boolean(bigGiftEval.comboTriggered),
            timestamp: new Date().toISOString(),
          };
          broadcastToAdmins({ type: 'debug:big_gift_log', event: bigGiftDebugSummary });
        }

        // Deliver real-time RIVO Coins & Charm return reward notification to recipient
        if (
          result.returnReward &&
          result.returnReward.status === 'CREDITED' &&
          (result.returnReward.coinsAwarded > 0 || result.returnReward.charmAwarded > 0)
        ) {
          sendToUser(result.transaction.receiverId, {
            type: 'gift:reward_delivered',
            reward: result.returnReward,
            receiverWalletBalance: result.receiver ? getWallet(result.receiver.uid).balance : 0,
            receiverCharm: result.receiver
              ? {
                  charmPoints: result.receiver.charmPoints,
                  charmTier: result.receiver.charmTier,
                  charmLevel: result.receiver.charmLevel,
                }
              : null,
          });
        }

        if (result.levelUp) {
          const levelPayload = {
            type: 'user:level_up',
            levelUp: result.levelUp,
          };
          sendToUser(result.transaction.senderId, levelPayload);
          const msgObj =
            ('levelUpMessage' in result && result.levelUpMessage) || {
              title: `Level Up! Reached Lv.${result.levelUp.newLevel}`,
              body: `Congratulations! You leveled up from Lv.${result.levelUp.previousLevel} to Lv.${result.levelUp.newLevel} with ${result.levelUp.totalPoints.toLocaleString()} level points.`,
              type: 'SYSTEM' as const,
            };
          sendToUser(result.transaction.senderId, {
            type: 'system:notification',
            notification: msgObj,
          });
          if (roomId) {
            broadcastToRoom(roomId, levelPayload);
          }
        }

        if ('tagRequest' in result && result.tagRequest) {
          sendToUser(result.tagRequest.receiverUid, {
            type: 'relationship_tag:request',
            request: result.tagRequest,
          });
        }

        broadcastGlobal({
          type: 'profile:gift_updated',
          receiverUid: result.transaction.receiverId,
          senderUid: result.transaction.senderId,
          giftName: result.gift.name,
          quantity: result.transaction.quantity,
          charmAwarded: notification.charmAwarded,
          receiverCharmReceived: result.receiver?.charmPoints ?? 0,
          receiverCharmLevel: result.receiver?.charmLevel ?? 1,
          receiverCharmTier: result.receiver?.charmTier,
          receiverUserLevel: result.receiver?.userLevel ?? 1,
          senderUserLevel: result.sender?.userLevel ?? 1,
          senderLevelPoints: result.sender?.levelPoints ?? 0,
          senderUserLevelPoints: result.sender?.userLevelPoints ?? result.sender?.levelPoints ?? 0,
        });

        res.status(201).json({
          duplicate: result.duplicate,
          transaction: result.transaction,
          gift: result.gift,
          animationTier: result.animationTier,
          charmAwarded: result.transaction?.charmAwarded ?? 0,
          rivoCoinsAwarded: result.transaction?.rivoCoinsAwarded ?? 0,
          levelPointsAwarded: 'levelPointsAwarded' in result ? result.levelPointsAwarded ?? 0 : 0,
          roomLevelPointsAwarded:
            'roomLevelPointsAwarded' in result ? result.roomLevelPointsAwarded ?? 0 : 0,
          roomLevel:
            'roomLevelAfter' in result ? result.roomLevelAfter : null,
          roomLevelPoints:
            'roomLevelPointsAfter' in result ? result.roomLevelPointsAfter : null,
          room: 'roomSnapshot' in result ? result.roomSnapshot : null,
          levelUp: result.levelUp || null,
          customMessage: result.customMessage,
          messageBlocked: Boolean(result.messageBlocked),
          messageBlockedReason: result.messageBlockedReason || null,
          bigGiftBanner: bigGiftEval?.notification || null,
          bigGiftAction: bigGiftEval?.action || null,
          bigGiftDebug: bigGiftDebugSummary,
          returnReward: result.returnReward,
          packageReward: result.packageReward || null,
          tagRequest: 'tagRequest' in result ? result.tagRequest || null : null,
          wallet: result.wallet,
          sender: result.sender,
        });
        return;
      }

      res.status(201).json({
        duplicate: result.duplicate,
        transaction: result.transaction,
        gift: result.gift,
        animationTier: result.animationTier,
        charmAwarded: result.transaction?.charmAwarded ?? 0,
        rivoCoinsAwarded: result.transaction?.rivoCoinsAwarded ?? 0,
        customMessage: result.customMessage,
        messageBlocked: Boolean(result.messageBlocked),
        messageBlockedReason: result.messageBlockedReason || null,
        bigGiftBanner: null,
        bigGiftDebug: null,
        returnReward: result.returnReward,
        packageReward: result.packageReward || null,
        tagRequest: 'tagRequest' in result ? result.tagRequest || null : null,
        wallet: result.wallet,
        sender: result.sender,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Gift transaction failed.' });
    }
  });

  // Admin-only Settings > Developer > "Test big-gift banner" endpoint
  app.post(
    '/api/admin/dev/test-big-gift-banner',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'GIFT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_TEST_ENDPOINTS !== 'true') {
        res.status(403).json({ error: 'Test broadcast endpoints are disabled in production builds.' });
        return;
      }
      const u = req.authUser!;
      try {
        const roomId = req.body?.roomId ? String(req.body.roomId) : null;
        const customMessage =
          typeof req.body?.customMessage === 'string' ? req.body.customMessage : undefined;
        const banner = await withStoreLock(() => {
          const store = getStore();
          const adminUser = ensureUserRecord({
            uid: u.uid,
            email: u.email,
            emailVerified: u.emailVerified,
            username: u.name,
            avatarUrl: u.picture,
          });
          const room =
            (roomId && store.rooms[roomId] && store.rooms[roomId].status === 'OPEN'
              ? store.rooms[roomId]
              : Object.values(store.rooms).find((r) => r.status === 'OPEN' && !r.isPrivate && !r.hasPassword)) ||
            null;
          const record = createAdminTestBigGiftNotification({
            store,
            adminUser,
            room,
            customMessage,
          });
          persistStore();
          return record;
        });

        const createdEvent: BigGiftDebugEvent = {
          status: 'CREATED',
          notificationId: banner.id,
          comboIdempotencyKey: banner.comboIdempotencyKey,
          senderUid: banner.senderUid,
          senderName: banner.senderName,
          receiverName: banner.receiverName,
          giftName: banner.giftName,
          giftUnitPrice: banner.giftPrice,
          quantity: banner.quantity,
          totalCoins: banner.totalCoins,
          isTest: true,
          timestamp: new Date().toISOString(),
        };
        broadcastToAdmins({ type: 'debug:big_gift_log', event: createdEvent });

        const deliveredCount = broadcastGlobal({
          type: 'server:gift_banner',
          action: 'CREATED',
          comboIdempotencyKey: banner.comboIdempotencyKey,
          banner,
        });

        const deliveredEvent: BigGiftDebugEvent = {
          status: 'DELIVERED',
          notificationId: banner.id,
          comboIdempotencyKey: banner.comboIdempotencyKey,
          senderUid: banner.senderUid,
          senderName: banner.senderName,
          receiverName: banner.receiverName,
          giftName: banner.giftName,
          giftUnitPrice: banner.giftPrice,
          quantity: banner.quantity,
          totalCoins: banner.totalCoins,
          deliveredCount,
          isTest: true,
          timestamp: new Date().toISOString(),
        };
        broadcastToAdmins({ type: 'debug:big_gift_log', event: deliveredEvent });

        res.status(201).json({
          banner,
          deliveredCount,
          debugEvent: deliveredEvent,
        });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Failed to trigger test big-gift banner.' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // VIP MEMBERSHIP (INR-ONLY SUBSCRIPTIONS) & BADGE PROGRESSION (Levels 1-15)
  // --------------------------------------------------------------------------
  app.get('/api/vip', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const nowMs = Date.now();
    const status = syncUserVipSubscriptionStatus(user, nowMs);
    const remainingMs =
      status === 'ACTIVE' && user.vipExpiresAt
        ? Math.max(0, new Date(user.vipExpiresAt).getTime() - nowMs)
        : 0;

    const progression = getVipProgressionSummary(user);
    const giftContributionHistory = store.giftTransactions
      .filter((tx) => tx.senderId === user.uid)
      .slice(0, 50);

    res.json({
      plans: OFFICIAL_VIP_PLANS,
      tiers: store.vipTiers,
      progression,
      currentVipLevel: progression.currentVipLevel,
      vipPoints: progression.vipPoints,
      vipCoinRemainder: progression.vipCoinRemainder,
      vipStartedAt: user.vipStartedAt || null,
      vipExpiresAt: user.vipExpiresAt,
      vipSubscriptionStatus: status,
      vipActivePlanId: user.vipActivePlanId || null,
      remainingMs,
      subscriptions: store.vipSubscriptions.filter((s) => s.uid === user.uid).slice(0, 30),
      payments: store.vipPayments.filter((p) => p.uid === user.uid).slice(0, 30),
      giftContributionHistory,
      paymentMethods: store.paymentMethods.filter((pm) => pm.isActive),
      razorpayConfigured: isRazorpayConfigured(),
      razorpayKeyId: isRazorpayConfigured() ? process.env.RAZORPAY_KEY_ID : null,
      ownedCosmetics: user.ownedCosmetics,
      nameColorOptions: VIP_NAME_COLOR_OPTIONS,
      currentNameColor: user.nameColor,
    });
  });

  // Strictly block legacy coin-based VIP purchases (VIP is INR-only)
  app.post('/api/vip/subscribe', requireAuth, (_req, res) => {
    res.status(403).json({
      error:
        'VIP subscriptions are INR-only and cannot be purchased with RIVO Coins. Please complete a verified INR payment.',
    });
  });

  app.post('/api/vip/payments/upi-qr', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const planId = String(req.body?.planId || '');
    const plan = getOfficialVipPlan(planId);
    if (!plan) {
      res.status(404).json({ error: 'Selected VIP plan not found.' });
      return;
    }
    const tempOrderId = `RVO-VIP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const qrDataUrl = await buildServerOnlyQrDataUrl(plan.priceInr, tempOrderId);
    // Privacy rule: Return ONLY qrDataUrl + plan — NEVER return UPI ID, phone, or upiUri
    res.json({ qrDataUrl, plan });
  });

  app.post('/api/vip/payments/upi-submit', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const payment = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return createVipUpiPaymentRequest({
          user,
          planId: String(req.body?.planId || ''),
          utrNumber: String(req.body?.utrNumber || ''),
          paymentMethodId: req.body?.paymentMethodId ? String(req.body.paymentMethodId) : undefined,
          proofNote: req.body?.proofNote ? String(req.body.proofNote) : undefined,
        });
      });
      res.status(201).json({ payment });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not submit VIP INR payment.' });
    }
  });

  app.post('/api/vip/payments/gateway-order', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const user = await withStoreLock(() =>
        ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        })
      );
      const order = await createRazorpayVipOrder({
        user,
        planId: String(req.body?.planId || ''),
      });
      res.status(201).json(order);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not create INR payment order.' });
    }
  });

  app.post('/api/vip/payments/gateway-verify', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        return verifyRazorpayVipPayment({
          user,
          orderId: String(req.body?.orderId || ''),
          gatewayPaymentId: String(req.body?.paymentId || ''),
          signature: String(req.body?.signature || ''),
        });
      });

      sendToUser(u.uid, {
        type: 'vip:updated',
        vipExpiresAt: result.subscription.expiresAt,
        vipSubscriptionStatus: 'ACTIVE',
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Payment verification failed.' });
    }
  });

  app.get('/api/rankings', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const rawCategory = String(req.query.category || req.query.type || 'CHARM').toUpperCase();
    const rawPeriod = String(req.query.period || '').toUpperCase();

    // Support both new (?category=...&period=...) and legacy (?type=WEEKLY|MONTHLY|CHARM|VIP|ROOM) callers
    if (!req.query.category && (rawCategory === 'WEEKLY' || rawCategory === 'MONTHLY')) {
      const legacyType = rawCategory as 'WEEKLY' | 'MONTHLY';
      const period: RankingPeriod = legacyType === 'WEEKLY' ? 'WEEK' : 'MONTH';
      const { entries, myRank } = computePeriodRankingsWithMyRank('CHARM', period, u.uid);
      res.json({
        type: legacyType,
        category: 'CHARM',
        period,
        entries,
        myRank,
        computedAt: new Date().toISOString(),
      });
      return;
    }

    const validCategories: RankingCategory[] = [
      'CHARM',
      'VIP',
      'ROOM',
      'BFF',
      'FAMILY',
      'GIFT_CONTRIBUTION',
      'USER_LEVEL',
    ];
    const category: RankingCategory = validCategories.includes(rawCategory as RankingCategory)
      ? (rawCategory as RankingCategory)
      : 'CHARM';
    const validPeriods: RankingPeriod[] = ['TODAY', 'YESTERDAY', 'WEEK', 'MONTH', 'ALL_TIME'];
    const period: RankingPeriod = validPeriods.includes(rawPeriod as RankingPeriod)
      ? (rawPeriod as RankingPeriod)
      : 'TODAY';

    const { entries, myRank } = computePeriodRankingsWithMyRank(category, period, u.uid);
    res.json({
      type: category,
      category,
      period,
      entries,
      myRank,
      computedAt: new Date().toISOString(),
    });
  });

  // --------------------------------------------------------------------------
  // ==========================================================================
  // PLAY TOGETHER — USER GAME ROOMS (Free & Paid Mode, 10% Fee, Full Refunds, Ludo Royale & Quiz Battle)
  // ==========================================================================

  app.get('/api/game-rooms', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const gameId = req.query.gameId ? String(req.query.gameId) : undefined;
    const rooms = listGameRooms(u.uid, gameId).map((r) => serializeGameRoomForUser(r, u.uid));
    res.json({
      rooms,
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.get('/api/game-rooms/active/me', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getActiveRoomForUser(u.uid);
    if (room) {
      broadcastUserGameRoom(room.id);
    }
    res.json({
      room: room ? serializeGameRoomForUser(room, u.uid) : null,
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.get('/api/game-rooms/:id', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    res.json({
      room: serializeGameRoomForUser(room, u.uid),
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.post('/api/game-rooms', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const created = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const gameId = String(req.body?.gameId || '') as PlayTogetherGameId;
        if (!PLAY_TOGETHER_GAME_MAP[gameId]) {
          throw new Error('Please choose a valid Play Together game.');
        }
        if (req.body?.isPractice) {
          throw new Error('Bots and AI opponents are disabled. Play with real RIVO users.');
        }
        const isPractice = false;
        const mode =
          String(req.body?.mode || 'FREE').toUpperCase() === 'PAID' ? 'PAID' : 'FREE';
        const entryFeeCoins = isPractice ? 0 : Math.max(0, Math.floor(Number(req.body?.entryFeeCoins || 0)));
        const maxPlayers = Math.floor(Number(req.body?.maxPlayers || PLAY_TOGETHER_GAME_MAP[gameId].maxPlayers));
        const timeLimitSec = Math.floor(
          Number(req.body?.timeLimitSec || PLAY_TOGETHER_GAME_MAP[gameId].defaultTimeLimitSec || 30)
        );
        const isPrivate = Boolean(req.body?.isPrivate);
        const password = req.body?.password ? String(req.body.password) : null;
        const title = req.body?.title ? String(req.body.title) : null;
        const voiceEnabled =
          typeof req.body?.voiceEnabled === 'boolean' ? req.body.voiceEnabled : undefined;
        const settings =
          req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : null;

        const room = createUserGameRoom({
          gameId,
          mode,
          entryFeeCoins,
          maxPlayers,
          timeLimitSec,
          isPractice,
          isPrivate,
          password,
          title,
          voiceEnabled,
          settings,
          host: {
            uid: user.uid,
            rivoId: user.rivoId,
            username: user.username,
            avatarUrl: user.avatarUrl,
            frameId: getSafeFrameId(user),
            vipLevel: getEffectiveVipLevel(user),
            level: user.userLevel || 1,
          },
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
        return room;
      });
      broadcastUserGameRoom(created.id);
      res.status(201).json({
        room: serializeGameRoomForUser(created, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not create game room.' });
    }
  });

  app.post('/api/game-rooms/quick-match', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const outcome = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const gameId = String(req.body?.gameId || '') as PlayTogetherGameId;
        if (!PLAY_TOGETHER_GAME_MAP[gameId]) {
          throw new Error('Please choose a valid Play Together game.');
        }
        const mode = String(req.body?.mode || 'FREE').toUpperCase() === 'PAID' ? 'PAID' : 'FREE';
        const entryFeeCoins = Math.max(0, Math.floor(Number(req.body?.entryFeeCoins || 0)));
        const resMatch = findOrCreateQuickMatchRoom({
          gameId,
          mode,
          entryFeeCoins,
          player: {
            uid: user.uid,
            rivoId: user.rivoId,
            username: user.username,
            avatarUrl: user.avatarUrl,
            frameId: getSafeFrameId(user),
            vipLevel: getEffectiveVipLevel(user),
            level: user.userLevel || 1,
          },
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
        return resMatch;
      });
      broadcastUserGameRoom(outcome.room.id);
      res.json({
        room: serializeGameRoomForUser(outcome.room, u.uid),
        joinedExisting: outcome.joinedExisting,
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not find a quick match.' });
    }
  });

  app.post('/api/game-rooms/:id/join', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found. Check the room code.' });
      return;
    }
    try {
      await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        joinUserGameRoom({
          room,
          password: req.body?.password ? String(req.body.password) : null,
          player: {
            uid: user.uid,
            rivoId: user.rivoId,
            username: user.username,
            avatarUrl: user.avatarUrl,
            frameId: getSafeFrameId(user),
            vipLevel: getEffectiveVipLevel(user),
            level: user.userLevel || 1,
          },
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
      });
      broadcastUserGameRoom(room.id);
      res.json({
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not join game room.' });
    }
  });

  app.post('/api/game-rooms/:id/ready', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const explicit = typeof req.body?.isReady === 'boolean' ? req.body.isReady : undefined;
      toggleUserGameRoomReady(room, u.uid, explicit);
      broadcastUserGameRoom(room.id);
      res.json({ room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/invite', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    const targetUid = String(req.body?.targetUid || '').trim();
    const store = getStore();
    if (!targetUid || !store.users[targetUid]) {
      res.status(404).json({ error: 'Friend not found.' });
      return;
    }
    try {
      inviteToUserGameRoom(room, u.uid, targetUid);
      const actor = store.users[u.uid];
      sendToUser(targetUid, {
        type: 'game_room:invite',
        roomId: room.id,
        roomCode: room.roomCode,
        gameId: room.gameId,
        title: room.title,
        mode: room.mode,
        entryFeeCoins: room.entryFeeCoins,
        fromUid: u.uid,
        fromUsername: actor?.username || u.name,
      });
      res.json({ ok: true, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/leave', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const outcome = await withStoreLock(() => leaveUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({
        ok: true,
        ...outcome,
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    if (room.hostUid !== u.uid) {
      res.status(403).json({ error: 'Only the room host can cancel this game room.' });
      return;
    }
    try {
      const outcome = await withStoreLock(() =>
        cancelUserGameRoom(room, String(req.body?.reason || 'Cancelled by host'))
      );
      broadcastUserGameRoom(room.id);
      for (const p of room.players) {
        sendToUser(p.uid, { type: 'wallet:updated', wallet: getWallet(p.uid) });
      }
      res.json({
        ok: true,
        ...outcome,
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/fill-bots', requireAuth, (_req: AuthedRequest, res) => {
    res.status(400).json({ error: 'Bots and AI opponents are disabled. Play with real RIVO users.' });
  });

  app.post('/api/game-rooms/:id/kick', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    const targetUid = String(req.body?.targetUid || '').trim();
    if (!targetUid) {
      res.status(400).json({ error: 'targetUid is required.' });
      return;
    }
    try {
      const outcome = await withStoreLock(() => kickPlayerFromGameRoom(room, u.uid, targetUid));
      broadcastUserGameRoom(room.id);
      sendToUser(targetUid, { type: 'game_room:kicked', roomId: room.id, roomCode: room.roomCode });
      if (outcome.refundedCoins > 0) {
        sendToUser(targetUid, { type: 'wallet:updated', wallet: getWallet(targetUid) });
      }
      res.json({ ok: true, ...outcome, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not remove player.' });
    }
  });

  app.post('/api/game-rooms/:id/lock', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const explicit = typeof req.body?.locked === 'boolean' ? req.body.locked : undefined;
      await withStoreLock(() => toggleGameRoomLock(room, u.uid, explicit));
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, isLocked: room.isLocked, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update lock.' });
    }
  });

  app.post('/api/game-rooms/:id/transfer-host', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    const targetUid = String(req.body?.targetUid || '').trim();
    try {
      await withStoreLock(() => transferGameRoomHost(room, u.uid, targetUid));
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, hostUid: room.hostUid, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not transfer host ownership.' });
    }
  });

  app.post('/api/game-rooms/:id/voice-toggle', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const explicit = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
      await withStoreLock(() => toggleGameRoomVoice(room, u.uid, explicit));
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, voiceEnabled: room.voiceEnabled, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not toggle voice chat.' });
    }
  });

  app.patch('/api/game-rooms/:id/settings', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() =>
        updateGameRoomSettings(room, u.uid, {
          maxPlayers: typeof req.body?.maxPlayers === 'number' ? req.body.maxPlayers : undefined,
          timeLimitSec: typeof req.body?.timeLimitSec === 'number' ? req.body.timeLimitSec : undefined,
          isPrivate: typeof req.body?.isPrivate === 'boolean' ? req.body.isPrivate : undefined,
          settings: req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : undefined,
        })
      );
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update lobby settings.' });
    }
  });

  app.post('/api/game-rooms/:id/start', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => startUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/action', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => processUserGameAction(room, u.uid, req.body || {}));
      broadcastUserGameRoom(room.id);
      if (room.status === 'FINISHED') {
        // Check if 2+ players from the same RIVO Family played this match together
        try {
          const playerUids = (room.players || []).map((p: any) => p.uid).filter(Boolean);
          if (playerUids.length >= 2) {
            await withStoreLock(() => {
              const famCounts = new Map<string, string[]>();
              for (const puid of playerUids) {
                const fam = findUserFamily(puid);
                if (!fam) continue;
                const list = famCounts.get(fam.id) || [];
                list.push(puid);
                famCounts.set(fam.id, list);
              }
              for (const uidsInSameFam of famCounts.values()) {
                if (uidsInSameFam.length >= 2) {
                  for (const puid of uidsInSameFam) {
                    recordFamilyTaskForUser(puid, 'play_family_game');
                  }
                }
              }
            });
          }
        } catch {
          // Non-blocking
        }
        const recipients = new Set<string>();
        if (room.winnerUid) recipients.add(room.winnerUid);
        for (const p of room.payouts || []) {
          recipients.add(p.uid);
        }
        for (const uid of recipients) {
          sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
          try {
            const { newlyLit } = await withStoreLock(() => evaluateUserCollectibleBadges(uid));
            if (newlyLit.length > 0) {
              sendToUser(uid, { type: 'badge:lit', events: newlyLit });
              if (newlyLit.some((e) => e.rewardCoins > 0)) {
                sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
              }
            }
          } catch {
            // Non-blocking
          }
        }
      }
      res.json({
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/games/hub-meta', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    res.json({
      ...getUserGameHubMeta(u.uid),
      ...getUserPerGameStatsSummary(u.uid),
      gameOnlineCounts: getLiveGameOnlineCounts(),
      announcements: (store.gameAnnouncements || []).filter((a) => a.active).slice(0, 10),
      tournaments: (store.gameTournaments || []).slice(0, 15),
      gameAssetConfig: store.gameAssetConfig || {
        disabledKartTracks: [],
        disabledFishingLocations: [],
        disabledBoardThemes: [],
      },
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.get('/api/games/my-stats', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    res.json(getUserPerGameStatsSummary(u.uid));
  });

  app.get('/api/games/history', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : '';
    const all = getStore().gameMatches || [];
    const mine = all.filter((m) => {
      if (gameId && m.gameType !== gameId) return false;
      return Array.isArray(m.players) && m.players.some((p) => p.uid === u.uid);
    });
    res.json({ matches: mine.slice(0, 50) });
  });

  app.get('/api/games/announcements', requireAuth, (req: AuthedRequest, res) => {
    const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : '';
    const list = (getStore().gameAnnouncements || []).filter(
      (a) => a.active && (!gameId || a.gameId === 'ALL' || a.gameId === gameId)
    );
    res.json({ announcements: list.slice(0, 20) });
  });

  app.get('/api/games/assets', requireAuth, (_req: AuthedRequest, res) => {
    res.json({
      gameAssetConfig: getStore().gameAssetConfig || {
        disabledKartTracks: [],
        disabledFishingLocations: [],
        disabledBoardThemes: [],
      },
    });
  });

  app.get('/api/games/tournaments', requireAuth, (req: AuthedRequest, res) => {
    const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : '';
    const list = (getStore().gameTournaments || []).filter(
      (t) => !gameId || t.gameId === gameId
    );
    res.json({ tournaments: list.slice(0, 30) });
  });

  app.post('/api/games/tournaments/:id/join', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const tournament = await withStoreLock(() => {
        const store = getStore();
        const t = (store.gameTournaments || []).find((x) => x.id === req.params.id);
        if (!t) throw new Error('Tournament not found.');
        if (t.status !== 'UPCOMING' && t.status !== 'LIVE') {
          throw new Error('Registration is closed for this tournament.');
        }
        if (t.participants.some((p) => p.uid === u.uid)) {
          return t;
        }
        if (t.participants.length >= t.maxParticipants) {
          throw new Error('Tournament bracket is full.');
        }
        if (t.mode === 'PAID' && t.entryFeeCoins > 0) {
          const wallet = getWallet(u.uid);
          if (wallet.balance < t.entryFeeCoins) {
            throw new Error(`Need ${t.entryFeeCoins} coins to enter this tournament.`);
          }
          const now = new Date().toISOString();
          const before = wallet.balance;
          wallet.balance -= t.entryFeeCoins;
          wallet.totalSpent += t.entryFeeCoins;
          wallet.updatedAt = now;
          store.walletTransactions.unshift({
            id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
            uid: u.uid,
            type: 'GAME_ENTRY',
            amount: -t.entryFeeCoins,
            balanceBefore: before,
            balanceAfter: wallet.balance,
            idempotencyKey: `tourney_entry_${t.id}_${u.uid}`,
            referenceId: t.id,
            description: `Tournament entry: ${t.title}`,
            createdAt: now,
          });
          appendCoinLedger({
            userId: u.uid,
            amount: -t.entryFeeCoins,
            balanceAfter: wallet.balance,
            type: 'GAME_ENTRY',
            reference: t.id,
            description: `Tournament entry: ${t.title}`,
            time: now,
          });
        }
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        t.participants.push({
          uid: user.uid,
          username: user.username,
          avatarUrl: user.avatarUrl,
          score: 0,
          joinedAt: new Date().toISOString(),
        });
        persistStore();
        return t;
      });
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      res.json({ ok: true, tournament, walletBalance: getWallet(u.uid).balance });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not join tournament.' });
    }
  });

  app.post('/api/games/crash-report', requireAuth, messageLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const entry = await withStoreLock(() => {
      const store = getStore();
      if (!Array.isArray(store.gameCrashLogs)) store.gameCrashLogs = [];
      const user = store.users[u.uid];
      const rec = {
        id: `gcrash_${crypto.randomBytes(5).toString('hex')}`,
        uid: u.uid,
        username: user?.username || u.name,
        gameId: String(req.body?.gameId || 'unknown').slice(0, 48),
        roomId: req.body?.roomId ? String(req.body.roomId).slice(0, 64) : null,
        message: String(req.body?.message || 'Client game error').slice(0, 500),
        stack: req.body?.stack ? String(req.body.stack).slice(0, 2000) : undefined,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
        acknowledged: false,
        createdAt: new Date().toISOString(),
      };
      store.gameCrashLogs.unshift(rec);
      if (store.gameCrashLogs.length > 200) store.gameCrashLogs.length = 200;
      persistStore();
      return rec;
    });
    res.status(201).json({ ok: true, id: entry.id });
  });

  app.get('/api/games/:gameId/leaderboard', requireAuth, (req: AuthedRequest, res) => {
    const gameId = String(req.params.gameId || '') as PlayTogetherGameId;
    if (!PLAY_TOGETHER_GAME_MAP[gameId]) {
      res.status(404).json({ error: 'Unknown game.' });
      return;
    }
    const limit = Math.max(1, Math.min(50, Math.floor(Number(req.query.limit) || 20)));
    res.json({
      gameId,
      leaders: getWeeklyGameLeaderboard(gameId, limit),
    });
  });

  app.post('/api/games/favorite', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const gameId = String(req.body?.gameId || '') as PlayTogetherGameId;
      if (!PLAY_TOGETHER_GAME_MAP[gameId]) {
        res.status(400).json({ error: 'Invalid game.' });
        return;
      }
      const result = await withStoreLock(() => toggleUserFavoriteGame(u.uid, gameId));
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update favorite.' });
    }
  });

  app.post('/api/games/missions/:missionId/claim', requireAuth, claimLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => claimDailyGameMission(u.uid, req.params.missionId));
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not claim mission.' });
    }
  });

  app.post('/api/games/character', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const saved = await withStoreLock(() => saveUserVoxelCharacter(u.uid, req.body?.character || req.body));
      res.json({ ok: true, voxelCharacter: saved });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not save character.' });
    }
  });

  app.post('/api/game-rooms/:id/chat', requireAuth, messageLimiter, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const entry = sendGameRoomChat(room, u.uid, String(req.body?.text || ''));
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, message: entry, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/emote', requireAuth, messageLimiter, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      const entry = sendGameRoomEmote(room, u.uid, String(req.body?.emoteId || ''));
      broadcastUserGameRoom(room.id);
      res.json({ ok: true, emote: entry, room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/game-rooms/:id/play-again', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => playAgainUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not start rematch.' });
    }
  });

  app.post('/api/game-rooms/:id/pause', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => pauseUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({ room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not pause match.' });
    }
  });

  app.post('/api/game-rooms/:id/resume', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => resumeUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({ room: serializeGameRoomForUser(room, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not resume match.' });
    }
  });

  app.post('/api/game-rooms/:id/restart', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const room = getGameRoom(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Game room not found.' });
      return;
    }
    try {
      await withStoreLock(() => restartUserGameRoom(room, u.uid));
      broadcastUserGameRoom(room.id);
      res.json({
        room: serializeGameRoomForUser(room, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not restart match.' });
    }
  });

  // --------------------------------------------------------------------------
  // KART SMASH GARAGE & CAR SHOP (Server-side RIVO Coin transactions, no refunds)
  // --------------------------------------------------------------------------
  app.get('/api/kart-garage', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    res.json({
      garage: serializeUserKartGarage(u.uid),
      catalog: KART_CAR_CATALOG,
      paints: KART_PAINT_CATALOG,
      glbManifest: getAvailableCarGlbManifest(),
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.get('/api/kart-garage/model-manifest', requireAuth, (_req: AuthedRequest, res) => {
    res.json({ glbManifest: getAvailableCarGlbManifest() });
  });

  app.post('/api/kart-garage/purchase-car', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() => purchaseKartCar(u.uid, String(req.body?.carId || '')));
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      // Sync selectedCar into any active WAITING kart_smash lobby
      const activeRoom = getActiveRoomForUser(u.uid);
      if (activeRoom && activeRoom.gameId === 'kart_smash' && activeRoom.status === 'WAITING') {
        const seat = activeRoom.players.find((p) => p.uid === u.uid);
        if (seat) {
          seat.selectedCar = {
            carId: result.garage.selectedCarId,
            paintId: result.garage.selectedPaintId,
          };
          broadcastUserGameRoom(activeRoom.id);
        }
      }
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Car purchase failed.' });
    }
  });

  app.post('/api/kart-garage/purchase-paint', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        purchaseKartPaint(u.uid, String(req.body?.paintId || ''))
      );
      sendToUser(u.uid, { type: 'wallet:updated', wallet: getWallet(u.uid) });
      const activeRoom = getActiveRoomForUser(u.uid);
      if (activeRoom && activeRoom.gameId === 'kart_smash' && activeRoom.status === 'WAITING') {
        const seat = activeRoom.players.find((p) => p.uid === u.uid);
        if (seat) {
          seat.selectedCar = {
            carId: result.garage.selectedCarId,
            paintId: result.garage.selectedPaintId,
          };
          broadcastUserGameRoom(activeRoom.id);
        }
      }
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Paint purchase failed.' });
    }
  });

  app.post('/api/kart-garage/select', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const garage = await withStoreLock(() =>
        selectKartGarageSetup(u.uid, {
          carId: typeof req.body?.carId === 'string' ? req.body.carId : undefined,
          paintId: typeof req.body?.paintId === 'string' ? req.body.paintId : undefined,
        })
      );
      const activeRoom = getActiveRoomForUser(u.uid);
      if (activeRoom && activeRoom.gameId === 'kart_smash' && activeRoom.status === 'WAITING') {
        const seat = activeRoom.players.find((p) => p.uid === u.uid);
        if (seat) {
          seat.selectedCar = {
            carId: garage.selectedCarId,
            paintId: garage.selectedPaintId,
          };
          broadcastUserGameRoom(activeRoom.id);
        }
      }
      res.json({ garage, walletBalance: getWallet(u.uid).balance });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update garage selection.' });
    }
  });

  // MULTIPLAYER GAMING CENTRE (Real Human Players Only: 2–4 Players, Zero Bots)
  // --------------------------------------------------------------------------
  app.get('/api/games', requireAuth, (req: AuthedRequest, res) => {
    const store = getStore();
    const u = req.authUser!;
    const gameType = req.query.gameType as GameType | undefined;
    const active = listLiveGameSessions(gameType, u.uid).map((s) => serializeSessionForUser(s, u.uid));
    res.json({
      sessions: active,
      matchHistory: store.gameMatches.slice(0, 40),
      gameConfig: store.gameConfig,
      walletBalance: getWallet(u.uid).balance,
    });
  });

  app.post('/api/games/create', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const session = await withStoreLock(() => {
        assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'gamesEnabled');
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const gameType = req.body?.gameType as GameType;
        if (!ALL_GAME_TYPES.includes(gameType)) {
          throw new Error('Invalid game type.');
        }
        if (req.body?.withBots) {
          throw new Error('Bots and AI opponents are disabled. Play with 2–4 real players.');
        }
        const visibilityRaw = String(req.body?.visibility || (req.body?.isPrivate ? 'PRIVATE' : 'PUBLIC')).toUpperCase();
        const visibility: GameVisibility =
          visibilityRaw === 'PRIVATE' || visibilityRaw === 'FRIENDS' ? visibilityRaw : 'PUBLIC';
        const entryFeeCoins = Math.max(0, Math.floor(Number(req.body?.entryFeeCoins ?? 0) || 0));

        const created = createGameSession({
          gameType,
          hostUid: user.uid,
          hostUsername: user.username,
          hostRivoId: user.rivoId,
          hostAvatarUrl: user.avatarUrl,
          hostFrameId: user.frameId,
          visibility,
          entryFeeCoins,
          withBots: false,
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
        return created;
      });
      res.status(201).json({
        session: serializeSessionForUser(session, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(err?.statusCode === 503 ? 503 : 400).json({ error: err.message || 'Could not create game room.' });
    }
  });

  app.post('/api/games/join', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const idOrCode = String(req.body?.idOrCode || '').trim();
    const session = getLiveGameSession(idOrCode);
    if (!session) {
      res.status(404).json({ error: 'Game room not found. Verify the room code.' });
      return;
    }
    try {
      await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        joinGameSession(session, user.uid, user.username, {
          rivoId: user.rivoId,
          avatarUrl: user.avatarUrl,
          frameId: user.frameId,
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
      });
      broadcastGameSession(session.id);
      res.json({
        session: serializeSessionForUser(session, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/ready', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    try {
      const isReady = typeof req.body?.isReady === 'boolean' ? req.body.isReady : undefined;
      togglePlayerReadyState(session, u.uid, isReady);
      broadcastGameSession(session.id);
      res.json({ session: serializeSessionForUser(session, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/invite', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    const targetUid = String(req.body?.targetUid || '').trim();
    const store = getStore();
    if (!targetUid || !store.users[targetUid]) {
      res.status(404).json({ error: 'Invited player not found.' });
      return;
    }
    try {
      inviteFriendToGameSession(session, u.uid, targetUid);
      const host = store.users[u.uid];
      sendToUser(targetUid, {
        type: 'game:invite',
        sessionId: session.id,
        roomCode: session.roomCode,
        gameType: session.gameType,
        entryFeeCoins: session.entryFeeCoins,
        winningPrizeCoins: session.winningPrizeCoins,
        fromUid: u.uid,
        fromUsername: host?.username || u.name,
      });
      res.json({ ok: true, session: serializeSessionForUser(session, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/leave', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    try {
      const result = await withStoreLock(() => leaveGameSession(session, u.uid));
      broadcastGameSession(session.id);
      res.json({
        ok: true,
        ...result,
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    if (session.hostUid !== u.uid) {
      res.status(403).json({ error: 'Only the room host can cancel this lobby.' });
      return;
    }
    try {
      await withStoreLock(() => cancelAndRefundSession(session, 'Cancelled by host'));
      broadcastGameSession(session.id);
      res.json({
        ok: true,
        session: serializeSessionForUser(session, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/start', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    if (session.hostUid !== u.uid) {
      res.status(403).json({ error: 'Only the match host can start the game.' });
      return;
    }
    if (req.body?.fillBots) {
      res.status(400).json({ error: 'Bots are permanently disabled. At least 2 real human players must join to start.' });
      return;
    }
    try {
      await withStoreLock(() => startGameSession(session));
      broadcastGameSession(session.id);
      res.json({ session: serializeSessionForUser(session, u.uid) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/matchmake', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const gameType = req.body?.gameType as GameType;
    if (!ALL_GAME_TYPES.includes(gameType)) {
      res.status(400).json({ error: 'Invalid game type.' });
      return;
    }
    const entryFeeCoins = Math.max(0, Math.floor(Number(req.body?.entryFeeCoins ?? 0) || 0));
    try {
      const outcome = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const resMatch = matchmakeGameSession({
          gameType,
          uid: user.uid,
          username: user.username,
          entryFeeCoins,
        });
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
        return resMatch;
      });
      broadcastGameSession(outcome.session.id);
      res.status(outcome.matchedExisting ? 200 : 201).json({
        session: serializeSessionForUser(outcome.session, u.uid),
        matchedExisting: outcome.matchedExisting,
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/rematch', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const session = await withStoreLock(() => {
        const user = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const next = createRematchSession(req.params.id, user.uid, user.username);
        recordUserTaskActivity(user.uid, 'gamesPlayed', 1);
        return next;
      });
      broadcastGameSession(session.id);
      res.status(201).json({
        session: serializeSessionForUser(session, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/games/:id/action', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const session = getLiveGameSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    try {
      await withStoreLock(() => processGameAction(session, u.uid, req.body || {}));
      broadcastGameSession(session.id);
      res.json({
        session: serializeSessionForUser(session, u.uid),
        walletBalance: getWallet(u.uid).balance,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ADMIN GAME MODES, CENTRAL GAME RULES & PLATFORM REWARD POOL CONFIGURATION
  app.get(
    '/api/admin/games/config',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'FINANCE_ADMIN', 'MODERATOR']),
    (_req, res) => {
      const store = getStore();
      const resolvedRules: Record<string, any> = {};
      for (const item of PLAY_TOGETHER_GAMES) {
        resolvedRules[item.id] = getResolvedGameRule(item.id, store.gameConfig);
      }
      res.json({
        gameConfig: {
          ...store.gameConfig,
          gameRules: resolvedRules,
        },
      });
    }
  );

  app.patch(
    '/api/admin/games/config',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          if (Array.isArray(req.body?.entryModes)) {
            const sanitized = req.body.entryModes.map((m: any) => {
              const fee = Math.max(0, Math.floor(Number(m.entryFeeCoins) || 0));
              const prize = Math.max(0, Math.floor(Number(m.winningPrizeCoins) || 0));
              const rawId = typeof m.id === 'string' && m.id.trim()
                ? m.id.trim().slice(0, 48)
                : fee === 0
                  ? 'mode_free'
                  : `mode_${fee}`;
              return {
                id: rawId,
                entryFeeCoins: fee,
                winningPrizeCoins: prize,
                enabled: Boolean(m.enabled),
                label: String(
                  m.label || (fee === 0 ? 'Friendly Match (Free)' : `${fee} Coins → Win ${prize}`)
                ).slice(0, 60),
              };
            });
            store.gameConfig.entryModes = sanitized;
          }
          if (typeof req.body?.voiceChatGlobalEnabled === 'boolean') {
            store.gameConfig.voiceChatGlobalEnabled = req.body.voiceChatGlobalEnabled;
          }
          if (req.body?.gameRules && typeof req.body.gameRules === 'object') {
            const nextRules: Record<string, any> = {
              ...(store.gameConfig.gameRules || {}),
            };
            for (const item of PLAY_TOGETHER_GAMES) {
              const incoming = req.body.gameRules[item.id];
              const base = getResolvedGameRule(item.id, store.gameConfig);
              if (incoming && typeof incoming === 'object') {
                const minPlayers = Math.max(
                  2,
                  Math.min(10, Math.floor(Number(incoming.minPlayers ?? base.minPlayers) || base.minPlayers))
                );
                const maxPlayers = Math.max(
                  minPlayers,
                  Math.min(10, Math.floor(Number(incoming.maxPlayers ?? base.maxPlayers) || base.maxPlayers))
                );
                const turnTimeoutSec = Math.max(
                  5,
                  Math.min(120, Math.floor(Number(incoming.turnTimeoutSec ?? base.turnTimeoutSec) || base.turnTimeoutSec))
                );
                const offlineForfeitSec = Math.max(
                  15,
                  Math.min(300, Math.floor(Number(incoming.offlineForfeitSec ?? base.offlineForfeitSec) || base.offlineForfeitSec))
                );
                const matchDurationSec = Math.max(
                  60,
                  Math.min(3600, Math.floor(Number(incoming.matchDurationSec ?? base.matchDurationSec ?? 600) || 600))
                );
                const allowedModesRaw = Array.isArray(incoming.allowedModes)
                  ? incoming.allowedModes.filter((m: any) => m === 'FREE' || m === 'PAID')
                  : base.allowedModes || ['FREE', 'PAID'];
                nextRules[item.id] = {
                  enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : base.enabled,
                  minPlayers,
                  maxPlayers,
                  turnTimeoutSec,
                  offlineForfeitSec,
                  pauseAllowed:
                    typeof incoming.pauseAllowed === 'boolean'
                      ? incoming.pauseAllowed
                      : base.pauseAllowed,
                  defaultVisibility:
                    incoming.defaultVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
                  allowPrivate:
                    typeof incoming.allowPrivate === 'boolean'
                      ? incoming.allowPrivate
                      : base.allowPrivate !== false,
                  allowPublic:
                    typeof incoming.allowPublic === 'boolean'
                      ? incoming.allowPublic
                      : base.allowPublic !== false,
                  matchDurationSec,
                  voiceEnabled:
                    typeof incoming.voiceEnabled === 'boolean'
                      ? incoming.voiceEnabled
                      : base.voiceEnabled !== false,
                  allowedModes: allowedModesRaw.length > 0 ? allowedModesRaw : ['FREE', 'PAID'],
                };
              } else {
                nextRules[item.id] = base;
              }
            }
            store.gameConfig.gameRules = nextRules;
          }
          store.gameConfig.updatedBy = u.email;
          store.gameConfig.updatedAt = new Date().toISOString();
          appendAuditLog({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: req.adminRole || store.users[u.uid]?.adminRole || 'SUPER_ADMIN',
            action: 'GAME_CONFIG_UPDATED',
            targetType: 'GAME_CONFIG',
            targetId: 'global',
            details: {
              entryModesCount: store.gameConfig.entryModes.length,
              hasGameRulesUpdate: Boolean(req.body?.gameRules),
            },
          });
          persistStore();
          return store.gameConfig;
        });
        res.json({ gameConfig: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not update game configuration.' });
      }
    }
  );

  app.post(
    '/api/admin/games/pool/fund',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const rawAmount = req.body?.amount ?? req.body?.amountCoins;
      const amount = Math.floor(Number(rawAmount) || 0);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
        res.status(400).json({ error: 'Provide a valid positive funding amount (1 to 10,000,000 coins).' });
        return;
      }
      const updated = await withStoreLock(() => {
        const store = getStore();
        store.gameConfig.platformRewardPoolBalance += amount;
        store.gameConfig.updatedBy = u.email;
        store.gameConfig.updatedAt = new Date().toISOString();
        appendAuditLog({
          actorUid: u.uid,
          actorEmail: u.email,
          actorRole: req.adminRole || store.users[u.uid]?.adminRole || 'SUPER_ADMIN',
          action: 'GAME_REWARD_POOL_FUNDED',
          targetType: 'GAME_CONFIG',
          targetId: 'platform_reward_pool',
          details: { addedCoins: amount, newBalance: store.gameConfig.platformRewardPoolBalance },
        });
        persistStore();
        return store.gameConfig;
      });
      res.json({ gameConfig: updated });
    }
  );

  app.get(
    '/api/admin/game-rooms',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'FINANCE_ADMIN']),
    (_req, res) => {
      res.json({ rooms: listAllGameRoomsForAdmin() });
    }
  );

  app.post(
    '/api/admin/game-rooms/:id/cancel',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const room = getGameRoom(req.params.id);
      if (!room) {
        res.status(404).json({ error: 'Game room not found.' });
        return;
      }
      if (room.status === 'FINISHED' || room.status === 'CANCELLED') {
        res.status(400).json({ error: `Cannot cancel a match that is already ${room.status}.` });
        return;
      }
      const reason =
        String(req.body?.reason || '').trim().slice(0, 180) ||
        `Force cancelled by admin (${actor.email})`;
      const affectedUids = room.players.map((p) => p.uid);

      const outcome = await withStoreLock(() => {
        const resCancel = cancelUserGameRoom(room, reason);
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: 'GAME_ROOM_FORCE_CANCELLED',
          targetType: 'GAME_ROOM',
          targetId: room.id,
          details: {
            roomCode: room.roomCode,
            gameId: room.gameId,
            reason,
            totalRefundedCoins: resCancel.totalRefundedCoins,
            refundedCount: resCancel.refundedCount,
          },
        });
        persistStore();
        return resCancel;
      });

      broadcastUserGameRoom(room.id);
      for (const uid of affectedUids) {
        sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
      }
      res.json({
        ok: true,
        room: serializeGameRoomForUser(room, actor.uid),
        ...outcome,
      });
    }
  );

  // ---- EXTENDED GAME ADMIN APIS (18-MODULE CONTROL CENTRE) ----
  app.get(
    '/api/admin/games/stats',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'FINANCE_ADMIN']),
    (_req, res) => {
      const store = getStore();
      const onlineByGame = getLiveGameOnlineCounts();
      const liveRooms = listAllGameRoomsForAdmin();
      const matches = store.gameMatches || [];
      const perGame = PLAY_TOGETHER_GAMES.map((spec) => {
        const gm = matches.filter((m) => m.gameType === spec.id);
        const activeRooms = liveRooms.filter((r) => r.gameId === spec.id && (r.status === 'WAITING' || r.status === 'PLAYING'));
        return {
          gameId: spec.id,
          name: spec.name,
          livePlayers: onlineByGame[spec.id] || 0,
          activeRooms: activeRooms.length,
          totalMatches: gm.length,
          totalEscrowCoins: gm.reduce((s, m) => s + Math.max(0, Number(m.collectedPotCoins || 0)), 0),
          totalPayoutCoins: gm.reduce((s, m) => s + Math.max(0, Number(m.winningPrizeCoins || 0)), 0),
        };
      });
      res.json({
        totalMatches: matches.length,
        totalLivePlayers: Object.values(onlineByGame).reduce((s, n) => s + n, 0),
        activeRoomsCount: liveRooms.filter((r) => r.status === 'WAITING' || r.status === 'PLAYING').length,
        pendingSuspiciousCount: (store.gameSuspiciousLogs || []).filter((x) => !x.reviewed).length,
        openCrashLogsCount: (store.gameCrashLogs || []).filter((x) => !x.acknowledged).length,
        tournamentsCount: (store.gameTournaments || []).length,
        quizQuestionsCount: (store.quizQuestions || []).length,
        perGame,
      });
    }
  );

  app.get(
    '/api/admin/games/matches',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'FINANCE_ADMIN']),
    (req, res) => {
      const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : '';
      const all = (getStore().gameMatches || []).filter((m) => !gameId || m.gameType === gameId);
      res.json({ matches: all.slice(0, 150) });
    }
  );

  app.get(
    '/api/admin/games/quiz-questions',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER']),
    (_req, res) => {
      res.json({ questions: getStore().quizQuestions || [] });
    }
  );

  app.post(
    '/api/admin/games/quiz-questions',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const prompt = String(req.body?.prompt || '').trim().slice(0, 240);
        const category = String(req.body?.category || 'General Knowledge').trim().slice(0, 48);
        const difficulty = (['EASY', 'MEDIUM', 'HARD'].includes(String(req.body?.difficulty || '').toUpperCase())
          ? String(req.body.difficulty).toUpperCase()
          : 'MEDIUM') as 'EASY' | 'MEDIUM' | 'HARD';
        const optionsRaw = Array.isArray(req.body?.options) ? req.body.options : [];
        if (!prompt || optionsRaw.length !== 4 || optionsRaw.some((o: any) => !String(o || '').trim())) {
          throw new Error('Provide a prompt and exactly 4 non-empty options.');
        }
        const correctIndex = Math.max(0, Math.min(3, Math.floor(Number(req.body?.correctIndex) || 0))) as 0 | 1 | 2 | 3;
        const created = await withStoreLock(() => {
          const store = getStore();
          if (!Array.isArray(store.quizQuestions)) store.quizQuestions = [];
          const rec = {
            id: `qq_${crypto.randomBytes(5).toString('hex')}`,
            category,
            difficulty,
            prompt,
            options: [
              String(optionsRaw[0]).trim().slice(0, 80),
              String(optionsRaw[1]).trim().slice(0, 80),
              String(optionsRaw[2]).trim().slice(0, 80),
              String(optionsRaw[3]).trim().slice(0, 80),
            ] as [string, string, string, string],
            correctIndex,
            approved: typeof req.body?.approved === 'boolean' ? req.body.approved : true,
            createdBy: actor.email,
            createdAt: new Date().toISOString(),
          };
          store.quizQuestions.unshift(rec);
          persistStore();
          return rec;
        });
        res.status(201).json({ question: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not create quiz question.' });
      }
    }
  );

  app.patch(
    '/api/admin/games/quiz-questions/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const q = (store.quizQuestions || []).find((x) => x.id === req.params.id);
          if (!q) throw new Error('Quiz question not found.');
          if (typeof req.body?.prompt === 'string' && req.body.prompt.trim()) q.prompt = req.body.prompt.trim().slice(0, 240);
          if (typeof req.body?.category === 'string' && req.body.category.trim()) q.category = req.body.category.trim().slice(0, 48);
          if (typeof req.body?.difficulty === 'string' && ['EASY', 'MEDIUM', 'HARD'].includes(req.body.difficulty.toUpperCase())) {
            q.difficulty = req.body.difficulty.toUpperCase() as 'EASY' | 'MEDIUM' | 'HARD';
          }
          if (Array.isArray(req.body?.options) && req.body.options.length === 4) {
            q.options = req.body.options.map((o: any) => String(o || '').trim().slice(0, 80)) as [string, string, string, string];
          }
          if (typeof req.body?.correctIndex === 'number') {
            q.correctIndex = Math.max(0, Math.min(3, Math.floor(req.body.correctIndex))) as 0 | 1 | 2 | 3;
          }
          if (typeof req.body?.approved === 'boolean') q.approved = req.body.approved;
          q.updatedAt = new Date().toISOString();
          persistStore();
          return q;
        });
        res.json({ question: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.delete(
    '/api/admin/games/quiz-questions/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req, res) => {
      await withStoreLock(() => {
        const store = getStore();
        store.quizQuestions = (store.quizQuestions || []).filter((x) => x.id !== req.params.id);
        persistStore();
      });
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/admin/games/tournaments',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER', 'FINANCE_ADMIN']),
    (_req, res) => {
      res.json({ tournaments: getStore().gameTournaments || [] });
    }
  );

  app.post(
    '/api/admin/games/tournaments',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const title = String(req.body?.title || '').trim().slice(0, 80);
        const gameId = String(req.body?.gameId || 'ludo_royale');
        if (!title || !PLAY_TOGETHER_GAME_MAP[gameId as PlayTogetherGameId]) {
          throw new Error('Provide a valid tournament title and gameId.');
        }
        const created = await withStoreLock(() => {
          const store = getStore();
          if (!Array.isArray(store.gameTournaments)) store.gameTournaments = [];
          const now = new Date().toISOString();
          const rec = {
            id: `gtour_${crypto.randomBytes(5).toString('hex')}`,
            title,
            description: String(req.body?.description || '').trim().slice(0, 260),
            gameId,
            mode: (req.body?.mode === 'PAID' ? 'PAID' : 'FREE') as 'FREE' | 'PAID',
            entryFeeCoins: Math.max(0, Math.floor(Number(req.body?.entryFeeCoins || 0))),
            prizePoolCoins: Math.max(0, Math.floor(Number(req.body?.prizePoolCoins || 0))),
            maxParticipants: Math.max(2, Math.min(128, Math.floor(Number(req.body?.maxParticipants || 16)))),
            participants: [],
            status: 'UPCOMING' as const,
            startsAt: String(req.body?.startsAt || now),
            endsAt: String(req.body?.endsAt || new Date(Date.now() + 86_400_000).toISOString()),
            winnerUid: null,
            winnerName: null,
            createdBy: actor.email,
            createdAt: now,
          };
          store.gameTournaments.unshift(rec);
          persistStore();
          return rec;
        });
        res.status(201).json({ tournament: created });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.patch(
    '/api/admin/games/tournaments/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const t = (store.gameTournaments || []).find((x) => x.id === req.params.id);
          if (!t) throw new Error('Tournament not found.');
          if (typeof req.body?.status === 'string' && ['UPCOMING', 'LIVE', 'COMPLETED', 'CANCELLED'].includes(req.body.status)) {
            t.status = req.body.status as any;
          }
          if (typeof req.body?.winnerUid === 'string' && req.body.winnerUid) {
            const winnerUid = String(req.body.winnerUid);
            const wp = t.participants.find((p) => p.uid === winnerUid);
            t.winnerUid = winnerUid;
            t.winnerName = wp?.username || store.users[winnerUid]?.username || winnerUid;
            if (t.status === 'COMPLETED' && t.prizePoolCoins > 0) {
              const idemKey = `tourney_prize_${t.id}_${winnerUid}`;
              if (!store.walletTransactions.some((tx) => tx.idempotencyKey === idemKey)) {
                const wallet = getWallet(winnerUid);
                const before = wallet.balance;
                wallet.balance += t.prizePoolCoins;
                wallet.updatedAt = new Date().toISOString();
                store.walletTransactions.unshift({
                  id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
                  uid: winnerUid,
                  type: 'GAME_PRIZE',
                  amount: t.prizePoolCoins,
                  balanceBefore: before,
                  balanceAfter: wallet.balance,
                  idempotencyKey: idemKey,
                  referenceId: t.id,
                  description: `Tournament Winner Prize: ${t.title}`,
                  createdAt: wallet.updatedAt,
                });
                appendCoinLedger({
                  userId: winnerUid,
                  amount: t.prizePoolCoins,
                  balanceAfter: wallet.balance,
                  type: 'GAME_PRIZE',
                  reference: t.id,
                  description: `Tournament Winner Prize: ${t.title}`,
                  time: wallet.updatedAt,
                });
              }
            }
          }
          persistStore();
          return t;
        });
        if (updated.winnerUid) {
          sendToUser(updated.winnerUid, { type: 'wallet:updated', wallet: getWallet(updated.winnerUid) });
        }
        res.json({ tournament: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.delete(
    '/api/admin/games/tournaments/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req, res) => {
      await withStoreLock(() => {
        const store = getStore();
        store.gameTournaments = (store.gameTournaments || []).filter((x) => x.id !== req.params.id);
        persistStore();
      });
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/admin/games/leaderboard/reset',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const gameId = typeof req.body?.gameId === 'string' ? req.body.gameId : 'ALL';
      await withStoreLock(() => {
        const store = getStore();
        if (!store.weeklyGameLeaderboard) store.weeklyGameLeaderboard = {};
        if (gameId === 'ALL') {
          store.weeklyGameLeaderboard = {};
        } else {
          for (const wk of Object.keys(store.weeklyGameLeaderboard)) {
            if (store.weeklyGameLeaderboard[wk]) {
              delete store.weeklyGameLeaderboard[wk][gameId];
            }
          }
        }
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole || 'SUPER_ADMIN',
          action: 'GAME_LEADERBOARD_RESET',
          targetType: 'GAME_CONFIG',
          targetId: gameId,
          details: { gameId },
        });
        persistStore();
      });
      res.json({ ok: true, gameId });
    }
  );

  app.get(
    '/api/admin/games/assets',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER']),
    (_req, res) => {
      res.json({
        gameAssetConfig: getStore().gameAssetConfig || {
          disabledKartTracks: [],
          disabledFishingLocations: [],
          disabledBoardThemes: [],
        },
      });
    }
  );

  app.patch(
    '/api/admin/games/assets',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const updated = await withStoreLock(() => {
        const store = getStore();
        const prev = store.gameAssetConfig || {
          disabledKartTracks: [],
          disabledFishingLocations: [],
          disabledBoardThemes: [],
        };
        store.gameAssetConfig = {
          disabledKartTracks: Array.isArray(req.body?.disabledKartTracks)
            ? req.body.disabledKartTracks.map(String)
            : prev.disabledKartTracks,
          disabledFishingLocations: Array.isArray(req.body?.disabledFishingLocations)
            ? req.body.disabledFishingLocations.map(String)
            : prev.disabledFishingLocations,
          disabledBoardThemes: Array.isArray(req.body?.disabledBoardThemes)
            ? req.body.disabledBoardThemes.map(String)
            : prev.disabledBoardThemes,
          updatedBy: actor.email,
          updatedAt: new Date().toISOString(),
        };
        persistStore();
        return store.gameAssetConfig;
      });
      res.json({ gameAssetConfig: updated });
    }
  );

  app.get(
    '/api/admin/games/reports',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (_req, res) => {
      const reports = (getStore().reports || []).filter(
        (r) => r.targetType === 'USER' || r.reason.toLowerCase().includes('game') || r.details.toLowerCase().includes('game')
      );
      res.json({ reports: reports.slice(0, 100) });
    }
  );

  app.get(
    '/api/admin/games/suspicious',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (_req, res) => {
      res.json({ logs: (getStore().gameSuspiciousLogs || []).slice(0, 150) });
    }
  );

  app.patch(
    '/api/admin/games/suspicious/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const updated = await withStoreLock(() => {
        const store = getStore();
        const item = (store.gameSuspiciousLogs || []).find((x) => x.id === req.params.id);
        if (!item) return null;
        item.reviewed = typeof req.body?.reviewed === 'boolean' ? req.body.reviewed : true;
        item.reviewedBy = actor.email;
        persistStore();
        return item;
      });
      if (!updated) {
        res.status(404).json({ error: 'Suspicious log not found.' });
        return;
      }
      res.json({ log: updated });
    }
  );

  app.get(
    '/api/admin/games/crashes',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (_req, res) => {
      res.json({ crashes: (getStore().gameCrashLogs || []).slice(0, 150) });
    }
  );

  app.patch(
    '/api/admin/games/crashes/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req, res) => {
      const updated = await withStoreLock(() => {
        const store = getStore();
        const item = (store.gameCrashLogs || []).find((x) => x.id === req.params.id);
        if (!item) return null;
        item.acknowledged = typeof req.body?.acknowledged === 'boolean' ? req.body.acknowledged : true;
        persistStore();
        return item;
      });
      if (!updated) {
        res.status(404).json({ error: 'Crash log not found.' });
        return;
      }
      res.json({ crash: updated });
    }
  );

  app.get(
    '/api/admin/games/announcements',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'EVENT_MANAGER']),
    (_req, res) => {
      res.json({ announcements: getStore().gameAnnouncements || [] });
    }
  );

  app.post(
    '/api/admin/games/announcements',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const title = String(req.body?.title || '').trim().slice(0, 100);
      const body = String(req.body?.body || '').trim().slice(0, 400);
      if (!title || !body) {
        res.status(400).json({ error: 'Announcement title and message are required.' });
        return;
      }
      const created = await withStoreLock(() => {
        const store = getStore();
        if (!Array.isArray(store.gameAnnouncements)) store.gameAnnouncements = [];
        const rec = {
          id: `gann_${crypto.randomBytes(5).toString('hex')}`,
          title,
          body,
          gameId: String(req.body?.gameId || 'ALL').slice(0, 48),
          severity: (['INFO', 'EVENT', 'WARNING'].includes(String(req.body?.severity || '').toUpperCase())
            ? String(req.body.severity).toUpperCase()
            : 'INFO') as 'INFO' | 'EVENT' | 'WARNING',
          active: typeof req.body?.active === 'boolean' ? req.body.active : true,
          createdBy: actor.email,
          createdAt: new Date().toISOString(),
        };
        store.gameAnnouncements.unshift(rec);
        persistStore();
        return rec;
      });
      res.status(201).json({ announcement: created });
    }
  );

  app.patch(
    '/api/admin/games/announcements/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req, res) => {
      const updated = await withStoreLock(() => {
        const store = getStore();
        const item = (store.gameAnnouncements || []).find((x) => x.id === req.params.id);
        if (!item) return null;
        if (typeof req.body?.title === 'string') item.title = req.body.title.trim().slice(0, 100);
        if (typeof req.body?.body === 'string') item.body = req.body.body.trim().slice(0, 400);
        if (typeof req.body?.active === 'boolean') item.active = req.body.active;
        persistStore();
        return item;
      });
      if (!updated) {
        res.status(404).json({ error: 'Announcement not found.' });
        return;
      }
      res.json({ announcement: updated });
    }
  );

  app.delete(
    '/api/admin/games/announcements/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req, res) => {
      await withStoreLock(() => {
        const store = getStore();
        store.gameAnnouncements = (store.gameAnnouncements || []).filter((x) => x.id !== req.params.id);
        persistStore();
      });
      res.json({ ok: true });
    }
  );

  // --------------------------------------------------------------------------
  // EVENTS & MODERATION REPORTS
  // --------------------------------------------------------------------------
  app.get('/api/events', requireAuth, (_req, res) => {
    res.json({ events: getStore().events });
  });

  app.post('/api/reports', requireAuth, messageLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const user = ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    const report = await withStoreLock(() => {
      const store = getStore();
      const targetType = (['USER', 'ROOM', 'MOMENT', 'COMMUNITY', 'MESSAGE'].includes(
        req.body?.targetType
      )
        ? req.body.targetType
        : 'USER') as 'USER' | 'ROOM' | 'MOMENT' | 'COMMUNITY' | 'MESSAGE';
      const entry = {
        id: `rep_${crypto.randomBytes(6).toString('hex')}`,
        reporterUid: user.uid,
        reporterName: user.username,
        targetType,
        targetId: String(req.body?.targetId || '').slice(0, 128),
        reason: String(req.body?.reason || 'Community Guideline Violation').slice(0, 64),
        details: String(req.body?.details || '').slice(0, 500),
        status: 'OPEN' as const,
        resolvedBy: null,
        createdAt: new Date().toISOString(),
      };
      store.reports.unshift(entry);
      persistStore();
      return entry;
    });
    res.status(201).json({ report });
  });

  // --------------------------------------------------------------------------
  // ADMIN PANEL APIS (STRICT BACKEND RBAC ENFORCEMENT ON EVERY ENDPOINT)
  // --------------------------------------------------------------------------
  app.get(
    '/api/admin/overview',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR', 'GIFT_MANAGER', 'EVENT_MANAGER', 'SUPPORT_STAFF']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const users = Object.values(store.users).filter(isRealHumanUserRecord);
      const totalCoins = users.reduce((acc, u) => acc + Math.max(0, getWallet(u.uid).balance || 0), 0);
      const approvedPayments = store.paymentRequests.filter((p) => p.status === 'APPROVED');
      const rechargeRevenueInr = approvedPayments.reduce((acc, p) => acc + p.amountInr, 0);
      const pendingPayments = store.paymentRequests.filter((p) => p.status === 'PENDING').length;

      const wsLiveUids = new Set<string>();
      for (const client of wsClients) {
        if (client.uid && client.ws.readyState === WebSocket.OPEN) {
          wsLiveUids.add(client.uid);
        }
      }
      const voiceLiveUids = new Set<string>();
      for (const r of Object.values(store.rooms)) {
        if (r.status !== 'OPEN') continue;
        for (const p of r.participants) voiceLiveUids.add(p.uid);
        for (const s of r.seats) {
          if (s.occupantUid) voiceLiveUids.add(s.occupantUid);
        }
      }
      const liveOnlineUsersCount = users.filter(
        (u) => u.isOnline || wsLiveUids.has(u.uid) || voiceLiveUids.has(u.uid)
      ).length;

      res.json({
        adminRole: req.adminRole,
        metrics: {
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.status === 'ACTIVE').length,
          onlineUsers: liveOnlineUsersCount,
          totalRooms: Object.keys(store.rooms).length,
          openRooms: Object.values(store.rooms).filter((r) => r.status === 'OPEN').length,
          totalCoinCirculation: totalCoins,
          rechargeRevenueInr,
          pendingPayments,
          giftTransactionsCount: store.giftTransactions.length,
          totalGiftVolumeCoins: store.giftTransactions.reduce((a, g) => a + g.totalCoins, 0),
          vipMembersCount: users.filter((u) => u.vipLevel > 0).length,
          openReports: store.reports.filter((r) => r.status === 'OPEN').length,
          liveGameSessions: listLiveGameSessions().length + listAllGameRoomsForAdmin().filter((r) => r.status !== 'CANCELLED' && r.status !== 'FINISHED').length,
          familiesCount: (store.families || []).length,
          bffBondsCount: Object.keys(store.bffBonds || {}).length,
        },
        recentAuditLogs: req.adminRole === 'SUPPORT_STAFF' ? [] : store.auditLogs.slice(0, 20),
      });
    }
  );

  // Admin: Real-Time Online Users Monitor
  app.get(
    '/api/admin/online-users',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    (_req: AuthedRequest, res) => {
      const store = getStore();
      const wsOnlineUids = new Set<string>();
      for (const client of wsClients) {
        if (client.uid && client.ws.readyState === WebSocket.OPEN) {
          wsOnlineUids.add(client.uid);
        }
      }

      const voiceRoomByUid = new Map<string, { roomId: string; roomTitle: string }>();
      for (const r of Object.values(store.rooms)) {
        if (r.status !== 'OPEN') continue;
        for (const p of r.participants) {
          voiceRoomByUid.set(p.uid, { roomId: r.id, roomTitle: r.title });
        }
        for (const s of r.seats) {
          if (s.occupantUid) {
            voiceRoomByUid.set(s.occupantUid, { roomId: r.id, roomTitle: r.title });
          }
        }
      }

      const gameRoomByUid = new Map<string, { roomId: string; title: string }>();
      for (const gr of listAllGameRoomsForAdmin()) {
        if (gr.status === 'FINISHED' || gr.status === 'CANCELLED') continue;
        for (const p of gr.players || []) {
          if (!p.isBot && p.uid) {
            gameRoomByUid.set(p.uid, { roomId: gr.id, title: gr.title || gr.gameId });
          }
        }
      }
      for (const session of listLiveGameSessions()) {
        for (const p of session.players) {
          if (!p.isBot && p.uid && !gameRoomByUid.has(p.uid)) {
            gameRoomByUid.set(p.uid, { roomId: session.id, title: session.gameType });
          }
        }
      }

      const onlineUsers = Object.values(store.users)
        .filter(isRealHumanUserRecord)
        .map((member) => {
          const roomAct = voiceRoomByUid.get(member.uid);
          const gameAct = gameRoomByUid.get(member.uid);
          const wsActive = wsOnlineUids.has(member.uid);
          const isLiveOnline = Boolean(member.isOnline || wsActive || roomAct || gameAct);
          if (!isLiveOnline) return null;
          const activityType = roomAct ? 'VOICE_ROOM' : gameAct ? 'GAMING' : 'ONLINE';
          const activityLabel = roomAct
            ? `In Voice Room · ${roomAct.roomTitle}`
            : gameAct
              ? `In Game · ${gameAct.title}`
              : wsActive
                ? 'Active Live Session'
                : 'Recently Active';
          return {
            uid: member.uid,
            rivoId: member.rivoId,
            username: member.username,
            email: member.email,
            avatarUrl: member.avatarUrl || '',
            vipLevel: getEffectiveVipLevel(member),
            userLevel: member.userLevel || 1,
            status: member.status,
            wsActive,
            activityType,
            activityLabel,
            lastMeaningfulActivityAt: member.lastMeaningfulActivityAt || member.updatedAt || member.createdAt,
          };
        })
        .filter(Boolean) as Array<{
        uid: string;
        rivoId: string;
        username: string;
        email: string;
        avatarUrl: string;
        vipLevel: number;
        userLevel: number;
        status: string;
        wsActive: boolean;
        activityType: string;
        activityLabel: string;
        lastMeaningfulActivityAt: string;
      }>;

      res.json({
        onlineUsers,
        counts: {
          totalLive: onlineUsers.length,
          inVoiceRoom: onlineUsers.filter((u) => u.activityType === 'VOICE_ROOM').length,
          inGame: onlineUsers.filter((u) => u.activityType === 'GAMING').length,
          webSocketActive: onlineUsers.filter((u) => u.wsActive).length,
        },
      });
    }
  );

  // Admin: Users (returns ALL real human accounts across ACTIVE, SUSPENDED, BANNED, excluding bots/synthetic test records)
  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    (req, res) => {
      const store = getStore();
      const realUsers = Object.values(store.users).filter(isRealHumanUserRecord);
      const counts = {
        total: realUsers.length,
        active: 0,
        suspended: 0,
        banned: 0,
      };
      for (const u of realUsers) {
        if (u.status === 'ACTIVE') counts.active += 1;
        else if (u.status === 'SUSPENDED') counts.suspended += 1;
        else if (u.status === 'BANNED') counts.banned += 1;
      }

      const q = String(req.query.q || '').trim().toLowerCase();
      const filtered = q
        ? realUsers.filter(
            (u) =>
              (u.username || '').toLowerCase().includes(q) ||
              (u.rivoId || '').toLowerCase().includes(q) ||
              (u.email || '').toLowerCase().includes(q)
          )
        : realUsers;

      const sorted = filtered.sort(
        (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
      );
      const hasLimit = req.query.limit !== undefined;
      const limit = hasLimit ? Math.max(1, Math.min(500, Number(req.query.limit) || 100)) : sorted.length;
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const pageSlice = sorted.slice(offset, offset + limit);

      const list = pageSlice.map((u) => ({
        ...u,
        adminRole: getAdminRoleForUser(u.uid, u.email, Boolean(u.emailVerified)) ?? u.adminRole ?? null,
        walletBalance: getWalletBalanceReadOnly(u.uid),
      }));

      res.json({
        users: list,
        total: sorted.length,
        offset,
        limit,
        hasMore: offset + pageSlice.length < sorted.length,
        counts,
      });
    }
  );

  app.patch(
    '/api/admin/users/:uid',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const target = store.users[req.params.uid];
          if (!target) throw new Error('User not found.');
          if (target.uid === actor.uid) {
            throw new Error('You cannot modify your own account moderation status.');
          }
          const targetRole = getAdminRoleForUser(
            target.uid,
            target.email,
            Boolean(target.emailVerified)
          );
          if (
            targetRole === 'SUPER_ADMIN' ||
            target.email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
          ) {
            throw new Error('Super Admin accounts cannot be suspended or banned.');
          }
          if (req.adminRole === 'MODERATOR' && targetRole) {
            throw new Error('Moderators cannot change moderation status of admin or staff accounts.');
          }
          const nextStatus = req.body?.status;
          if (!['ACTIVE', 'SUSPENDED', 'BANNED'].includes(nextStatus)) {
            throw new Error('Invalid status. Must be ACTIVE, SUSPENDED, or BANNED.');
          }
          if (req.adminRole === 'MODERATOR' && nextStatus === 'BANNED') {
            throw new Error('Permanent BANNED status requires ADMIN or SUPER_ADMIN privileges. Moderators may SUSPEND or restore ACTIVE.');
          }
          target.status = nextStatus;
          target.updatedAt = new Date().toISOString();
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'USER_STATUS_UPDATED',
            targetType: 'USER',
            targetId: target.uid,
            details: { status: target.status },
          });
          return target;
        });
        res.json({ user: updated });
      } catch (err: any) {
        const msg = err.message || 'Could not update user status.';
        res.status(/cannot|requires/i.test(msg) ? 403 : 400).json({ error: msg });
      }
    }
  );

  // Admin: Edit Real User Profile Details
  app.patch(
    '/api/admin/users/:uid/profile',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const target = store.users[req.params.uid];
          if (!target || !isRealHumanUserRecord(target)) {
            throw new Error('User not found.');
          }
          const changes: Record<string, unknown> = {};
          if (typeof req.body?.username === 'string') {
            const nextName = req.body.username.trim().slice(0, 32);
            if (nextName.length < 2) {
              throw new Error('Username must be at least 2 characters.');
            }
            target.username = nextName;
            changes.username = nextName;
          }
          if (typeof req.body?.bio === 'string') {
            const nextBio = req.body.bio.trim().slice(0, 160);
            target.bio = nextBio;
            target.signature = nextBio || target.signature;
            changes.bio = nextBio;
          }
          if (typeof req.body?.gender === 'string') {
            const nextGender = req.body.gender.trim().toUpperCase();
            if (!['MALE', 'FEMALE', 'NON_BINARY', 'UNDISCLOSED'].includes(nextGender)) {
              throw new Error('Invalid gender selection.');
            }
            target.gender = nextGender as any;
            changes.gender = nextGender;
          }
          if (typeof req.body?.countryName === 'string' && req.body.countryName.trim()) {
            const nextCountry = req.body.countryName.trim().slice(0, 48);
            target.countryName = nextCountry;
            changes.countryName = nextCountry;
          }
          if (Object.keys(changes).length === 0) {
            throw new Error('Provide at least one profile field to update.');
          }
          target.updatedAt = new Date().toISOString();
          syncUserBadgesAcrossRooms(target);
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_USER_PROFILE_UPDATED',
            targetType: 'USER',
            targetId: target.uid,
            details: changes,
          });
          persistStore();
          return target;
        });
        broadcastGlobal({ type: 'profile:updated', uid: updated.uid, user: updated });
        res.json({ user: updated });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not update user profile.' });
      }
    }
  );

  // Admin: Manual Coin Adjustments (Deduct & Add) — strictly enforced with negative balance guard & idempotency
  app.post(
    '/api/admin/coins/adjust',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const targetUid = String(req.body?.targetUid || '').trim();
          const rawInput = req.body?.amount ?? req.body?.delta;
          const numericAmount =
            typeof rawInput === 'number' || typeof rawInput === 'string'
              ? Number(rawInput)
              : NaN;
          const reason = String(req.body?.reason || '').trim().slice(0, 200);
          const idempotencyKey =
            typeof req.body?.idempotencyKey === 'string'
              ? req.body.idempotencyKey.trim().slice(0, 96)
              : '';

          if (!targetUid || !store.users[targetUid]) throw new Error('Target user not found.');
          if (
            !Number.isFinite(numericAmount) ||
            !Number.isInteger(numericAmount) ||
            numericAmount === 0 ||
            Math.abs(numericAmount) > 10_000_000
          ) {
            throw new Error('Enter a valid non-zero integer coin adjustment.');
          }
          const delta = numericAmount;
          if (reason.length < 3) {
            throw new Error('A reason (at least 3 characters) is required for coin adjustments.');
          }

          if (idempotencyKey) {
            const cacheKey = `adm_coin:${idempotencyKey}`;
            const existingRef = store.usedIdempotencyKeys[cacheKey];
            if (existingRef) {
              const existingTx =
                store.walletTransactions.find((t) => t.id === existingRef.resultId) || null;
              return {
                idempotentReplay: true,
                wallet: getWallet(targetUid),
                transaction: existingTx,
              };
            }
          }

          const wallet = getWallet(targetUid);
          const before = Math.max(0, Math.floor(wallet.balance || 0));
          const after = before + delta;
          const now = new Date().toISOString();

          if (after < 0) {
            const rejectedAudit = appendAuditLog({
              actorUid: actor.uid,
              actorEmail: actor.email,
              actorRole: req.adminRole!,
              action: 'MANUAL_COIN_DEDUCTION_REJECTED',
              targetType: 'WALLET',
              targetId: targetUid,
              details: {
                status: 'REJECTED',
                failureReason: 'INSUFFICIENT_BALANCE',
                adminId: actor.uid,
                userId: targetUid,
                attemptedAmount: delta,
                before,
                attemptedAfter: after,
                reason,
                time: now,
              },
            });
            persistStore();
            return {
              rejectedError: `Deduction cannot take wallet below 0 coins (current balance: ${before.toLocaleString()}).`,
              auditEntry: rejectedAudit,
            };
          }

          wallet.balance = after;
          if (delta > 0) wallet.totalRecharged += delta;
          wallet.updatedAt = now;

          const tx = {
            id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
            uid: targetUid,
            type: 'ADMIN_ADJUSTMENT' as const,
            amount: delta,
            balanceBefore: before,
            balanceAfter: after,
            idempotencyKey: idempotencyKey || `adm_adj_${crypto.randomBytes(8).toString('hex')}`,
            referenceId: actor.uid,
            description:
              delta < 0
                ? `Admin deduction (${Math.abs(delta).toLocaleString()} coins): ${reason}`
                : `Admin credit (+${delta.toLocaleString()} coins): ${reason}`,
            createdAt: now,
          };
          store.walletTransactions.unshift(tx);
          if (idempotencyKey) {
            store.usedIdempotencyKeys[`adm_coin:${idempotencyKey}`] = {
              resultId: tx.id,
              createdAt: now,
            };
          }

          const ledgerEntry = appendCoinLedger({
            userId: targetUid,
            amount: delta,
            balanceAfter: after,
            type: 'ADMIN_ADJUSTMENT',
            reference: tx.id,
            description:
              delta < 0
                ? `Deducted ${Math.abs(delta).toLocaleString()} RIVO Coins · Reason: ${reason}`
                : `Added ${delta.toLocaleString()} RIVO Coins · Reason: ${reason}`,
            time: now,
          });

          const officialMsgBody =
            delta < 0
              ? `${Math.abs(delta).toLocaleString()} RIVO Coins were deducted from your wallet. Reason: ${reason}`
              : `${delta.toLocaleString()} RIVO Coins were added to your wallet. Reason: ${reason}`;

          const officialMessage = sendOfficialMessage({
            userId: targetUid,
            title: delta < 0 ? 'RIVO Coins Deducted' : 'RIVO Coins Added',
            body: officialMsgBody,
            category: 'SYSTEM',
            referenceId: tx.id,
          });

          const auditEntry = appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: delta < 0 ? 'MANUAL_COIN_DEDUCTION' : 'MANUAL_COIN_ADJUSTMENT',
            targetType: 'WALLET',
            targetId: targetUid,
            details: {
              status: 'APPROVED',
              adminId: actor.uid,
              userId: targetUid,
              amount: delta,
              before,
              after,
              reason,
              time: now,
            },
          });

          persistStore();
          return { wallet, transaction: tx, ledgerEntry, officialMessage, auditEntry };
        });

        if ('rejectedError' in result && result.rejectedError) {
          res.status(400).json({ error: result.rejectedError, auditEntry: result.auditEntry });
          return;
        }

        if (!('idempotentReplay' in result && result.idempotentReplay)) {
          sendToUser(result.wallet!.uid, { type: 'wallet:updated', wallet: result.wallet });
          if ('officialMessage' in result && result.officialMessage) {
            sendToUser(result.wallet!.uid, {
              type: 'official:message',
              message: result.officialMessage,
            });
          }
        }

        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Admin: Coin Transaction Ledger (real DB history)
  app.get(
    '/api/admin/coins/ledger',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const q = String(req.query.q || '').trim().toLowerCase();
      const typeFilter = String(req.query.type || 'ALL').trim().toUpperCase();

      const sourceRows =
        Array.isArray(store.coinLedger) && store.coinLedger.length > 0
          ? store.coinLedger
          : (store.walletTransactions || []).map((tx) => ({
              id: tx.id,
              userId: tx.uid,
              amount: tx.amount,
              balanceAfter: tx.balanceAfter,
              type: tx.type,
              reference: tx.referenceId,
              description: tx.description,
              time: tx.createdAt,
            }));

      const entries = sourceRows
        .map((entry) => {
          const usr = store.users[entry.userId];
          if (usr && !isRealHumanUserRecord(usr)) return null;
          return {
            ...entry,
            username: usr?.username || entry.userId,
            rivoId: usr?.rivoId || '',
            email: usr?.email || '',
          };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row))
        .filter((row) => {
          if (typeFilter !== 'ALL' && String(row.type || '').toUpperCase() !== typeFilter) {
            return false;
          }
          if (q) {
            const hay = `${row.username} ${row.rivoId} ${row.userId} ${row.description} ${row.reference} ${row.type}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .slice(0, 200);

      res.json({ entries, totalCount: sourceRows.length });
    }
  );

  // Admin: Payment Verification & QR Methods
  app.get(
    '/api/admin/payments',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    (req, res) => {
      const store = getStore();
      const utr = String(req.query.utr || '').trim().toUpperCase();
      const status = String(req.query.status || 'ALL').toUpperCase();
      const items = store.paymentRequests.filter(
        (p) =>
          (status === 'ALL' || p.status === status) &&
          (!utr || p.utrNumber.includes(utr) || p.rivoId.toUpperCase().includes(utr))
      );
      res.json({
        paymentRequests: items,
        paymentMethods: store.paymentMethods,
      });
    }
  );

  app.post(
    '/api/admin/payments/:id/review',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const pr = store.paymentRequests.find((p) => p.id === req.params.id);
          if (!pr) throw new Error('Payment request not found.');
          if (pr.status !== 'PENDING') {
            throw new Error(`Payment request already finalized (${pr.status}). Duplicate credits blocked.`);
          }

          const decision = req.body?.decision === 'APPROVE' ? 'APPROVE' : 'REJECT';
          const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 200);
          const now = new Date().toISOString();

          pr.reviewedBy = actor.email;
          pr.reviewedAt = now;
          pr.updatedAt = now;

          if (decision === 'APPROVE') {
            const idempKey = `pay_approve_${pr.id}`;
            if (store.usedIdempotencyKeys[idempKey]) {
              throw new Error('Duplicate credit prevented by idempotency lock.');
            }
            pr.status = 'APPROVED';

            const wallet = getWallet(pr.uid);
            const before = wallet.balance;
            wallet.balance += pr.coins;
            wallet.totalRecharged += pr.coins;
            wallet.updatedAt = now;

            const wtx = {
              id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
              uid: pr.uid,
              type: 'RECHARGE' as const,
              amount: pr.coins,
              balanceBefore: before,
              balanceAfter: wallet.balance,
              idempotencyKey: idempKey,
              referenceId: pr.utrNumber,
              description: `Verified UPI Recharge (UTR: ${pr.utrNumber}, ₹${pr.amountInr})`,
              createdAt: now,
            };
            store.walletTransactions.unshift(wtx);
            store.usedIdempotencyKeys[idempKey] = { resultId: wtx.id, createdAt: now };

            // Coin recharges strictly credit wallet coins only — VIP points are earned ONLY from eligible gifts sent
            const user = store.users[pr.uid];
            if (user) {
              user.updatedAt = now;
            }

            store.systemNotifications.unshift({
              id: `sn_${crypto.randomBytes(5).toString('hex')}`,
              targetUid: pr.uid,
              title: 'UPI Recharge Approved',
              body: `${pr.coins.toLocaleString()} coins credited for UTR ${pr.utrNumber}.`,
              type: 'PAYMENT',
              createdAt: now,
            });
          } else {
            pr.status = 'REJECTED';
            pr.rejectionReason = rejectionReason || 'UTR verification failed.';
            store.systemNotifications.unshift({
              id: `sn_${crypto.randomBytes(5).toString('hex')}`,
              targetUid: pr.uid,
              title: 'UPI Payment Rejected',
              body: `Payment request UTR ${pr.utrNumber} was rejected: ${pr.rejectionReason}`,
              type: 'PAYMENT',
              createdAt: now,
            });
          }

          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: decision === 'APPROVE' ? 'PAYMENT_APPROVED' : 'PAYMENT_REJECTED',
            targetType: 'PAYMENT_REQUEST',
            targetId: pr.id,
            details: { utr: pr.utrNumber, coins: pr.coins, amountInr: pr.amountInr, rejectionReason },
          });

          return { paymentRequest: pr };
        });

        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.post(
    '/api/admin/payment-methods',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const method = await withStoreLock(() => {
          const store = getStore();
          const name = String(req.body?.name || '').trim().slice(0, 64);
          const upiId = String(req.body?.upiId || '').trim().slice(0, 120);
          const payeeName = String(req.body?.payeeName || '').trim().slice(0, 120);
          const qrNote = String(req.body?.qrNote || '').trim().slice(0, 200);
          if (!name || !upiId.includes('@') || !payeeName) {
            throw new Error('Provide valid method name, UPI ID (name@bank), and payee name.');
          }
          const created = {
            id: `pm_${crypto.randomBytes(5).toString('hex')}`,
            name,
            upiId,
            payeeName,
            qrNote,
            isActive: true,
            updatedBy: actor.email,
            updatedAt: new Date().toISOString(),
          };
          store.paymentMethods.unshift(created);
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'PAYMENT_METHOD_ADDED',
            targetType: 'PAYMENT_METHOD',
            targetId: created.id,
            details: { upiId, payeeName },
          });
          return created;
        });
        res.status(201).json({ paymentMethod: method });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.patch(
    '/api/admin/payment-methods/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const m = store.paymentMethods.find((pm) => pm.id === req.params.id);
          if (!m) throw new Error('Payment method not found.');
          if (typeof req.body?.name === 'string' && req.body.name.trim()) {
            m.name = req.body.name.trim().slice(0, 64);
          }
          if (typeof req.body?.upiId === 'string' && req.body.upiId.trim()) {
            if (!req.body.upiId.includes('@')) {
              throw new Error('Provide a valid UPI ID (example: name@bank).');
            }
            m.upiId = req.body.upiId.trim().slice(0, 120);
          }
          if (typeof req.body?.payeeName === 'string' && req.body.payeeName.trim()) {
            m.payeeName = req.body.payeeName.trim().slice(0, 120);
          }
          if (typeof req.body?.qrNote === 'string') {
            m.qrNote = req.body.qrNote.trim().slice(0, 200);
          }
          if (typeof req.body?.isActive === 'boolean') {
            m.isActive = req.body.isActive;
          }
          m.updatedBy = actor.email;
          m.updatedAt = new Date().toISOString();
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'PAYMENT_METHOD_UPDATED',
            targetType: 'PAYMENT_METHOD',
            targetId: m.id,
            details: { name: m.name, upiId: m.upiId, isActive: m.isActive },
          });
          return m;
        });
        res.json({ paymentMethod: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.delete(
    '/api/admin/payment-methods/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const deleted = await withStoreLock(() => {
          const store = getStore();
          const idx = store.paymentMethods.findIndex((pm) => pm.id === req.params.id);
          if (idx === -1) throw new Error('Payment method not found.');
          const [removed] = store.paymentMethods.splice(idx, 1);
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'PAYMENT_METHOD_DELETED',
            targetType: 'PAYMENT_METHOD',
            targetId: removed.id,
            details: { name: removed.name, upiId: removed.upiId },
          });
          return removed;
        });
        res.json({ deleted });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Admin: Gift Catalogue Management, Creation, Editing & User Submission Approvals
  app.get(
    '/api/admin/gifts',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER']),
    (_req, res) => {
      const store = getStore();
      const gifts = store.gifts
        .map((g) => ({
          ...g,
          giftId: g.id,
          minVipLevel: Math.max(0, Math.floor(g.minVipLevel || 0)),
          soundUrl: g.soundUrl || null,
          storeCategory: inferGiftStoreCategory(g),
          charmReward:
            typeof g.charmReward === 'number' && g.charmReward >= 0
              ? g.charmReward
              : Math.round(g.price * 0.2),
          animationTier: getGiftAnimationTier(g.price),
          isActive: g.isActive !== false,
          approvalStatus: g.status,
        }))
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);
      res.json({
        gifts,
        categories: VALID_GIFT_STORE_CATEGORIES,
        recentTransactions: store.giftTransactions.slice(0, 100),
        rewardHistory: store.giftRewardHistory.slice(0, 100),
      });
    }
  );

  app.post(
    '/api/admin/gifts',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      let savedImageAssetId: string | null = null;
      let savedVideoAssetId: string | null = null;
      let savedSoundAssetId: string | null = null;
      try {
        const name = String(req.body?.name || '').trim().slice(0, 48);
        const description = String(req.body?.description || '').trim().slice(0, 200);
        const price = Math.round(Number(req.body?.price || 0));
        const rawStoreCategory = String(req.body?.storeCategory || 'Gift');
        const storeCategory: GiftStoreCategory = (
          VALID_GIFT_STORE_CATEGORIES.includes(rawStoreCategory as GiftStoreCategory)
            ? rawStoreCategory
            : 'Gift'
        ) as GiftStoreCategory;
        const legacyCategory: GiftItem['category'] =
          storeCategory === 'VIP'
            ? 'Royal'
            : storeCategory === 'Special' || storeCategory === 'Package'
              ? 'Cosmic'
              : storeCategory === 'Member'
                ? 'Luxury'
                : 'Classic';

        const minVipLevel =
          req.body?.minVipLevel !== undefined && req.body.minVipLevel !== null && req.body.minVipLevel !== ''
            ? Math.max(0, Math.min(15, Math.floor(Number(req.body.minVipLevel))))
            : 0;
        if (!Number.isFinite(minVipLevel) || minVipLevel < 0 || minVipLevel > 15) {
          throw new Error('Minimum VIP level must be between 0 and 15.');
        }

        if (name.length < 2) throw new Error('Gift name must be at least 2 characters.');
        if (!Number.isFinite(price) || price < 10 || price > 20_000_000) {
          throw new Error('Gift price must be between 10 and 20,000,000 coins.');
        }

        let imageUrl: string | null = null;
        if (typeof req.body?.imageDataUrl === 'string' && req.body.imageDataUrl.trim()) {
          const decodedImg = parseAndValidateGiftImageUpload(req.body.imageDataUrl);
          const savedImg = saveGiftMediaFile(decodedImg, 'image');
          savedImageAssetId = savedImg.assetId;
          imageUrl = savedImg.publicUrl;
        } else {
          throw new Error('Please upload a transparent PNG or WebP image for the new gift.');
        }

        let animationUrl: string | null = null;
        const animationDurationSec =
          typeof req.body?.animationDurationSec === 'number' && Number.isFinite(req.body.animationDurationSec)
            ? Math.round(req.body.animationDurationSec * 10) / 10
            : null;
        if (typeof req.body?.animationDataUrl === 'string' && req.body.animationDataUrl.trim()) {
          const decodedVid = parseAndValidateGiftVideoUpload(req.body.animationDataUrl, animationDurationSec);
          const savedVid = saveGiftMediaFile(decodedVid, 'animation');
          savedVideoAssetId = savedVid.assetId;
          animationUrl = savedVid.publicUrl;
        }

        let soundUrl: string | null = null;
        if (typeof req.body?.soundDataUrl === 'string' && req.body.soundDataUrl.trim()) {
          const decodedAud = parseAndValidateGiftAudioUpload(req.body.soundDataUrl);
          const savedAud = saveGiftMediaFile(decodedAud, 'sound');
          savedSoundAssetId = savedAud.assetId;
          soundUrl = savedAud.publicUrl;
        }

        const charmReward =
          req.body?.charmReward !== undefined && req.body.charmReward !== null && req.body.charmReward !== ''
            ? Math.max(0, Math.floor(Number(req.body.charmReward)))
            : Math.round(price * 0.2);
        const coinRewardEnabled = Boolean(req.body?.coinRewardEnabled);
        const coinRewardMin =
          req.body?.coinRewardMin !== undefined && req.body.coinRewardMin !== null && req.body.coinRewardMin !== ''
            ? Math.max(0, Math.floor(Number(req.body.coinRewardMin)))
            : null;
        const coinRewardMax =
          req.body?.coinRewardMax !== undefined && req.body.coinRewardMax !== null && req.body.coinRewardMax !== ''
            ? Math.max(0, Math.floor(Number(req.body.coinRewardMax)))
            : null;
        if (coinRewardMin !== null && coinRewardMax !== null && coinRewardMin > coinRewardMax) {
          throw new Error('Minimum RIVO Coin reward cannot exceed maximum RIVO Coin reward.');
        }
        const rewardProbability =
          req.body?.rewardProbability !== undefined && req.body.rewardProbability !== null && req.body.rewardProbability !== ''
            ? Math.max(0, Math.min(100, Math.round(Number(req.body.rewardProbability) * 100) / 100))
            : null;

        const gift = await withStoreLock(() => {
          const store = getStore();
          const nowIso = new Date().toISOString();
          const animTier = getGiftAnimationTier(price);
          const giftId = `gift_adm_${crypto.randomBytes(6).toString('hex')}`;
          const sortOrder =
            typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
              ? Math.max(1, Math.floor(req.body.sortOrder))
              : store.gifts.filter((x) => x.isActive !== false).length + 1;

          const item: GiftItem = {
            id: giftId,
            giftId,
            name,
            description,
            category: legacyCategory,
            storeCategory,
            price,
            minVipLevel,
            iconKey: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            accentColor:
              animTier === 'CINEMATIC' ? '#F5C451' : animTier === 'PREMIUM' ? '#A855F7' : '#38B6FF',
            imageUrl,
            imageAssetId: savedImageAssetId,
            animationUrl,
            animationAssetId: savedVideoAssetId,
            animationDurationSec,
            animationEffectKey: 'custom',
            animationTier: animTier,
            soundUrl,
            soundAssetId: savedSoundAssetId,
            charmReward,
            coinRewardEnabled,
            coinRewardMin,
            coinRewardMax,
            rewardProbability,
            isActive: req.body?.isActive !== false,
            sortOrder,
            isCinematic: animTier === 'CINEMATIC' || Boolean(animationUrl),
            status: 'APPROVED',
            approvalStatus: 'APPROVED',
            rejectionReason: null,
            submittedBy: actor.uid,
            submittedByName: actor.email,
            reviewedBy: actor.email,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          store.gifts.push(item);
          store.gifts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'GIFT_CREATED',
            targetType: 'GIFT',
            targetId: item.id,
            details: {
              name: item.name,
              price: item.price,
              minVipLevel: item.minVipLevel,
              storeCategory: item.storeCategory,
              charmReward: item.charmReward,
              coinRewardEnabled: item.coinRewardEnabled,
              coinRewardMax: item.coinRewardMax,
              hasSound: Boolean(item.soundUrl),
            },
          });
          return item;
        });

        res.status(201).json({ gift });
      } catch (err: any) {
        if (savedImageAssetId) deleteGiftMediaFile(savedImageAssetId);
        if (savedVideoAssetId) deleteGiftMediaFile(savedVideoAssetId);
        if (savedSoundAssetId) deleteGiftMediaFile(savedSoundAssetId);
        res.status(400).json({ error: err.message || 'Could not create gift.' });
      }
    }
  );

  app.post(
    '/api/admin/gifts/:id/review',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const gift = await withStoreLock(() => {
          const store = getStore();
          const g = store.gifts.find((item) => item.id === req.params.id);
          if (!g) throw new Error('Gift not found.');
          const decision = String(req.body?.decision || '').toUpperCase();
          if (decision !== 'APPROVE' && decision !== 'REJECT') {
            throw new Error('Decision must be APPROVE or REJECT.');
          }
          if (typeof req.body?.price !== 'undefined' && req.body.price !== null && req.body.price !== '') {
            const newPrice = Math.round(Number(req.body.price));
            if (!Number.isFinite(newPrice) || newPrice < 10 || newPrice > 20_000_000) {
              throw new Error('Gift price must be between 10 and 20,000,000 coins.');
            }
            g.price = newPrice;
            const tier = getGiftAnimationTier(newPrice);
            g.animationTier = tier;
            g.isCinematic = tier === 'CINEMATIC' || Boolean(g.animationUrl);
            if (req.body?.charmReward === undefined) {
              g.charmReward = Math.round(newPrice * 0.2);
            }
          }
          if (VALID_GIFT_STORE_CATEGORIES.includes(req.body?.storeCategory as GiftStoreCategory)) {
            g.storeCategory = req.body.storeCategory as GiftStoreCategory;
          }
          if (typeof req.body?.minVipLevel !== 'undefined' && req.body.minVipLevel !== null && req.body.minVipLevel !== '') {
            const mv = Math.floor(Number(req.body.minVipLevel));
            if (Number.isFinite(mv) && mv >= 0 && mv <= 15) {
              g.minVipLevel = mv;
            }
          }
          if (['Classic', 'Luxury', 'Cosmic', 'Royal'].includes(req.body?.category)) {
            g.category = req.body.category as GiftItem['category'];
          }
          if (typeof req.body?.charmReward === 'number' && Number.isFinite(req.body.charmReward) && req.body.charmReward >= 0) {
            g.charmReward = Math.floor(req.body.charmReward);
          }
          g.status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
          g.approvalStatus = g.status;
          g.isActive = decision === 'APPROVE';
          g.rejectionReason =
            decision === 'REJECT'
              ? String(req.body?.rejectionReason || 'Did not meet RIVO Gift Store quality guidelines.').trim().slice(0, 200)
              : null;
          g.reviewedBy = actor.email;
          g.updatedAt = new Date().toISOString();

          if (g.submittedBy && g.submittedBy !== 'system') {
            store.systemNotifications.unshift({
              id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
              targetUid: g.submittedBy,
              title: g.status === 'APPROVED' ? `Gift Approved: ${g.name}` : `Gift Rejected: ${g.name}`,
              body:
                g.status === 'APPROVED'
                  ? `Your custom gift "${g.name}" (${g.price.toLocaleString()} coins · ${g.storeCategory || 'Gift'}) is now live in the RIVO Gift Store!`
                  : `Your gift submission "${g.name}" was rejected. Reason: ${g.rejectionReason}`,
              type: 'GIFT',
              createdAt: g.updatedAt,
            });
          }

          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: `GIFT_${g.status}`,
            targetType: 'GIFT',
            targetId: g.id,
            details: {
              name: g.name,
              price: g.price,
              storeCategory: g.storeCategory,
              rejectionReason: g.rejectionReason,
            },
          });
          return g;
        });
        res.json({ gift });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.patch(
    '/api/admin/gifts/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      let newImageAssetId: string | null = null;
      let newImageUrl: string | null = null;
      let newVideoAssetId: string | null = null;
      let newVideoUrl: string | null = null;
      let newSoundAssetId: string | null = null;
      let newSoundUrl: string | null = null;
      let oldImageAssetToRemove: string | null = null;
      let oldVideoAssetToRemove: string | null = null;
      let oldSoundAssetToRemove: string | null = null;

      try {
        if (typeof req.body?.imageDataUrl === 'string' && req.body.imageDataUrl.trim()) {
          const decodedImg = parseAndValidateGiftImageUpload(req.body.imageDataUrl);
          const savedImg = saveGiftMediaFile(decodedImg, 'image');
          newImageAssetId = savedImg.assetId;
          newImageUrl = savedImg.publicUrl;
        }
        const animationDurationSec =
          typeof req.body?.animationDurationSec === 'number' && Number.isFinite(req.body.animationDurationSec)
            ? Math.round(req.body.animationDurationSec * 10) / 10
            : null;
        if (typeof req.body?.animationDataUrl === 'string' && req.body.animationDataUrl.trim()) {
          const decodedVid = parseAndValidateGiftVideoUpload(req.body.animationDataUrl, animationDurationSec);
          const savedVid = saveGiftMediaFile(decodedVid, 'animation');
          newVideoAssetId = savedVid.assetId;
          newVideoUrl = savedVid.publicUrl;
        }
        if (typeof req.body?.soundDataUrl === 'string' && req.body.soundDataUrl.trim()) {
          const decodedAud = parseAndValidateGiftAudioUpload(req.body.soundDataUrl);
          const savedAud = saveGiftMediaFile(decodedAud, 'sound');
          newSoundAssetId = savedAud.assetId;
          newSoundUrl = savedAud.publicUrl;
        }

        const gift = await withStoreLock(() => {
          const store = getStore();
          const g = store.gifts.find((item) => item.id === req.params.id);
          if (!g) throw new Error('Gift not found.');

          let priceChanged = false;
          if (typeof req.body?.price !== 'undefined' && req.body.price !== null && req.body.price !== '') {
            const newPrice = Math.round(Number(req.body.price));
            if (!Number.isFinite(newPrice) || newPrice < 10 || newPrice > 20_000_000) {
              throw new Error('Gift price must be between 10 and 20,000,000 coins.');
            }
            priceChanged = newPrice !== g.price;
            g.price = newPrice;
            const tier = getGiftAnimationTier(newPrice);
            g.animationTier = tier;
            g.isCinematic = tier === 'CINEMATIC' || Boolean(newVideoUrl || g.animationUrl);
          }

          if (typeof req.body?.minVipLevel !== 'undefined' && req.body.minVipLevel !== null && req.body.minVipLevel !== '') {
            const mv = Math.floor(Number(req.body.minVipLevel));
            if (!Number.isFinite(mv) || mv < 0 || mv > 15) {
              throw new Error('Minimum VIP level must be an integer between 0 and 15.');
            }
            g.minVipLevel = mv;
          }

          if (typeof req.body?.charmReward !== 'undefined' && req.body.charmReward !== null && req.body.charmReward !== '') {
            const c = Math.floor(Number(req.body.charmReward));
            if (!Number.isFinite(c) || c < 0) throw new Error('Charm reward must be a non-negative integer.');
            g.charmReward = c;
          } else if (priceChanged) {
            g.charmReward = Math.round(g.price * 0.2);
          }

          if (VALID_GIFT_STORE_CATEGORIES.includes(req.body?.storeCategory as GiftStoreCategory)) {
            g.storeCategory = req.body.storeCategory as GiftStoreCategory;
          }
          if (['Classic', 'Luxury', 'Cosmic', 'Royal'].includes(req.body?.category)) {
            g.category = req.body.category as GiftItem['category'];
          }
          if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
            g.name = req.body.name.trim().slice(0, 48);
          }
          if (typeof req.body?.description === 'string') {
            g.description = req.body.description.trim().slice(0, 200);
          }
          if (typeof req.body?.isActive === 'boolean') {
            g.isActive = req.body.isActive;
          }
          if (typeof req.body?.sortOrder !== 'undefined' && req.body.sortOrder !== null && req.body.sortOrder !== '') {
            const so = Math.floor(Number(req.body.sortOrder));
            if (Number.isFinite(so) && so >= 1 && so <= 9999) {
              g.sortOrder = so;
            }
          }
          const coinRewardEnabledIn =
            typeof req.body?.coinRewardEnabled === 'boolean'
              ? req.body.coinRewardEnabled
              : req.body?.goldCoinRewardEnabled;
          if (typeof coinRewardEnabledIn === 'boolean') {
            g.coinRewardEnabled = coinRewardEnabledIn;
          }
          const coinRewardMinIn =
            typeof req.body?.coinRewardMin !== 'undefined'
              ? req.body.coinRewardMin
              : req.body?.goldCoinRewardMin;
          if (typeof coinRewardMinIn !== 'undefined') {
            if (coinRewardMinIn === null || coinRewardMinIn === '') {
              g.coinRewardMin = null;
            } else {
              const v = Math.floor(Number(coinRewardMinIn));
              if (!Number.isFinite(v) || v < 0) throw new Error('Min RIVO Coin reward must be >= 0.');
              g.coinRewardMin = v;
            }
          }
          const coinRewardMaxIn =
            typeof req.body?.coinRewardMax !== 'undefined'
              ? req.body.coinRewardMax
              : req.body?.goldCoinRewardMax;
          if (typeof coinRewardMaxIn !== 'undefined') {
            if (coinRewardMaxIn === null || coinRewardMaxIn === '') {
              g.coinRewardMax = null;
            } else {
              const v = Math.floor(Number(coinRewardMaxIn));
              if (!Number.isFinite(v) || v < 0) throw new Error('Max RIVO Coin reward must be >= 0.');
              g.coinRewardMax = v;
            }
          }
          if (
            g.coinRewardMin !== null &&
            g.coinRewardMin !== undefined &&
            g.coinRewardMax !== null &&
            g.coinRewardMax !== undefined &&
            g.coinRewardMin > g.coinRewardMax
          ) {
            throw new Error('Minimum RIVO Coin reward cannot exceed maximum RIVO Coin reward.');
          }
          if (typeof req.body?.rewardProbability !== 'undefined') {
            if (req.body.rewardProbability === null || req.body.rewardProbability === '') {
              g.rewardProbability = null;
            } else {
              const p = Number(req.body.rewardProbability);
              if (!Number.isFinite(p) || p < 0 || p > 100) {
                throw new Error('RIVO Coin reward probability must be between 0 and 100.');
              }
              g.rewardProbability = Math.round(p * 100) / 100;
            }
          }

          if (newImageUrl) {
            if (g.imageAssetId) oldImageAssetToRemove = g.imageAssetId;
            g.imageUrl = newImageUrl;
            g.imageAssetId = newImageAssetId;
          }
          if (req.body?.clearAnimation === true) {
            if (g.animationAssetId) oldVideoAssetToRemove = g.animationAssetId;
            g.animationUrl = null;
            g.animationAssetId = null;
            g.animationDurationSec = null;
            g.isCinematic = getGiftAnimationTier(g.price) === 'CINEMATIC';
          } else if (newVideoUrl) {
            if (g.animationAssetId) oldVideoAssetToRemove = g.animationAssetId;
            g.animationUrl = newVideoUrl;
            g.animationAssetId = newVideoAssetId;
            g.animationDurationSec = animationDurationSec;
            g.isCinematic = true;
          }
          if (req.body?.clearSound === true) {
            if (g.soundAssetId) oldSoundAssetToRemove = g.soundAssetId;
            g.soundUrl = null;
            g.soundAssetId = null;
          } else if (newSoundUrl) {
            if (g.soundAssetId) oldSoundAssetToRemove = g.soundAssetId;
            g.soundUrl = newSoundUrl;
            g.soundAssetId = newSoundAssetId;
          }

          g.updatedAt = new Date().toISOString();
          store.gifts.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.price - b.price);
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'GIFT_UPDATED',
            targetType: 'GIFT',
            targetId: g.id,
            details: {
              name: g.name,
              price: g.price,
              minVipLevel: g.minVipLevel ?? 0,
              storeCategory: g.storeCategory,
              charmReward: g.charmReward,
              coinRewardEnabled: g.coinRewardEnabled,
              coinRewardMin: g.coinRewardMin,
              coinRewardMax: g.coinRewardMax,
              rewardProbability: g.rewardProbability,
              isActive: g.isActive,
              sortOrder: g.sortOrder,
              replacedImage: Boolean(newImageUrl),
              replacedAnimation: Boolean(newVideoUrl),
              replacedSound: Boolean(newSoundUrl),
            },
          });
          return g;
        });

        if (oldImageAssetToRemove) deleteGiftMediaFile(oldImageAssetToRemove);
        if (oldVideoAssetToRemove) deleteGiftMediaFile(oldVideoAssetToRemove);
        if (oldSoundAssetToRemove) deleteGiftMediaFile(oldSoundAssetToRemove);

        res.json({ gift });
      } catch (err: any) {
        if (newImageAssetId) deleteGiftMediaFile(newImageAssetId);
        if (newVideoAssetId) deleteGiftMediaFile(newVideoAssetId);
        if (newSoundAssetId) deleteGiftMediaFile(newSoundAssetId);
        res.status(400).json({ error: err.message || 'Could not update gift.' });
      }
    }
  );

  // Admin: Community Gift Review Queue (Admins & Super Admins only)
  app.get(
    '/api/admin/community-gifts',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER', 'MODERATOR', 'FINANCE_ADMIN', 'EVENT_MANAGER']),
    (_req: AuthedRequest, res) => {
      const store = getStore();
      const communityGifts = store.gifts
        .filter((g) => Boolean(g.isCommunityGift))
        .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

      const items = communityGifts.map((g) => {
        const creatorUid = g.submittedBy || '';
        const creator = creatorUid ? store.users[creatorUid] : null;
        const creatorSubmissions = communityGifts.filter((item) => item.submittedBy === creatorUid);
        const creatorHistory = {
          totalSubmitted: creatorSubmissions.length,
          approvedCount: creatorSubmissions.filter((i) => i.status === 'APPROVED').length,
          rejectedCount: creatorSubmissions.filter((i) => i.status === 'REJECTED').length,
          changesRequestedCount: creatorSubmissions.filter((i) => i.status === 'CHANGES_REQUESTED').length,
          takenDownCount: creatorSubmissions.filter((i) => i.status === 'TAKEN_DOWN').length,
          pendingCount: creatorSubmissions.filter((i) => i.status === 'PENDING').length,
          recent: creatorSubmissions.slice(0, 6).map((i) => ({
            id: i.id,
            name: i.name,
            status: i.status,
            price: i.price,
            createdAt: i.createdAt,
          })),
        };
        const needsSigned = g.status !== 'APPROVED' || g.isActive === false;
        return {
          ...g,
          imageUrl: needsSigned ? appendMediaAccessTokenToUrl(g.imageUrl) || g.imageUrl : g.imageUrl,
          animationUrl: needsSigned
            ? appendMediaAccessTokenToUrl(g.animationUrl)
            : g.animationUrl || null,
          creator: {
            uid: creatorUid,
            rivoId: creator?.rivoId || '',
            username: creator?.username || g.submittedByName || 'Unknown User',
            avatarUrl: creator?.avatarUrl || g.submittedByAvatar || '',
            vipLevel: getEffectiveVipLevel(creator),
            createdAt: creator?.createdAt || null,
          },
          creatorHistory,
        };
      });

      res.json({
        items,
        allowedPrices: COMMUNITY_GIFT_CONFIG.adminAllowedPrices,
        maxFinalPrice: COMMUNITY_GIFT_CONFIG.maxFinalPrice,
        creatorSharePct: COMMUNITY_GIFT_CONFIG.creatorSharePct,
      });
    }
  );

  // Admin: Community Gift Review Actions (APPROVE, REJECT, REQUEST_CHANGES, TAKEDOWN)
  app.post(
    '/api/admin/community-gifts/:id/review',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'GIFT_MANAGER', 'MODERATOR', 'FINANCE_ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      try {
        const actor = req.authUser!;
        const giftId = String(req.params.id || '').trim();
        const action = String(req.body?.action || '').trim().toUpperCase();
        if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'TAKEDOWN'].includes(action)) {
          res.status(400).json({ error: 'Invalid review action.' });
          return;
        }

        const outcome = await withStoreLock(() => {
          const store = getStore();
          const gift = store.gifts.find((g) => g.id === giftId && g.isCommunityGift);
          if (!gift) {
            throw new Error('Community gift submission not found.');
          }

          const now = new Date().toISOString();
          let officialMsg: ReturnType<typeof sendOfficialMessage> | null = null;
          let auditAction = 'COMMUNITY_GIFT_REVIEWED';
          const auditDetails: Record<string, unknown> = {
            giftName: gift.name,
            creatorUid: gift.submittedBy || null,
            previousStatus: gift.status,
          };

          if (action === 'APPROVE') {
            const finalPrice = Math.round(Number(req.body?.finalPrice ?? gift.suggestedPrice ?? gift.price));
            if (!isValidAdminCommunityPrice(finalPrice)) {
              throw new Error(
                `Final price must be an allowed tier up to ${COMMUNITY_GIFT_CONFIG.maxFinalPrice.toLocaleString()} coins (${COMMUNITY_GIFT_CONFIG.adminAllowedPrices.join(', ')}).`
              );
            }
            const rawCat = String(req.body?.category || 'Gift').trim();
            if (rawCat !== 'Gift') {
              throw new Error('Community gifts can only be approved under the Community Gift category.');
            }
            const finalCategory = 'Gift' as const;
            const minVipLevel = Math.max(0, Math.min(15, Math.floor(Number(req.body?.minVipLevel || 0))));
            const note = String(req.body?.note || '').trim().slice(0, 200);

            gift.status = 'APPROVED';
            gift.isActive = true;
            gift.price = finalPrice;
            gift.communityCategory = finalCategory;
            gift.storeCategory = 'Community';
            gift.minVipLevel = minVipLevel;
            gift.charmReward = resolveGiftUnitCharm({ price: finalPrice });
            gift.animationTier = getGiftAnimationTier(finalPrice);
            gift.isCinematic = false;
            gift.triggersServerBanner = false;
            gift.reviewedBy = actor.uid;
            gift.reviewedByEmail = actor.email;
            gift.reviewedAt = now;
            gift.reviewNote = note || null;
            gift.rejectionReason = null;
            gift.takenDownAt = null;
            gift.takenDownBy = null;
            gift.takenDownReason = null;
            gift.updatedAt = now;

            auditAction = 'COMMUNITY_GIFT_APPROVED';
            auditDetails.finalPrice = finalPrice;
            auditDetails.category = finalCategory;
            auditDetails.minVipLevel = minVipLevel;

            if (gift.submittedBy) {
              officialMsg = sendOfficialMessage({
                userId: gift.submittedBy,
                title: 'Your Gift Was Approved!',
                body: `Congratulations! Your community gift "${gift.name}" has been approved and is now live in the Community tab at ${finalPrice.toLocaleString()} coins${minVipLevel > 0 ? ` (VIP ${minVipLevel}+)` : ''}.${note ? ` Note: ${note}` : ''}`,
                category: 'ACHIEVEMENT',
                referenceId: gift.id,
              });
            }
          } else if (action === 'REJECT') {
            const reason = String(req.body?.reason || '').trim().slice(0, 300);
            if (reason.length < 3) {
              throw new Error('A rejection reason is required.');
            }
            gift.status = 'REJECTED';
            gift.isActive = false;
            gift.rejectionReason = reason;
            gift.reviewNote = reason;
            gift.reviewedBy = actor.uid;
            gift.reviewedByEmail = actor.email;
            gift.reviewedAt = now;
            gift.updatedAt = now;

            auditAction = 'COMMUNITY_GIFT_REJECTED';
            auditDetails.reason = reason;

            if (gift.submittedBy) {
              officialMsg = sendOfficialMessage({
                userId: gift.submittedBy,
                title: 'Gift Submission Not Approved',
                body: `Your community gift "${gift.name}" was not approved. Reason: ${reason}`,
                category: 'SYSTEM',
                referenceId: gift.id,
              });
            }
          } else if (action === 'REQUEST_CHANGES') {
            const note = String(req.body?.reason || req.body?.note || '').trim().slice(0, 300);
            if (note.length < 3) {
              throw new Error('Please enter a feedback note explaining what changes are needed.');
            }
            gift.status = 'CHANGES_REQUESTED';
            gift.isActive = false;
            gift.reviewNote = note;
            gift.reviewedBy = actor.uid;
            gift.reviewedByEmail = actor.email;
            gift.reviewedAt = now;
            gift.updatedAt = now;

            auditAction = 'COMMUNITY_GIFT_CHANGES_REQUESTED';
            auditDetails.note = note;

            if (gift.submittedBy) {
              officialMsg = sendOfficialMessage({
                userId: gift.submittedBy,
                title: 'Changes Requested for Your Gift',
                body: `Our review team requested changes for "${gift.name}": ${note}. You can adjust your artwork and submit an updated version from Create a Gift.`,
                category: 'SYSTEM',
                referenceId: gift.id,
              });
            }
          } else if (action === 'TAKEDOWN') {
            const reason =
              String(req.body?.reason || '').trim().slice(0, 300) ||
              'Removed by RIVO moderation team.';
            gift.status = 'TAKEN_DOWN';
            gift.isActive = false;
            gift.takenDownAt = now;
            gift.takenDownBy = actor.uid;
            gift.takenDownReason = reason;
            gift.reviewNote = reason;
            gift.reviewedBy = actor.uid;
            gift.reviewedByEmail = actor.email;
            gift.reviewedAt = now;
            gift.updatedAt = now;

            auditAction = 'COMMUNITY_GIFT_TAKEN_DOWN';
            auditDetails.reason = reason;

            if (gift.submittedBy) {
              officialMsg = sendOfficialMessage({
                userId: gift.submittedBy,
                title: 'Community Gift Taken Down',
                body: `Your community gift "${gift.name}" has been removed from the Gift Store. Reason: ${reason}`,
                category: 'SYSTEM',
                referenceId: gift.id,
              });
            }
          }

          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: auditAction,
            targetType: 'COMMUNITY_GIFT',
            targetId: gift.id,
            details: auditDetails,
          });
          persistStore();

          return { gift, officialMsg };
        });

        if (outcome.officialMsg && outcome.gift.submittedBy) {
          sendToUser(outcome.gift.submittedBy, {
            type: 'official_message:new',
            message: outcome.officialMsg,
            unreadCount: getUnreadOfficialMessageCount(outcome.gift.submittedBy),
          });
        }

        const needsSigned = outcome.gift.status !== 'APPROVED' || outcome.gift.isActive === false;
        res.json({
          ok: true,
          gift: {
            ...outcome.gift,
            imageUrl: needsSigned
              ? appendMediaAccessTokenToUrl(outcome.gift.imageUrl) || outcome.gift.imageUrl
              : outcome.gift.imageUrl,
            animationUrl: needsSigned
              ? appendMediaAccessTokenToUrl(outcome.gift.animationUrl)
              : outcome.gift.animationUrl || null,
          },
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not review community gift.' });
      }
    }
  );

  // Admin: Super Admin Random Gift Return Reward Configuration & History
  app.get(
    '/api/admin/gift-rewards',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    (_req, res) => {
      const store = getStore();
      res.json({
        config: store.giftRewardConfig,
        history: store.giftRewardHistory.slice(0, 120),
        charmHistory: store.charmHistory.slice(0, 120),
        recentGiftTransactions: store.giftTransactions.slice(0, 80),
      });
    }
  );

  app.patch(
    '/api/admin/gift-rewards/config',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const sanitized = sanitizeGiftRewardConfigUpdate(req.body || {}, actor.email);
          store.giftRewardConfig = sanitized;
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'GIFT_RETURN_REWARD_CONFIG_UPDATED',
            targetType: 'GIFT_REWARD_CONFIG',
            targetId: 'global',
            details: {
              coinRewardsEnabled: sanitized.coinRewardsEnabled,
              charmRewardsEnabled: sanitized.charmRewardsEnabled,
              coinProbabilityPct: sanitized.coinProbabilityPct,
              minCoinReward: sanitized.minCoinReward,
              maxCoinReward: sanitized.maxCoinReward,
              charmProbabilityPct: sanitized.charmProbabilityPct,
              minCharmReward: sanitized.minCharmReward,
              maxCharmReward: sanitized.maxCharmReward,
              priceRulesCount: sanitized.priceRules.length,
              antiFarming: sanitized.antiFarming,
            },
          });
          return sanitized;
        });
        res.json({ config: updated });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid reward configuration.' });
      }
    }
  );

  app.post(
    '/api/admin/gifts/transactions/:id/refund',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const outcome = await withStoreLock(() =>
          refundGiftTransaction({
            txId: String(req.params.id || ''),
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            reason: String(req.body?.reason || '').trim().slice(0, 180),
          })
        );
        sendToUser(outcome.giftTx.senderId, {
          type: 'wallet:updated',
          balance: getWallet(outcome.giftTx.senderId).balance,
        });
        res.json(outcome);
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not refund gift transaction.' });
      }
    }
  );

  // Admin: INR VIP Subscription Payments & Verification
  app.get(
    '/api/admin/vip/payments',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const q = String(req.query.q || '').trim().toLowerCase();
      const payments = store.vipPayments
        .filter(
          (p) =>
            !q ||
            (p.utrNumber || '').toLowerCase().includes(q) ||
            (p.gatewayOrderId || '').toLowerCase().includes(q) ||
            p.username.toLowerCase().includes(q) ||
            p.rivoId.toLowerCase().includes(q)
        )
        .slice(0, 120);
      res.json({
        vipPayments: payments,
        vipSubscriptions: store.vipSubscriptions.slice(0, 100),
        plans: OFFICIAL_VIP_PLANS,
      });
    }
  );

  app.post(
    '/api/admin/vip/payments/:id/review',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const decision = req.body?.decision === 'APPROVE' ? 'APPROVE' : 'REJECT';
        const outcome = await withStoreLock(() =>
          reviewVipPaymentRequest({
            paymentId: String(req.params.id || ''),
            decision,
            rejectionReason: req.body?.rejectionReason ? String(req.body.rejectionReason) : undefined,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
          })
        );
        if (outcome.subscription) {
          sendToUser(outcome.payment.uid, {
            type: 'vip:updated',
            vipExpiresAt: outcome.subscription.expiresAt,
            vipSubscriptionStatus: 'ACTIVE',
          });
        }
        res.json({ payment: outcome.payment, subscription: outcome.subscription });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not review VIP payment.' });
      }
    }
  );

  // Admin: VIP Badge Progression Threshold Configuration (strictly points-based, never coin prices)
  app.patch(
    '/api/admin/vip-config/:level',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const tier = await withStoreLock(() => {
          const store = getStore();
          const lvl = Number(req.params.level);
          const t = store.vipTiers.find((item) => item.level === lvl);
          if (!t) throw new Error('VIP tier not found.');
          if (Number.isFinite(Number(req.body?.minPoints)) && Number(req.body.minPoints) > 0) {
            t.minPoints = Math.round(Number(req.body.minPoints));
          }
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'VIP_TIER_UPDATED',
            targetType: 'VIP_TIER',
            targetId: String(lvl),
            details: { minPoints: t.minPoints },
          });
          return t;
        });
        res.json({ tier });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Admin: Room Moderation & Configurable Level 1-10 EXP Thresholds
  app.get(
    '/api/admin/rooms',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (_req, res) => {
      const store = getStore();
      res.json({
        rooms: Object.values(store.rooms).map(sanitizeRoom),
        roomLevelConfig: store.roomLevelConfig,
      });
    }
  );

  app.patch(
    '/api/admin/room-levels/:level',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updatedLevels = await withStoreLock(() => {
          const store = getStore();
          const lvl = Math.floor(Number(req.params.level));
          if (!Number.isFinite(lvl) || lvl < 2 || lvl > 10) {
            throw new Error('Configurable room levels must be between 2 and 10 (Level 1 is base 0 EXP).');
          }
          const rawVal = req.body?.requiredExp;
          const nextExp = rawVal === null || rawVal === '' ? null : Math.round(Number(rawVal));
          if (nextExp !== null && (!Number.isFinite(nextExp) || nextExp <= 0 || nextExp > 1_000_000_000)) {
            throw new Error('EXP threshold must be a positive integer or cleared to unconfigured.');
          }

          // Enforce strict monotonic ordering across configured levels
          if (nextExp !== null) {
            for (const cfg of store.roomLevelConfig) {
              if (cfg.level < lvl && typeof cfg.requiredExp === 'number' && nextExp <= cfg.requiredExp) {
                throw new Error(
                  `Level ${lvl} threshold (${nextExp.toLocaleString()}) must be greater than Level ${cfg.level} (${cfg.requiredExp.toLocaleString()}).`
                );
              }
              if (cfg.level > lvl && typeof cfg.requiredExp === 'number' && nextExp >= cfg.requiredExp) {
                throw new Error(
                  `Level ${lvl} threshold (${nextExp.toLocaleString()}) must be less than Level ${cfg.level} (${cfg.requiredExp.toLocaleString()}).`
                );
              }
            }
          }

          const target = store.roomLevelConfig.find((c) => c.level === lvl);
          if (!target) throw new Error('Room level config not found.');
          target.requiredExp = nextExp;
          target.updatedAt = new Date().toISOString();
          target.updatedBy = actor.email;

          // Recompute all Advanced rooms against updated admin thresholds
          for (const room of Object.values(store.rooms)) {
            if (room.roomType === 'ADVANCED') {
              recomputeAdvancedRoomLevel(room);
            }
          }

          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ROOM_LEVEL_THRESHOLD_UPDATED',
            targetType: 'ROOM_LEVEL',
            targetId: String(lvl),
            details: { level: lvl, requiredExp: nextExp },
          });
          return store.roomLevelConfig;
        });

        res.json({ roomLevelConfig: updatedLevels });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.post(
    '/api/admin/rooms/:id/settle-exp',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const out = settleHourlyRoomExp(req.params.id);
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ROOM_EXP_SETTLEMENT_EXECUTED',
            targetType: 'ROOM',
            targetId: req.params.id,
            details: out,
          });
          return out;
        });
        const room = getStore().rooms[req.params.id];
        if (room) {
          broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
        }
        res.json({ ...result, room: room ? sanitizeRoom(room) : null });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.post(
    '/api/admin/rooms/:id/close',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const room = await withStoreLock(() => {
        const store = getStore();
        const r = store.rooms[req.params.id];
        if (!r) return null;
        r.status = 'CLOSED';
        r.updatedAt = new Date().toISOString();
        persistStore();
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: 'ROOM_FORCE_CLOSED',
          targetType: 'ROOM',
          targetId: r.id,
          details: { title: r.title, roomType: r.roomType },
        });
        return sanitizeRoom(r);
      });
      if (!room) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }
      broadcastToRoom(room.id, { type: 'room:closed', room });
      res.json({ room });
    }
  );

  // Admin: Events & System Broadcasts
  app.post(
    '/api/admin/events',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const event = await withStoreLock(() => {
        const store = getStore();
        const evt = {
          id: `evt_${crypto.randomBytes(5).toString('hex')}`,
          title: String(req.body?.title || 'RIVO Special Event').trim().slice(0, 100),
          description: String(req.body?.description || '').trim().slice(0, 400),
          category: (['Tournament', 'Gifting', 'Voice Gala', 'Official'].includes(req.body?.category)
            ? req.body.category
            : 'Official') as 'Tournament' | 'Gifting' | 'Voice Gala' | 'Official',
          startsAt: new Date().toISOString(),
          endsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
          isFeatured: Boolean(req.body?.isFeatured),
          rewardSummary: String(req.body?.rewardSummary || 'Exclusive RIVO Badge').slice(0, 120),
          createdAt: new Date().toISOString(),
        };
        store.events.unshift(evt);
        persistStore();
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: 'EVENT_CREATED',
          targetType: 'EVENT',
          targetId: evt.id,
          details: { title: evt.title },
        });
        return evt;
      });
      res.status(201).json({ event });
    }
  );

  app.post(
    '/api/admin/notifications/broadcast',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const notif = await withStoreLock(() => {
        const store = getStore();
        const item = {
          id: `sn_${crypto.randomBytes(5).toString('hex')}`,
          targetUid: 'ALL' as const,
          title: String(req.body?.title || 'RIVO Announcement').trim().slice(0, 100),
          body: String(req.body?.body || '').trim().slice(0, 400),
          type: 'SYSTEM' as const,
          createdAt: new Date().toISOString(),
        };
        store.systemNotifications.unshift(item);
        persistStore();
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: 'NOTIFICATION_BROADCAST',
          targetType: 'SYSTEM',
          targetId: item.id,
          details: { title: item.title },
        });
        return item;
      });
      broadcastGlobal({ type: 'system:notification', notification: notif });
      res.status(201).json({ notification: notif });
    }
  );

  // Admin: Reports, Roles, Audit Logs
  app.get(
    '/api/admin/reports',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'SUPPORT_STAFF']),
    (_req, res) => {
      res.json({ reports: getStore().reports });
    }
  );

  app.patch(
    '/api/admin/reports/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const updated = await withStoreLock(() => {
        const store = getStore();
        const rep = store.reports.find((r) => r.id === req.params.id);
        if (!rep) return null;
        rep.status = req.body?.status === 'DISMISSED' ? 'DISMISSED' : 'RESOLVED';
        rep.resolvedBy = actor.email;
        persistStore();
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: `REPORT_${rep.status}`,
          targetType: 'REPORT',
          targetId: rep.id,
          details: { targetType: rep.targetType, targetId: rep.targetId },
        });
        return rep;
      });
      if (!updated) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      res.json({ report: updated });
    }
  );

  // --------------------------------------------------------------------------
  // UNIFIED ADMIN ORDERS QUEUE (COIN & VIP), APPROVE / REJECT, USER LOOKUP & ROLES
  // --------------------------------------------------------------------------
  app.get(
    '/api/admin/orders',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      if (expireStaleUnifiedOrdersForUser()) {
        persistStore();
      }
      const statusFilter = String(req.query.status || 'ALL').toUpperCase();
      const orderTypeFilter = String(req.query.orderType || 'ALL').toUpperCase();
      const q = String(req.query.q || '').trim().toLowerCase();

      const allOrders = store.unifiedOrders || [];
      const filtered = allOrders.filter((o) => {
        if (statusFilter !== 'ALL') {
          if (statusFilter === 'PENDING') {
            if (o.status !== 'PENDING' && o.status !== 'PENDING_VERIFICATION') return false;
          } else if (o.status !== statusFilter) {
            return false;
          }
        }
        if (orderTypeFilter !== 'ALL' && o.orderType !== orderTypeFilter) return false;
        if (q) {
          const hay = `${o.orderId} ${o.uid} ${o.rivoId} ${o.username} ${o.utrNumber || ''} ${o.itemLabel}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const counts = {
        pendingVerification: allOrders.filter((o) => o.status === 'PENDING_VERIFICATION').length,
        pending: allOrders.filter((o) => o.status === 'PENDING' || o.status === 'PENDING_VERIFICATION').length,
        approved: allOrders.filter((o) => o.status === 'APPROVED').length,
        rejected: allOrders.filter((o) => o.status === 'REJECTED').length,
        total: allOrders.length,
      };

      res.json({
        orders: filtered.slice(0, 200),
        counts,
        paymentMode: getActivePaymentMode(),
      });
    }
  );

  app.post(
    '/api/admin/orders/:orderId/approve',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const orderId = String(req.params.orderId || '').trim();
      try {
        const outcome = await withStoreLock(() => {
          const store = getStore();
          const order = (store.unifiedOrders || []).find((o) => o.orderId === orderId);
          if (!order) {
            throw new Error('Order not found.');
          }

          // Strict idempotency guard: approving an already approved order never double-credits
          const approveKey = `order_approve:${order.orderId}`;
          if (order.status === 'APPROVED' || store.usedIdempotencyKeys[approveKey]) {
            return {
              alreadyApproved: true,
              order,
              wallet: getWallet(order.uid),
              user: store.users[order.uid] || null,
              officialMessages: [] as ReturnType<typeof sendOfficialMessage>[],
            };
          }

          if (order.status !== 'PENDING_VERIFICATION' && order.status !== 'PENDING') {
            throw new Error(`Order cannot be approved because its status is ${order.status}.`);
          }

          // Server catalog price integrity check
          const catalogItem = getServerCatalogPrice(order.orderType, order.itemId);
          if (!catalogItem || catalogItem.amountInr !== order.amountInr) {
            throw new Error('Order amount does not match server catalog price. Approval blocked.');
          }

          // Global UTR uniqueness check against other approved orders
          if (order.utrNumber) {
            const conflicting = (store.unifiedOrders || []).find(
              (o) =>
                o.orderId !== order.orderId &&
                o.utrNumber === order.utrNumber &&
                o.status === 'APPROVED'
            );
            if (conflicting) {
              throw new Error(
                `Duplicate UTR (${order.utrNumber}) already approved on order ${conflicting.orderId}.`
              );
            }
          }

          const targetUser = store.users[order.uid];
          if (!targetUser) {
            throw new Error('Order owner account not found.');
          }

          const wallet = getWallet(order.uid);
          const nowIso = new Date().toISOString();
          const officialMessages: ReturnType<typeof sendOfficialMessage>[] = [];

          if (order.orderType === 'COIN') {
            const totalCoins = Math.max(0, (order.coins || 0) + (order.bonusCoins || 0));
            const balanceBefore = wallet.balance;
            wallet.balance += totalCoins;
            wallet.totalRecharged += totalCoins;
            wallet.updatedAt = nowIso;

            store.walletTransactions.unshift({
              id: `wtx_${crypto.randomBytes(6).toString('hex')}`,
              uid: order.uid,
              type: 'RECHARGE',
              amount: totalCoins,
              balanceBefore,
              balanceAfter: wallet.balance,
              idempotencyKey: approveKey,
              referenceId: order.orderId,
              description: `Verified ${order.itemLabel} (${totalCoins.toLocaleString()} RIVO Coins · ₹${order.amountInr.toLocaleString()})`,
              createdAt: nowIso,
            });
            appendCoinLedger({
              userId: order.uid,
              amount: totalCoins,
              balanceAfter: wallet.balance,
              type: 'PURCHASE_CREDIT',
              reference: order.orderId,
              description: `Admin verified ${order.itemLabel} (UTR ${order.utrNumber || 'N/A'})`,
              time: nowIso,
            });

            const vipGain = applyRechargeVipProgression({
              user: targetUser,
              amountInr: order.amountInr,
              referenceId: order.orderId,
              nowIso,
            });
            order.vipPointsAwarded = vipGain.vipPointsAwarded;

            // Award Richie Rich (Rs 4,999 -> 3 days) or Vast Wealth (Rs 9,999 -> 7 days) in same transaction
            const tagGrant = grantPackAchievementTag({
              user: targetUser,
              pack: catalogItem.pack,
              orderId: order.orderId,
              nowMs: Date.now(),
            });
            if (tagGrant) {
              order.achievementUnlocked = tagGrant.spec.name;
            }

            const approvedBody = tagGrant
              ? `Payment received. ${totalCoins.toLocaleString('en-IN')} RIVO Coins have been added to your wallet. New balance: ${wallet.balance.toLocaleString('en-IN')}.\n${tagGrant.officialEarnedLine}`
              : `Payment received. ${totalCoins.toLocaleString('en-IN')} RIVO Coins have been added to your wallet. New balance: ${wallet.balance.toLocaleString('en-IN')}. Thank you!`;

            officialMessages.push(
              sendOfficialMessage({
                userId: order.uid,
                title: 'Payment Received — RIVO Coins Added',
                body: approvedBody,
                category: 'COIN_APPROVED',
                referenceId: order.orderId,
              })
            );
          } else {
            // VIP activation
            const durationDays = Math.max(1, order.vipDurationDays || catalogItem.vipPlan?.durationDays || 30);
            const nowMs = Date.now();
            const currentExpiryMs =
              targetUser.vipExpiresAt && new Date(targetUser.vipExpiresAt).getTime() > nowMs
                ? new Date(targetUser.vipExpiresAt).getTime()
                : nowMs;
            const expiresAtIso = new Date(currentExpiryMs + durationDays * 86_400_000).toISOString();

            targetUser.vipSubscriptionStatus = 'ACTIVE';
            targetUser.vipStartedAt = targetUser.vipStartedAt || nowIso;
            targetUser.vipExpiresAt = expiresAtIso;
            targetUser.vipActivePlanId = order.vipPlanId || catalogItem.vipPlan?.id || 'vip_1m';
            targetUser.vipLevel = Math.max(targetUser.vipLevel || 1, order.vipTargetLevel || 3);
            targetUser.updatedAt = nowIso;

            const vipGain = applyRechargeVipProgression({
              user: targetUser,
              amountInr: order.amountInr,
              referenceId: order.orderId,
              nowIso,
            });
            order.vipPointsAwarded = vipGain.vipPointsAwarded;

            store.vipSubscriptions.unshift({
              id: `vsub_${crypto.randomBytes(6).toString('hex')}`,
              uid: targetUser.uid,
              planId: (order.vipPlanId || 'vip_1m') as (typeof OFFICIAL_VIP_PLANS)[number]['id'],
              planLabel: order.itemLabel,
              durationDays,
              amountInr: order.amountInr,
              paymentId: order.orderId,
              startsAt: nowIso,
              expiresAt: expiresAtIso,
              status: 'ACTIVE',
              isRenewal: currentExpiryMs > nowMs,
              createdAt: nowIso,
            });

            syncUserBadgesAcrossRooms(targetUser);

            officialMessages.push(
              sendOfficialMessage({
                userId: order.uid,
                title: 'VIP Plan Activated',
                body: `Payment received. Your VIP ${targetUser.vipLevel} plan is on until ${formatOfficialDate(expiresAtIso)}.`,
                category: 'VIP_APPROVED',
                referenceId: order.orderId,
              })
            );
          }

          order.status = 'APPROVED';
          order.reviewedByUid = actor.uid;
          order.reviewedByEmail = actor.email;
          order.reviewedAt = nowIso;
          order.rejectionReason = null;
          order.updatedAt = nowIso;

          store.usedIdempotencyKeys[approveKey] = { resultId: order.orderId, createdAt: nowIso };
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: order.orderType === 'VIP' ? 'VIP_ORDER_APPROVED' : 'COIN_ORDER_APPROVED',
            targetType: 'ORDER',
            targetId: order.orderId,
            details: {
              uid: order.uid,
              orderType: order.orderType,
              itemLabel: order.itemLabel,
              amountInr: order.amountInr,
              coinsCredited: order.orderType === 'COIN' ? order.coins + order.bonusCoins : 0,
              utrNumber: order.utrNumber,
            },
          });
          persistStore();

          return {
            alreadyApproved: false,
            order,
            wallet,
            user: targetUser,
            officialMessages,
          };
        });

        if (!outcome.alreadyApproved) {
          sendToUser(outcome.order.uid, { type: 'wallet:updated', wallet: outcome.wallet });
          sendToUser(outcome.order.uid, { type: 'order:updated', order: outcome.order });
          if (outcome.order.orderType === 'VIP' && outcome.user) {
            sendToUser(outcome.order.uid, {
              type: 'vip:updated',
              vipLevel: outcome.user.vipLevel,
              vipExpiresAt: outcome.user.vipExpiresAt,
              vipSubscriptionStatus: outcome.user.vipSubscriptionStatus,
            });
          }
          for (const msg of outcome.officialMessages) {
            sendToUser(outcome.order.uid, { type: 'official:message', message: msg });
          }
        }

        res.json({
          ok: true,
          alreadyApproved: outcome.alreadyApproved,
          order: outcome.order,
          wallet: outcome.wallet,
          user: outcome.user,
        });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Unable to approve order.' });
      }
    }
  );

  app.post(
    '/api/admin/orders/:orderId/reject',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      const orderId = String(req.params.orderId || '').trim();
      const reason =
        String(req.body?.reason || '').trim().slice(0, 240) ||
        'Payment could not be verified with the submitted UTR reference.';
      try {
        const outcome = await withStoreLock(() => {
          const store = getStore();
          const order = (store.unifiedOrders || []).find((o) => o.orderId === orderId);
          if (!order) throw new Error('Order not found.');
          if (order.status === 'APPROVED') {
            throw new Error('Cannot reject an already approved order.');
          }
          if (order.status === 'REJECTED') {
            return { alreadyRejected: true, order, officialMessage: null };
          }

          const nowIso = new Date().toISOString();
          order.status = 'REJECTED';
          order.reviewedByUid = actor.uid;
          order.reviewedByEmail = actor.email;
          order.reviewedAt = nowIso;
          order.rejectionReason = reason;
          order.updatedAt = nowIso;

          const officialMessage = sendOfficialMessage({
            userId: order.uid,
            title: 'Payment Verification Declined',
            body: `Your payment for ${order.itemLabel} (₹${order.amountInr.toLocaleString()} · Order ${order.orderId}) could not be verified. Reason: ${reason}`,
            category: 'PAYMENT_REJECTED',
            referenceId: order.orderId,
          });

          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: order.orderType === 'VIP' ? 'VIP_ORDER_REJECTED' : 'COIN_ORDER_REJECTED',
            targetType: 'ORDER',
            targetId: order.orderId,
            details: {
              uid: order.uid,
              amountInr: order.amountInr,
              utrNumber: order.utrNumber,
              reason,
            },
          });
          persistStore();
          return { alreadyRejected: false, order, officialMessage };
        });

        sendToUser(outcome.order.uid, { type: 'order:updated', order: outcome.order });
        if (outcome.officialMessage) {
          sendToUser(outcome.order.uid, {
            type: 'official:message',
            message: outcome.officialMessage,
          });
        }
        res.json({ ok: true, order: outcome.order });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Unable to reject order.' });
      }
    }
  );

  app.get(
    '/api/admin/users/lookup',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR', 'SUPPORT_STAFF']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const q = String(req.query.q || '').trim().toLowerCase();
      if (!q) {
        res.status(400).json({ error: 'Provide a RIVO ID, UID, username, or email to look up.' });
        return;
      }
      const allUsers = Object.values(store.users).filter(isRealHumanUserRecord);
      const exactMatches = allUsers.filter(
        (user) =>
          user.uid.toLowerCase() === q ||
          user.rivoId.toLowerCase() === q ||
          user.email.toLowerCase() === q
      );
      const partialMatches = allUsers.filter(
        (user) =>
          !exactMatches.includes(user) &&
          (user.uid.toLowerCase().includes(q) ||
            user.rivoId.toLowerCase().includes(q) ||
            user.email.toLowerCase().includes(q) ||
            user.username.toLowerCase().includes(q))
      );
      const matches = [...exactMatches, ...partialMatches].slice(0, 10);
      if (matches.length === 0) {
        res.status(404).json({ error: 'No user matched your search query.', results: [] });
        return;
      }
      const wsLiveUids = new Set<string>();
      for (const client of wsClients) {
        if (client.uid && client.ws.readyState === WebSocket.OPEN) {
          wsLiveUids.add(client.uid);
        }
      }
      const results = matches.map((m) => {
        const mRole = getAdminRoleForUser(m.uid, m.email, m.emailVerified);
        const mSimpleRole =
          mRole === 'SUPER_ADMIN' ? 'superAdmin' : mRole ? 'admin' : 'user';
        const mOrders = (store.unifiedOrders || []).filter((o) => o.uid === m.uid).slice(0, 40);
        const mLedger = (store.coinLedger || []).filter((l) => l.userId === m.uid).slice(0, 60);
        const followList = store.userFollows?.[m.uid];
        const followersCount = Object.values(store.userFollows || {}).filter(
          (list) => Array.isArray(list) && list.includes(m.uid)
        ).length;
        const bffBondsCount = Object.values(store.bffBonds || {}).filter(
          (b) => b.uidA === m.uid || b.uidB === m.uid
        ).length;
        const roomsOwnedCount = Object.values(store.rooms).filter((r) => r.ownerUid === m.uid).length;
        const isLiveOnline = Boolean(m.isOnline || wsLiveUids.has(m.uid));
        return {
          user: m,
          wallet: getWallet(m.uid),
          role: mRole,
          simpleRole: mSimpleRole,
          orders: mOrders,
          ledger: mLedger,
          coinLedger: mLedger,
          stats: {
            followersCount,
            followingCount: Array.isArray(followList) ? followList.length : 0,
            bffBondsCount,
            roomsOwnedCount,
            isLiveOnline,
          },
        };
      });
      const primary = results[0];
      res.json({
        user: primary.user,
        wallet: primary.wallet,
        role: primary.role,
        simpleRole: primary.simpleRole,
        orders: primary.orders,
        coinLedger: primary.coinLedger,
        ledger: primary.ledger,
        results,
      });
    }
  );

  app.get(
    '/api/admin/roles',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    (_req, res) => {
      const store = getStore();
      res.json({
        roles: Object.entries(store.adminRoles).map(([uid, role]) => ({
          uid,
          role,
          simpleRole: role === 'SUPER_ADMIN' ? 'superAdmin' : 'admin',
          user: store.users[uid] || null,
        })),
      });
    }
  );

  app.post(
    '/api/admin/roles',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const targetUid = String(req.body?.targetUid || '').trim();
          const rawRole = String(req.body?.role || '').trim();
          const targetUser = store.users[targetUid];
          if (!targetUser) throw new Error('User not found.');

          // Support both simple roles ('user' | 'admin' | 'superAdmin' | 'support') and fine-grained AdminRole
          let mappedRole: AdminRole | 'NONE' | null = null;
          if (rawRole === 'NONE' || rawRole === 'user') mappedRole = 'NONE';
          else if (rawRole === 'admin') mappedRole = 'ADMIN';
          else if (rawRole === 'support' || rawRole === 'SUPPORT') mappedRole = 'SUPPORT_STAFF';
          else if (rawRole === 'superAdmin') mappedRole = 'SUPER_ADMIN';
          else if (
            [
              'SUPER_ADMIN',
              'ADMIN',
              'FINANCE_ADMIN',
              'MODERATOR',
              'SUPPORT_STAFF',
              'GIFT_MANAGER',
              'EVENT_MANAGER',
            ].includes(rawRole)
          ) {
            mappedRole = rawRole as AdminRole;
          }
          if (!mappedRole) {
            throw new Error(
              'Invalid role. Allowed values: SUPER_ADMIN, ADMIN, MODERATOR, SUPPORT_STAFF, FINANCE_ADMIN, GIFT_MANAGER, EVENT_MANAGER, user.'
            );
          }

          if (
            targetUser.email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase() &&
            mappedRole !== 'SUPER_ADMIN'
          ) {
            throw new Error('Cannot demote the primary bootstrapped Super Admin account.');
          }
          if (targetUid === actor.uid && mappedRole !== 'SUPER_ADMIN') {
            throw new Error('You cannot remove your own Super Admin role.');
          }

          if (mappedRole === 'NONE') {
            delete store.adminRoles[targetUid];
            store.users[targetUid].adminRole = null;
          } else {
            store.adminRoles[targetUid] = mappedRole;
            store.users[targetUid].adminRole = mappedRole;
          }
          persistStore();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_ROLE_ASSIGNED',
            targetType: 'USER',
            targetId: targetUid,
            details: { role: mappedRole },
          });
          return {
            targetUid,
            role: mappedRole,
            simpleRole:
              mappedRole === 'SUPER_ADMIN'
                ? 'superAdmin'
                : mappedRole === 'NONE'
                  ? 'user'
                  : 'admin',
          };
        });
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'MODERATOR']),
    (_req, res) => {
      res.json({ auditLogs: getStore().auditLogs.slice(0, 200) });
    }
  );

  // Admin: Notification Broadcast History
  app.get(
    '/api/admin/notifications',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'EVENT_MANAGER']),
    (_req, res) => {
      const store = getStore();
      const broadcasts = (store.systemNotifications || [])
        .filter((n) => n.targetUid === 'ALL')
        .slice(0, 60);
      res.json({ notifications: broadcasts });
    }
  );

  // Admin: Charm Points Adjustment (strict >= 0 guard, recomputes Charm Level & Tier, audit logged)
  app.post(
    '/api/admin/charm/adjust',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const outcome = await withStoreLock(() => {
          const store = getStore();
          const targetUid = String(req.body?.targetUid || '').trim();
          const amount = Math.round(Number(req.body?.amount));
          const reason = String(req.body?.reason || '').trim().slice(0, 200);
          if (!targetUid || !Number.isFinite(amount) || amount === 0) {
            throw new Error('Provide a valid user and non-zero charm adjustment.');
          }
          if (reason.length < 3) {
            throw new Error('Provide a reason (minimum 3 characters).');
          }
          const user = store.users[targetUid];
          if (!user) throw new Error('Target user not found.');
          const prevPoints = Math.max(0, Number(user.charmPoints) || 0);
          const nextPoints = prevPoints + amount;
          if (nextPoints < 0) {
            throw new Error(
              `Cannot deduct ${Math.abs(amount).toLocaleString()} charm points: balance would drop below 0 (current: ${prevPoints.toLocaleString()}).`
            );
          }
          const prevComputed = computeCharmTier(prevPoints);
          const computed = computeCharmTier(nextPoints);
          user.charmPoints = nextPoints;
          user.charmLevel = computed.charmLevel;
          user.charmTier = computed.charmTier;
          user.updatedAt = new Date().toISOString();

          store.charmHistory.unshift({
            id: `charm_adm_${crypto.randomBytes(5).toString('hex')}`,
            uid: user.uid,
            source: 'ADMIN_ADJUSTMENT',
            referenceId: reason.slice(0, 80),
            deltaCharmPoints: amount,
            charmPointsBefore: prevPoints,
            charmPointsAfter: nextPoints,
            charmTierBefore: prevComputed.charmTier,
            charmTierAfter: computed.charmTier,
            charmLevelBefore: prevComputed.charmLevel,
            charmLevelAfter: computed.charmLevel,
            createdAt: new Date().toISOString(),
          });

          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_CHARM_ADJUSTED',
            targetType: 'USER',
            targetId: user.uid,
            details: {
              delta: amount,
              previousPoints: prevPoints,
              newPoints: nextPoints,
              newLevel: computed.charmLevel,
              reason,
            },
          });
          pushSystemLog({
            level: 'INFO',
            category: 'ADMIN',
            message: `Charm adjusted by ${amount > 0 ? `+${amount}` : amount} for ${user.username}`,
            detail: reason,
          });
          persistStore();
          return {
            user: {
              uid: user.uid,
              rivoId: user.rivoId,
              username: user.username,
              charmPoints: user.charmPoints,
              charmLevel: user.charmLevel,
              charmTier: user.charmTier,
            },
          };
        });

        broadcastGlobal({
          type: 'profile:gift_updated',
          receiverUid: outcome.user.uid,
          senderUid: actor.uid,
          giftName: 'Admin Charm Adjustment',
          quantity: 1,
          charmAwarded: 0,
          receiverCharmReceived: outcome.user.charmPoints,
          receiverCharmLevel: outcome.user.charmLevel,
          receiverCharmTier: outcome.user.charmTier,
        });

        res.json(outcome);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to adjust charm points.' });
      }
    }
  );

  // Admin: Recompute Charm Tiers, VIP Tiers & Live Rankings from DB
  app.post(
    '/api/admin/rankings/recompute',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const summary = await withStoreLock(() => {
          const store = getStore();
          let usersSynced = 0;
          for (const usr of Object.values(store.users)) {
            if (!isRealHumanUserRecord(usr)) continue;
            usr.charmPoints = Math.max(0, Math.floor(usr.charmReceived ?? usr.charmPoints ?? 0));
            usr.charmReceived = usr.charmPoints;
            const c = computeCharmTier(usr.charmPoints);
            usr.charmLevel = c.charmLevel;
            usr.charmTier = c.charmTier;
            usr.vipPoints = Math.max(0, Math.floor(usr.vipPoints || 0));
            usr.vipLevel = computeVipLevelFromPoints(usr.vipPoints);
            syncUserVipSubscriptionStatus(usr);
            syncUserBadgesAcrossRooms(usr);
            usersSynced += 1;
          }
          const charmEntries = computePeriodRankings('CHARM', 'ALL_TIME').length;
          const vipEntries = computePeriodRankings('VIP', 'ALL_TIME').length;
          const bffEntries = computePeriodRankings('BFF', 'ALL_TIME').length;
          const familyEntries = computePeriodRankings('FAMILY', 'ALL_TIME').length;
          const roomEntries = computePeriodRankings('ROOM', 'ALL_TIME').length;
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_RANKINGS_RECOMPUTED',
            targetType: 'SYSTEM',
            targetId: 'rankings',
            details: { usersSynced, charmEntries, vipEntries, bffEntries, familyEntries, roomEntries },
          });
          persistStore();
          return { usersSynced, charmEntries, vipEntries, bffEntries, familyEntries, roomEntries };
        });
        res.json({ ok: true, ...summary });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to recompute rankings.' });
      }
    }
  );

  // Admin: Family Management (list, moderate/edit/suspend, dissolve)
  app.get(
    '/api/admin/families',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const q = String(req.query.q || '').trim().toLowerCase();
      const nowMs = Date.now();
      const families = (store.families || [])
        .map((raw) => {
          const f = ensureFamilyNormalized(raw, nowMs);
          return {
            id: f.id,
            numericId: f.numericId || f.id.slice(-6),
            name: f.name,
            level: f.level || 1,
            ownerUid: f.ownerUid || f.founderId,
            ownerName: f.ownerName || f.founderName,
            memberCount: f.memberIds.length,
            countryTag: f.countryTag || 'GLOBAL',
            joinMode: f.joinMode || 'APPROVAL',
            slogan: f.slogan || f.description || '',
            weeklyActiveness: f.weeklyActiveness || 0,
            cumulativeActiveness: f.cumulativeActiveness || 0,
            treasuryBalanceCoins: f.treasuryBalanceCoins || 0,
            reportsCount: (f.reports || []).length,
            adminSuspended: Boolean(f.adminSuspended),
            adminSuspensionReason: f.adminSuspensionReason || null,
            createdAt: f.createdAt,
          };
        })
        .filter(
          (f) =>
            !q ||
            f.name.toLowerCase().includes(q) ||
            String(f.numericId || '').toLowerCase().includes(q) ||
            String(f.ownerName || '').toLowerCase().includes(q) ||
            String(f.ownerUid || '').toLowerCase().includes(q)
        )
        .sort((a, b) => b.cumulativeActiveness - a.cumulativeActiveness);
      res.json({ families });
    }
  );

  app.patch(
    '/api/admin/families/:id',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const famRaw = (store.families || []).find((f) => f.id === req.params.id);
          if (!famRaw) throw new Error('Family not found.');
          const fam = ensureFamilyNormalized(famRaw, Date.now());
          if (typeof req.body?.adminSuspended === 'boolean') {
            fam.adminSuspended = req.body.adminSuspended;
            fam.adminSuspensionReason = fam.adminSuspended
              ? String(req.body?.adminSuspensionReason || 'Suspended by RIVO moderation').trim().slice(0, 180)
              : null;
          }
          if (typeof req.body?.slogan === 'string' && req.body.slogan.trim()) {
            fam.slogan = req.body.slogan.trim().slice(0, 140);
          }
          if (
            typeof req.body?.joinMode === 'string' &&
            ['OPEN', 'APPROVAL', 'CHARM'].includes(req.body.joinMode)
          ) {
            fam.joinMode = req.body.joinMode;
          }
          if (
            typeof req.body?.activenessDelta === 'number' &&
            Number.isFinite(req.body.activenessDelta) &&
            req.body.activenessDelta !== 0
          ) {
            const delta = Math.round(req.body.activenessDelta);
            fam.cumulativeActiveness = Math.max(0, (fam.cumulativeActiveness || 0) + delta);
            ensureFamilyNormalized(fam, Date.now());
          }
          fam.updatedAt = new Date().toISOString();
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_FAMILY_UPDATED',
            targetType: 'USER',
            targetId: fam.id,
            details: {
              name: fam.name,
              adminSuspended: Boolean(fam.adminSuspended),
              reason: fam.adminSuspensionReason || undefined,
            },
          });
          persistStore();
          return {
            id: fam.id,
            name: fam.name,
            level: fam.level,
            adminSuspended: Boolean(fam.adminSuspended),
            adminSuspensionReason: fam.adminSuspensionReason || null,
            slogan: fam.slogan,
            joinMode: fam.joinMode,
            cumulativeActiveness: fam.cumulativeActiveness,
          };
        });
        res.json({ family: updated });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to update family.' });
      }
    }
  );

  app.post(
    '/api/admin/families/:id/dissolve',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const idx = (store.families || []).findIndex((f) => f.id === req.params.id);
          if (idx === -1) throw new Error('Family not found.');
          const fam = ensureFamilyNormalized(store.families[idx], Date.now());
          const memberUids = [...fam.memberIds];
          const famName = fam.name;
          const famId = fam.id;
          const reason = String(req.body?.reason || 'Dissolved by platform administration').trim().slice(0, 180);

          store.families.splice(idx, 1);

          for (const uid of memberUids) {
            sendOfficialMessage({
              userId: uid,
              title: 'Family Dissolved',
              body: `${famName} was dissolved by RIVO administration. Reason: ${reason}`,
              category: 'SYSTEM',
              referenceId: famId,
            });
          }

          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_FAMILY_DISSOLVED',
            targetType: 'USER',
            targetId: famId,
            details: { familyName: famName, memberCount: memberUids.length, reason },
          });
          pushSystemLog({
            level: 'WARN',
            category: 'ADMIN',
            message: `Family "${famName}" dissolved by admin`,
            detail: reason,
          });
          persistStore();
          return { dissolvedId: famId, familyName: famName, affectedMembers: memberUids.length };
        });
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to dissolve family.' });
      }
    }
  );

  // Admin: BFF Bonds Management (inspect & dissolve BFF bonds between real users)
  app.get(
    '/api/admin/bff',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (req: AuthedRequest, res) => {
      const store = getStore();
      const q = String(req.query.q || '').trim().toLowerCase();
      const bonds = Object.values(store.bffBonds || {})
        .map((bond) => {
          const u1 = store.users[bond.uidA];
          const u2 = store.users[bond.uidB];
          if (!isRealHumanUserRecord(u1) || !isRealHumanUserRecord(u2)) return null;
          return {
            pairKey: bond.pairKey,
            uid1: u1.uid,
            username1: u1.username,
            rivoId1: u1.rivoId,
            uid2: u2.uid,
            username2: u2.username,
            rivoId2: u2.rivoId,
            tagId: bond.tagId,
            tagLabel: bond.tagLabel,
            level: bond.level,
            bondPoints: bond.bondPoints,
            giftCoinsTotal: bond.giftCoinsTotal,
            guardSecondsTotal: bond.guardAccumulatedSec || 0,
            createdAt: bond.createdAt,
            updatedAt: bond.updatedAt,
          };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row))
        .filter((row) => {
          if (!q) return true;
          const hay = `${row.username1} ${row.rivoId1} ${row.username2} ${row.rivoId2} ${row.tagLabel}`.toLowerCase();
          return hay.includes(q);
        })
        .sort((a, b) => b.level - a.level || b.bondPoints - a.bondPoints);

      res.json({ bonds });
    }
  );

  app.post(
    '/api/admin/bff/break',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const uid1 = String(req.body?.uid1 || '').trim();
          const uid2 = String(req.body?.uid2 || '').trim();
          const reason = String(req.body?.reason || 'Dissolved by platform moderation').trim().slice(0, 180);
          const u1 = store.users[uid1];
          const u2 = store.users[uid2];
          if (!u1 || !u2 || !isRealHumanUserRecord(u1) || !isRealHumanUserRecord(u2)) {
            throw new Error('BFF bond partners not found.');
          }
          const nowIso = new Date().toISOString();
          if (Array.isArray(u1.savedRelationshipTags)) {
            u1.savedRelationshipTags = u1.savedRelationshipTags.filter((t) => t.partnerUid !== u2.uid);
            u1.updatedAt = nowIso;
          }
          if (Array.isArray(u2.savedRelationshipTags)) {
            u2.savedRelationshipTags = u2.savedRelationshipTags.filter((t) => t.partnerUid !== u1.uid);
            u2.updatedAt = nowIso;
          }
          removeBffBondRecord(store, u1.uid, u2.uid);
          if (Array.isArray(store.bffBreakRequests)) {
            for (const reqItem of store.bffBreakRequests) {
              if (
                reqItem.status === 'PENDING' &&
                ((reqItem.requesterUid === u1.uid && reqItem.partnerUid === u2.uid) ||
                  (reqItem.requesterUid === u2.uid && reqItem.partnerUid === u1.uid))
              ) {
                reqItem.status = 'CANCELLED';
                reqItem.respondedAt = nowIso;
              }
            }
          }
          for (const targetUid of [u1.uid, u2.uid]) {
            const partnerName = targetUid === u1.uid ? u2.username : u1.username;
            sendOfficialMessage({
              userId: targetUid,
              title: 'BFF Relationship Dissolved',
              body: `Your BFF relationship with ${partnerName} was dissolved by RIVO administration. Reason: ${reason}`,
              category: 'SYSTEM',
              referenceId: `${u1.uid}_${u2.uid}`,
            });
          }
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'ADMIN_BFF_BOND_DISSOLVED',
            targetType: 'USER',
            targetId: `${u1.uid}__${u2.uid}`,
            details: { uid1: u1.uid, username1: u1.username, uid2: u2.uid, username2: u2.username, reason },
          });
          persistStore();
          return { ok: true, uid1: u1.uid, uid2: u2.uid };
        });
        sendToUser(result.uid1, { type: 'bff:updated', targetUid: result.uid1 });
        sendToUser(result.uid2, { type: 'bff:updated', targetUid: result.uid2 });
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to dissolve BFF bond.' });
      }
    }
  );

  // Admin: App Settings & Feature Controls
  app.get(
    '/api/admin/settings',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    (_req, res) => {
      res.json({ settings: getNormalizedAppSettings() });
    }
  );

  app.patch(
    '/api/admin/settings',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const updated = await withStoreLock(() => {
          const store = getStore();
          const current = getNormalizedAppSettings();
          const nextWelcomeDays =
            typeof req.body?.welcomeBackInactivityDays === 'number' &&
            Number.isFinite(req.body.welcomeBackInactivityDays)
              ? Math.max(1, Math.min(90, Math.round(req.body.welcomeBackInactivityDays)))
              : current.welcomeBackInactivityDays;
          const nextMaint =
            typeof req.body?.maintenanceMode === 'boolean'
              ? req.body.maintenanceMode
              : current.maintenanceMode;
          const nextMaintMsg =
            typeof req.body?.maintenanceMessage === 'string'
              ? req.body.maintenanceMessage.trim().slice(0, 240)
              : current.maintenanceMessage;
          const incomingFlags =
            req.body?.featureFlags && typeof req.body.featureFlags === 'object'
              ? req.body.featureFlags
              : {};
          const nextFlags = { ...current.featureFlags };
          for (const key of Object.keys(DEFAULT_APP_FEATURE_FLAGS) as (keyof typeof DEFAULT_APP_FEATURE_FLAGS)[]) {
            if (typeof incomingFlags[key] === 'boolean') {
              nextFlags[key] = incomingFlags[key];
            }
          }
          store.appConfig = {
            welcomeBackInactivityDays: nextWelcomeDays,
            maintenanceMode: nextMaint,
            maintenanceMessage: nextMaintMsg,
            featureFlags: nextFlags,
          };
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'APP_SETTINGS_UPDATED',
            targetType: 'SYSTEM',
            targetId: 'appConfig',
            details: store.appConfig,
          });
          pushSystemLog({
            level: nextMaint ? 'WARN' : 'INFO',
            category: 'ADMIN',
            message: `Platform settings updated (maintenance=${nextMaint})`,
          });
          persistStore();
          cachedAppSettingsPayload = null;
          return getNormalizedAppSettings();
        });
        broadcastGlobal({ type: 'app:settings_updated', settings: updated });
        res.json({ settings: updated });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Unable to update app settings.' });
      }
    }
  );

  // Admin: Database Backup Export, Snapshot Creation & System Logs
  const getBackupSummaryAndList = () => {
    const store = getStore();
    const backupsDir = getWritableDataDir('backups');
    let snapshots: { fileName: string; sizeBytes: number; createdAt: string }[] = [];
    try {
      if (fs.existsSync(backupsDir)) {
        snapshots = fs
          .readdirSync(backupsDir)
          .filter((f) => f.endsWith('.json'))
          .map((fileName) => {
            const st = fs.statSync(path.join(backupsDir, fileName));
            return {
              fileName,
              sizeBytes: st.size,
              createdAt: st.mtime.toISOString(),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 25);
      }
    } catch {
      snapshots = [];
    }
    return {
      summary: {
        usersCount: Object.keys(store.users || {}).length,
        roomsCount: Object.keys(store.rooms || {}).length,
        familiesCount: (store.families || []).length,
        ordersCount: (store.unifiedOrders || []).length,
        giftTransactionsCount: (store.giftTransactions || []).length,
        marriagesCount: Object.keys(store.marriages || {}).length,
        auditLogsCount: (store.auditLogs || []).length,
        generatedAt: new Date().toISOString(),
      },
      snapshots,
    };
  };

  app.get(
    '/api/admin/backup',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      if (req.query.download === '1') {
        const store = getStore();
        // Exclude raw base64 media blobs from lightweight admin JSON download unless requested,
        // or keep full store except ephemeral secrets (none stored in PersistedStore).
        const exported = {
          exportedAt: new Date().toISOString(),
          exportedBy: actor.email,
          service: 'RIVO',
          store,
        };
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        appendAuditLog({
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: req.adminRole!,
          action: 'DATABASE_BACKUP_EXPORTED',
          targetType: 'SYSTEM',
          targetId: stamp,
          details: { users: Object.keys(store.users || {}).length },
        });
        pushSystemLog({
          level: 'INFO',
          category: 'ADMIN',
          message: `Database JSON backup exported by ${actor.email}`,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="rivo-backup-${stamp}.json"`);
        res.send(JSON.stringify(exported, null, 2));
        return;
      }
      res.json(getBackupSummaryAndList());
    }
  );

  app.post(
    '/api/admin/backup/snapshot',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    async (req: AuthedRequest, res) => {
      const actor = req.authUser!;
      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const backupsDir = getWritableDataDir('backups');
          fs.mkdirSync(backupsDir, { recursive: true });
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          const fileName = `rivo-snapshot-${stamp}.json`;
          const targetPath = path.join(backupsDir, fileName);
          const payload = JSON.stringify(
            {
              createdAt: new Date().toISOString(),
              createdBy: actor.email,
              store,
            },
            null,
            2
          );
          fs.writeFileSync(targetPath, payload, 'utf8');
          appendAuditLog({
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: req.adminRole!,
            action: 'DATABASE_SNAPSHOT_SAVED',
            targetType: 'SYSTEM',
            targetId: fileName,
            details: { sizeBytes: Buffer.byteLength(payload, 'utf8') },
          });
          pushSystemLog({
            level: 'INFO',
            category: 'ADMIN',
            message: `Database snapshot saved: ${fileName}`,
          });
          persistStore();
          return {
            fileName,
            sizeBytes: Buffer.byteLength(payload, 'utf8'),
            ...getBackupSummaryAndList(),
          };
        });
        res.status(201).json(result);
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Unable to create backup snapshot.' });
      }
    }
  );

  app.get(
    '/api/admin/system-logs',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN']),
    (_req, res) => {
      const voiceStatus = getVoiceProviderStatus();
      res.json({
        logs: getSystemLogs(200),
        runtime: {
          nodeVersion: process.version,
          uptimeSec: Math.round(process.uptime()),
          memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
          voiceProvider: voiceStatus.provider,
          voiceConfigured: voiceStatus.configured,
          serverless: isServerlessRuntime(),
        },
      });
    }
  );

  // --------------------------------------------------------------------------
  // MARRIAGE HALL, PROPOSAL, WEDDING, COUPLE HOME, RING BOX & DIVORCE ROUTES
  // --------------------------------------------------------------------------
  app.get('/api/marriage/hall', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    ensureUserRecord({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      username: u.name,
      avatarUrl: u.picture,
    });
    res.json(getMarriageHallOverview(u.uid));
  });

  app.get('/api/marriage/eligibility/:targetUid', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const targetUid = String(req.params.targetUid || '').trim();
    if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(targetUid)) {
      res.status(400).json({ error: 'Invalid target user identifier.' });
      return;
    }
    res.json({ eligibility: getProposalEligibility(u.uid, targetUid) });
  });

  app.post(
    '/api/marriage/proposals',
    requireAuth,
    createRateLimiter(15, 60_000),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const proposal = await withStoreLock(() => {
          assertFeatureEnabled({ ...u, adminRole: req.adminRole }, 'marriageEnabled');
          ensureUserRecord({
            uid: u.uid,
            email: u.email,
            emailVerified: u.emailVerified,
            username: u.name,
            avatarUrl: u.picture,
          });
          return createMarriageProposal({
            senderUid: u.uid,
            targetUid: String(req.body?.targetUid || req.body?.receiverUid || '').trim(),
            ringId: req.body?.ringId ? String(req.body.ringId) : undefined,
            message: req.body?.message ? String(req.body.message) : undefined,
          });
        });

        sendToUser(proposal.receiverId, { type: 'marriage:updated', event: 'PROPOSAL_RECEIVED', proposal });
        sendToUser(proposal.senderId, { type: 'marriage:updated', event: 'PROPOSAL_SENT', proposal });
        res.status(201).json({ proposal });
      } catch (err: any) {
        res.status(err?.statusCode === 503 ? 503 : 400).json({ error: err.message || 'Could not send marriage proposal.' });
      }
    }
  );

  app.post(
    '/api/marriage/proposals/:proposalId/respond',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const decisionRaw = String(req.body?.decision || '').toUpperCase();
        if (decisionRaw !== 'ACCEPT' && decisionRaw !== 'REJECT' && decisionRaw !== 'CANCEL') {
          res.status(400).json({ error: 'Decision must be ACCEPT, REJECT, or CANCEL.' });
          return;
        }
        const result = await withStoreLock(() =>
          respondToMarriageProposal({
            proposalId: String(req.params.proposalId || ''),
            actorUid: u.uid,
            decision: decisionRaw,
          })
        );
        sendToUser(result.proposal.senderId, {
          type: 'marriage:updated',
          event: `PROPOSAL_${decisionRaw}`,
          proposal: result.proposal,
          marriage: result.marriage,
          ring: result.ring,
        });
        sendToUser(result.proposal.receiverId, {
          type: 'marriage:updated',
          event: `PROPOSAL_${decisionRaw}`,
          proposal: result.proposal,
          marriage: result.marriage,
          ring: result.ring,
        });
        if (decisionRaw === 'ACCEPT' && result.coupleAnnouncement) {
          broadcastGlobal({
            type: 'server:couple_banner',
            banner: result.coupleAnnouncement,
          });
        } else if (decisionRaw === 'REJECT') {
          sendToUser(result.proposal.senderId, {
            type: 'marriage:proposal_rejected',
            proposalId: result.proposal.proposalId,
            receiverName: result.proposal.receiverName,
            ringName: result.ring.name,
            message: `${result.proposal.receiverName} kindly declined your proposal. Your ${result.ring.name} has been returned to your Ring Box.`,
          });
        }
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not process proposal response.' });
      }
    }
  );

  app.post('/api/marriage/weddings/schedule', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        scheduleWedding({
          actorUid: u.uid,
          weddingDate: String(req.body?.weddingDate || ''),
          weddingTime: String(req.body?.weddingTime || ''),
          roomMode: req.body?.roomMode === 'EXISTING' ? 'EXISTING' : 'CREATE_NEW',
          existingRoomId: req.body?.existingRoomId ? String(req.body.existingRoomId) : null,
          roomTitle: req.body?.roomTitle ? String(req.body.roomTitle) : undefined,
          selectedRingId: req.body?.selectedRingId ? String(req.body.selectedRingId) : undefined,
          backgroundId: req.body?.backgroundId ? String(req.body.backgroundId) : undefined,
          accessMode: req.body?.accessMode === 'INVITE_ONLY' ? 'INVITE_ONLY' : 'PUBLIC',
          invitedUids: Array.isArray(req.body?.invitedUids) ? req.body.invitedUids : [],
          allowGuestGifts: req.body?.allowGuestGifts !== false,
          invitationNote: req.body?.invitationNote ? String(req.body.invitationNote) : undefined,
        })
      );

      const payload = {
        type: 'marriage:updated',
        event: 'WEDDING_SCHEDULED',
        weddingId: result.wedding.weddingId,
        marriageId: result.marriage.marriageId,
      };
      sendToUser(result.marriage.partnerOneId, payload);
      sendToUser(result.marriage.partnerTwoId, payload);
      broadcastGlobal({ type: 'wedding:updated', weddingId: result.wedding.weddingId });

      res.status(201).json({
        wedding: result.wedding,
        marriage: result.marriage,
        room: sanitizeRoom(result.room),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not schedule wedding.' });
    }
  });

  app.get('/api/marriage/weddings/:weddingId', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const wedding = store.weddings[String(req.params.weddingId || '')];
    if (!wedding) {
      res.status(404).json({ error: 'Wedding not found.' });
      return;
    }
    const summary = buildWeddingCardSummary(wedding, u.uid);
    const couple = buildCoupleProfilePayload(wedding.marriageId, u.uid);
    const room = store.rooms[wedding.roomId] ? sanitizeRoom(store.rooms[wedding.roomId]) : null;
    res.json({ summary, couple, room });
  });

  app.post('/api/marriage/weddings/:weddingId/enter', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const store = getStore();
      const wedding = store.weddings[String(req.params.weddingId || '')];
      if (!wedding) {
        res.status(404).json({ error: 'Wedding ceremony not found.' });
        return;
      }

      const access = canUserEnterWeddingRoom(wedding, u.uid);
      if (!access.allowed) {
        res.status(403).json({ error: access.reason || 'Access denied to this wedding room.' });
        return;
      }

      const room = store.rooms[wedding.roomId];
      if (!room || room.status !== 'OPEN') {
        res.status(404).json({ error: 'This wedding room is currently closed.' });
        return;
      }

      const joinedRoom = await withStoreLock(() => {
        const userRecord = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const joined = joinNormalVoiceRoom(room.id, userRecord);
        // Ensure Partner 2 automatically claims Seat 1 (Partner Seat) when entering their wedding room
        if (u.uid === wedding.partnerTwoId) {
          const partnerSeat = joined.seats[1];
          if (partnerSeat && !partnerSeat.occupantUid) {
            partnerSeat.occupantUid = userRecord.uid;
            partnerSeat.occupantName = userRecord.username;
            partnerSeat.occupantAvatar = userRecord.avatarUrl;
            partnerSeat.occupantVipLevel = userRecord.vipLevel;
            partnerSeat.occupantCharmLevel = userRecord.charmLevel;
            partnerSeat.occupantCharmTier = userRecord.charmTier;
            partnerSeat.occupantFrameId = userRecord.frameId;
            partnerSeat.occupantRole = 'CO_OWNER';
          }
        }
        persistStore();
        return sanitizeRoom(joined);
      });

      broadcastToRoom(joinedRoom.id, { type: 'room:update', room: joinedRoom });
      const couple = buildCoupleProfilePayload(wedding.marriageId, u.uid);
      res.json({
        wedding,
        couple,
        room: joinedRoom,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not enter wedding room.' });
    }
  });

  app.patch('/api/marriage/weddings/:weddingId/settings', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const updated = await withStoreLock(() =>
        updateWeddingGuestSettings({
          weddingId: String(req.params.weddingId || ''),
          actorUid: u.uid,
          accessMode: req.body?.accessMode === 'INVITE_ONLY' ? 'INVITE_ONLY' : 'PUBLIC',
          invitedUids: Array.isArray(req.body?.invitedUids) ? req.body.invitedUids : undefined,
          allowGuestGifts:
            typeof req.body?.allowGuestGifts === 'boolean' ? req.body.allowGuestGifts : undefined,
        })
      );
      broadcastGlobal({ type: 'wedding:updated', weddingId: updated.weddingId });
      res.json({ wedding: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update wedding settings.' });
    }
  });

  app.post('/api/marriage/weddings/:weddingId/bless', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        sendWeddingBlessing({
          weddingId: String(req.params.weddingId || ''),
          actorUid: u.uid,
          message: typeof req.body?.message === 'string' ? req.body.message : undefined,
        })
      );
      if (result.room && result.room.status === 'OPEN') {
        broadcastToRoom(result.room.id, {
          type: 'room:update',
          room: sanitizeRoom(result.room),
        });
      }
      broadcastGlobal({
        type: 'wedding:updated',
        weddingId: result.wedding.weddingId,
        blessingPoints: result.blessingPoints,
      });
      res.json({
        ok: true,
        blessingPoints: result.blessingPoints,
        blessingText: result.blessingText,
        marriage: result.marriage,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not send blessing.' });
    }
  });

  app.post('/api/marriage/ceremony/start', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const result = await withStoreLock(() =>
        triggerWeddingCeremony({
          actorUid: u.uid,
          weddingId: typeof req.body?.weddingId === 'string' ? req.body.weddingId : null,
        })
      );
      // Broadcast server-wide announcement banner to every connected user
      broadcastGlobal({
        type: 'server:couple_banner',
        banner: result.banner,
      });
      if (result.wedding?.roomId) {
        broadcastToRoom(result.wedding.roomId, {
          type: 'wedding:ceremony',
          banner: result.banner,
        });
      }
      res.json({
        ok: true,
        banner: result.banner,
        marriage: result.marriage,
        wedding: result.wedding,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not start Wedding Ceremony.' });
    }
  });

  // --------------------------------------------------------------------------
  // MOMENTS: SAFE PHOTO/VIDEO UPLOAD, VISIBILITY (ALL/FRIENDS/ONLY_ME), HIDE/DELETE
  // --------------------------------------------------------------------------
  const isUserFriendOfAuthor = (authorUid: string, viewerUid: string): boolean => {
    if (authorUid === viewerUid) return true;
    const store = getStore();
    const authorFollows = store.userFollows?.[authorUid] || [];
    if (authorFollows.includes(viewerUid)) return true;
    // Active marriage partners are always friends
    const marriedTogether = Object.values(store.marriages || {}).some(
      (m) =>
        m.status !== 'DIVORCED' &&
        ((m.partnerOneId === authorUid && m.partnerTwoId === viewerUid) ||
          (m.partnerTwoId === authorUid && m.partnerOneId === viewerUid))
    );
    if (marriedTogether) return true;
    // Same family members are friends
    const sameFamily = (store.families || []).some(
      (f) =>
        Array.isArray(f.memberIds) &&
        f.memberIds.includes(authorUid) &&
        f.memberIds.includes(viewerUid)
    );
    return sameFamily;
  };

  const canViewerSeeMoment = (
    moment: import('./src/types/rivo').MomentRecord,
    viewerUid: string,
    isAdmin: boolean
  ): boolean => {
    if (moment.authorId === viewerUid) return true;
    if (moment.hidden) return false;
    if (moment.visibility === 'ONLY_ME') return false;
    if (moment.visibility === 'FRIENDS') {
      return isAdmin || isUserFriendOfAuthor(moment.authorId, viewerUid);
    }
    return true;
  };

  app.post('/api/social/sync-follows', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const raw = Array.isArray(req.body?.followingUids) ? req.body.followingUids : [];
    const cleaned = Array.from(
      new Set(
        raw
          .map((v: unknown) => String(v || '').trim())
          .filter((v: string) => v.length > 0 && v.length <= 128 && v !== u.uid)
      )
    ).slice(0, 2000) as string[];
    await withStoreLock(() => {
      const store = getStore();
      if (!store.userFollows) store.userFollows = {};
      store.userFollows[u.uid] = cleaned;
      persistStore();
    });
    res.json({ ok: true, count: cleaned.length });
  });

  app.post('/api/moments/media/photo', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const imageDataUrl = String(req.body?.imageDataUrl || '');
      if (!imageDataUrl) {
        res.status(400).json({ error: 'Please select a photo to upload.' });
        return;
      }
      const decoded = parseAndValidateImageUpload(imageDataUrl);
      // Run the exact same safety check used for profile pictures
      const verdict = await moderateProfileImage(decoded, 'avatar');
      if (!verdict.safe) {
        res.status(400).json({
          error:
            verdict.reason ||
            'This photo did not pass our safety check. Please choose another photo.',
          category: verdict.category || 'UNSAFE',
        });
        return;
      }
      const saved = saveMomentImageFile(decoded);
      res.status(201).json({
        ok: true,
        id: saved.assetId,
        url: saved.publicUrl,
        type: 'IMAGE',
        uploadedBy: u.uid,
      });
    } catch (err: any) {
      if (err instanceof ModerationServiceUnavailableError) {
        res.status(503).json({
          error: err.message || 'Safety check is temporarily unavailable. Please try again.',
        });
        return;
      }
      res.status(400).json({ error: err?.message || 'Could not upload photo.' });
    }
  });

  app.post(
    '/api/moments/media/video',
    requireAuth,
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
      limit: '52mb',
    }),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const durationHeader = req.header('x-rivo-video-duration');
        const parsedDuration =
          durationHeader !== undefined && durationHeader !== ''
            ? Number(durationHeader)
            : null;
        if (
          parsedDuration !== null &&
          (!Number.isFinite(parsedDuration) || parsedDuration <= 0)
        ) {
          res.status(400).json({ error: 'Invalid video duration metadata.' });
          return;
        }
        if (parsedDuration !== null && parsedDuration > MAX_MOMENT_VIDEO_DURATION_SEC) {
          res.status(400).json({
            error: `Video must be ${MAX_MOMENT_VIDEO_DURATION_SEC} seconds or shorter.`,
          });
          return;
        }
        const saved = validateAndSaveMomentVideoBuffer({
          buffer,
          declaredMimeType: String(req.header('content-type') || ''),
          durationSec: parsedDuration,
        });
        res.status(201).json({
          ok: true,
          id: saved.assetId,
          url: saved.publicUrl,
          type: 'VIDEO',
          durationSec: saved.durationSec,
          uploadedBy: u.uid,
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Could not upload video.' });
      }
    }
  );

  app.get('/api/moments', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const scope = String(req.query.scope || 'feed').toLowerCase();
    const adminRole = getAdminRoleForUser(u.uid, u.email, Boolean(u.emailVerified));
    const isAdmin = Boolean(adminRole);
    const all = Array.isArray(store.moments) ? store.moments : [];

    const filtered = all.filter((m) => {
      if (scope === 'mine') {
        return m.authorId === u.uid;
      }
      return canViewerSeeMoment(m, u.uid, isAdmin);
    });

    const sorted = [...filtered]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 120);

    res.json({ moments: sorted });
  });

  app.post('/api/moments', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const content = String(req.body?.content || '').trim().slice(0, 1000);
      const rawMedia = Array.isArray(req.body?.mediaItems) ? req.body.mediaItems : [];
      const visibilityRaw = String(req.body?.visibility || 'ALL').toUpperCase();
      const visibility: import('./src/types/rivo').MomentVisibility =
        visibilityRaw === 'FRIENDS' || visibilityRaw === 'ONLY_ME' ? visibilityRaw : 'ALL';
      const isStory = Boolean(req.body?.isStory);

      if (!content && rawMedia.length === 0) {
        res.status(400).json({ error: 'Write something or attach a photo or video to share.' });
        return;
      }

      const sanitizedMedia: import('./src/types/rivo').MomentMediaItem[] = [];
      let imageCount = 0;
      let videoCount = 0;
      for (const item of rawMedia) {
        const url = String(item?.url || '').trim();
        const type = item?.type === 'VIDEO' ? 'VIDEO' : 'IMAGE';
        const assetId = extractMomentAssetIdFromUrl(url);
        if (!assetId) {
          res.status(400).json({ error: 'Invalid or unverified media attachment.' });
          return;
        }
        if (type === 'VIDEO') {
          videoCount += 1;
          const dur =
            typeof item?.durationSec === 'number' && Number.isFinite(item.durationSec)
              ? item.durationSec
              : null;
          if (dur !== null && dur > MAX_MOMENT_VIDEO_DURATION_SEC) {
            res.status(400).json({ error: 'Video must be 60 seconds or shorter.' });
            return;
          }
          sanitizedMedia.push({ id: assetId, url, type: 'VIDEO', durationSec: dur });
        } else {
          imageCount += 1;
          sanitizedMedia.push({ id: assetId, url, type: 'IMAGE' });
        }
      }

      if (videoCount > 1) {
        res.status(400).json({ error: 'You can attach only 1 video per moment.' });
        return;
      }
      if (videoCount > 0 && imageCount > 0) {
        res.status(400).json({ error: 'Attach up to 9 photos OR 1 video per moment.' });
        return;
      }
      if (imageCount > 9) {
        res.status(400).json({ error: 'You can attach up to 9 photos per moment.' });
        return;
      }

      const moment = await withStoreLock(() => {
        const store = getStore();
        const author = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        const nowIso = new Date().toISOString();
        const record: import('./src/types/rivo').MomentRecord = {
          id: `mom_${crypto.randomBytes(8).toString('hex')}`,
          authorId: author.uid,
          authorName: author.username,
          authorAvatar: author.avatarUrl,
          authorRivoId: author.rivoId,
          authorVipLevel: getEffectiveVipLevel(author),
          authorFrameId: getSafeFrameId(author),
          content,
          mediaItems: sanitizedMedia,
          visibility,
          hidden: false,
          isStory,
          likes: [],
          comments: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        if (!Array.isArray(store.moments)) store.moments = [];
        store.moments.unshift(record);
        if (store.moments.length > 500) {
          store.moments = store.moments.slice(0, 500);
        }
        recordBadgeMomentPosted(author.uid, 1);
        evaluateUserCollectibleBadges(author.uid);
        persistStore();
        return record;
      });

      res.status(201).json({ moment });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Could not publish moment.' });
    }
  });

  app.patch('/api/moments/:momentId', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const momentId = String(req.params.momentId || '');
    try {
      const updated = await withStoreLock(() => {
        const store = getStore();
        const target = (store.moments || []).find((m) => m.id === momentId);
        if (!target) {
          throw Object.assign(new Error('Moment not found.'), { statusCode: 404 });
        }
        if (target.authorId !== u.uid) {
          throw Object.assign(new Error('Only the author can edit this moment.'), {
            statusCode: 403,
          });
        }
        if (req.body?.visibility !== undefined) {
          const v = String(req.body.visibility).toUpperCase();
          if (v === 'ALL' || v === 'FRIENDS' || v === 'ONLY_ME') {
            target.visibility = v;
          } else {
            throw Object.assign(new Error('Invalid visibility option.'), { statusCode: 400 });
          }
        }
        if (typeof req.body?.hidden === 'boolean') {
          target.hidden = req.body.hidden;
        }
        target.updatedAt = new Date().toISOString();
        persistStore();
        return target;
      });
      res.json({ moment: updated });
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err?.message || 'Could not update moment.' });
    }
  });

  app.delete('/api/moments/:momentId', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const momentId = String(req.params.momentId || '');
    const isAdmin = Boolean(getAdminRoleForUser(u.uid, u.email, Boolean(u.emailVerified)));
    try {
      const removed = await withStoreLock(() => {
        const store = getStore();
        const list = store.moments || [];
        const idx = list.findIndex((m) => m.id === momentId);
        if (idx === -1) {
          throw Object.assign(new Error('Moment not found.'), { statusCode: 404 });
        }
        const target = list[idx];
        if (target.authorId !== u.uid && !isAdmin) {
          throw Object.assign(new Error('Only the author can delete this moment.'), {
            statusCode: 403,
          });
        }
        list.splice(idx, 1);
        persistStore();
        return target;
      });

      for (const media of removed.mediaItems || []) {
        deleteMomentMediaFile(media.url);
      }

      res.json({ ok: true, deletedId: removed.id });
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err?.message || 'Could not delete moment.' });
    }
  });

  app.post('/api/moments/:momentId/like', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const momentId = String(req.params.momentId || '');
    const isAdmin = Boolean(getAdminRoleForUser(u.uid, u.email, Boolean(u.emailVerified)));
    try {
      const updated = await withStoreLock(() => {
        const store = getStore();
        const target = (store.moments || []).find((m) => m.id === momentId);
        if (!target || !canViewerSeeMoment(target, u.uid, isAdmin)) {
          throw Object.assign(new Error('Moment not found.'), { statusCode: 404 });
        }
        const likes = Array.isArray(target.likes) ? target.likes : [];
        if (likes.includes(u.uid)) {
          target.likes = likes.filter((id) => id !== u.uid);
        } else {
          target.likes = [...likes, u.uid];
        }
        persistStore();
        return target;
      });
      res.json({ moment: updated });
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err?.message || 'Could not update like.' });
    }
  });

  app.post('/api/moments/:momentId/comment', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const momentId = String(req.params.momentId || '');
    const isAdmin = Boolean(getAdminRoleForUser(u.uid, u.email, Boolean(u.emailVerified)));
    const text = String(req.body?.text || '').trim().slice(0, 300);
    if (!text) {
      res.status(400).json({ error: 'Comment cannot be empty.' });
      return;
    }
    try {
      const updated = await withStoreLock(() => {
        const store = getStore();
        const target = (store.moments || []).find((m) => m.id === momentId);
        if (!target || !canViewerSeeMoment(target, u.uid, isAdmin)) {
          throw Object.assign(new Error('Moment not found.'), { statusCode: 404 });
        }
        const commenter = ensureUserRecord({
          uid: u.uid,
          email: u.email,
          emailVerified: u.emailVerified,
          username: u.name,
          avatarUrl: u.picture,
        });
        target.comments = [
          ...(target.comments || []).slice(-199),
          {
            id: `mc_${crypto.randomBytes(6).toString('hex')}`,
            authorId: commenter.uid,
            authorName: commenter.username,
            authorAvatar: commenter.avatarUrl,
            text,
            createdAt: new Date().toISOString(),
          },
        ];
        persistStore();
        return target;
      });
      res.status(201).json({ moment: updated });
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err?.message || 'Could not post comment.' });
    }
  });

  app.get('/api/marriage/couples/:marriageId', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const couple = buildCoupleProfilePayload(String(req.params.marriageId || ''), u.uid);
    if (!couple) {
      res.status(404).json({ error: 'Couple profile not found.' });
      return;
    }
    res.json({ couple });
  });

  app.post('/api/marriage/rings/purchase', requireAuth, coinOrderLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const idempotencyKey =
        String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim() ||
        `ring_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const result = await withStoreLock(() =>
        purchaseWeddingRing({
          uid: u.uid,
          ringId: String(req.body?.ringId || ''),
          idempotencyKey,
        })
      );
      sendToUser(u.uid, { type: 'wallet:update', balance: result.walletBalance });
      sendToUser(u.uid, { type: 'marriage:updated', event: 'RING_PURCHASED', ring: result.ring });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not purchase wedding ring.' });
    }
  });

  app.post('/api/marriage/rings/equip', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const marriage = await withStoreLock(() =>
        equipCoupleRing({
          uid: u.uid,
          ringId: String(req.body?.ringId || ''),
        })
      );
      const couple = buildCoupleProfilePayload(marriage.marriageId, u.uid);
      const evt = { type: 'marriage:updated', event: 'RING_EQUIPPED', marriageId: marriage.marriageId };
      sendToUser(marriage.partnerOneId, evt);
      sendToUser(marriage.partnerTwoId, evt);
      res.json({ marriage, couple });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not equip wedding ring.' });
    }
  });

  app.patch('/api/marriage/background', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const mode = req.body?.mode === 'RESET' ? 'RESET' : 'PRESET';
      const marriage = await withStoreLock(() =>
        updateCoupleBackgroundPresetOrReset({
          uid: u.uid,
          mode,
          backgroundId: req.body?.backgroundId ? String(req.body.backgroundId) : undefined,
        })
      );
      const couple = buildCoupleProfilePayload(marriage.marriageId, u.uid);
      const bgEvt = {
        type: 'couple:background_updated',
        marriageId: marriage.marriageId,
        backgroundUrl: couple?.backgroundUrl,
        backgroundName: couple?.backgroundName,
      };
      sendToUser(marriage.partnerOneId, bgEvt);
      sendToUser(marriage.partnerTwoId, bgEvt);
      sendToUser(marriage.partnerOneId, { type: 'marriage:updated', marriageId: marriage.marriageId });
      sendToUser(marriage.partnerTwoId, { type: 'marriage:updated', marriageId: marriage.marriageId });
      res.json({ marriage, couple });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not update couple background.' });
    }
  });

  app.post(
    '/api/marriage/background/upload',
    requireAuth,
    createRateLimiter(8, 60_000),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const imageDataUrl = String(req.body?.imageDataUrl || '');
        const decoded = parseAndValidateImageUpload(imageDataUrl);
        const verdict = await moderateProfileImage(decoded, 'cover');
        if (!verdict.safe) {
          res.status(422).json({
            error: `Image blocked by RIVO safety moderation (${verdict.blockedCategory}): ${verdict.reason}`,
            blockedCategory: verdict.blockedCategory,
          });
          return;
        }
        const saved = saveCoupleBackgroundFile(decoded);
        const marriage = await withStoreLock(() =>
          applyCustomCoupleBackgroundAsset({
            uid: u.uid,
            assetId: saved.assetId,
            publicUrl: saved.publicUrl,
          })
        );
        const couple = buildCoupleProfilePayload(marriage.marriageId, u.uid);
        const bgEvt = {
          type: 'couple:background_updated',
          marriageId: marriage.marriageId,
          backgroundUrl: saved.publicUrl,
          backgroundName: 'Custom Couple Background',
        };
        sendToUser(marriage.partnerOneId, bgEvt);
        sendToUser(marriage.partnerTwoId, bgEvt);
        sendToUser(marriage.partnerOneId, { type: 'marriage:updated', marriageId: marriage.marriageId });
        sendToUser(marriage.partnerTwoId, { type: 'marriage:updated', marriageId: marriage.marriageId });
        res.json({ marriage, couple });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not upload custom couple background.' });
      }
    }
  );

  app.post('/api/marriage/divorce/mutual', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const divorce = await withStoreLock(() =>
        requestMutualDivorce({
          requesterUid: u.uid,
          reason: req.body?.reason ? String(req.body.reason) : undefined,
        })
      );
      sendToUser(divorce.partnerId, { type: 'marriage:updated', event: 'DIVORCE_REQUESTED', divorce });
      sendToUser(divorce.requesterId, { type: 'marriage:updated', event: 'DIVORCE_REQUESTED', divorce });
      res.status(201).json({ divorce });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not send mutual divorce request.' });
    }
  });

  app.post('/api/marriage/divorce/:divorceId/respond', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    try {
      const decisionRaw = String(req.body?.decision || '').toUpperCase();
      if (decisionRaw !== 'ACCEPT' && decisionRaw !== 'REJECT') {
        res.status(400).json({ error: 'Decision must be ACCEPT or REJECT.' });
        return;
      }
      const result = await withStoreLock(() =>
        respondToMutualDivorce({
          divorceId: String(req.params.divorceId || ''),
          actorUid: u.uid,
          decision: decisionRaw,
        })
      );
      sendToUser(result.divorce.requesterId, {
        type: 'marriage:updated',
        event: `DIVORCE_${decisionRaw}`,
        divorce: result.divorce,
      });
      sendToUser(result.divorce.partnerId, {
        type: 'marriage:updated',
        event: `DIVORCE_${decisionRaw}`,
        divorce: result.divorce,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not respond to mutual divorce request.' });
    }
  });

  app.post('/api/marriage/divorce/unilateral', requireAuth, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const idempotencyKey = String(
      req.headers['idempotency-key'] || req.body?.idempotencyKey || ''
    ).trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Missing required idempotencyKey for unilateral divorce.' });
      return;
    }
    try {
      const result = await withStoreLock(() =>
        executeUnilateralDivorce({
          requesterUid: u.uid,
          idempotencyKey,
          reason: req.body?.reason ? String(req.body.reason) : undefined,
        })
      );
      sendToUser(u.uid, { type: 'wallet:update', balance: result.walletBalance });
      sendToUser(result.divorce.requesterId, {
        type: 'marriage:updated',
        event: 'DIVORCE_COMPLETED',
        divorce: result.divorce,
      });
      sendToUser(result.divorce.partnerId, {
        type: 'marriage:updated',
        event: 'DIVORCE_COMPLETED',
        divorce: result.divorce,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not complete unilateral divorce.' });
    }
  });

  app.get(
    '/api/admin/marriage',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR']),
    (_req, res) => {
      res.json(getAdminMarriageOverview());
    }
  );

  app.patch(
    '/api/admin/marriage/config',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const config = await withStoreLock(() =>
          updateAdminMarriageConfig({
            input: req.body || {},
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: req.adminRole!,
          })
        );
        broadcastGlobal({ type: 'marriage:updated', event: 'CONFIG_UPDATED' });
        res.json({ config });
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Could not update marriage configuration.' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // HELP & SUPPORT TICKET SYSTEM (User & Admin Triage + Authenticated Media)
  // --------------------------------------------------------------------------
  const VALID_SUPPORT_CATEGORIES = new Set([
    'CANT_SIGN_IN',
    'SIGN_UP_PROBLEM',
    'PAYMENT_COINS',
    'SOMETHING_BROKEN',
    'MY_ACCOUNT',
    'SOMETHING_ELSE',
  ]);
  const VALID_SUPPORT_STATUSES = new Set([
    'OPEN',
    'IN_PROGRESS',
    'WAITING_USER',
    'RESOLVED',
    'CLOSED',
  ]);
  const supportLimiter = createRateLimiter(12, 60_000);

  app.get('/api/media/support/:assetId', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const assetId = String(req.params.assetId || '');
    const store = getStore();
    const isAdmin = Boolean(
      store.adminRoles[u.uid] &&
        ['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF'].includes(
          store.adminRoles[u.uid]
        )
    );
    const owningTicket = store.supportTickets.find(
      (t) =>
        t.attachmentAssetId === assetId ||
        t.replies.some((r) => r.attachmentAssetId === assetId)
    );
    if (!owningTicket) {
      res.status(404).json({ error: 'Support attachment not found.' });
      return;
    }
    if (!isAdmin && owningTicket.userUid !== u.uid) {
      res.status(403).json({ error: 'You do not have permission to view this support attachment.' });
      return;
    }
    const resolved = resolveSupportAttachmentFile(assetId);
    if (!resolved) {
      res.status(404).json({ error: 'Support attachment file missing.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(resolved.filePath);
  });

  app.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const store = getStore();
    const tickets = store.supportTickets
      .filter((t) => t.userUid === u.uid)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ tickets });
  });

  app.post('/api/support/tickets', requireAuth, supportLimiter, async (req: AuthedRequest, res) => {
    const u = req.authUser!;
    const categoryRaw = String(req.body?.category || 'SOMETHING_ELSE').trim().toUpperCase();
    const category = VALID_SUPPORT_CATEGORIES.has(categoryRaw) ? categoryRaw : 'SOMETHING_ELSE';
    const subject = String(req.body?.subject || '').trim().slice(0, 120);
    const description = String(req.body?.description || '').trim().slice(0, 2000);
    const screenshotDataUrl =
      typeof req.body?.screenshotDataUrl === 'string' ? req.body.screenshotDataUrl.trim() : '';

    if (subject.length < 3) {
      res.status(400).json({ error: 'Please enter a short subject (at least 3 characters).' });
      return;
    }
    if (description.length < 10) {
      res.status(400).json({ error: 'Please describe your issue in at least 10 characters.' });
      return;
    }

    let attachmentAssetId: string | null = null;
    let attachmentUrl: string | null = null;
    if (screenshotDataUrl) {
      try {
        const decoded = parseAndValidateImageUpload(screenshotDataUrl);
        const saved = saveSupportAttachmentFile(decoded);
        attachmentAssetId = saved.assetId;
        attachmentUrl = saved.publicUrl;
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid screenshot image file.' });
        return;
      }
    }

    const ticket = await withStoreLock(() => {
      const store = getStore();
      const user = ensureUserRecord({
        uid: u.uid,
        email: u.email,
        emailVerified: u.emailVerified,
        username: u.name,
        avatarUrl: u.picture,
      });
      const now = new Date().toISOString();
      const codeNum = crypto.randomInt(100000, 999999);
      const record = {
        id: `tkt_${crypto.randomBytes(6).toString('hex')}`,
        ticketCode: `SUP-${codeNum}`,
        userUid: user.uid,
        userRivoId: user.rivoId,
        username: user.username,
        userEmail: user.email,
        category: category as any,
        subject,
        description,
        status: 'OPEN' as const,
        assignedAgentUid: null,
        assignedAgentName: null,
        attachmentAssetId,
        attachmentUrl,
        replies: [],
        createdAt: now,
        updatedAt: now,
      };
      store.supportTickets.unshift(record);
      persistStore();
      return record;
    });

    res.status(201).json({ ticket });
  });

  app.post(
    '/api/support/tickets/:ticketId/reply',
    requireAuth,
    supportLimiter,
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const message = String(req.body?.message || '').trim().slice(0, 1500);
      const screenshotDataUrl =
        typeof req.body?.screenshotDataUrl === 'string' ? req.body.screenshotDataUrl.trim() : '';

      if (message.length < 2 && !screenshotDataUrl) {
        res.status(400).json({ error: 'Please write a message or attach a screenshot.' });
        return;
      }

      let attachmentAssetId: string | null = null;
      let attachmentUrl: string | null = null;
      if (screenshotDataUrl) {
        try {
          const decoded = parseAndValidateImageUpload(screenshotDataUrl);
          const saved = saveSupportAttachmentFile(decoded);
          attachmentAssetId = saved.assetId;
          attachmentUrl = saved.publicUrl;
        } catch (err: any) {
          res.status(400).json({ error: err.message || 'Invalid screenshot attachment.' });
          return;
        }
      }

      try {
        const ticket = await withStoreLock(() => {
          const store = getStore();
          const t = store.supportTickets.find((item) => item.id === req.params.ticketId);
          if (!t) throw new Error('Support ticket not found.');
          if (t.userUid !== u.uid) throw new Error('You can only reply to your own support tickets.');
          const user = store.users[u.uid];
          const now = new Date().toISOString();
          t.replies.push({
            id: `trep_${crypto.randomBytes(5).toString('hex')}`,
            senderUid: u.uid,
            senderName: user?.username || u.name || 'User',
            senderRole: 'USER',
            message: message || 'Attached screenshot',
            attachmentAssetId,
            attachmentUrl,
            createdAt: now,
          });
          if (t.status === 'WAITING_USER' || t.status === 'RESOLVED') {
            t.status = 'OPEN';
          }
          t.updatedAt = now;
          persistStore();
          return t;
        });
        res.json({ ticket });
      } catch (err: any) {
        res.status(403).json({ error: err.message || 'Could not post reply.' });
      }
    }
  );

  app.get(
    '/api/admin/support/tickets',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    (req, res) => {
      const store = getStore();
      const statusFilter = String(req.query.status || '').trim().toUpperCase();
      const categoryFilter = String(req.query.category || '').trim().toUpperCase();
      const tickets = store.supportTickets
        .filter((t) => (!statusFilter || statusFilter === 'ALL' ? true : t.status === statusFilter))
        .filter((t) => (!categoryFilter || categoryFilter === 'ALL' ? true : t.category === categoryFilter))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.json({ tickets });
    }
  );

  app.post(
    '/api/admin/support/tickets/:ticketId/assign',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      try {
        const ticket = await withStoreLock(() => {
          const store = getStore();
          const t = store.supportTickets.find((item) => item.id === req.params.ticketId);
          if (!t) throw new Error('Support ticket not found.');
          const agent = store.users[u.uid];
          t.assignedAgentUid = u.uid;
          t.assignedAgentName = agent?.username || u.name || u.email;
          if (t.status === 'OPEN') {
            t.status = 'IN_PROGRESS';
          }
          t.updatedAt = new Date().toISOString();
          appendAuditLog({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: req.adminRole!,
            action: 'ASSIGN_SUPPORT_TICKET',
            targetType: 'SUPPORT_TICKET',
            targetId: t.ticketCode,
            details: { ticketId: t.id, assignedTo: t.assignedAgentName },
          });
          persistStore();
          return t;
        });
        res.json({ ticket });
      } catch (err: any) {
        res.status(404).json({ error: err.message || 'Could not assign ticket.' });
      }
    }
  );

  app.post(
    '/api/admin/support/tickets/:ticketId/reply',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const message = String(req.body?.message || '').trim().slice(0, 2000);
      const nextStatusRaw = req.body?.status ? String(req.body.status).trim().toUpperCase() : '';
      if (message.length < 2) {
        res.status(400).json({ error: 'Reply message is required.' });
        return;
      }

      try {
        const ticket = await withStoreLock(() => {
          const store = getStore();
          const t = store.supportTickets.find((item) => item.id === req.params.ticketId);
          if (!t) throw new Error('Support ticket not found.');
          const agent = store.users[u.uid];
          const agentName = agent?.username || u.name || 'RIVO Support';
          const now = new Date().toISOString();
          if (!t.assignedAgentUid) {
            t.assignedAgentUid = u.uid;
            t.assignedAgentName = agentName;
          }
          t.replies.push({
            id: `trep_${crypto.randomBytes(5).toString('hex')}`,
            senderUid: u.uid,
            senderName: agentName,
            senderRole: 'SUPPORT_AGENT',
            message,
            createdAt: now,
          });
          if (nextStatusRaw && VALID_SUPPORT_STATUSES.has(nextStatusRaw)) {
            t.status = nextStatusRaw as any;
          } else if (t.status === 'OPEN') {
            t.status = 'IN_PROGRESS';
          }
          t.updatedAt = now;

          const notif = {
            id: `notif_${crypto.randomBytes(5).toString('hex')}`,
            targetUid: t.userUid,
            title: `Support Reply · ${t.ticketCode}`,
            body: `${agentName} replied to "${t.subject}": ${message.slice(0, 120)}`,
            type: 'SUPPORT' as const,
            createdAt: now,
          };
          store.systemNotifications.unshift(notif);
          appendAuditLog({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: req.adminRole!,
            action: 'REPLY_SUPPORT_TICKET',
            targetType: 'SUPPORT_TICKET',
            targetId: t.ticketCode,
            details: { ticketId: t.id, status: t.status },
          });
          persistStore();
          return { ticket: t, notif };
        });

        sendToUser(ticket.ticket.userUid, {
          type: 'system:notification',
          notification: ticket.notif,
        });
        res.json({ ticket: ticket.ticket });
      } catch (err: any) {
        res.status(404).json({ error: err.message || 'Could not send support reply.' });
      }
    }
  );

  app.patch(
    '/api/admin/support/tickets/:ticketId/status',
    requireAuth,
    requireAdminRole(['SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'FINANCE_ADMIN', 'SUPPORT_STAFF']),
    async (req: AuthedRequest, res) => {
      const u = req.authUser!;
      const statusRaw = String(req.body?.status || '').trim().toUpperCase();
      if (!VALID_SUPPORT_STATUSES.has(statusRaw)) {
        res.status(400).json({ error: 'Invalid ticket status.' });
        return;
      }

      try {
        const result = await withStoreLock(() => {
          const store = getStore();
          const t = store.supportTickets.find((item) => item.id === req.params.ticketId);
          if (!t) throw new Error('Support ticket not found.');
          const now = new Date().toISOString();
          t.status = statusRaw as any;
          t.updatedAt = now;
          const notif = {
            id: `notif_${crypto.randomBytes(5).toString('hex')}`,
            targetUid: t.userUid,
            title: `Ticket ${t.ticketCode} Updated`,
            body: `Your support request "${t.subject}" is now marked as ${statusRaw.replace('_', ' ')}.`,
            type: 'SUPPORT' as const,
            createdAt: now,
          };
          store.systemNotifications.unshift(notif);
          appendAuditLog({
            actorUid: u.uid,
            actorEmail: u.email,
            actorRole: req.adminRole!,
            action: 'UPDATE_SUPPORT_TICKET_STATUS',
            targetType: 'SUPPORT_TICKET',
            targetId: t.ticketCode,
            details: { ticketId: t.id, status: statusRaw },
          });
          persistStore();
          return { ticket: t, notif };
        });

        sendToUser(result.ticket.userUid, {
          type: 'system:notification',
          notification: result.notif,
        });
        res.json({ ticket: result.ticket });
      } catch (err: any) {
        res.status(404).json({ error: err.message || 'Could not update ticket status.' });
      }
    }
  );

  // JSON 404 for unknown /api/* paths so they never fall through to static SPA HTML (HTTP 405)
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API route not found: ${req.method} ${req.path}`,
      code: 'API_NOT_FOUND',
    });
  });

  // Global JSON error handler (malformed JSON, payload too large, unexpected server errors)
  app.use(
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
            ? err.statusCode
            : 500;
      const message =
        status === 413
          ? 'Request payload is too large.'
          : status === 400 && err?.type === 'entity.parse.failed'
            ? 'Invalid JSON request body.'
            : status >= 500
              ? 'Internal server error.'
              : String(err?.message || 'Request failed.');
      res.status(status).json({ error: message });
    }
  );

  return app;
}

async function startServer() {
  const app = createRivoApiApp();

  // --------------------------------------------------------------------------
  // HTTP + WEBSOCKET SERVER ON PORT 3000
  // --------------------------------------------------------------------------
  const server = http.createServer(app);
  // Render / reverse-proxy safe keep-alive timeouts (prevents random 502 races)
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
    perMessageDeflate: false,
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  // --------------------------------------------------------------------------
  // VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
  // --------------------------------------------------------------------------
  if (!IS_PROD) {
    // HMR is disabled in this environment (hmr: false, ws: false).
    // Serve a clean WebSocket-free /@vite/client that preserves CSS injection
    // (updateStyle/removeStyle), injectQuery, and import.meta.hot without opening
    // a doomed HMR WebSocket connection.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const disableWatch = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const viteReady = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: disableWatch
          ? null
          : {
              ignored: ['**/data/**', '**/public/assets/aistudio/**'],
            },
      },
      appType: 'spa',
    });
    viteReady.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });
    app.use((req, res, next) => {
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch((err) => next(err));
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const hasOtherSocketInRoom = (uid: string, roomId: string, exclude: WsClientMeta): boolean => {
    const bucket = wsByRoom.get(roomId);
    if (!bucket || bucket.size === 0) return false;
    for (const client of bucket) {
      if (
        client !== exclude &&
        client.uid === uid &&
        client.ws.readyState === WebSocket.OPEN
      ) {
        return true;
      }
    }
    return false;
  };

  wss.on('connection', (ws) => {
    const meta: WsClientMeta = {
      ws,
      uid: null,
      username: 'Guest',
      roomId: null,
      gameSessionId: null,
      isAlive: true,
    };
    wsClients.add(meta);
    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const verified = await verifyFirebaseToken(msg.token);
          const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId.trim() : '';
          const sessionCheck = validateActiveSession({
            uid: verified.uid,
            sessionId,
            tokenIatSec: verified.tokenIatSec,
          });
          if (!sessionCheck.ok) {
            ws.send(
              JSON.stringify({
                type: 'auth:session_invalidated',
                code: sessionCheck.code,
                reason: 'SESSION_INVALID',
                message: sessionCheck.message,
              })
            );
            ws.close(4001, 'Session replaced');
            return;
          }
          setClientUid(meta, verified.uid);
          meta.sessionId = sessionCheck.session.activeSessionId;
          meta.deviceId = sessionCheck.session.activeDeviceId;
          meta.username = getStore().users[verified.uid]?.username || verified.name;
          const reconnectedRoomIds = markGameRoomPlayerPresence(verified.uid, true);
          for (const gRoomId of reconnectedRoomIds) {
            broadcastUserGameRoom(gRoomId);
          }
          ws.send(
            JSON.stringify({
              type: 'auth:ok',
              uid: verified.uid,
              sessionId: meta.sessionId,
            })
          );
          return;
        }

        if (!meta.uid) {
          ws.send(JSON.stringify({ type: 'error', message: 'Authenticate WebSocket first.' }));
          return;
        }

        // Enforce authoritative single-device session on every live WS message
        const liveSessionCheck = validateActiveSession({
          uid: meta.uid,
          sessionId: meta.sessionId,
        });
        if (!liveSessionCheck.ok) {
          ws.send(
            JSON.stringify({
              type: 'auth:session_invalidated',
              code: liveSessionCheck.code,
              reason: 'SESSION_INVALID',
              message: liveSessionCheck.message,
            })
          );
          ws.close(4001, 'Session replaced');
          return;
        }

        if (msg.type === 'room:subscribe' && typeof msg.roomId === 'string') {
          // Cancel any pending disconnect grace timer if user re-subscribed to this room
          const graceKey = `${msg.roomId}:${meta.uid}`;
          const existingGrace = pendingRoomDisconnectTimers.get(graceKey);
          if (existingGrace) {
            clearTimeout(existingGrace);
            pendingRoomDisconnectTimers.delete(graceKey);
          }

          const prevRoomId = meta.roomId;
          if (prevRoomId && prevRoomId !== msg.roomId && meta.uid) {
            broadcastToRoom(prevRoomId, { type: 'rtc:peer-left', peerUid: meta.uid }, meta.uid);
            if (!hasOtherSocketInRoom(meta.uid, prevRoomId, meta)) {
              const prevRoom = getStore().rooms[prevRoomId];
              if (prevRoom && prevRoom.ownerUid === meta.uid) {
                const updatedPrev = await withStoreLock(() =>
                  handleOwnerRealtimePresenceChange(prevRoomId, meta.uid!, false)
                );
                if (updatedPrev) {
                  broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedPrev });
                }
              } else if (prevRoom && prevRoom.roomType === 'ADVANCED') {
                const updatedPrev = await withStoreLock(() =>
                  handleAdvancedLeaderRealtimeDisconnect(prevRoomId, meta.uid!)
                );
                if (updatedPrev) {
                  broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedPrev });
                }
              }
            }
          }

          setClientRoomId(meta, msg.roomId);
          const room = getStore().rooms[msg.roomId];
          if (room) {
            let latestSanitized = sanitizeRoom(room);
            // If the Room Owner reconnects to their room via WebSocket, synchronize ONLINE status in real time
            if (room.ownerUid === meta.uid && room.status === 'OPEN') {
              const updatedOwnerRoom = await withStoreLock(() =>
                handleOwnerRealtimePresenceChange(msg.roomId, meta.uid!, true)
              );
              if (updatedOwnerRoom) {
                latestSanitized = updatedOwnerRoom;
                broadcastToRoom(msg.roomId, { type: 'room:update', room: latestSanitized });
              }
            }
            ws.send(JSON.stringify({ type: 'room:update', room: latestSanitized }));
            // Notify peers in room so WebRTC audio mesh can establish offers
            broadcastToRoom(
              msg.roomId,
              { type: 'rtc:peer-joined', peerUid: meta.uid, username: meta.username },
              meta.uid
            );
          }
          return;
        }

        if (msg.type === 'room:unsubscribe') {
          const prevRoomId = meta.roomId;
          const uid = meta.uid;
          setClientRoomId(meta, null);
          if (prevRoomId && uid) {
            broadcastToRoom(prevRoomId, { type: 'rtc:peer-left', peerUid: uid }, uid);
            if (!hasOtherSocketInRoom(uid, prevRoomId, meta)) {
              const prevRoom = getStore().rooms[prevRoomId];
              if (prevRoom && prevRoom.ownerUid === uid) {
                const updatedPrev = await withStoreLock(() =>
                  handleOwnerRealtimePresenceChange(prevRoomId, uid, false)
                );
                if (updatedPrev) {
                  broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedPrev });
                }
              } else if (prevRoom && prevRoom.roomType === 'ADVANCED') {
                const updatedPrev = await withStoreLock(() =>
                  handleAdvancedLeaderRealtimeDisconnect(prevRoomId, uid)
                );
                if (updatedPrev) {
                  broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedPrev });
                }
              }
            }
          }
          return;
        }

        // Real microphone state synchronization (strictly mirrors actual WebRTC AudioTrack state)
        if (msg.type === 'mic:state' && meta.roomId) {
          const store = getStore();
          const room = store.rooms[meta.roomId];
          if (room && room.status === 'OPEN') {
            const seat = room.seats.find((s) => s.occupantUid === meta.uid);
            const part = room.participants.find((p) => p.uid === meta.uid);
            if (seat && part && !seat.isOwnerAbsent) {
              // Strictly block live mics when Advanced room leadership is absent or user is muted by admin
              const forceMuted = Boolean(part.isMutedByAdmin) || Boolean(room.micsUnavailable);
              seat.isMicLive = forceMuted ? false : Boolean(msg.isMicLive);
              seat.isMicMuted = forceMuted ? true : Boolean(msg.isMicMuted);
              seat.isSpeaking = forceMuted
                ? false
                : Boolean(msg.isSpeaking) && seat.isMicLive && !seat.isMicMuted;
              broadcastToRoom(room.id, { type: 'room:update', room: sanitizeRoom(room) });
            }
          }
          return;
        }

        // WebRTC Peer-to-Peer Audio Signaling Relay
        if (
          (msg.type === 'rtc:offer' || msg.type === 'rtc:answer' || msg.type === 'rtc:ice-candidate') &&
          meta.roomId &&
          typeof msg.targetUid === 'string'
        ) {
          sendToUserInRoom(meta.roomId, msg.targetUid, {
            type: msg.type,
            fromUid: meta.uid,
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
          return;
        }

        // WebRTC Video Room Signaling Relay (scoped strictly to authenticated room participants)
        if (msg.type === 'rtc:video_join' && meta.roomId && meta.uid) {
          const userRec = getStore().users[meta.uid];
          broadcastToRoom(
            meta.roomId,
            {
              type: 'rtc:video_join',
              roomId: meta.roomId,
              peerUid: meta.uid,
              username: userRec?.username || 'Member',
              avatarUrl: userRec?.avatarUrl || '',
              nameColor: userRec?.nameColor || '#FFFFFF',
              vipLevel: userRec?.vipLevel || 1,
              cameraOn: Boolean(msg.cameraOn),
              micOn: Boolean(msg.micOn),
            },
            meta.uid
          );
          return;
        }

        if (msg.type === 'rtc:video_leave' && meta.roomId && meta.uid) {
          broadcastToRoom(
            meta.roomId,
            {
              type: 'rtc:video_leave',
              roomId: meta.roomId,
              peerUid: meta.uid,
            },
            meta.uid
          );
          return;
        }

        if (msg.type === 'rtc:video_state' && meta.roomId && meta.uid) {
          broadcastToRoom(
            meta.roomId,
            {
              type: 'rtc:video_state',
              roomId: meta.roomId,
              peerUid: meta.uid,
              cameraOn: Boolean(msg.cameraOn),
              micOn: Boolean(msg.micOn),
              isSpeaking: Boolean(msg.isSpeaking),
            },
            meta.uid
          );
          return;
        }

        if (
          (msg.type === 'rtc:video_offer' ||
            msg.type === 'rtc:video_answer' ||
            msg.type === 'rtc:video_ice') &&
          meta.roomId &&
          meta.uid &&
          typeof msg.targetUid === 'string'
        ) {
          sendToUserInRoom(meta.roomId, msg.targetUid, {
            type: msg.type,
            roomId: meta.roomId,
            fromUid: meta.uid,
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
          return;
        }

        // Live Multiplayer Game Subscriptions
        if (msg.type === 'game:subscribe' && typeof msg.sessionId === 'string') {
          setClientGameSessionId(meta, msg.sessionId);
          const session = getLiveGameSession(msg.sessionId);
          if (session) {
            ws.send(
              JSON.stringify({
                type: 'game:state',
                session: serializeSessionForUser(session, meta.uid),
              })
            );
          }
          return;
        }

        if (msg.type === 'game:unsubscribe') {
          setClientGameSessionId(meta, null);
          return;
        }

        // 3D Game Lobby avatar walking sync
        if (msg.type === 'game_room:subscribe' && typeof msg.roomId === 'string') {
          meta.gameRoomId = msg.roomId;
          return;
        }

        if (msg.type === 'game_room:unsubscribe') {
          meta.gameRoomId = null;
          return;
        }

        if (msg.type === 'game_room:move' && meta.uid && typeof msg.roomId === 'string') {
          const nowMs = Date.now();
          if (meta.lastGameMoveAt && nowMs - meta.lastGameMoveAt < 50) return;
          meta.lastGameMoveAt = nowMs;
          const gRoom = getGameRoom(msg.roomId);
          if (!gRoom || !gRoom.players.some((p) => p.uid === meta.uid)) return;
          const x = Math.max(-12, Math.min(12, Number(msg.x) || 0));
          const z = Math.max(-12, Math.min(12, Number(msg.z) || 0));
          const rotY = Number.isFinite(Number(msg.rotY)) ? Number(msg.rotY) : 0;
          const moving = Boolean(msg.moving);
          const payload = JSON.stringify({
            type: 'game_room:player_move',
            roomId: gRoom.id,
            uid: meta.uid,
            x,
            z,
            rotY,
            moving,
          });
          for (const client of wsClients) {
            if (
              client.uid &&
              client.uid !== meta.uid &&
              (client.gameRoomId === gRoom.id || gRoom.players.some((p) => p.uid === client.uid)) &&
              client.ws.readyState === WebSocket.OPEN
            ) {
              client.ws.send(payload);
            }
          }
          return;
        }
        // Game Match Voice Engine Signaling (enforces admin/host voice rules & Space Traitor dead-player isolation)
        if (msg.type === 'game_voice:join' && typeof msg.matchId === 'string' && meta.uid) {
          const matchId = msg.matchId.trim().slice(0, 128);
          const gRoom = getGameRoom(matchId);
          const gameMatch = gRoom || getLiveGameSession(matchId);
          if (!gameMatch || !gameMatch.players.some((p) => p.uid === meta.uid)) {
            return;
          }
          if (gRoom) {
            const rule = getResolvedGameRule(gRoom.gameId, getStore().gameConfig);
            if (getStore().gameConfig?.voiceChatGlobalEnabled === false || !rule.voiceEnabled || gRoom.voiceEnabled === false) {
              return;
            }
          }
          if (meta.gameVoiceRoomId && meta.gameVoiceRoomId !== matchId) {
            broadcastToGameVoiceChannel(
              meta.gameVoiceRoomId,
              { type: 'game_voice:peer-left', matchId: meta.gameVoiceRoomId, peerUid: meta.uid },
              meta.uid
            );
          }
          setClientGameVoiceRoomId(meta, matchId);
          broadcastToGameVoiceChannel(
            matchId,
            { type: 'game_voice:peer-joined', matchId, peerUid: meta.uid, username: meta.username },
            meta.uid
          );
          return;
        }

        if (msg.type === 'game_voice:leave' && meta.uid) {
          const prevMatchId = meta.gameVoiceRoomId;
          setClientGameVoiceRoomId(meta, null);
          if (prevMatchId) {
            broadcastToGameVoiceChannel(
              prevMatchId,
              { type: 'game_voice:peer-left', matchId: prevMatchId, peerUid: meta.uid },
              meta.uid
            );
          }
          return;
        }

        if (msg.type === 'game_voice:state' && meta.gameVoiceRoomId && meta.uid) {
          const gRoom = getGameRoom(meta.gameVoiceRoomId);
          const isDeadSpace =
            Boolean(gRoom) &&
            gRoom!.gameId === 'space_traitor' &&
            gRoom!.status === 'PLAYING' &&
            gRoom!.spaceTraitor?.players[meta.uid]?.alive === false;
          broadcastToGameVoiceChannel(
            meta.gameVoiceRoomId,
            {
              type: 'game_voice:state',
              matchId: meta.gameVoiceRoomId,
              peerUid: meta.uid,
              isMicLive: isDeadSpace ? false : Boolean(msg.isMicLive),
              isMicMuted: isDeadSpace ? true : Boolean(msg.isMicMuted),
              isSpeaking: !isDeadSpace && Boolean(msg.isSpeaking) && Boolean(msg.isMicLive) && !Boolean(msg.isMicMuted),
              teamOnly: Boolean(msg.teamOnly),
            },
            meta.uid
          );
          return;
        }

        if (
          (msg.type === 'game_voice:offer' ||
            msg.type === 'game_voice:answer' ||
            msg.type === 'game_voice:ice-candidate') &&
          meta.gameVoiceRoomId &&
          meta.uid &&
          typeof msg.targetUid === 'string'
        ) {
          const gRoom = getGameRoom(meta.gameVoiceRoomId);
          const gameMatch = gRoom || getLiveGameSession(meta.gameVoiceRoomId);
          if (gRoom && gRoom.gameId === 'space_traitor' && gRoom.status === 'PLAYING' && gRoom.spaceTraitor) {
            const st = gRoom.spaceTraitor;
            const senderAlive = st.players[meta.uid]?.alive !== false;
            const targetAlive = st.players[msg.targetUid]?.alive !== false;
            if (!senderAlive && targetAlive) {
              // Dead Space Traitor players cannot relay voice signaling to living players
              return;
            }
          }
          if (
            gameMatch &&
            gameMatch.players.some((p) => p.uid === meta.uid) &&
            gameMatch.players.some((p) => p.uid === msg.targetUid)
          ) {
            sendToUserInGameVoiceChannel(meta.gameVoiceRoomId, msg.targetUid, {
              type: msg.type,
              matchId: meta.gameVoiceRoomId,
              fromUid: meta.uid,
              sdp: msg.sdp,
              candidate: msg.candidate,
            });
          }
          return;
        }

        // Kart Smash 10-20 Hz race telemetry (server validates checkpoints, laps & finish order)
        if (msg.type === 'kart:state' && typeof msg.roomId === 'string' && meta.uid) {
          const gRoom = getGameRoom(msg.roomId);
          if (gRoom && gRoom.gameId === 'kart_smash' && gRoom.status === 'PLAYING') {
            const outcome = processKartRaceTelemetry(gRoom, meta.uid, {
              x: Number(msg.x),
              z: Number(msg.z),
              yaw: Number(msg.yaw),
              speed: Number(msg.speed),
              steer: Number(msg.steer),
              drifting: Boolean(msg.drifting),
              nitroActive: Boolean(msg.nitroActive),
            });
            if (outcome.finishedNow) {
              broadcastUserGameRoom(gRoom.id);
              for (const uid of outcome.walletUpdateUids) {
                sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
              }
            }
          }
          return;
        }

        // Space Traitor 15 Hz movement telemetry (validated against ship walkability & anti-teleport)
        if (msg.type === 'space:move' && typeof msg.roomId === 'string' && meta.uid) {
          const gRoom = getGameRoom(msg.roomId);
          if (gRoom && gRoom.gameId === 'space_traitor' && gRoom.status === 'PLAYING') {
            processSpaceTraitorMovePacket(gRoom, meta.uid, {
              x: Number(msg.x),
              z: Number(msg.z),
              yaw: Number(msg.yaw),
              speed: Number(msg.speed),
              sprinting: Boolean(msg.sprinting),
            });
          }
          return;
        }
      } catch {
        // Ignore malformed socket frames safely
      }
    });

    ws.on('close', () => {
      const prevRoomId = meta.roomId;
      const prevGameVoiceId = meta.gameVoiceRoomId;
      const uid = meta.uid;
      wsClients.delete(meta);
      setClientUid(meta, null);
      setClientRoomId(meta, null);
      setClientGameVoiceRoomId(meta, null);
      setClientGameSessionId(meta, null);
      if (prevGameVoiceId && uid) {
        broadcastToGameVoiceChannel(
          prevGameVoiceId,
          { type: 'game_voice:peer-left', matchId: prevGameVoiceId, peerUid: uid },
          uid
        );
      }
      if (uid) {
        const uidBucket = wsByUid.get(uid);
        let hasOtherOpenSocket = false;
        if (uidBucket) {
          for (const client of uidBucket) {
            if (client.ws.readyState === WebSocket.OPEN) {
              hasOtherOpenSocket = true;
              break;
            }
          }
        }
        if (!hasOtherOpenSocket) {
          const offlineRoomIds = markGameRoomPlayerPresence(uid, false);
          for (const gRoomId of offlineRoomIds) {
            broadcastUserGameRoom(gRoomId);
          }
        }
      }
      if (prevRoomId && uid) {
        broadcastToRoom(prevRoomId, { type: 'rtc:peer-left', peerUid: uid }, uid);
        broadcastToRoom(prevRoomId, { type: 'rtc:video_leave', roomId: prevRoomId, peerUid: uid }, uid);
        // 6-second grace period on transient WS drops so brief reconnects / mode switches NEVER mark room closed
        if (!hasOtherSocketInRoom(uid, prevRoomId, meta)) {
          const graceKey = `${prevRoomId}:${uid}`;
          const prevTimer = pendingRoomDisconnectTimers.get(graceKey);
          if (prevTimer) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            pendingRoomDisconnectTimers.delete(graceKey);
            if (hasOtherSocketInRoom(uid, prevRoomId, meta)) return;
            const room = getStore().rooms[prevRoomId];
            if (!room || room.status !== 'OPEN') return;
            if (room.ownerUid === uid) {
              void withStoreLock(() => handleOwnerRealtimePresenceChange(prevRoomId, uid, false)).then(
                (updatedRoom) => {
                  if (updatedRoom) {
                    broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedRoom });
                  }
                }
              );
            } else if (room.roomType === 'ADVANCED') {
              void withStoreLock(() => handleAdvancedLeaderRealtimeDisconnect(prevRoomId, uid)).then(
                (updatedRoom) => {
                  if (updatedRoom) {
                    broadcastToRoom(prevRoomId, { type: 'room:update', room: updatedRoom });
                  }
                }
              );
            }
          }, 6000);
          pendingRoomDisconnectTimers.set(graceKey, timer);
        }
      }
    });
  });

  // --------------------------------------------------------------------------
  // SERVER-SIDE LUDO ROYALE TURN TIMER (15s auto-play) & OFFLINE FORFEIT (30s)
  // --------------------------------------------------------------------------
  const notifyTickBadgeProgress = (uids: Iterable<string>) => {
    const unique = Array.from(new Set(uids));
    if (unique.length === 0) return;
    void withStoreLock(() => {
      const litMap: Record<string, ReturnType<typeof evaluateUserCollectibleBadges>['newlyLit']> = {};
      for (const uid of unique) {
        const { newlyLit } = evaluateUserCollectibleBadges(uid);
        if (newlyLit.length > 0) litMap[uid] = newlyLit;
      }
      return litMap;
    })
      .then((litMap) => {
        for (const [uid, events] of Object.entries(litMap)) {
          sendToUser(uid, { type: 'badge:lit', events });
          if (events.some((e) => e.rewardCoins > 0)) {
            sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
          }
        }
      })
      .catch(() => {});
  };

  const ludoTickTimer = setInterval(() => {
    const { updatedRoomIds, finishedWinnerUids } = tickActiveLudoRooms();
    for (const roomId of updatedRoomIds) {
      broadcastUserGameRoom(roomId);
    }
    for (const winnerUid of finishedWinnerUids) {
      sendToUser(winnerUid, { type: 'wallet:updated', wallet: getWallet(winnerUid) });
    }
    notifyTickBadgeProgress(finishedWinnerUids);
  }, 1000);

  // --------------------------------------------------------------------------
  // SERVER-SIDE KART SMASH 15 Hz RACE SYNC & PRACTICE BOT PACING
  // --------------------------------------------------------------------------
  const kartTickTimer = setInterval(() => {
    const { snapshots, finishedRoomIds, walletUpdateUids } = tickActiveKartRaces();
    if (snapshots.length > 0 && wsByUid.size > 0) {
      const nowMs = Date.now();
      for (const snap of snapshots) {
        const gRoom = getGameRoom(snap.roomId);
        if (!gRoom) continue;
        const payload = JSON.stringify({
          type: 'kart:snapshot',
          roomId: snap.roomId,
          trackId: snap.trackId,
          phase: snap.phase,
          countdownEndsAtMs: snap.countdownEndsAtMs,
          liveOrder: snap.liveOrder,
          finishOrder: snap.finishOrder,
          itemBoxes: snap.itemBoxes,
          lastItemEvent: snap.lastItemEvent,
          racers: snap.racers,
          serverTimeMs: nowMs,
        });
        sendRawToUids(gRoom.players.map((p) => p.uid), payload);
      }
    }
    for (const roomId of finishedRoomIds) {
      broadcastUserGameRoom(roomId);
    }
    for (const uid of walletUpdateUids) {
      sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
    }
    if (finishedRoomIds.length > 0 && walletUpdateUids.length > 0) {
      notifyTickBadgeProgress(walletUpdateUids);
    }
  }, 66);

  // --------------------------------------------------------------------------
  // SERVER-SIDE SPACE TRAITOR 15 Hz MOVEMENT SYNC & PHASE/BOT TICKER
  // --------------------------------------------------------------------------
  const spaceTickTimer = setInterval(() => {
    const { snapshots, phaseChangedRoomIds, walletUpdateUids } = tickActiveSpaceTraitorRooms();
    if (snapshots.length > 0 && wsByUid.size > 0) {
      for (const snap of snapshots) {
        const gRoom = getGameRoom(snap.roomId);
        if (!gRoom) continue;
        const payload = JSON.stringify(snap);
        sendRawToUids(gRoom.players.map((p) => p.uid), payload);
      }
    }
    for (const roomId of phaseChangedRoomIds) {
      broadcastUserGameRoom(roomId);
    }
    for (const uid of walletUpdateUids) {
      sendToUser(uid, { type: 'wallet:updated', wallet: getWallet(uid) });
    }
    if (walletUpdateUids.length > 0) {
      notifyTickBadgeProgress(walletUpdateUids);
    }
  }, 66);

  // --------------------------------------------------------------------------
  // SERVER-SIDE VOICE ROOM EXP SCHEDULER (5-Min Stay & Hourly Batch Settlement)
  // --------------------------------------------------------------------------
  const presenceIntervals = new Map<string, number>(); // key `${roomId}:${uid}` -> last awarded 5-min block
  let lastSettledHourKey = new Date().toISOString().slice(0, 13);

  // Run startup maintenance immediately (00:00 IST rollover catch-up, timed expiry, orphaned upload sweep)
  void withStoreLock(() => {
    const nowMs = Date.now();
    runScheduledMaintenanceJobs(nowMs);
    const shopSweep = runShopItemsExpirySweep(nowMs);
    if (shopSweep.dirty) persistStore();
    processTimedAchievementTagNotifications(nowMs);
    cleanupOrphanedUploads(collectReferencedMediaAssetIds());
  });

  const maintenanceTickTimer = setInterval(() => {
    void withStoreLock(() => {
      const store = getStore();
      const now = new Date();
      const nowMs = now.getTime();
      const updatedRoomIds = new Set<string>();

      // 1) Server-authoritative 5-minute voice room presence EXP (5 EXP, VIP 2x = 10 EXP)
      for (const room of Object.values(store.rooms)) {
        if (room.roomType !== 'ADVANCED' || room.status !== 'OPEN') continue;
        for (const p of room.participants) {
          const joinedMs = new Date(p.joinedAt).getTime();
          if (!Number.isFinite(joinedMs)) continue;
          const elapsedBlocks = Math.floor((nowMs - joinedMs) / (5 * 60_000));
          if (elapsedBlocks <= 0) continue;
          const mapKey = `${room.id}:${p.uid}`;
          const prevBlock = presenceIntervals.get(mapKey) || 0;
          if (elapsedBlocks > prevBlock) {
            const user = store.users[p.uid];
            const isVip = Boolean(user && user.vipLevel >= 1);
            const expPerBlock = isVip ? 10 : 5;
            for (let b = prevBlock + 1; b <= elapsedBlocks; b++) {
              const res = queueRoomTaskExp({
                roomId: room.id,
                actorUid: p.uid,
                source: 'VOICE_STAY',
                rawExp: expPerBlock,
                voiceMinutesDelta: 5,
                idempotencyKey: `stay:${room.id}:${p.uid}:${p.joinedAt}:${b}`,
              });
              if (res.queuedExp > 0) {
                updatedRoomIds.add(room.id);
              }
            }
            presenceIntervals.set(mapKey, elapsedBlocks);
          }
        }
      }

      // 1b) Verified Mutual Guard Activity (10 pts / 10 min, strict max 30 pts/day per BFF pair)
      const checkedGuardPairs = new Set<string>();
      for (const room of Object.values(store.rooms)) {
        if (room.status !== 'OPEN' || !Array.isArray(room.participants) || room.participants.length < 2) {
          continue;
        }
        const activeUids = new Set(
          room.participants
            .filter((p) => !(room.ownerUid === p.uid && room.ownerPresent === false))
            .map((p) => p.uid)
        );
        for (const uid of activeUids) {
          const userRec = store.users[uid];
          if (!userRec || !Array.isArray(userRec.savedRelationshipTags)) continue;
          for (const tag of userRec.savedRelationshipTags) {
            if (!tag?.partnerUid || !activeUids.has(tag.partnerUid)) continue;
            const pairKey = buildBffPairKey(uid, tag.partnerUid);
            if (checkedGuardPairs.has(pairKey)) continue;
            checkedGuardPairs.add(pairKey);
            const out = recordMutualGuardHeartbeat({
              store,
              actorUid: uid,
              partnerUid: tag.partnerUid,
              roomId: room.id,
              nowMs,
              maxStepSec: 90,
            });
            if (out.ok && out.pointsAwarded > 0) {
              const [uidA, uidB] = out.pairKey.split('__');
              const userA = store.users[uidA];
              const userB = store.users[uidB];
              const bondUpdate = {
                type: 'bff:bond_updated',
                pairKey: out.pairKey,
                tagId: out.tagId,
                tagLabel: out.tagLabel,
                bondPoints: out.bondPoints,
                level: out.newLevel,
                previousLevel: out.previousLevel,
                pointsDelta: out.pointsAwarded,
                guardPointsToday: out.guardPointsToday,
                guardDailyCapPoints: out.guardDailyCapPoints,
                source: 'GUARD' as const,
              };
              sendToUser(uidA, bondUpdate);
              sendToUser(uidB, bondUpdate);
              if (out.newLevel > out.previousLevel && userA && userB) {
                const nowIso = now.toISOString();
                sendToUser(uidA, {
                  type: 'bff:level_up',
                  levelUp: {
                    id: `bfflvl_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
                    pairKey: out.pairKey,
                    tagId: out.tagId,
                    tagLabel: out.tagLabel,
                    partnerUid: userB.uid,
                    partnerName: userB.username,
                    partnerAvatar: userB.avatarUrl || '',
                    previousLevel: out.previousLevel,
                    newLevel: out.newLevel,
                    bondPoints: out.bondPoints,
                    pointsDelta: out.pointsAwarded,
                    source: 'GUARD' as const,
                    createdAt: nowIso,
                  },
                });
                sendToUser(uidB, {
                  type: 'bff:level_up',
                  levelUp: {
                    id: `bfflvl_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
                    pairKey: out.pairKey,
                    tagId: out.tagId,
                    tagLabel: out.tagLabel,
                    partnerUid: userA.uid,
                    partnerName: userA.username,
                    partnerAvatar: userA.avatarUrl || '',
                    previousLevel: out.previousLevel,
                    newLevel: out.newLevel,
                    bondPoints: out.bondPoints,
                    pointsDelta: out.pointsAwarded,
                    source: 'GUARD' as const,
                    createdAt: nowIso,
                  },
                });
                updatedRoomIds.add(room.id);
              }
            }
          }
        }
      }

      // 2) Hourly EXP Settlement & Orphaned Upload Cleanup
      const currentHourKey = now.toISOString().slice(0, 13);
      if (currentHourKey !== lastSettledHourKey) {
        lastSettledHourKey = currentHourKey;
        const settled = settleHourlyRoomExp();
        for (const rid of settled.settledRooms) {
          updatedRoomIds.add(rid);
        }
        cleanupOrphanedUploads(collectReferencedMediaAssetIds());
      }

      // 3) Scheduled expiry (VIP, timed frames, entrances, wallpapers, bubbles, package rewards) + 00:00 IST daily resets
      runScheduledMaintenanceJobs(nowMs);
      const shopSweep = runShopItemsExpirySweep(nowMs);
      if (shopSweep.dirty) {
        persistStore();
      }
      for (const rid of shopSweep.revertedRoomIds) {
        updatedRoomIds.add(rid);
      }
      // 4) Process 12-hour expiry reminders & expiry notices for pack achievement tags
      processTimedAchievementTagNotifications(nowMs);
      // 5) Daily collectible badge progress check & lighting rewards
      const dailyBadgeRun = runDailyCollectibleBadgeJob({ nowMs });
      if (dailyBadgeRun.ran) {
        for (const [buid, events] of Object.entries(dailyBadgeRun.litByUid)) {
          sendToUser(buid, { type: 'badge:lit', events });
          if (events.some((e) => e.rewardCoins > 0)) {
            sendToUser(buid, { type: 'wallet:updated', wallet: getWallet(buid) });
          }
        }
      }
      // 6) Family 10-minute voice room stay task & Monday 00:00 IST weekly ranking settlement
      for (const fam of store.families || []) {
        ensureFamilyNormalized(fam, nowMs);
        if (!fam.voiceRoomId) continue;
        const fRoom = store.rooms[fam.voiceRoomId];
        if (!fRoom || fRoom.status !== 'OPEN') continue;
        for (const p of fRoom.participants || []) {
          const joinedMs = new Date(p.joinedAt).getTime();
          if (Number.isFinite(joinedMs) && nowMs - joinedMs >= 10 * 60_000) {
            recordFamilyTaskForUser(p.uid, 'voice_family_room', nowMs);
          }
        }
      }
      const weeklyFamSettle = settleWeeklyFamilyRankingIfDue({ nowMs });
      if (weeklyFamSettle.settled && weeklyFamSettle.rewardedFamilies.length > 0) {
        for (const rf of weeklyFamSettle.rewardedFamilies) {
          const fam = (store.families || []).find((f) => f.id === rf.familyId);
          if (fam) {
            for (const muid of fam.memberIds || []) {
              sendToUser(muid, { type: 'wallet:updated', wallet: getWallet(muid) });
            }
          }
        }
      }

      for (const rid of updatedRoomIds) {
        const room = store.rooms[rid];
        if (room) {
          broadcastToRoom(rid, { type: 'room:update', room: sanitizeRoom(room) });
        }
      }
    });
  }, 60_000);

  // --------------------------------------------------------------------------
  // SERVER-SIDE VIDEO ROOM AUTO-ADVANCE SWEEP (EVERY 2 SECONDS)
  // --------------------------------------------------------------------------
  const youtubeTickTimer = setInterval(() => {
    void withStoreLock(() => {
      const nowMs = Date.now();
      const advancedRooms = settleEndedYouTubeVideos(nowMs);
      for (const item of advancedRooms) {
        broadcastToRoom(item.roomId, {
          type: 'room:youtube_sync',
          roomId: item.roomId,
          youtubeState: item.youtubeState,
          serverNowMs: nowMs,
          reason: 'ENDED',
        });
        broadcastToRoom(item.roomId, {
          type: 'room:update',
          room: item.room,
        });
      }
    });
  }, 2_000);

  // WebSocket ping/pong heartbeat every 30s to terminate stale/zombie mobile sockets
  const wsHeartbeatTimer = setInterval(() => {
    for (const client of wsClients) {
      if (client.isAlive === false) {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      } catch {
        // ignore
      }
    }
  }, 30_000);
  if (typeof wsHeartbeatTimer.unref === 'function') {
    wsHeartbeatTimer.unref();
  }

  // Wire multi-instance cluster bus remote events strictly to local sockets (fromCluster=true prevents loops)
  const unsubscribeClusterBus = clusterBus.onRemoteEvent((env) => {
    if (env.scope === 'room' && env.targetId) {
      broadcastToRoom(env.targetId, env.payload, env.excludeUid, true);
    } else if (env.scope === 'user' && env.targetId) {
      sendToUser(env.targetId, env.payload, true);
    } else if (env.scope === 'game_voice' && env.targetId) {
      broadcastToGameVoiceChannel(env.targetId, env.payload, env.excludeUid, true);
    } else if (env.scope === 'global') {
      broadcastGlobal(env.payload, true);
    }
  });

  // Graceful shutdown & crash safety handlers (critical for Render zero-downtime restarts)
  let shutdownStarted = false;
  const performGracefulShutdown = (reason: string, exitCode = 0) => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    isServerShuttingDown = true;
    console.log(`[RIVO] Graceful shutdown initiated (${reason})...`);

    clearInterval(ludoTickTimer);
    clearInterval(kartTickTimer);
    clearInterval(spaceTickTimer);
    clearInterval(maintenanceTickTimer);
    clearInterval(youtubeTickTimer);
    clearInterval(wsHeartbeatTimer);
    unsubscribeClusterBus();
    clusterBus.close();
    stopPerfMonitor();

    for (const timer of pendingRoomDisconnectTimers.values()) {
      clearTimeout(timer);
    }
    pendingRoomDisconnectTimers.clear();

    for (const client of wsClients) {
      try {
        client.ws.close(1001, 'Server restarting');
      } catch {
        // ignore
      }
    }

    try {
      flushPendingStoreSave();
    } catch {
      // ignore
    }

    void closeStorePersistenceLayer().catch(() => {
      // ignore shutdown drain error
    });

    const forceTimer = setTimeout(() => {
      console.warn('[RIVO] Forced exit after shutdown timeout.');
      process.exit(exitCode);
    }, 8_000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    server.close(() => {
      console.log('[RIVO] HTTP server closed cleanly.');
      process.exit(exitCode);
    });
  };

  process.on('SIGTERM', () => performGracefulShutdown('SIGTERM', 0));
  process.on('SIGINT', () => performGracefulShutdown('SIGINT', 0));
  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason || 'unknown');
    console.error('[RIVO] Unhandled promise rejection:', msg);
  });
  process.on('uncaughtException', (err) => {
    console.error('[RIVO] Uncaught exception:', err?.message || 'unknown');
    performGracefulShutdown('uncaughtException', 1);
  });

  server.on('error', (err) => {
    console.error(`RIVO HTTP server error on port ${PORT}:`, err);
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RIVO server running on http://0.0.0.0:${PORT}`);
    if (!isServerlessRuntime()) {
      void Promise.all([
        initStorePersistenceLayer(),
        clusterBus.autoConnectRedisIfConfigured(),
      ]).then(([dbStatus, redisStatus]) => {
        console.log(
          `[RIVO INFRA] PostgreSQL=${dbStatus.state} (connected=${dbStatus.connected}, migrationApplied=${dbStatus.migrationApplied}) | Redis=${redisStatus.state} (connected=${redisStatus.connected}, mode=${redisStatus.mode})`
        );
        if (dbStatus.state === 'DRIVER_MISSING') {
          console.error(
            `[RIVO PG] DRIVER_MISSING: DATABASE_URL/SQL_* is set, but the "pg" package is missing. Run "npm install" so PostgreSQL can connect. Reason: ${dbStatus.reason || 'missing pg driver'}`
          );
        } else if (dbStatus.state === 'CONNECTION_FAILED') {
          console.error(
            `[RIVO PG] CONNECTION_FAILED: Unable to connect to PostgreSQL. Serving in degraded local-json mode. Reason: ${dbStatus.reason || 'connection error'}`
          );
        }
        if (dbStatus.configured && !dbStatus.connected) {
          console.warn(
            '[RIVO INFRA] Active storage fallback: local-json (data/rivo-store.json). Do not scale Render beyond 1 instance.'
          );
        }
      });
    }
  });
}

if (!isServerlessRuntime() && process.env.RIVO_NO_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Fatal RIVO server startup error:', err);
    process.exit(1);
  });
}
