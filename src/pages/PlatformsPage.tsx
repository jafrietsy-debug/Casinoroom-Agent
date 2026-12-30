import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Crown, Search } from 'lucide-react';
import { PlatformItem } from '../types';
import { PlatformCard } from '../components/PlatformCard';
import {
  getLocalDayKey,
  HITTING_PRIORITY_IDS,
  pickDailyPlatforms,
  pickDailyWeightedPlatforms,
} from '../utils/dailyGames';

interface PlatformsPageProps {
  platforms: PlatformItem[];
  loading: boolean;
  onOpenChat: (platformContext?: string) => void;
}

type DirectoryFilter = 'all' | 'online' | 'vip_only' | 'hitting';

const FILTER_OPTIONS: { id: DirectoryFilter; label: string }[] = [
  { id: 'all', label: 'All Platforms' },
  { id: 'online', label: 'Online' },
  { id: 'vip_only', label: 'VIP Access' },
  { id: 'hitting', label: 'Hitting' },
];

export function PlatformsPage({ platforms, loading, onOpenChat }: PlatformsPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<DirectoryFilter>('all');
  const [dayKey, setDayKey] = useState<string>(() => getLocalDayKey());

  useEffect(() => {
    const syncDayKey = () => {
      const next = getLocalDayKey();
      setDayKey((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('focus', syncDayKey);
    document.addEventListener('visibilitychange', syncDayKey);
    return () => {
      window.removeEventListener('focus', syncDayKey);
      document.removeEventListener('visibilitychange', syncDayKey);
    };
  }, []);

  const onlinePool = useMemo(
    () => platforms.filter((item) => item.availability === 'online'),
    [platforms],
  );

  const dailyVipGames = useMemo(() => {
    const explicitVip = platforms.filter((item) => item.availability === 'vip_only');
    if (explicitVip.length >= 4) return explicitVip.slice(0, 4);
    const vipIds = new Set(explicitVip.map((item) => item.id));
    const fillerPool = (onlinePool.length > 0 ? onlinePool : platforms).filter(
      (item) => !vipIds.has(item.id),
    );
    return [
      ...explicitVip,
      ...pickDailyPlatforms(fillerPool, 'milon-vip', dayKey, 4 - explicitVip.length),
    ];
  }, [platforms, onlinePool, dayKey]);

  const dailyHittingGames = useMemo(() => {
    const pool = onlinePool.length > 0 ? onlinePool : platforms;
    return pickDailyWeightedPlatforms(
      pool,
      'milon-hitting',
      dayKey,
      HITTING_PRIORITY_IDS,
      4,
      4,
    );
  }, [platforms, onlinePool, dayKey]);

  const filtered = useMemo(() => {
    const baseList =
      availabilityFilter === 'all'
        ? platforms
        : availabilityFilter === 'online'
          ? onlinePool
          : availabilityFilter === 'vip_only'
            ? dailyVipGames
            : dailyHittingGames;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    );
  }, [
    platforms,
    onlinePool,
    dailyVipGames,
    dailyHittingGames,
    searchQuery,
    availabilityFilter,
  ]);

  return (
    <div className="relative bg-[#05040A] min-h-[80vh]">
      <div aria-hidden="true" className="absolute inset-0 milon-ambient-glow pointer-events-none" />
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col lg:flex-row lg:items-end justify-between gap-6"
        >
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#FFD24A]">
              <Crown className="w-4 h-4" />
              <span>Gaming Directory</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight milon-gold-gradient">
              Explore Gaming Platforms
            </h1>
            <p className="text-sm sm:text-base text-[#C4C0D8] leading-relaxed">
              Launch official external websites or download links in a new browser tab, or connect
              instantly with MILON Live Chat from any platform card.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#9E99B5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search platforms..."
              aria-label="Search gaming platforms"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0D0B18] border border-white/15 text-sm text-white placeholder-[#7C7796] focus:outline-none focus:border-[#FFD24A]"
            />
          </div>
        </motion.div>

        {/* Segmented Status Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#0C0A16] border border-white/10 w-fit">
            {FILTER_OPTIONS.map((opt) => {
              const active = availabilityFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvailabilityFilter(opt.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'milon-btn-gold'
                      : 'text-[#B8B4CC] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {(availabilityFilter === 'hitting' || availabilityFilter === 'vip_only') && (
            <p className="text-xs font-semibold text-[#FFE599]/90">
              {availabilityFilter === 'hitting'
                ? "Today's 4 Hitting games — refreshes daily"
                : "Today's 4 VIP picks — refreshes daily"}
            </p>
          )}
        </div>

        {/* Responsive Grid: 2 columns on mobile, 3 tablet, 4 desktop */}
        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="milon-glass rounded-2xl p-4 sm:p-6 h-64 sm:h-80 animate-pulse bg-[#0D0B18]"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="milon-glass rounded-2xl p-12 text-center space-y-3">
            <p className="font-display text-lg font-bold text-white">No Matching Platforms</p>
            <p className="text-sm text-[#A5A0BD]">
              Try clearing your search filter or ask Live Support about a specific platform.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setAvailabilityFilter('all');
              }}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
            {filtered.map((platform) => (
              <PlatformCard
                key={platform.id}
                platform={platform}
                onOpenChat={(name) => onOpenChat(name)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
