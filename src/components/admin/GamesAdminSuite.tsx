import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Megaphone,
  Mic,
  MicOff,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Trophy,
  Wrench,
} from 'lucide-react';
import {
  BOARD_THEME_CATALOG,
  FISHING_LOCATION_CATALOG,
  KART_TRACK_CATALOG,
  PLAY_TOGETHER_GAMES,
  QUIZ_CATEGORIES,
  QUIZ_DIFFICULTIES,
} from '../../config/gamesConfig';
import { apiRequest } from '../../lib/api';

interface GamesAdminSuiteProps {
  canEdit: boolean;
  canModerate: boolean;
  voiceGlobalEnabled: boolean;
  onToggleGlobalVoice: (enabled: boolean) => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

type SuiteTab =
  | 'STATS'
  | 'QUIZ'
  | 'TOURNAMENTS'
  | 'ASSETS'
  | 'SAFETY'
  | 'CRASHES'
  | 'ANNOUNCEMENTS';

export function GamesAdminSuite({
  canEdit,
  canModerate,
  voiceGlobalEnabled,
  onToggleGlobalVoice,
  onNotice,
  onError,
}: GamesAdminSuiteProps) {
  const [tab, setTab] = useState<SuiteTab>('STATS');
  const [loading, setLoading] = useState(false);

  const [stats, setStats] = useState<any | null>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [tournaments, setTournaments] = useState<any[]>([]);
  const [assets, setAssets] = useState<{
    disabledKartTracks: string[];
    disabledFishingLocations: string[];
    disabledBoardThemes: string[];
  }>({
    disabledKartTracks: [],
    disabledFishingLocations: [],
    disabledBoardThemes: [],
  });
  const [reports, setReports] = useState<any[]>([]);
  const [suspicious, setSuspicious] = useState<any[]>([]);
  const [crashes, setCrashes] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);

