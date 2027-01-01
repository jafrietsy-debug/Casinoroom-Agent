import { useMemo, useState } from 'react';
import { Gift, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { CENTRAL_PLATFORM_CONFIG } from '../config/platforms';
import type {
  AiFreeplayAccount,
  AiFreeplayGame,
} from '../services/aiTrainingService';

export const DEFAULT_FREEPLAY_INTRO_MESSAGE =
  'Free play is available on these games right now! Reply with the game name or number you want and I will send your free play account details immediately:';

export const DEFAULT_FREEPLAY_FOOTER_MESSAGE =
  'Enjoy your Free Play! Have fun and good luck!\n\nTEAM MILON GAMING HUB';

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

function buildDefaultKeywords(name: string): string {
  const lower = name.trim().toLowerCase();
  const compact = lower.replace(/\s+/g, '');
  const parts = new Set<string>([lower]);
  if (compact !== lower) parts.add(compact);
  const stripped777 = lower.replace(/\s*777$/i, '').trim();
  if (stripped777 && stripped777.length >= 3) parts.add(stripped777);
  return [...parts].join(', ');
}

function getAccountDisplayMessage(gameName: string, acc: AiFreeplayAccount): string {
  if (typeof acc.message === 'string' && acc.message.length > 0) return acc.message;
  if (acc.username && acc.password) {
    return `🎮 Your Free Play Account is Ready! 🥳\n\nHere are your login details:\n\n🎯 Game: ${gameName}\n\n👤 Username: ${acc.username}\n🔑 Password: ${acc.password}${
      acc.note ? `\n${acc.note}` : ''
    }\n\nEnjoy your Free Play! ❤️ Have fun and good luck! 🍀\n\n👑 TEAM MILON GAMING HUB`;
  }
  return '';
}

function makeSamplePlaceholder(gameName: string): string {
  const shortTag = gameName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 4) || 'gm';
  return `🎮 Your Free Play Account is Ready! 🥳\n\nHere are your login details:\n\n🎯 Game: ${gameName}\n\n👤 Username: Player_${shortTag}1\n🔑 Password: 123456\n\nEnjoy your Free Play! ❤️ Have fun and good luck! 🍀\n\n👑 TEAM MILON GAMING HUB`;
}

