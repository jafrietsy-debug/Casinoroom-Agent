import { useMemo, useState } from 'react';
import {
  Gift,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { CENTRAL_PLATFORM_CONFIG } from '../config/platforms';
import type {
  AiFreeplayAccount,
  AiFreeplayGame,
} from '../services/aiTrainingService';

export const DEFAULT_FREEPLAY_INTRO_MESSAGE =
  'Free play is available on these games right now! Reply with the game name or number you want and I will send your free play account details immediately:';

export const DEFAULT_FREEPLAY_FOOTER_MESSAGE =
  'Good luck and have fun! Once you finish your free play, message us anytime if you would like to deposit and keep playing.';

const MAX_FREEPLAY_GAMES = 25;
const MAX_FREEPLAY_ACCOUNTS_PER_GAME = 60;

interface AdminFreeplaySectionProps {
  enabled: boolean;
  introMessage: string;
  games: AiFreeplayGame[];
  onChange: (patch: {
    freeplayEnabled?: boolean;
    freeplayIntroMessage?: string;
    freeplayGames?: AiFreeplayGame[];
  }) => void;
  onMarkAccountReset: (gameId: string, accountId: string) => void;
  onPreview: (sampleMessage: string) => void;
}

function makeGameId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slug || `fp_${Date.now().toString(36)}`;
}