  // Quiz form
  const [qqPrompt, setQqPrompt] = useState('');
  const [qqCategory, setQqCategory] = useState<string>(QUIZ_CATEGORIES[0] || 'General Knowledge');
  const [qqDifficulty, setQqDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD'>('MEDIUM');
  const [qqOptions, setQqOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [qqCorrect, setQqCorrect] = useState<number>(0);

  // Tournament form
  const [tTitle, setTTitle] = useState('');
  const [tGameId, setTGameId] = useState('ludo_royale');
  const [tMode, setTMode] = useState<'FREE' | 'PAID'>('FREE');
  const [tEntryFee, setTEntryFee] = useState(0);
  const [tPrizePool, setTPrizePool] = useState(1000);
  const [tMaxPlayers, setTMaxPlayers] = useState(16);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annGameId, setAnnGameId] = useState('ALL');
  const [annSeverity, setAnnSeverity] = useState<'INFO' | 'EVENT' | 'WARNING'>('INFO');

  // Leaderboard reset
  const [resetGameId, setResetGameId] = useState('ALL');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, qq, tr, as, rp, sp, cr, an] = await Promise.all([
        apiRequest<any>('/api/admin/games/stats').catch(() => null),
        apiRequest<{ questions?: any[] }>('/api/admin/games/quiz-questions').catch(() => ({ questions: [] })),
        apiRequest<{ tournaments?: any[] }>('/api/admin/games/tournaments').catch(() => ({ tournaments: [] })),
        apiRequest<{ gameAssetConfig?: any }>('/api/admin/games/assets').catch(() => ({ gameAssetConfig: null })),
        apiRequest<{ reports?: any[] }>('/api/admin/games/reports').catch(() => ({ reports: [] })),
        apiRequest<{ logs?: any[] }>('/api/admin/games/suspicious').catch(() => ({ logs: [] })),
        apiRequest<{ crashes?: any[] }>('/api/admin/games/crashes').catch(() => ({ crashes: [] })),
        apiRequest<{ announcements?: any[] }>('/api/admin/games/announcements').catch(() => ({ announcements: [] })),
      ]);
      setStats(st);
      setQuestions(Array.isArray(qq.questions) ? qq.questions : []);
      setTournaments(Array.isArray(tr.tournaments) ? tr.tournaments : []);
      if (as.gameAssetConfig) {
        setAssets({
          disabledKartTracks: as.gameAssetConfig.disabledKartTracks || [],
          disabledFishingLocations: as.gameAssetConfig.disabledFishingLocations || [],
          disabledBoardThemes: as.gameAssetConfig.disabledBoardThemes || [],
        });
      }
      setReports(Array.isArray(rp.reports) ? rp.reports : []);
      setSuspicious(Array.isArray(sp.logs) ? sp.logs : []);
      setCrashes(Array.isArray(cr.crashes) ? cr.crashes : []);
      setAnnouncements(Array.isArray(an.announcements) ? an.announcements : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleAssetId = (
    group: 'disabledKartTracks' | 'disabledFishingLocations' | 'disabledBoardThemes',
    id: string
  ) => {
    setAssets((prev) => {
      const exists = prev[group].includes(id);
      return {
        ...prev,
        [group]: exists ? prev[group].filter((x) => x !== id) : [...prev[group], id],
      };
    });
  };

  const tabs: { id: SuiteTab; label: string }[] = [
    { id: 'STATS', label: 'Stats & Voice' },
    { id: 'QUIZ', label: `Quiz (${questions.length})` },
    { id: 'TOURNAMENTS', label: `Tournaments (${tournaments.length})` },
    { id: 'ASSETS', label: 'Tracks & Themes' },
    { id: 'SAFETY', label: `Reports & Flags (${suspicious.filter((x) => !x.reviewed).length})` },
    { id: 'CRASHES', label: `Crash Logs (${crashes.filter((x) => !x.acknowledged).length})` },
    { id: 'ANNOUNCEMENTS', label: `Announcements (${announcements.length})` },
  ];

  return (
    <div className="rounded-xl bg-[#111A28] border border-[#24364A] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Multiplayer Game Operations Suite
          </h2>
          <p className="text-[11px] text-[#91A1B5]">
            Real-player analytics, global voice controls, quiz bank, tournaments, assets, anti-cheat &amp; announcements.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void onToggleGlobalVoice(!voiceGlobalEnabled)}
            className={`h-9 px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              voiceGlobalEnabled
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                : 'bg-rose-500/15 border-rose-400/50 text-rose-300'
            }`}
          >
            {voiceGlobalEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>Global Game Voice: {voiceGlobalEnabled ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="h-9 px-3 rounded-lg bg-[#070A10] border border-[#24364A] text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#24364A] pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
              tab === t.id
                ? 'bg-[#087FFF] text-white'
                : 'bg-[#070A10] border border-[#24364A] text-[#91A1B5] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* STATS & LEADERBOARD RESET */}
      {tab === 'STATS' && (
        <div className="space-y-4">
          {stats && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3">
                  <p className="text-[10px] text-[#91A1B5]">Live Real Players</p>
                  <p className="text-xl font-mono-num font-black text-emerald-300">{stats.totalLivePlayers}</p>
                </div>
                <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3">
                  <p className="text-[10px] text-[#91A1B5]">Active Rooms</p>
                  <p className="text-xl font-mono-num font-black text-sky-300">{stats.activeRoomsCount}</p>
                </div>
                <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3">
                  <p className="text-[10px] text-[#91A1B5]">Completed Matches</p>
                  <p className="text-xl font-mono-num font-black text-white">{stats.totalMatches}</p>
                </div>
                <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3">
                  <p className="text-[10px] text-[#91A1B5]">Pending Flags / Crashes</p>
                  <p className="text-xl font-mono-num font-black text-amber-300">
                    {stats.pendingSuspiciousCount} / {stats.openCrashLogsCount}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[#24364A]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[#070A10] text-[#91A1B5]">
                    <tr>
                      <th className="px-3 py-2">Game</th>
                      <th className="px-3 py-2">Live</th>
                      <th className="px-3 py-2">Active Rooms</th>
                      <th className="px-3 py-2">Matches</th>
                      <th className="px-3 py-2">Total Escrow</th>
                      <th className="px-3 py-2">Total Payouts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#24364A]/60">
                    {(stats.perGame || []).map((g: any) => (
                      <tr key={g.gameId} className="text-white">
                        <td className="px-3 py-2 font-semibold">{g.name}</td>
                        <td className="px-3 py-2 font-mono-num text-emerald-300">{g.livePlayers}</td>
                        <td className="px-3 py-2 font-mono-num">{g.activeRooms}</td>
                        <td className="px-3 py-2 font-mono-num">{g.totalMatches}</td>
                        <td className="px-3 py-2 font-mono-num">{g.totalEscrowCoins.toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono-num text-[#F5C542]">{g.totalPayoutCoins.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {canEdit && (
            <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-white">Reset Weekly Leaderboard</p>
                <p className="text-[10px] text-[#91A1B5]">Clears weekly ranking points for a game or all games (logged in Audit).</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={resetGameId}
                  onChange={(e) => setResetGameId(e.target.value)}
                  className="h-9 px-2.5 rounded-lg bg-[#111A28] border border-[#24364A] text-white"
                >
                  <option value="ALL">All Games</option>
                  {PLAY_TOGETHER_GAMES.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest('/api/admin/games/leaderboard/reset', {
                        method: 'POST',
                        body: { gameId: resetGameId },
                      });
                      onNotice(`Leaderboard reset for ${resetGameId}.`);
                    } catch (err: any) {
                      onError(err.message || 'Could not reset leaderboard.');
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-rose-600/85 hover:bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Reset Leaderboard
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* QUIZ QUESTION BANK */}
      {tab === 'QUIZ' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/games/quiz-questions', {
                    method: 'POST',
                    body: {
                      prompt: qqPrompt,
                      category: qqCategory,
                      difficulty: qqDifficulty,
                      options: qqOptions,
                      correctIndex: qqCorrect,
                      approved: true,
                    },
                  });
                  setQqPrompt('');
                  setQqOptions(['', '', '', '']);
                  onNotice('Quiz question added.');
                  await loadAll();
                } catch (err: any) {
                  onError(err.message || 'Could not add question.');
                }
              }}
              className="rounded-lg bg-[#070A10] border border-[#24364A] p-3.5 space-y-2.5"
            >
              <p className="font-semibold text-white">Add Quiz Battle Question</p>
              <input
                value={qqPrompt}
                onChange={(e) => setQqPrompt(e.target.value)}
                placeholder="Question prompt..."
                className="w-full h-9 px-3 rounded bg-[#111A28] border border-[#24364A] text-white"
                required
              />
              <div className="grid sm:grid-cols-3 gap-2">
                <select
                  value={qqCategory}
                  onChange={(e) => setQqCategory(e.target.value)}
                  className="h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white"
                >
                  {QUIZ_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={qqDifficulty}
                  onChange={(e) => setQqDifficulty(e.target.value as any)}
                  className="h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white"
                >
                  {QUIZ_DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <select
                  value={qqCorrect}
                  onChange={(e) => setQqCorrect(Number(e.target.value))}
                  className="h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white"
                >
                  {[0, 1, 2, 3].map((i) => (
                    <option key={i} value={i}>Correct: Option {i + 1}</option>
                  ))}
                </select>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {qqOptions.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={(e) => {
                      const next = [...qqOptions] as [string, string, string, string];
                      next[idx] = e.target.value;
                      setQqOptions(next);
                    }}
                    placeholder={`Option ${idx + 1}`}
                    className="h-9 px-3 rounded bg-[#111A28] border border-[#24364A] text-white"
                    required
                  />
                ))}
              </div>
              <button type="submit" className="h-9 px-4 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer">
                Add Question
              </button>
            </form>
          )}

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {questions.length === 0 ? (
              <p className="text-[#91A1B5]">No custom admin questions yet (36 built-in questions remain active).</p>
            ) : (
              questions.map((q) => (
                <div key={q.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-white">{q.prompt}</p>
                    <p className="text-[10px] text-[#91A1B5]">
                      {q.category} · {q.difficulty} · Answer: {q.options?.[q.correctIndex] || ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canModerate && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/quiz-questions/${q.id}`, {
                            method: 'PATCH',
                            body: { approved: !q.approved },
                          });
                          await loadAll();
                        }}
                        className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                          q.approved ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {q.approved ? 'Approved' : 'Pending'}
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/quiz-questions/${q.id}`, { method: 'DELETE' });
                          await loadAll();
                        }}
                        className="p-1.5 rounded bg-rose-500/15 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TOURNAMENTS */}
      {tab === 'TOURNAMENTS' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/games/tournaments', {
                    method: 'POST',
                    body: {
                      title: tTitle,
                      gameId: tGameId,
                      mode: tMode,
                      entryFeeCoins: tMode === 'PAID' ? tEntryFee : 0,
                      prizePoolCoins: tPrizePool,
                      maxParticipants: tMaxPlayers,
                    },
                  });
                  setTTitle('');
                  onNotice('Tournament created.');
                  await loadAll();
                } catch (err: any) {
                  onError(err.message || 'Could not create tournament.');
                }
              }}
              className="rounded-lg bg-[#070A10] border border-[#24364A] p-3.5 grid sm:grid-cols-6 gap-2 items-end"
            >
              <label className="sm:col-span-2 space-y-1 text-[10px] text-[#91A1B5]">
                <span>Title</span>
                <input value={tTitle} onChange={(e) => setTTitle(e.target.value)} required placeholder="Weekend Cup" className="w-full h-9 px-2.5 rounded bg-[#111A28] border border-[#24364A] text-white" />
              </label>
              <label className="space-y-1 text-[10px] text-[#91A1B5]">
                <span>Game</span>
                <select value={tGameId} onChange={(e) => setTGameId(e.target.value)} className="w-full h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white">
                  {PLAY_TOGETHER_GAMES.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[10px] text-[#91A1B5]">
                <span>Mode</span>
                <select value={tMode} onChange={(e) => setTMode(e.target.value as any)} className="w-full h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white">
                  <option value="FREE">FREE</option>
                  <option value="PAID">PAID</option>
                </select>
              </label>
              <label className="space-y-1 text-[10px] text-[#91A1B5]">
                <span>Prize Pool</span>
                <input type="number" min={0} value={tPrizePool} onChange={(e) => setTPrizePool(Number(e.target.value))} className="w-full h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num" />
              </label>
              <button type="submit" className="h-9 px-3 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1">
                <Trophy className="w-3.5 h-3.5" /> Create
              </button>
              {tMode === 'PAID' && (
                <label className="sm:col-span-2 space-y-1 text-[10px] text-[#91A1B5]">
                  <span>Entry Fee (Coins)</span>
                  <input type="number" min={0} value={tEntryFee} onChange={(e) => setTEntryFee(Number(e.target.value))} className="w-full h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num" />
                </label>
              )}
              <label className="sm:col-span-2 space-y-1 text-[10px] text-[#91A1B5]">
                <span>Max Players</span>
                <input type="number" min={2} max={128} value={tMaxPlayers} onChange={(e) => setTMaxPlayers(Number(e.target.value))} className="w-full h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white font-mono-num" />
              </label>
            </form>
          )}

          <div className="space-y-2">
            {tournaments.length === 0 ? (
              <p className="text-[#91A1B5]">No tournaments created yet.</p>
            ) : (
              tournaments.map((t) => (
                <div key={t.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">{t.title} <span className="text-[#38B6FF]">({t.status})</span></p>
                    <p className="text-[10px] text-[#91A1B5]">
                      {t.gameId} · {t.participants?.length || 0}/{t.maxParticipants} players · {t.mode} · Pool {(t.prizePoolCoins || 0).toLocaleString()} coins
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5">
                      {t.status === 'UPCOMING' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/games/tournaments/${t.id}`, {
                              method: 'PATCH',
                              body: { status: 'LIVE' },
                            });
                            await loadAll();
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 font-bold cursor-pointer"
                        >
                          Start Live
                        </button>
                      )}
                      {t.status !== 'CANCELLED' && t.status !== 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/admin/games/tournaments/${t.id}`, {
                              method: 'PATCH',
                              body: { status: 'CANCELLED' },
                            });
                            await loadAll();
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/tournaments/${t.id}`, { method: 'DELETE' });
                          await loadAll();
                        }}
                        className="p-1.5 rounded bg-rose-500/15 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MAPS / TRACKS / THEMES */}
      {tab === 'ASSETS' && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-3 gap-3">
            <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 space-y-2">
              <p className="font-semibold text-white">Kart Smash Tracks</p>
              {KART_TRACK_CATALOG.map((tr) => {
                const enabled = !assets.disabledKartTracks.includes(tr.id);
                return (
                  <label key={tr.id} className="flex items-center justify-between text-[#CBD5E1] cursor-pointer">
                    <span>{tr.name}</span>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={enabled}
                      onChange={() => toggleAssetId('disabledKartTracks', tr.id)}
                    />
                  </label>
                );
              })}
            </div>
            <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 space-y-2">
              <p className="font-semibold text-white">Fishing Locations</p>
              {FISHING_LOCATION_CATALOG.map((loc) => {
                const enabled = !assets.disabledFishingLocations.includes(loc.id);
                return (
                  <label key={loc.id} className="flex items-center justify-between text-[#CBD5E1] cursor-pointer">
                    <span>{loc.name}</span>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={enabled}
                      onChange={() => toggleAssetId('disabledFishingLocations', loc.id)}
                    />
                  </label>
                );
              })}
            </div>
            <div className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 space-y-2">
              <p className="font-semibold text-white">Board Themes</p>
              {BOARD_THEME_CATALOG.map((th) => {
                const enabled = !assets.disabledBoardThemes.includes(th.id);
                return (
                  <label key={th.id} className="flex items-center justify-between text-[#CBD5E1] cursor-pointer">
                    <span>{th.name}</span>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={enabled}
                      onChange={() => toggleAssetId('disabledBoardThemes', th.id)}
                    />
                  </label>
                );
              })}
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiRequest('/api/admin/games/assets', { method: 'PATCH', body: assets });
                  onNotice('Game tracks, locations & board themes updated.');
                } catch (err: any) {
                  onError(err.message || 'Could not update game assets.');
                }
              }}
              className="h-9 px-4 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <Wrench className="w-3.5 h-3.5" /> Save Asset Availability
            </button>
          )}
        </div>
      )}

      {/* REPORTS & SUSPICIOUS ACTIVITY */}
      {tab === 'SAFETY' && (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <p className="font-semibold text-white flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              Suspicious Activity ({suspicious.length})
            </p>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {suspicious.length === 0 ? (
                <p className="text-[#91A1B5]">No suspicious game events logged.</p>
              ) : (
                suspicious.map((s) => (
                  <div key={s.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{s.reason} · {s.username || s.uid} ({s.severity})</p>
                      <p className="text-[10px] text-[#91A1B5]">{s.gameId} · {s.details}</p>
                    </div>
                    {canModerate && !s.reviewed && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/suspicious/${s.id}`, {
                            method: 'PATCH',
                            body: { reviewed: true },
                          });
                          await loadAll();
                        }}
                        className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Mark Reviewed
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              Player Reports ({reports.length})
            </p>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {reports.length === 0 ? (
                <p className="text-[#91A1B5]">No game player reports.</p>
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-2.5">
                    <p className="font-semibold text-white">{r.reason}</p>
                    <p className="text-[10px] text-[#91A1B5]">{r.details || r.targetId} · {r.status}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* CRASH LOGS */}
      {tab === 'CRASHES' && (
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {crashes.length === 0 ? (
            <p className="text-[#91A1B5]">No client crash reports logged.</p>
          ) : (
            crashes.map((c) => (
              <div key={c.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-white">{c.gameId} · {c.message}</p>
                  <p className="text-[10px] text-[#91A1B5]">{c.uid} · {new Date(c.createdAt).toLocaleString()}</p>
                </div>
                {canModerate && !c.acknowledged && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/games/crashes/${c.id}`, {
                        method: 'PATCH',
                        body: { acknowledged: true },
                      });
                      await loadAll();
                    }}
                    className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" /> Ack
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ANNOUNCEMENTS */}
      {tab === 'ANNOUNCEMENTS' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/games/announcements', {
                    method: 'POST',
                    body: { title: annTitle, body: annBody, gameId: annGameId, severity: annSeverity, active: true },
                  });
                  setAnnTitle('');
                  setAnnBody('');
                  onNotice('Game announcement published.');
                  await loadAll();
                } catch (err: any) {
                  onError(err.message || 'Could not publish announcement.');
                }
              }}
              className="rounded-lg bg-[#070A10] border border-[#24364A] p-3.5 space-y-2"
            >
              <div className="grid sm:grid-cols-3 gap-2">
                <input value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} required placeholder="Announcement title" className="h-9 px-2.5 rounded bg-[#111A28] border border-[#24364A] text-white" />
                <select value={annGameId} onChange={(e) => setAnnGameId(e.target.value)} className="h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white">
                  <option value="ALL">All Games</option>
                  {PLAY_TOGETHER_GAMES.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
                <select value={annSeverity} onChange={(e) => setAnnSeverity(e.target.value as any)} className="h-9 px-2 rounded bg-[#111A28] border border-[#24364A] text-white">
                  <option value="INFO">INFO</option>
                  <option value="EVENT">EVENT</option>
                  <option value="WARNING">WARNING</option>
                </select>
              </div>
              <input value={annBody} onChange={(e) => setAnnBody(e.target.value)} required placeholder="Message shown in Games Centre banner..." className="w-full h-9 px-2.5 rounded bg-[#111A28] border border-[#24364A] text-white" />
              <button type="submit" className="h-9 px-4 rounded-lg rivo-electric-gradient text-white font-bold cursor-pointer inline-flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5" /> Publish Announcement
              </button>
            </form>
          )}
          <div className="space-y-2">
            {announcements.length === 0 ? (
              <p className="text-[#91A1B5]">No announcements yet.</p>
            ) : (
              announcements.map((a) => (
                <div key={a.id} className="rounded-lg bg-[#070A10] border border-[#24364A] p-3 flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">{a.title} <span className="text-[10px] text-[#38B6FF]">({a.gameId} · {a.severity})</span></p>
                    <p className="text-[11px] text-[#CBD5E1]">{a.body}</p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/announcements/${a.id}`, {
                            method: 'PATCH',
                            body: { active: !a.active },
                          });
                          await loadAll();
                        }}
                        className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                          a.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {a.active ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/admin/games/announcements/${a.id}`, { method: 'DELETE' });
                          await loadAll();
                        }}
                        className="p-1.5 rounded bg-rose-500/15 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