export function AdminFreeplaySection({
  enabled,
  introMessage,
  games,
  onChange,
  onMarkAccountReset,
  onPreview,
}: AdminFreeplaySectionProps) {
  // Always display all 13 hub games + any custom games the admin added
  const allTabs = useMemo(() => {
    const byId = new Map<string, AiFreeplayGame>();
    for (const g of games) {
      byId.set(g.id, g);
    }

    const tabs: AiFreeplayGame[] = CENTRAL_PLATFORM_CONFIG.map((platform) => {
      const existing = byId.get(platform.id);
      if (existing) {
        byId.delete(platform.id);
        return existing;
      }
      return {
        id: platform.id,
        name: platform.name,
        keywords: buildDefaultKeywords(platform.name),
        enabled: true,
        gameLink: platform.webUrl || platform.downloadUrl || '',
        welcomeMessage: DEFAULT_FREEPLAY_FOOTER_MESSAGE,
        accounts: [],
      };
    });

    for (const custom of byId.values()) {
      tabs.push(custom);
    }
    return tabs;
  }, [games]);

  const [selectedGameId, setSelectedGameId] = useState<string>(
    CENTRAL_PLATFORM_CONFIG[0]?.id || '',
  );
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customGameName, setCustomGameName] = useState('');

  const activeGame = useMemo(
    () => allTabs.find((g) => g.id === selectedGameId) || allTabs[0] || null,
    [allTabs, selectedGameId],
  );

  const isCustomGame = useMemo(() => {
    if (!activeGame) return false;
    return !CENTRAL_PLATFORM_CONFIG.some((p) => p.id === activeGame.id);
  }, [activeGame]);

  const totalUnused = useMemo(
    () =>
      games.reduce(
        (sum, g) =>
          sum +
          (g.enabled
            ? g.accounts.filter((a) => !a.used && getAccountDisplayMessage(g.name, a).trim()).length
            : 0),
        0,
      ),
    [games],
  );
  const totalAccounts = useMemo(
    () =>
      games.reduce(
        (sum, g) =>
          sum + g.accounts.filter((a) => getAccountDisplayMessage(g.name, a).trim()).length,
        0,
      ),
    [games],
  );
  const activeGamesCount = useMemo(
    () =>
      games.filter(
        (g) =>
          g.enabled &&
          g.accounts.some((a) => !a.used && getAccountDisplayMessage(g.name, a).trim()),
      ).length,
    [games],
  );

  const upsertGame = (target: AiFreeplayGame, patch: Partial<AiFreeplayGame>) => {
    const exists = games.some((g) => g.id === target.id);
    const updated: AiFreeplayGame = { ...target, ...patch };
    const nextList = exists
      ? games.map((g) => (g.id === target.id ? updated : g))
      : [...games, updated];
    onChange({ freeplayGames: nextList });
  };

  const handleAddAccountBox = (game: AiFreeplayGame) => {
    if (game.accounts.length >= MAX_FREEPLAY_ACCOUNTS_PER_GAME) return;
    const nextAcc: AiFreeplayAccount = {
      id: makeAccountId(),
      message: '',
      used: false,
      claimedByPlayerId: '',
      claimedAt: '',
    };
    upsertGame(game, { accounts: [...game.accounts, nextAcc] });
  };

  const handleUpdateAccountMessage = (
    game: AiFreeplayGame,
    accountId: string,
    message: string,
  ) => {
    const nextAccounts = game.accounts.map((a) =>
      a.id === accountId ? { ...a, message } : a,
    );
    upsertGame(game, { accounts: nextAccounts });
  };

  const handleDeleteAccount = (game: AiFreeplayGame, accountId: string) => {
    upsertGame(game, {
      accounts: game.accounts.filter((a) => a.id !== accountId),
    });
  };

  const handleResetAccount = (game: AiFreeplayGame, accountId: string) => {
    onMarkAccountReset(game.id, accountId);
    upsertGame(game, {
      accounts: game.accounts.map((a) =>
        a.id === accountId
          ? { ...a, used: false, claimedByPlayerId: '', claimedAt: '' }
          : a,
      ),
    });
  };

  const handleClearUsedAccounts = (game: AiFreeplayGame) => {
    upsertGame(game, {
      accounts: game.accounts.filter((a) => !a.used),
    });
  };

  const handleAddCustomGame = () => {
    const name = customGameName.trim().slice(0, 60);
    if (!name || games.length >= MAX_FREEPLAY_GAMES) return;
    const existing = allTabs.find(
      (g) => g.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      setSelectedGameId(existing.id);
      setCustomGameName('');
      setShowAddCustom(false);
      return;
    }
    let id = makeGameId(name);
    const ids = new Set(allTabs.map((g) => g.id));
    while (ids.has(id)) {
      id = `${id.slice(0, 32)}_${Math.random().toString(36).slice(2, 5)}`;
    }
    const created: AiFreeplayGame = {
      id,
      name,
      keywords: buildDefaultKeywords(name),
      enabled: true,
      gameLink: '',
      welcomeMessage: DEFAULT_FREEPLAY_FOOTER_MESSAGE,
      accounts: [
        {
          id: makeAccountId(),
          message: '',
          used: false,
          claimedByPlayerId: '',
          claimedAt: '',
        },
      ],
    };
    onChange({ freeplayGames: [...games, created] });
    setSelectedGameId(id);
    setCustomGameName('');
    setShowAddCustom(false);
  };

  const handleDeleteCustomGame = (gameId: string) => {
    const remaining = games.filter((g) => g.id !== gameId);
    onChange({ freeplayGames: remaining });
    setSelectedGameId(CENTRAL_PLATFORM_CONFIG[0]?.id || remaining[0]?.id || '');
  };

  const activeUnused = activeGame
    ? activeGame.accounts.filter(
        (a) => !a.used && getAccountDisplayMessage(activeGame.name, a).trim(),
      ).length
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
              Free Play Accounts — Auto-Send ({activeGamesCount} Games Active · {totalUnused}/{totalAccounts} Ready)
            </span>
          </h3>
          <p className="text-xs text-[#A5A0BD] mt-0.5">
            Click any game below, paste your full ready-to-send account message, and tap <strong>+ Add Account</strong> for more (15–20+ per game). Players get 1 account instantly and it is marked <strong>Sent</strong> automatically.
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

      {/* All 13 Games Tabs Row */}
      <div className="flex flex-wrap gap-2">
        {allTabs.map((g) => {
          const ready = g.accounts.filter(
            (a) => !a.used && getAccountDisplayMessage(g.name, a).trim(),
          ).length;
          const total = g.accounts.filter((a) =>
            getAccountDisplayMessage(g.name, a).trim(),
          ).length;
          const isSelected = activeGame?.id === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedGameId(g.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                isSelected
                  ? 'border-emerald-400 bg-emerald-500/18 text-emerald-200'
                  : 'border-white/12 bg-[#0D0B18]/80 text-[#D6D2E6] hover:border-white/30 hover:text-white'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  !g.enabled || total === 0
                    ? 'bg-[#64748B]'
                    : ready > 3
                      ? 'bg-emerald-400'
                      : ready > 0
                        ? 'bg-amber-400'
                        : 'bg-red-400'
                }`}
              />
              <span>{g.name}</span>
              {total > 0 && (
                <span className="text-[10px] font-mono opacity-80">
                  ({ready}/{total})
                </span>
              )}
            </button>
          );
        })}

        {allTabs.length < MAX_FREEPLAY_GAMES && (
          <button
            type="button"
            onClick={() => setShowAddCustom((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border border-dashed border-white/20 text-[#A5A0BD] hover:border-emerald-400/50 hover:text-emerald-200 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Other Game</span>
          </button>
        )}
      </div>

      {showAddCustom && (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={customGameName}
            onChange={(e) => setCustomGameName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustomGame();
              }
            }}
            maxLength={60}
            placeholder="Enter custom game name..."
            className="flex-1 rounded-xl bg-[#0D0B18] border border-white/15 px-3.5 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60"
          />
          <button
            type="button"
            disabled={!customGameName.trim()}
            onClick={handleAddCustomGame}
            className="milon-btn-gold px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
          >
            Add Game
          </button>
        </div>
      )}

      {/* Selected Game Editor — Simple Message Boxes + Add Account Button */}
      {activeGame && (
        <div className="rounded-xl border border-white/12 bg-[#0D0B18]/85 p-4 space-y-4">
          {/* Selected Game Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-white">{activeGame.name}</p>
              <p className="text-[11px] text-[#A5A0BD]">
                {activeUnused} ready to send · {activeUsed} already sent
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeUsed > 0 && (
                <button
                  type="button"
                  onClick={() => handleClearUsedAccounts(activeGame)}
                  className="px-2.5 py-1.5 rounded-lg border border-white/12 bg-white/5 text-[11px] font-semibold text-[#B8B4CC] hover:text-red-300 hover:border-red-400/30 transition-colors cursor-pointer"
                >
                  Clear Sent ({activeUsed})
                </button>
              )}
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
                  upsertGame(activeGame, { enabled: !activeGame.enabled })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  activeGame.enabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-white/10 text-[#B8B4CC] border border-white/15'
                }`}
              >
                {activeGame.enabled ? 'ON' : 'OFF'}
              </button>
              {isCustomGame && (
                <button
                  type="button"
                  onClick={() => handleDeleteCustomGame(activeGame.id)}
                  aria-label={`Delete ${activeGame.name}`}
                  className="p-1.5 rounded-lg border border-red-400/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Account Message Boxes */}
          <div className="space-y-3">
            {activeGame.accounts.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-emerald-300">
                    Account #1 — Ready
                  </span>
                  <span className="text-[11px] text-[#8E89A6]">
                    Paste your full message below
                  </span>
                </div>
                <textarea
                  rows={7}
                  maxLength={2000}
                  value=""
                  onChange={(e) => {
                    const text = e.target.value;
                    if (!text) return;
                    const firstAcc: AiFreeplayAccount = {
                      id: makeAccountId(),
                      message: text,
                      used: false,
                      claimedByPlayerId: '',
                      claimedAt: '',
                    };
                    upsertGame(activeGame, { accounts: [firstAcc] });
                  }}
                  placeholder={makeSamplePlaceholder(activeGame.name)}
                  className="w-full rounded-lg bg-[#090812] border border-white/12 px-3.5 py-2.5 text-xs text-white placeholder:text-[#65607D] focus:outline-none focus:border-emerald-400/60 resize-y leading-relaxed"
                />
              </div>
            ) : (
              activeGame.accounts.map((acc, index) => {
                const displayText = getAccountDisplayMessage(activeGame.name, acc);
                return (
                  <div
                    key={acc.id}
                    className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                      acc.used
                        ? 'border-white/10 bg-black/20 opacity-65'
                        : 'border-emerald-400/20 bg-black/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-bold ${
                            acc.used ? 'text-[#94A3B8]' : 'text-emerald-300'
                          }`}
                        >
                          Account #{index + 1} — {acc.used ? 'Sent' : 'Ready'}
                        </span>
                        {acc.used && acc.claimedByPlayerId && (
                          <span className="text-[10px] font-mono text-[#8E89A6]">
                            → {acc.claimedByPlayerId.slice(0, 14)}…
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {acc.used && (
                          <button
                            type="button"
                            onClick={() => handleResetAccount(activeGame, acc.id)}
                            title="Mark Ready again"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#C4C0D8] hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteAccount(activeGame, acc.id)}
                          aria-label={`Delete account #${index + 1}`}
                          className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={6}
                      maxLength={2000}
                      value={displayText}
                      onChange={(e) =>
                        handleUpdateAccountMessage(activeGame, acc.id, e.target.value)
                      }
                      placeholder={makeSamplePlaceholder(activeGame.name)}
                      className="w-full rounded-lg bg-[#090812] border border-white/12 px-3.5 py-2.5 text-xs text-white placeholder:text-[#65607D] focus:outline-none focus:border-emerald-400/60 resize-y leading-relaxed"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Add Account Button (matching user sketch!) */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[#8E89A6]">
              {activeGame.accounts.length}/{MAX_FREEPLAY_ACCOUNTS_PER_GAME} accounts saved for {activeGame.name}
            </p>
            <button
              type="button"
              onClick={() => handleAddAccountBox(activeGame)}
              disabled={activeGame.accounts.length >= MAX_FREEPLAY_ACCOUNTS_PER_GAME}
              className="milon-btn-gold inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Add account</span>
            </button>
          </div>
        </div>
      )}

      {/* Optional intro line shown when player just says "freeplay" */}
      <details className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-2.5">
        <summary className="text-[11px] font-semibold text-[#C4C0D8] cursor-pointer select-none">
          Game List Message (optional — shown when a player asks &ldquo;freeplay&rdquo; without picking a game)
        </summary>
        <textarea
          value={introMessage}
          onChange={(e) => onChange({ freeplayIntroMessage: e.target.value })}
          rows={2}
          maxLength={600}
          placeholder={DEFAULT_FREEPLAY_INTRO_MESSAGE}
          className="mt-2.5 w-full rounded-lg bg-[#090812] border border-white/12 px-3 py-2 text-xs text-white placeholder:text-[#6E6A85] focus:outline-none focus:border-emerald-400/60 resize-y"
        />
      </details>

      <p className="text-[11px] text-[#9E99B5]">
        Remember to click <strong className="text-[#FFD24A]">Save Training</strong> at the top after adding or editing account messages so changes go live immediately.
      </p>
    </div>
  );
}
