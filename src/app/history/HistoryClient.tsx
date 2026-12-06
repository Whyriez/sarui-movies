'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Poster from '@/components/ui/Poster';
import {
  getWatchHistory,
  removeWatchHistoryItemSynced,
  clearWatchHistorySynced,
  WATCH_HISTORY_EVENT,
  formatProgressTime,
  formatRelativeTime,
  type WatchHistoryItem,
} from '@/lib/watchHistory';
import { useAuth } from '@/components/AuthProvider';
import { Clock, Cloud, Film, Play, RefreshCw, Search, Trash2, Tv, X } from 'lucide-react';

export default function HistoryClient() {
  const { user, syncingHistory, syncWatchHistoryNow } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [items, setItems] = useState<WatchHistoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'movie' | 'tv'>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setMounted(true);
    const refresh = () => setItems(getWatchHistory());
    refresh();
    window.addEventListener(WATCH_HISTORY_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(WATCH_HISTORY_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const movieCount = items.filter((i) => i.mediaType === 'movie').length;
  const seriesCount = items.filter((i) => i.mediaType === 'tv' || i.mediaType === 'anime').length;

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      !searchQuery.trim() ||
      item.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
    const matchesType =
      filterType === 'all'
        ? true
        : filterType === 'movie'
        ? item.mediaType === 'movie'
        : item.mediaType === 'tv' || item.mediaType === 'anime';
    return matchesSearch && matchesType;
  });

  const handleRemove = (item: WatchHistoryItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    removeWatchHistoryItemSynced(item.id, Boolean(user));
  };

  const handleClearAll = () => {
    clearWatchHistorySynced(Boolean(user));
    setConfirmClear(false);
  };

  return (
    <div className="bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 min-h-screen transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-24 pb-16">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-4 border-b border-zinc-200 dark:border-zinc-800/80">
          <div>
            <div className="flex items-center gap-2.5 mb-1.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 border border-rose-500/20">
                <Clock size={16} strokeWidth={2.2} />
              </span>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
                Watch History
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              {user ? (
                <span className="inline-flex items-center gap-1.5">
                  <Cloud size={13} className="text-emerald-500" />
                  Tersinkronisasi otomatis ke akun <span className="font-mono font-medium text-zinc-700 dark:text-zinc-200">@{user.username}</span>
                </span>
              ) : (
                'Riwayat tontonan tersimpan di browser ini. Masuk untuk menyinkronkan ke akun Anda.'
              )}
            </p>
          </div>

          {mounted && (items.length > 0 || user) && (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {user && (
                <button
                  type="button"
                  disabled={syncingHistory}
                  onClick={() => void syncWatchHistoryNow()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={13} className={syncingHistory ? 'animate-spin' : ''} />
                  <span>{syncingHistory ? 'Syncing...' : 'Sync'}</span>
                </button>
              )}
              {items.length > 0 && (confirmClear ? (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50/80 px-3 py-1.5 dark:border-red-500/30 dark:bg-red-950/30">
                  <span className="text-xs font-medium text-red-700 dark:text-red-300">
                    Clear all {items.length} items?
                  </span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 transition-colors cursor-pointer"
                  >
                    Yes, Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-600 hover:border-red-300 hover:text-red-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-red-500/40 dark:hover:text-red-400 transition-colors shadow-sm cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Clear All History</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Filter & Search Bar */}
        {mounted && items.length > 0 && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-6">
            {/* Category Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  filterType === 'all'
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/20'
                    : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
                }`}
              >
                <span>All</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    filterType === 'all'
                      ? 'bg-white/20 text-white'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {items.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterType('movie')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  filterType === 'movie'
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/20'
                    : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
                }`}
              >
                <Film size={13} />
                <span>Movies</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    filterType === 'movie'
                      ? 'bg-white/20 text-white'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {movieCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterType('tv')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  filterType === 'tv'
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/20'
                    : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800 dark:hover:bg-zinc-800'
                }`}
              >
                <Tv size={13} />
                <span>TV Series &amp; Anime</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    filterType === 'tv'
                      ? 'bg-white/20 text-white'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {seriesCount}
                </span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64 md:w-72">
              <Search
                size={14}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
              />
              <input
                type="search"
                placeholder="Filter history by title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-xl border border-zinc-200 bg-white pl-9 pr-3 text-xs text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-rose-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white dark:placeholder:text-zinc-500 transition-colors shadow-sm"
              />
            </div>
          </div>
        )}

        {/* Content Area */}
        {!mounted ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 md:gap-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[2/3] w-full rounded-xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/50 py-20 px-6 text-center shadow-sm">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 dark:bg-zinc-800/80 dark:text-zinc-500 mb-4">
              <Clock size={24} strokeWidth={1.8} />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
              No Watch History Yet
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md leading-relaxed">
              Movies, TV series, and anime you watch will automatically be recorded here so you can easily resume from your last episode and timestamp.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/"
                className="rounded-xl bg-rose-600 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md shadow-rose-600/20 hover:bg-rose-500 transition-all"
              >
                Explore Movies &amp; Series
              </Link>
              <Link
                href="/anime"
                className="rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-all"
              >
                Browse Anime
              </Link>
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/50 py-16 px-6 text-center">
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              No matching titles found
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              No history items matched &ldquo;{searchQuery}&rdquo; in the selected category.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterType('all');
              }}
              className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 md:gap-5">
            {filteredItems.map((item) => {
              const isSeries = item.mediaType === 'tv' || item.mediaType === 'anime';
              const detailHref = isSeries
                ? item.season
                  ? `/detail/tv/season/${item.tmdbId}/${item.season}`
                  : `/detail/tv/${item.tmdbId}`
                : `/detail/${item.tmdbId}`;

              const percent =
                item.progressSeconds && item.durationSeconds && item.durationSeconds > 0
                  ? Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100))
                  : null;

              return (
                <Link
                  key={item.id}
                  href={detailHref}
                  className="group relative flex flex-col cursor-pointer"
                >
                  {/* Cinematic Poster Canvas */}
                  <div className="relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-white/5 shadow-md group-hover:shadow-2xl group-hover:border-rose-500/30 dark:group-hover:border-white/20 transition-all duration-300">
                    <Poster
                      path={item.posterPath || item.backdropPath}
                      alt={item.title}
                      width={500}
                      height={750}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    />

                    {/* Top Left Badge: Episode or Media Type */}
                    <div className="absolute top-2 left-2 z-10 pointer-events-none">
                      <span className="inline-flex items-center rounded-md bg-rose-600 text-white px-2 py-0.5 text-[10px] font-bold shadow-md">
                        {isSeries && item.season && item.episode != null
                          ? `S${item.season} • Ep. ${item.episode}`
                          : isSeries
                          ? 'Series'
                          : 'Movie'}
                      </span>
                    </div>

                    {/* Top Right Remove Button */}
                    <button
                      type="button"
                      onClick={(e) => handleRemove(item, e)}
                      aria-label={`Remove ${item.title} from watch history`}
                      title="Remove from history"
                      className="absolute top-2 right-2 z-20 flex size-7 items-center justify-center rounded-full bg-black/70 text-zinc-300 hover:text-white hover:bg-rose-600 backdrop-blur-sm transition-all opacity-80 group-hover:opacity-100 cursor-pointer shadow-md"
                    >
                      <X size={13} strokeWidth={2.2} />
                    </button>

                    {/* Hover Play Button Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xl shadow-rose-600/40 group-hover:scale-110 transition-transform duration-300">
                        <Play size={18} className="fill-current ml-0.5" />
                      </div>
                    </div>

                    {/* Bottom Progress Bar & Timestamp */}
                    <div className="absolute bottom-0 inset-x-0 z-10">
                      {percent !== null ? (
                        <div className="w-full bg-black/60 backdrop-blur-xs h-1.5">
                          <div
                            className="bg-rose-600 h-1.5 transition-all"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      ) : item.progressSeconds && item.progressSeconds > 0 ? (
                        <div className="bg-black/75 backdrop-blur-xs px-2 py-0.5 text-[10px] text-zinc-300 font-mono flex items-center justify-between">
                          <span>{formatProgressTime(item.progressSeconds)}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="pt-2 px-0.5">
                    <h3 className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors line-clamp-1 leading-snug">
                      {item.title}
                    </h3>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 font-medium">
                      <span>
                        {item.progressSeconds && item.progressSeconds > 0
                          ? `At ${formatProgressTime(item.progressSeconds)}`
                          : isSeries && item.episode != null
                          ? `Episode ${item.episode}`
                          : 'Watched'}
                      </span>
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                        {formatRelativeTime(item.lastWatchedAt)}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