function makeAccountId(): string {
  return `fp_acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseBulkAccounts(rawText: string): Array<{
  username: string;
  password: string;
  note: string;
}> {
  const lines = rawText.split(/\r?\n/);
  const parsed: Array<{ username: string; password: string; note: string }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let parts: string[] = [];
    if (trimmed.includes('|')) {
      parts = trimmed.split('|').map((p) => p.trim());
    } else if (trimmed.includes(',')) {
      parts = trimmed.split(',').map((p) => p.trim());
    } else if (trimmed.includes(':')) {
      parts = trimmed.split(':').map((p) => p.trim());
    } else if (trimmed.includes('\t')) {
      parts = trimmed.split('\t').map((p) => p.trim());
    } else {
      parts = trimmed.split(/\s+/);
    }

    const username = (parts[0] || '').slice(0, 120);
    const password = (parts[1] || '').slice(0, 120);
    const note = parts.slice(2).join(' ').trim().slice(0, 200);
    if (!username || !password) continue;

    parsed.push({ username, password, note });
  }

  return parsed;
}

export function AdminFreeplaySection({
  enabled,
  introMessage,
  games,
  onChange,
  onMarkAccountReset,
  onPreview,
}: AdminFreeplaySectionProps) {
  const [selectedGameId, setSelectedGameId] = useState<string>('');
  const [newGameName, setNewGameName] = useState('');
  const [bulkInput, setBulkInput] = useState('');
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [singleUser, setSingleUser] = useState('');
  const [singlePass, setSinglePass] = useState('');
  const [singleNote, setSingleNote] = useState('');

  const activeGame = useMemo(() => {
    if (games.length === 0) return null;
    return games.find((g) => g.id === selectedGameId) || games[0];
  }, [games, selectedGameId]);

  const totalUnused = useMemo(
    () =>
      games.reduce(
        (sum, g) => sum + (g.enabled ? g.accounts.filter((a) => !a.used).length : 0),
        0,
      ),
    [games],
  );
  const totalAccounts = useMemo(
    () => games.reduce((sum, g) => sum + g.accounts.length, 0),
    [games],
  );

  const quickAddSuggestions = useMemo(() => {
    const existing = new Set(games.map((g) => g.name.trim().toLowerCase()));
    return CENTRAL_PLATFORM_CONFIG.filter(
      (p) => !existing.has(p.name.trim().toLowerCase()),
    ).slice(0, 10);
  }, [games]);

  const handleAddGame = (rawName: string, defaultLink = '') => {
    const name = rawName.trim().slice(0, 60);
    if (!name || games.length >= MAX_FREEPLAY_GAMES) return;

    const existingSameName = games.find(
      (g) => g.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existingSameName) {
      setSelectedGameId(existingSameName.id);
      setNewGameName('');
      return;
    }

    let id = makeGameId(name);
    const existingIds = new Set(games.map((g) => g.id));
    while (existingIds.has(id)) {
      id = `${id.slice(0, 32)}_${Math.random().toString(36).slice(2, 5)}`;
    }

    const compactAlias = name.toLowerCase().replace(/\s+/g, '');
    const keywords =
      compactAlias !== name.toLowerCase()
        ? `${name.toLowerCase()}, ${compactAlias}`
        : name.toLowerCase();

    const nextGame: AiFreeplayGame = {
      id,
      name,
      keywords,
      enabled: true,
      gameLink: defaultLink,
      welcomeMessage: DEFAULT_FREEPLAY_FOOTER_MESSAGE,
      accounts: [],
    };
    onChange({ freeplayGames: [...games, nextGame] });
    setSelectedGameId(id);
    setNewGameName('');
    setBulkNotice(null);
  };

  const updateGame = (gameId: string, patch: Partial<AiFreeplayGame>) => {
    onChange({
      freeplayGames: games.map((g) => (g.id === gameId ? { ...g, ...patch } : g)),
    });
  };

  const handleDeleteGame = (gameId: string) => {
    const remaining = games.filter((g) => g.id !== gameId);
    onChange({ freeplayGames: remaining });
    setSelectedGameId(remaining[0]?.id || '');
    setBulkNotice(null);
  };

  const handleBulkAdd = () => {
    if (!activeGame) return;
    const rows = parseBulkAccounts(bulkInput);
    if (rows.length === 0) {
      setBulkNotice('Paste at least one line in format: username:password');
      return;
    }

    const existingUsers = new Set(
      activeGame.accounts.map((a) => a.username.trim().toLowerCase()),
    );
    const remainingSlots = Math.max(
      0,
      MAX_FREEPLAY_ACCOUNTS_PER_GAME - activeGame.accounts.length,
    );
    const additions: AiFreeplayAccount[] = [];
    let skippedDupes = 0;

    for (const row of rows) {
      if (additions.length >= remainingSlots) break;
      const key = row.username.toLowerCase();
      if (existingUsers.has(key)) {
        skippedDupes += 1;
        continue;
      }
      existingUsers.add(key);
      additions.push({
        id: makeAccountId(),
        username: row.username,
        password: row.password,
        note: row.note,
        used: false,
        claimedByPlayerId: '',
        claimedAt: '',
      });
    }

    if (additions.length === 0) {
      setBulkNotice(
        remainingSlots === 0
          ? `Maximum ${MAX_FREEPLAY_ACCOUNTS_PER_GAME} accounts reached for ${activeGame.name}.`
          : 'All pasted usernames are already in this game list.',
      );
      return;
    }

    updateGame(activeGame.id, {
      accounts: [...activeGame.accounts, ...additions],
    });
    setBulkInput('');
    setBulkNotice(
      `Added ${additions.length} account${additions.length === 1 ? '' : 's'} to ${activeGame.name}${
        skippedDupes > 0 ? ` (${skippedDupes} duplicate skipped)` : ''
      }. Click Save Training to activate.`,
    );
  };

  const handleAddSingleAccount = () => {
    if (!activeGame) return;
    const u = singleUser.trim().slice(0, 120);
    const p = singlePass.trim().slice(0, 120);
    if (!u || !p) return;
    if (activeGame.accounts.length >= MAX_FREEPLAY_ACCOUNTS_PER_GAME) {
      setBulkNotice(`Maximum ${MAX_FREEPLAY_ACCOUNTS_PER_GAME} accounts per game.`);
      return;
    }
    const nextAcc: AiFreeplayAccount = {
      id: makeAccountId(),
      username: u,
      password: p,
      note: singleNote.trim().slice(0, 200),
      used: false,
      claimedByPlayerId: '',
      claimedAt: '',
    };
    updateGame(activeGame.id, {
      accounts: [...activeGame.accounts, nextAcc],
    });
    setSingleUser('');
    setSinglePass('');
    setSingleNote('');
    setBulkNotice(`Added account "${u}". Click Save Training to activate.`);
  };

  const handleResetAccount = (gameId: string, accountId: string) => {
    onMarkAccountReset(gameId, accountId);
    onChange({
      freeplayGames: games.map((g) =>
        g.id !== gameId
          ? g
          : {
              ...g,
              accounts: g.accounts.map((a) =>
                a.id === accountId
                  ? { ...a, used: false, claimedByPlayerId: '', claimedAt: '' }
                  : a,
              ),
            },
      ),
    });
  };

  const handleDeleteAccount = (gameId: string, accountId: string) => {
    onChange({
      freeplayGames: games.map((g) =>
        g.id !== gameId
          ? g
          : { ...g, accounts: g.accounts.filter((a) => a.id !== accountId) },
      ),
    });
  };

  const handleClearUsedAccounts = (gameId: string) => {
    onChange({
      freeplayGames: games.map((g) =>
        g.id !== gameId
          ? g
          : { ...g, accounts: g.accounts.filter((a) => !a.used) },
      ),
    });
  };

  const activeUnused = activeGame
    ? activeGame.accounts.filter((a) => !a.used).length
    : 0;
  const activeUsed = activeGame
    ? activeGame.accounts.filter((a) => a.used).length
    : 0;

  return (
    <div className="milon-glass rounded-2xl p-5 space-y-4 border border-emerald-400/25">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-emerald-400" />
            <span>
              Free Play Accounts — Auto-Send ({games.length} Games · {totalUnused}/{totalAccounts} Ready)
            </span>
          </h3>
          <p className="text-xs text-[#A5A0BD] mt-0.5">
            Add free play games and pre-load 15–20+ accounts per game. When a new player asks for free play, the AI lists available games first; once they pick a game, it sends one unused account instantly and marks it used (1 free play per player).
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPreview('I want free play')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
          >
            <Send className="w-3 h-3" />
            <span>Preview List</span>
          </button>
          <button
            type="button"
            onClick={() => onChange({ freeplayEnabled: !enabled })}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              enabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                : 'bg-white/10 text-[#B8B4CC] border border-white/15'
            }`}
          >
            {enabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Intro message */}
      <div>
        <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
          Message Sent When Listing Available Free Play Games
        </label>
        <textarea
          value={introMessage}
          onChange={(e) => onChange({ freeplayIntroMessage: e.target.value })}
          rows={2}
          maxLength={600}
          placeholder={DEFAULT_FREEPLAY_INTRO_MESSAGE}
          className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60 resize-y"
        />
      </div>

      {/* Add New Game Bar */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newGameName}
            onChange={(e) => setNewGameName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddGame(newGameName);
              }
            }}
            maxLength={60}
            placeholder="Add new free play game (e.g. Ultra Panda, Juwa, Fire Kirin)"
            className="flex-1 rounded-xl bg-[#0D0B18] border border-white/15 px-3.5 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60"
          />
          <button
            type="button"
            disabled={!newGameName.trim() || games.length >= MAX_FREEPLAY_GAMES}
            onClick={() => handleAddGame(newGameName)}
            className="milon-btn-gold inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Game</span>
          </button>
        </div>

        {quickAddSuggestions.length > 0 && games.length < MAX_FREEPLAY_GAMES && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#8E89A6] mr-1">Quick add:</span>
            {quickAddSuggestions.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleAddGame(p.name, p.webUrl || p.downloadUrl || '')}
                className="px-2.5 py-1 rounded-lg border border-white/12 bg-white/5 hover:border-emerald-400/45 hover:text-emerald-200 text-[11px] font-semibold text-[#C4C0D8] transition-colors cursor-pointer"
              >
                + {p.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Games Tabs */}
      {games.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#0D0B18]/60 p-6 text-center text-xs text-[#B8B4CC]">
          No free play games added yet. Click any <strong>Quick add</strong> button above or type a game name to start loading 15–20+ accounts.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {games.map((g) => {
              const unused = g.accounts.filter((a) => !a.used).length;
              const isSelected = activeGame?.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setSelectedGameId(g.id);
                    setBulkNotice(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-emerald-400 bg-emerald-500/18 text-emerald-200'
                      : 'border-white/12 bg-[#0D0B18]/80 text-[#D6D2E6] hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      !g.enabled
                        ? 'bg-[#64748B]'
                        : unused > 3
                          ? 'bg-emerald-400'
                          : unused > 0
                            ? 'bg-amber-400'
                            : 'bg-red-400'
                    }`}
                  />
                  <span>{g.name}</span>
                  <span className="text-[10px] font-mono opacity-80">
                    ({unused}/{g.accounts.length})
                  </span>
                </button>
              );
            })}
          </div>

          {activeGame && (
            <div className="rounded-xl border border-white/12 bg-[#0D0B18]/85 p-4 space-y-4">
              {/* Selected Game Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">{activeGame.name}</p>
                  <p className="text-[11px] text-[#A5A0BD]">
                    {activeUnused} unused ready · {activeUsed} already sent
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPreview(`${activeGame.name} free play`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateGame(activeGame.id, { enabled: !activeGame.enabled })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      activeGame.enabled
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-white/10 text-[#B8B4CC] border border-white/15'
                    }`}
                  >
                    {activeGame.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGame(activeGame.id)}
                    aria-label={`Delete ${activeGame.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-400/30 bg-red-500/10 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Game</span>
                  </button>
                </div>
              </div>

              {/* Game Settings */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                    Game Name
                  </label>
                  <input
                    type="text"
                    value={activeGame.name}
                    onChange={(e) =>
                      updateGame(activeGame.id, { name: e.target.value })
                    }
                    maxLength={60}
                    className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                    Matching Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={activeGame.keywords}
                    onChange={(e) =>
                      updateGame(activeGame.id, { keywords: e.target.value })
                    }
                    maxLength={240}
                    placeholder="e.g. ultra panda, ultrapanda, up"
                    className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                  Game Play / Download Link (Optional)
                </label>
                <input
                  type="url"
                  value={activeGame.gameLink}
                  onChange={(e) =>
                    updateGame(activeGame.id, { gameLink: e.target.value })
                  }
                  maxLength={1000}
                  placeholder="https://..."
                  className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#C4C0D8] mb-1">
                  Footer Message Sent With Account Details
                </label>
                <textarea
                  value={activeGame.welcomeMessage}
                  onChange={(e) =>
                    updateGame(activeGame.id, { welcomeMessage: e.target.value })
                  }
                  rows={2}
                  maxLength={600}
                  placeholder={DEFAULT_FREEPLAY_FOOTER_MESSAGE}
                  className="w-full rounded-lg bg-black/35 border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60 resize-y"
                />
              </div>

              {/* Bulk Paste 15-20+ Accounts */}
              <div className="rounded-xl border border-emerald-400/20 bg-black/25 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>
                      Bulk Add Accounts (Up to {MAX_FREEPLAY_ACCOUNTS_PER_GAME} per game)
                    </span>
                  </p>
                  <span className="text-[11px] text-[#8E89A6]">
                    Format: username:password (one per line)
                  </span>
                </div>
                <textarea
                  value={bulkInput}
                  onChange={(e) => setBulkInput(e.target.value)}
                  rows={4}
                  placeholder={'player01:pass1234\nplayer02:pass5678\nplayer03:pass9999:$5 freeplay'}
                  className="w-full rounded-lg bg-[#090812] border border-white/12 px-3 py-2 text-xs font-mono text-white placeholder:text-[#5F5A75] focus:outline-none focus:border-emerald-400/60 resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[#9E99B5]">
                    Supports <code className="text-emerald-200">:</code>,{' '}
                    <code className="text-emerald-200">,</code>,{' '}
                    <code className="text-emerald-200">|</code>, or spaces (optional 3rd note field).
                  </p>
                  <button
                    type="button"
                    onClick={handleBulkAdd}
                    disabled={
                      !bulkInput.trim() ||
                      activeGame.accounts.length >= MAX_FREEPLAY_ACCOUNTS_PER_GAME
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Accounts</span>
                  </button>
                </div>

                {/* Single quick-add row */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10">
                  <input
                    type="text"
                    value={singleUser}
                    onChange={(e) => setSingleUser(e.target.value)}
                    placeholder="Username"
                    maxLength={120}
                    className="rounded-lg bg-[#090812] border border-white/12 px-2.5 py-1.5 text-xs text-white placeholder:text-[#5F5A75] focus:outline-none focus:border-emerald-400/60"
                  />
                  <input
                    type="text"
                    value={singlePass}
                    onChange={(e) => setSinglePass(e.target.value)}
                    placeholder="Password"
                    maxLength={120}
                    className="rounded-lg bg-[#090812] border border-white/12 px-2.5 py-1.5 text-xs text-white placeholder:text-[#5F5A75] focus:outline-none focus:border-emerald-400/60"
                  />
                  <input
                    type="text"
                    value={singleNote}
                    onChange={(e) => setSingleNote(e.target.value)}
                    placeholder="Optional note"
                    maxLength={200}
                    className="rounded-lg bg-[#090812] border border-white/12 px-2.5 py-1.5 text-xs text-white placeholder:text-[#5F5A75] focus:outline-none focus:border-emerald-400/60"
                  />
                  <button
                    type="button"
                    onClick={handleAddSingleAccount}
                    disabled={
                      !singleUser.trim() ||
                      !singlePass.trim() ||
                      activeGame.accounts.length >= MAX_FREEPLAY_ACCOUNTS_PER_GAME
                    }
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-white/15 bg-white/10 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add One</span>
                  </button>
                </div>

                {bulkNotice && (
                  <p className="text-[11px] text-emerald-300">{bulkNotice}</p>
                )}
              </div>

              {/* Accounts List */}
              {activeGame.accounts.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#D6D2E6]">
                      Saved Accounts ({activeGame.accounts.length}/{MAX_FREEPLAY_ACCOUNTS_PER_GAME})
                    </p>
                    {activeUsed > 0 && (
                      <button
                        type="button"
                        onClick={() => handleClearUsedAccounts(activeGame.id)}
                        className="text-[11px] font-semibold text-[#A5A0BD] hover:text-red-300 transition-colors cursor-pointer"
                      >
                        Clear {activeUsed} Sent Account{activeUsed === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>

                  <div className="max-h-64 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/10 bg-black/30">
                    {activeGame.accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 text-xs ${
                          acc.used ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                              acc.used ? 'text-[#94A3B8]' : 'text-emerald-400'
                            }`}
                          >
                            {acc.used ? 'Sent' : 'Ready'}
                          </span>
                          <span className="font-mono text-white truncate">
                            {acc.username}
                          </span>
                          <span className="font-mono text-[#C4C0D8] truncate">
                            / {acc.password}
                          </span>
                          {acc.note && (
                            <span className="text-[11px] text-[#FFE599] truncate">
                              ({acc.note})
                            </span>
                          )}
                          {acc.used && acc.claimedByPlayerId && (
                            <span className="text-[10px] text-[#8E89A6] font-mono truncate">
                              → {acc.claimedByPlayerId.slice(0, 14)}…
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {acc.used && (
                            <button
                              type="button"
                              onClick={() => handleResetAccount(activeGame.id, acc.id)}
                              title="Mark account Ready again"
                              className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteAccount(activeGame.id, acc.id)}
                            aria-label={`Delete account ${acc.username}`}
                            className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <p className="text-[11px] text-[#9E99B5]">
        Remember to click <strong className="text-[#FFD24A]">Save Training</strong> at the top after adding games or accounts so changes go live immediately.
      </p>
    </div>
  );
}
