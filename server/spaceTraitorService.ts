import crypto from 'crypto';
import {
  EMERGENCY_TABLE_CENTER,
  SABOTAGE_NODES,
  SHIP_BOT_WAYPOINTS,
  SHIP_TASKS,
  SHIP_VENTS,
  SPACE_CREW_SUIT_PALETTE,
  findShipRoomAt,
  getCafeteriaSpawnPose,
  getMeetingSeatPose,
  resolveShipMovement,
  type SabotageType,
  type ShipRoomId,
} from '../src/config/spaceShipMapConfig.ts';

export type SpaceTraitorRole = 'CREW' | 'TRAITOR';

export type SpaceTraitorPhase =
  | 'INTRO'
  | 'ROLE_REVEAL'
  | 'EXPLORE'
  | 'MEETING'
  | 'EJECTION'
  | 'ENDED';

export interface SpaceTraitorPlayerState {
  uid: string;
  username: string;
  isBot: boolean;
  botLabel?: string;
  slotIndex: number;
  suitColor: string;
  accentColor: string;
  colorName: string;
  alive: boolean;
  lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
  x: number;
  z: number;
  yaw: number;
  speed: number;
  sprinting: boolean;
  roomId: ShipRoomId;
  inVentId: string | null;
  activeEmote: string | null;
  emoteUntilMs: number;
  assignedTaskIds: string[];
  completedTaskIds: string[];
  lastUpdateMs: number;
  botTargetWaypointIdx?: number;
  botPauseUntilMs?: number;
  botNextTaskAtMs?: number;
  botVoteAtMs?: number;
}

export interface SpaceStasisBeacon {
  id: string;
  victimUid: string;
  victimName: string;
  suitColor: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  reported: boolean;
  createdAtMs: number;
}

export interface SpaceSabotageState {
  type: SabotageType;
  title: string;
  roomId: ShipRoomId;
  x: number;
  z: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface SpaceMeetingState {
  id: string;
  callerUid: string;
  callerName: string;
  reason: 'EMERGENCY' | 'STASIS_REPORT';
  reportedVictimName: string | null;
  startedAtMs: number;
  endsAtMs: number;
  votes: Record<string, string>;
}

export interface SpaceEjectionResult {
  ejectedUid: string | null;
  ejectedName: string | null;
  ejectedSuitColor: string | null;
  wasTraitor: boolean | null;
  reason: 'EJECTED' | 'TIE' | 'SKIPPED';
  voteTally: Record<string, number>;
  startedAtMs: number;
  endsAtMs: number;
}

/**
 * Authoritative SERVER-ONLY Space Traitor match state.
 * `roleByUid` MUST NEVER be sent directly to clients while the match is running.
 */
export interface SpaceTraitorRoomState {
  phase: SpaceTraitorPhase;
  phaseStartedAtMs: number;
  phaseEndsAtMs: number;
  roleByUid: Record<string, SpaceTraitorRole>;
  players: Record<string, SpaceTraitorPlayerState>;
  tasksCompleted: number;
  tasksGoal: number;
  sabotage: SpaceSabotageState | null;
  sabotageCooldownUntilMs: number;
  stasisCooldownByUid: Record<string, number>;
  meetingCooldownUntilMs: number;
  stasisBeacons: SpaceStasisBeacon[];
  meeting: SpaceMeetingState | null;
  ejection: SpaceEjectionResult | null;
  winnerTeam: SpaceTraitorRole | null;
  winReason: string | null;
  lastEventText: string;
  eventSeq: number;
}

/** Viewer-safe serialized view of Space Traitor state (roles strictly hidden!) */
export interface SafeSpaceTraitorView {
  phase: SpaceTraitorPhase;
  phaseStartedAtMs: number;
  phaseEndsAtMs: number;
  myRole: SpaceTraitorRole;
  fellowTraitorUids: string[];
  revealedRoles: Record<string, SpaceTraitorRole> | null;
  players: Record<
    string,
    {
      uid: string;
      username: string;
      isBot: boolean;
      botLabel?: string;
      slotIndex: number;
      suitColor: string;
      accentColor: string;
      colorName: string;
      alive: boolean;
      lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
      x: number;
      z: number;
      yaw: number;
      speed: number;
      sprinting: boolean;
      roomId: ShipRoomId;
      activeEmote: string | null;
      emoteUntilMs: number;
      assignedTaskIds: string[];
      completedTaskIds: string[];
    }
  >;
  myAssignedTaskIds: string[];
  myCompletedTaskIds: string[];
  myStasisCooldownUntilMs: number;
  tasksCompleted: number;
  tasksGoal: number;
  sabotage: SpaceSabotageState | null;
  sabotageCooldownUntilMs: number;
  meetingCooldownUntilMs: number;
  stasisBeacons: SpaceStasisBeacon[];
  meeting: SpaceMeetingState | null;
  ejection: SpaceEjectionResult | null;
  winnerTeam: SpaceTraitorRole | null;
  winReason: string | null;
  lastEventText: string;
  eventSeq: number;
}

export interface SpaceMovePacket {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  sprinting: boolean;
}

const INTRO_DURATION_MS = 5200;
const ROLE_REVEAL_DURATION_MS = 3800;
const MEETING_DURATION_MS = 30000;
const EJECTION_DURATION_MS = 6400;

function pickTasksForPlayer(slotIndex: number, count = 4): string[] {
  const allIds = SHIP_TASKS.map((t) => t.id);
  const out: string[] = [];
  for (let i = 0; i < Math.min(count, allIds.length); i++) {
    out.push(allIds[(slotIndex * 2 + i) % allIds.length]);
  }
  return out;
}

export function createSpaceTraitorState(
  roomPlayers: {
    uid: string;
    username: string;
    isBot?: boolean;
    botLabel?: string;
  }[]
): SpaceTraitorRoomState {
  const nowMs = Date.now();
  const total = roomPlayers.length;
  const traitorCount = total >= 8 ? 2 : 1;

  const indices = roomPlayers.map((_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  const traitorIndices = new Set(indices.slice(0, Math.min(traitorCount, Math.max(1, total - 1))));

  const roleByUid: Record<string, SpaceTraitorRole> = {};
  const players: Record<string, SpaceTraitorPlayerState> = {};
  const stasisCooldownByUid: Record<string, number> = {};
  let crewTaskTotal = 0;

  roomPlayers.forEach((p, idx) => {
    const role: SpaceTraitorRole = traitorIndices.has(idx) ? 'TRAITOR' : 'CREW';
    roleByUid[p.uid] = role;
    const suit = SPACE_CREW_SUIT_PALETTE[idx % SPACE_CREW_SUIT_PALETTE.length];
    const spawn = getCafeteriaSpawnPose(idx, total);
    const assigned = pickTasksForPlayer(idx, 4);
    if (role === 'CREW') {
      crewTaskTotal += assigned.length;
    } else {
      stasisCooldownByUid[p.uid] = nowMs + INTRO_DURATION_MS + ROLE_REVEAL_DURATION_MS + 14000;
    }

    players[p.uid] = {
      uid: p.uid,
      username: p.username,
      isBot: Boolean(p.isBot),
      botLabel: p.botLabel,
      slotIndex: idx,
      suitColor: suit.suitHex,
      accentColor: suit.accentHex,
      colorName: suit.name,
      alive: true,
      lifeState: 'ACTIVE',
      x: spawn.x,
      z: spawn.z,
      yaw: spawn.yaw,
      speed: 0,
      sprinting: false,
      roomId: 'cafeteria',
      inVentId: null,
      activeEmote: null,
      emoteUntilMs: 0,
      assignedTaskIds: assigned,
      completedTaskIds: [],
      lastUpdateMs: nowMs,
      botTargetWaypointIdx: idx % SHIP_BOT_WAYPOINTS.length,
      botPauseUntilMs: nowMs + INTRO_DURATION_MS + ROLE_REVEAL_DURATION_MS + 1200,
      botNextTaskAtMs: nowMs + 22000 + idx * 3500,
    };
  });

  return {
    phase: 'INTRO',
    phaseStartedAtMs: nowMs,
    phaseEndsAtMs: nowMs + INTRO_DURATION_MS,
    roleByUid,
    players,
    tasksCompleted: 0,
    tasksGoal: Math.max(8, Math.min(18, Math.round(crewTaskTotal * 0.65))),
    sabotage: null,
    sabotageCooldownUntilMs: nowMs + INTRO_DURATION_MS + ROLE_REVEAL_DURATION_MS + 10000,
    stasisCooldownByUid,
    meetingCooldownUntilMs: nowMs + INTRO_DURATION_MS + ROLE_REVEAL_DURATION_MS + 15000,
    stasisBeacons: [],
    meeting: null,
    ejection: null,
    winnerTeam: null,
    winReason: null,
    lastEventText: 'Starship Orion-IX entering deep space orbit...',
    eventSeq: 1,
  };
}

export function serializeSpaceTraitorForViewer(
  st: SpaceTraitorRoomState,
  viewerUid: string,
  roomFinished: boolean
): SafeSpaceTraitorView {
  const myRole: SpaceTraitorRole = st.roleByUid[viewerUid] || 'CREW';
  const isOver = roomFinished || st.phase === 'ENDED';

  const fellowTraitorUids =
    myRole === 'TRAITOR'
      ? Object.entries(st.roleByUid)
          .filter(([uid, r]) => r === 'TRAITOR' && uid !== viewerUid)
          .map(([uid]) => uid)
      : [];

  const safePlayers: SafeSpaceTraitorView['players'] = {};
  for (const [uid, p] of Object.entries(st.players)) {
    safePlayers[uid] = {
      uid: p.uid,
      username: p.username,
      isBot: p.isBot,
      botLabel: p.botLabel,
      slotIndex: p.slotIndex,
      suitColor: p.suitColor,
      accentColor: p.accentColor,
      colorName: p.colorName,
      alive: p.alive,
      lifeState: p.lifeState,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      sprinting: p.sprinting,
      roomId: p.roomId,
      activeEmote: p.activeEmote,
      emoteUntilMs: p.emoteUntilMs,
      assignedTaskIds: uid === viewerUid ? [...p.assignedTaskIds] : [],
      completedTaskIds: uid === viewerUid ? [...p.completedTaskIds] : [],
    };
  }

  const me = st.players[viewerUid];
  return {
    phase: st.phase,
    phaseStartedAtMs: st.phaseStartedAtMs,
    phaseEndsAtMs: st.phaseEndsAtMs,
    myRole,
    fellowTraitorUids,
    revealedRoles: isOver ? { ...st.roleByUid } : null,
    players: safePlayers,
    myAssignedTaskIds: me ? [...me.assignedTaskIds] : [],
    myCompletedTaskIds: me ? [...me.completedTaskIds] : [],
    myStasisCooldownUntilMs: myRole === 'TRAITOR' ? st.stasisCooldownByUid[viewerUid] || 0 : 0,
    tasksCompleted: st.tasksCompleted,
    tasksGoal: st.tasksGoal,
    sabotage: st.sabotage ? { ...st.sabotage } : null,
    sabotageCooldownUntilMs: st.sabotageCooldownUntilMs,
    meetingCooldownUntilMs: st.meetingCooldownUntilMs,
    stasisBeacons: st.stasisBeacons.map((b) => ({ ...b })),
    meeting: st.meeting
      ? {
          ...st.meeting,
          votes: { ...st.meeting.votes },
        }
      : null,
    ejection: st.ejection
      ? {
          ...st.ejection,
          voteTally: { ...st.ejection.voteTally },
        }
      : null,
    winnerTeam: st.winnerTeam,
    winReason: st.winReason,
    lastEventText: st.lastEventText,
    eventSeq: st.eventSeq,
  };
}

function checkSpaceTraitorVictory(st: SpaceTraitorRoomState, nowMs: number): boolean {
  if (st.phase === 'ENDED') return false;

  if (st.tasksCompleted >= st.tasksGoal) {
    st.phase = 'ENDED';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs;
    st.winnerTeam = 'CREW';
    st.winReason = 'All ship systems stabilized! Crewmates completed the mission.';
    st.lastEventText = st.winReason;
    st.eventSeq += 1;
    return true;
  }

  if (st.sabotage && nowMs >= st.sabotage.expiresAtMs) {
    st.phase = 'ENDED';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs;
    st.winnerTeam = 'TRAITOR';
    st.winReason = `${st.sabotage.title} reached critical threshold! Space Traitors win.`;
    st.lastEventText = st.winReason;
    st.eventSeq += 1;
    return true;
  }

  let aliveCrew = 0;
  let aliveTraitors = 0;
  for (const p of Object.values(st.players)) {
    if (!p.alive) continue;
    if (st.roleByUid[p.uid] === 'TRAITOR') aliveTraitors += 1;
    else aliveCrew += 1;
  }

  if (aliveTraitors === 0) {
    st.phase = 'ENDED';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs;
    st.winnerTeam = 'CREW';
    st.winReason = 'All Space Traitors were voted out through the Airlock!';
    st.lastEventText = st.winReason;
    st.eventSeq += 1;
    return true;
  }

  if (aliveTraitors >= aliveCrew) {
    st.phase = 'ENDED';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs;
    st.winnerTeam = 'TRAITOR';
    st.winReason = 'Space Traitors took control of Starship Orion-IX!';
    st.lastEventText = st.winReason;
    st.eventSeq += 1;
    return true;
  }

  return false;
}

function seatPlayersForMeeting(st: SpaceTraitorRoomState): void {
  const alive = Object.values(st.players).filter((p) => p.alive);
  alive.forEach((p, idx) => {
    const seat = getMeetingSeatPose(idx, alive.length);
    p.x = seat.x;
    p.z = seat.z;
    p.yaw = seat.yaw;
    p.speed = 0;
    p.sprinting = false;
    p.roomId = 'cafeteria';
    p.inVentId = null;
  });
}

function resolveMeetingVotes(st: SpaceTraitorRoomState, nowMs: number): void {
  if (!st.meeting) return;
  const tally: Record<string, number> = {};
  let skipCount = 0;

  for (const target of Object.values(st.meeting.votes)) {
    if (target === 'SKIP') {
      skipCount += 1;
    } else if (st.players[target]?.alive) {
      tally[target] = (tally[target] || 0) + 1;
    }
  }

  let topUid: string | null = null;
  let topCount = 0;
  let isTie = false;

  for (const [uid, count] of Object.entries(tally)) {
    if (count > topCount) {
      topCount = count;
      topUid = uid;
      isTie = false;
    } else if (count === topCount && count > 0) {
      isTie = true;
    }
  }

  let ejectedUid: string | null = null;
  let ejectedName: string | null = null;
  let ejectedSuitColor: string | null = null;
  let wasTraitor: boolean | null = null;
  let reason: 'EJECTED' | 'TIE' | 'SKIPPED' = 'SKIPPED';

  if (topUid && !isTie && topCount > skipCount) {
    ejectedUid = topUid;
    const victim = st.players[topUid];
    victim.alive = false;
    victim.lifeState = 'EJECTED';
    ejectedName = victim.username;
    ejectedSuitColor = victim.suitColor;
    wasTraitor = st.roleByUid[topUid] === 'TRAITOR';
    reason = 'EJECTED';
    st.lastEventText = `${victim.username} floated out of the Airlock.`;
  } else if (isTie || (topCount > 0 && topCount === skipCount)) {
    reason = 'TIE';
    st.lastEventText = 'Vote tied — no one was ejected.';
  } else {
    reason = 'SKIPPED';
    st.lastEventText = 'Crew skipped the vote — no one was ejected.';
  }

  st.stasisBeacons.forEach((b) => {
    b.reported = true;
  });

  st.meeting = null;
  st.phase = 'EJECTION';
  st.phaseStartedAtMs = nowMs;
  st.phaseEndsAtMs = nowMs + EJECTION_DURATION_MS;
  st.ejection = {
    ejectedUid,
    ejectedName,
    ejectedSuitColor,
    wasTraitor,
    reason,
    voteTally: tally,
    startedAtMs: nowMs,
    endsAtMs: nowMs + EJECTION_DURATION_MS,
  };
  st.eventSeq += 1;
}

export function processSpaceTraitorAction(
  st: SpaceTraitorRoomState,
  actorUid: string,
  payload: Record<string, unknown>,
  playerScores: Map<string, number>
): { endedNow: boolean } {
  const nowMs = Date.now();
  const actor = st.players[actorUid];
  if (!actor) throw new Error('Player is not in this Space Traitor match.');

  const actionType = String(payload.type || '').toUpperCase();

  if (actionType === 'SKIP_INTRO') {
    if (st.phase === 'INTRO') {
      st.phase = 'ROLE_REVEAL';
      st.phaseStartedAtMs = nowMs;
      st.phaseEndsAtMs = nowMs + ROLE_REVEAL_DURATION_MS;
      st.eventSeq += 1;
    }
    return { endedNow: false };
  }

  if (actionType === 'TRIGGER_EMOTE') {
    const emote = String(payload.emote || 'WAVE').slice(0, 16);
    actor.activeEmote = emote;
    actor.emoteUntilMs = nowMs + 2200;
    st.eventSeq += 1;
    return { endedNow: false };
  }

  if (st.phase === 'MEETING') {
    if (!actor.alive) throw new Error('Spectators cannot vote.');
    if (!st.meeting) throw new Error('No active meeting.');
    if (st.meeting.votes[actorUid]) return { endedNow: false };

    if (actionType === 'SKIP_VOTE') {
      st.meeting.votes[actorUid] = 'SKIP';
      st.eventSeq += 1;
    } else if (actionType === 'CAST_VOTE') {
      const targetUid = String(payload.targetUid || '');
      const target = st.players[targetUid];
      if (!target || !target.alive || targetUid === actorUid) {
        throw new Error('Invalid vote target.');
      }
      st.meeting.votes[actorUid] = targetUid;
      st.eventSeq += 1;
    } else {
      throw new Error('Only voting actions are allowed during a meeting.');
    }

    const aliveUids = Object.values(st.players)
      .filter((p) => p.alive)
      .map((p) => p.uid);
    const allVoted = aliveUids.every((uid) => Boolean(st.meeting?.votes[uid]));
    if (allVoted) {
      resolveMeetingVotes(st, nowMs);
    }
    return { endedNow: false };
  }

  if (st.phase !== 'EXPLORE') {
    return { endedNow: false };
  }

  if (!actor.alive) {
    throw new Error('You are currently spectating.');
  }

  const actorRole = st.roleByUid[actorUid];

  if (actionType === 'COMPLETE_TASK') {
    const taskId = String(payload.taskId || '');
    if (!actor.assignedTaskIds.includes(taskId)) {
      throw new Error('This task is not assigned to you.');
    }
    if (actor.completedTaskIds.includes(taskId)) {
      return { endedNow: false };
    }
    const task = SHIP_TASKS.find((t) => t.id === taskId);
    if (!task) throw new Error('Unknown task.');
    const dist = Math.hypot(actor.x - task.x, actor.z - task.z);
    if (dist > 4.6) {
      throw new Error('Move closer to the task console.');
    }

    actor.completedTaskIds.push(taskId);
    if (actorRole === 'CREW') {
      st.tasksCompleted = Math.min(st.tasksGoal, st.tasksCompleted + 1);
      playerScores.set(actorUid, (playerScores.get(actorUid) || 0) + 35);
      st.lastEventText = `${actor.username} completed ${task.title}.`;
    }
    st.eventSeq += 1;
    return { endedNow: checkSpaceTraitorVictory(st, nowMs) };
  }

  if (actionType === 'SABOTAGE') {
    if (actorRole !== 'TRAITOR') {
      throw new Error('Only Space Traitors can trigger sabotage.');
    }
    if (st.sabotage) {
      throw new Error('A sabotage alert is already active.');
    }
    if (nowMs < st.sabotageCooldownUntilMs) {
      throw new Error('Sabotage is cooling down.');
    }
    const sabType = String(payload.sabotageType || 'REACTOR').toUpperCase() as SabotageType;
    const node = SABOTAGE_NODES.find((n) => n.type === sabType) || SABOTAGE_NODES[0];
    st.sabotage = {
      type: node.type,
      title: node.title,
      roomId: node.roomId,
      x: node.x,
      z: node.z,
      startedAtMs: nowMs,
      expiresAtMs: nowMs + node.durationSec * 1000,
    };
    st.sabotageCooldownUntilMs = nowMs + 32000;
    st.lastEventText = `RED ALERT: ${node.title}! Repair immediately!`;
    st.eventSeq += 1;
    return { endedNow: false };
  }

  if (actionType === 'FIX_SABOTAGE') {
    if (!st.sabotage) return { endedNow: false };
    const dist = Math.hypot(actor.x - st.sabotage.x, actor.z - st.sabotage.z);
    if (dist > 4.8) {
      throw new Error('Move closer to the sabotage terminal.');
    }
    const fixedTitle = st.sabotage.title;
    st.sabotage = null;
    st.lastEventText = `${actor.username} stabilized ${fixedTitle}!`;
    playerScores.set(actorUid, (playerScores.get(actorUid) || 0) + 40);
    st.eventSeq += 1;
    return { endedNow: false };
  }

  if (actionType === 'VENT_HOP') {
    if (actorRole !== 'TRAITOR') {
      throw new Error('Only Space Traitors can use ship vents.');
    }
    const curVent = SHIP_VENTS.find((v) => Math.hypot(actor.x - v.x, actor.z - v.z) <= 3.6);
    if (!curVent) throw new Error('Stand near a vent grate to use vents.');
    const requestedTarget = String(payload.targetVentId || curVent.linksTo[0] || '');
    const destId = curVent.linksTo.includes(requestedTarget)
      ? requestedTarget
      : curVent.linksTo[0];
    const destVent = SHIP_VENTS.find((v) => v.id === destId);
    if (!destVent) throw new Error('Vent destination unavailable.');

    actor.x = destVent.x;
    actor.z = destVent.z;
    actor.roomId = destVent.roomId;
    actor.speed = 0;
    st.eventSeq += 1;
    return { endedNow: false };
  }

  if (actionType === 'NEUTRALIZE_CREW') {
    if (actorRole !== 'TRAITOR') {
      throw new Error('Only Space Traitors can deploy stasis beacons.');
    }
    const cdUntil = st.stasisCooldownByUid[actorUid] || 0;
    if (nowMs < cdUntil) {
      throw new Error('Stasis emitter is recharging.');
    }
    const targetUid = String(payload.targetUid || '');
    const target = st.players[targetUid];
    if (!target || !target.alive || st.roleByUid[targetUid] === 'TRAITOR') {
      throw new Error('Invalid Crewmate target.');
    }
    const dist = Math.hypot(actor.x - target.x, actor.z - target.z);
    if (dist > 4.0) {
      throw new Error('Move closer to deploy stasis.');
    }

    target.alive = false;
    target.lifeState = 'STASIS';
    target.speed = 0;
    st.stasisCooldownByUid[actorUid] = nowMs + 18000;
    st.stasisBeacons.push({
      id: `stasis_${crypto.randomBytes(4).toString('hex')}`,
      victimUid: target.uid,
      victimName: target.username,
      suitColor: target.suitColor,
      roomId: target.roomId,
      x: target.x,
      z: target.z,
      reported: false,
      createdAtMs: nowMs,
    });
    playerScores.set(actorUid, (playerScores.get(actorUid) || 0) + 50);
    st.eventSeq += 1;
    return { endedNow: checkSpaceTraitorVictory(st, nowMs) };
  }

  if (actionType === 'CALL_MEETING') {
    if (st.sabotage) {
      throw new Error('Stabilize the active sabotage alert before calling a meeting.');
    }
    if (nowMs < st.meetingCooldownUntilMs) {
      throw new Error('Emergency button is cooling down.');
    }
    const dist = Math.hypot(actor.x - EMERGENCY_TABLE_CENTER.x, actor.z - EMERGENCY_TABLE_CENTER.z);
    if (dist > 4.8) {
      throw new Error('Return to the Cafeteria meeting table.');
    }
    seatPlayersForMeeting(st);
    st.phase = 'MEETING';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs + MEETING_DURATION_MS;
    st.meetingCooldownUntilMs = nowMs + 50000;
    st.meeting = {
      id: `mtg_${crypto.randomBytes(4).toString('hex')}`,
      callerUid: actorUid,
      callerName: actor.username,
      reason: 'EMERGENCY',
      reportedVictimName: null,
      startedAtMs: nowMs,
      endsAtMs: nowMs + MEETING_DURATION_MS,
      votes: {},
    };
    for (const p of Object.values(st.players)) {
      if (p.isBot && p.alive) {
        p.botVoteAtMs = nowMs + 3200 + crypto.randomInt(0, 4500);
      }
    }
    st.lastEventText = `${actor.username} called an Emergency Meeting!`;
    st.eventSeq += 1;
    return { endedNow: false };
  }

  if (actionType === 'REPORT_SIGNAL') {
    const beaconId = String(payload.beaconId || '');
    const beacon = st.stasisBeacons.find((b) => b.id === beaconId && !b.reported);
    if (!beacon) throw new Error('No unreported stasis beacon nearby.');
    const dist = Math.hypot(actor.x - beacon.x, actor.z - beacon.z);
    if (dist > 5.4) throw new Error('Move closer to report this stasis beacon.');

    beacon.reported = true;
    st.sabotage = null;
    seatPlayersForMeeting(st);
    st.phase = 'MEETING';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs + MEETING_DURATION_MS;
    st.meeting = {
      id: `mtg_${crypto.randomBytes(4).toString('hex')}`,
      callerUid: actorUid,
      callerName: actor.username,
      reason: 'STASIS_REPORT',
      reportedVictimName: beacon.victimName,
      startedAtMs: nowMs,
      endsAtMs: nowMs + MEETING_DURATION_MS,
      votes: {},
    };
    for (const p of Object.values(st.players)) {
      if (p.isBot && p.alive) {
        p.botVoteAtMs = nowMs + 3200 + crypto.randomInt(0, 4500);
      }
    }
    st.lastEventText = `${actor.username} reported ${beacon.victimName}'s stasis beacon!`;
    st.eventSeq += 1;
    return { endedNow: false };
  }

  return { endedNow: false };
}

export function processSpaceTraitorMove(
  st: SpaceTraitorRoomState,
  uid: string,
  pkt: SpaceMovePacket
): void {
  if (st.phase !== 'EXPLORE') return;
  const p = st.players[uid];
  if (!p || !p.alive || p.isBot) return;

  const nowMs = Date.now();
  const dtSec = Math.max(0.03, Math.min(0.45, (nowMs - p.lastUpdateMs) / 1000));
  p.lastUpdateMs = nowMs;

  const targetX = Number(pkt.x);
  const targetZ = Number(pkt.z);
  const targetYaw = Number(pkt.yaw);
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ) || !Number.isFinite(targetYaw)) {
    return;
  }

  // Anti-teleport speed clamp
  const maxAllowedStep = 10.5 * dtSec + 0.65;
  let dx = targetX - p.x;
  let dz = targetZ - p.z;
  const dist = Math.hypot(dx, dz);
  if (dist > maxAllowedStep && dist > 0.001) {
    dx = (dx / dist) * maxAllowedStep;
    dz = (dz / dist) * maxAllowedStep;
  }

  const resolved = resolveShipMovement(p.x, p.z, p.x + dx, p.z + dz);
  p.x = resolved.x;
  p.z = resolved.z;
  p.yaw = targetYaw;
  p.speed = Math.max(0, Math.min(9.5, Number(pkt.speed) || 0));
  p.sprinting = Boolean(pkt.sprinting);
  p.roomId = findShipRoomAt(resolved.x, resolved.z);
}

export function tickSpaceTraitorState(
  st: SpaceTraitorRoomState,
  playerScores: Map<string, number>
): { phaseChanged: boolean; endedNow: boolean } {
  const nowMs = Date.now();
  let phaseChanged = false;

  // Clear expired emotes
  for (const p of Object.values(st.players)) {
    if (p.activeEmote && p.emoteUntilMs > 0 && nowMs >= p.emoteUntilMs) {
      p.activeEmote = null;
      p.emoteUntilMs = 0;
    }
  }

  if (st.phase === 'INTRO' && nowMs >= st.phaseEndsAtMs) {
    st.phase = 'ROLE_REVEAL';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = nowMs + ROLE_REVEAL_DURATION_MS;
    st.eventSeq += 1;
    return { phaseChanged: true, endedNow: false };
  }

  if (st.phase === 'ROLE_REVEAL' && nowMs >= st.phaseEndsAtMs) {
    st.phase = 'EXPLORE';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = 0;
    st.lastEventText = 'Complete ship tasks and watch for Space Traitors.';
    st.eventSeq += 1;
    return { phaseChanged: true, endedNow: false };
  }

  if (st.phase === 'MEETING' && st.meeting) {
    // Practice bots cast votes naturally during meetings
    const aliveList = Object.values(st.players).filter((p) => p.alive);
    let anyBotVoted = false;
    for (const bot of aliveList) {
      if (!bot.isBot || st.meeting.votes[bot.uid]) continue;
      if (bot.botVoteAtMs && nowMs >= bot.botVoteAtMs) {
        const candidates = aliveList.filter((c) => c.uid !== bot.uid);
        if (candidates.length > 0 && crypto.randomInt(0, 10) < 6) {
          const pick = candidates[crypto.randomInt(0, candidates.length)];
          st.meeting.votes[bot.uid] = pick.uid;
        } else {
          st.meeting.votes[bot.uid] = 'SKIP';
        }
        anyBotVoted = true;
      }
    }
    if (anyBotVoted) {
      st.eventSeq += 1;
      phaseChanged = true;
    }

    const allVoted = aliveList.every((p) => Boolean(st.meeting?.votes[p.uid]));
    if (allVoted || nowMs >= st.meeting.endsAtMs) {
      resolveMeetingVotes(st, nowMs);
      return { phaseChanged: true, endedNow: false };
    }
    return { phaseChanged, endedNow: false };
  }

  if (st.phase === 'EJECTION' && nowMs >= st.phaseEndsAtMs) {
    const endedNow = checkSpaceTraitorVictory(st, nowMs);
    if (endedNow) {
      return { phaseChanged: true, endedNow: true };
    }
    st.ejection = null;
    st.phase = 'EXPLORE';
    st.phaseStartedAtMs = nowMs;
    st.phaseEndsAtMs = 0;
    const alive = Object.values(st.players).filter((p) => p.alive);
    alive.forEach((p, idx) => {
      const sp = getCafeteriaSpawnPose(idx, alive.length);
      p.x = sp.x;
      p.z = sp.z;
      p.yaw = sp.yaw;
      p.roomId = 'cafeteria';
      p.speed = 0;
    });
    st.eventSeq += 1;
    return { phaseChanged: true, endedNow: false };
  }

  // Practice bot roaming + gentle task progress in EXPLORE
  if (st.phase === 'EXPLORE') {
    for (const p of Object.values(st.players)) {
      if (!p.isBot || !p.alive) continue;
      const dtSec = Math.max(0.03, Math.min(0.2, (nowMs - p.lastUpdateMs) / 1000));
      p.lastUpdateMs = nowMs;

      if (p.botPauseUntilMs && nowMs < p.botPauseUntilMs) {
        p.speed = 0;
        continue;
      }

      const wpIdx = p.botTargetWaypointIdx ?? 0;
      const wp = SHIP_BOT_WAYPOINTS[wpIdx % SHIP_BOT_WAYPOINTS.length];
      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 1.15) {
        p.botTargetWaypointIdx = (wpIdx + 1 + crypto.randomInt(0, 3)) % SHIP_BOT_WAYPOINTS.length;
        p.botPauseUntilMs = nowMs + 1400 + crypto.randomInt(0, 2200);
        p.speed = 0;
        if (
          st.roleByUid[p.uid] === 'CREW' &&
          p.botNextTaskAtMs &&
          nowMs >= p.botNextTaskAtMs &&
          st.tasksCompleted < st.tasksGoal - 1
        ) {
          p.botNextTaskAtMs = nowMs + 18000 + crypto.randomInt(0, 10000);
          st.tasksCompleted = Math.min(st.tasksGoal - 1, st.tasksCompleted + 1);
          playerScores.set(p.uid, (playerScores.get(p.uid) || 0) + 20);
          st.eventSeq += 1;
          phaseChanged = true;
        }
      } else {
        const botSpeed = 4.2;
        const step = Math.min(dist, botSpeed * dtSec);
        const nx = p.x + (dx / dist) * step;
        const nz = p.z + (dz / dist) * step;
        const resolved = resolveShipMovement(p.x, p.z, nx, nz);
        if (Math.hypot(resolved.x - p.x, resolved.z - p.z) < 0.02) {
          p.botTargetWaypointIdx = 0;
        } else {
          p.x = resolved.x;
          p.z = resolved.z;
          p.yaw = Math.atan2(dx, dz);
          p.speed = botSpeed;
          p.roomId = findShipRoomAt(resolved.x, resolved.z);
        }
      }
    }

    const endedNow = checkSpaceTraitorVictory(st, nowMs);
    if (endedNow) {
      return { phaseChanged: true, endedNow: true };
    }
  }

  return { phaseChanged, endedNow: false };
}

/** Build a lightweight 15 Hz broadcast snapshot with ZERO role data */
export function buildSpaceTraitorMovementSnapshot(roomId: string, st: SpaceTraitorRoomState) {
  const players: Record<
    string,
    {
      x: number;
      z: number;
      yaw: number;
      speed: number;
      sprinting: boolean;
      roomId: ShipRoomId;
      alive: boolean;
      lifeState: 'ACTIVE' | 'STASIS' | 'EJECTED';
      activeEmote: string | null;
    }
  > = {};
  for (const [uid, p] of Object.entries(st.players)) {
    players[uid] = {
      x: Number(p.x.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      yaw: Number(p.yaw.toFixed(3)),
      speed: Number(p.speed.toFixed(2)),
      sprinting: p.sprinting,
      roomId: p.roomId,
      alive: p.alive,
      lifeState: p.lifeState,
      activeEmote: p.activeEmote,
    };
  }
  return {
    type: 'space:snapshot',
    roomId,
    phase: st.phase,
    phaseEndsAtMs: st.phaseEndsAtMs,
    tasksCompleted: st.tasksCompleted,
    tasksGoal: st.tasksGoal,
    sabotage: st.sabotage,
    players,
    serverTimeMs: Date.now(),
  };
}
