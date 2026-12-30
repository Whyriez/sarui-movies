'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Poster from './ui/Poster';
import {
  getWatchHistory,
  removeWatchHistoryItemSynced,
  WATCH_HISTORY_EVENT,
  formatProgressTime,
  formatRelativeTime,
  type WatchHistoryItem,
} from '@/lib/watchHistory';
import { useAuth } from './AuthProvider';
import { ArrowRight, Clock, Play, X } from 'lucide-react';

export default function ContinueWatching() {
  const { user } = useAuth();
  const [items, setItems] = useState<WatchHistoryItem[]>([]);
  const [mounted, setMounted] = useState(false);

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

  if (!mounted || !user || items.length === 0) return null;

  const recentItems = items.slice(0, 5);

  const handleRemove = (item: WatchHistoryItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    removeWatchHistoryItemSynced(item.id, Boolean(user));
  };

  return (
    <section aria-label="Continue Watching" className="max-w-7xl mx-auto px-3 sm:px-6 pt-8 pb-2">
      <div className="flex items-end justify-between mb-6 pb-3 border-b border-zinc-200 dark:border-zinc-800/80">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="flex size-6 items-center justify-center rounded-md bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
              <Clock size={13} strokeWidth={2.2} />
            </span>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              Continue Watching
            </h2>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Pick up right where you left off
          </p>
        </div>

        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-500 dark:text-rose-400 dark:hover:text-rose-300 transition-colors px-2.5 py-1.5 rounded-lg hover:bg-rose-500/10"
        >
          <span>View All ({items.length})</span>
          <ArrowRight size={13} />
        </Link>
      </div>

      {/* Continue Watching Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 md:gap-5">
        {recentItems.map((item) => {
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

                {/* Top Right Remove Item Button */}
                <button
                  type="button"
                  onClick={(e) => handleRemove(item, e)}
                  aria-label={`Remove ${item.title} from history`}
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

                {/* Progress Bar & Time */}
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

              {/* Clean Understated Metadata */}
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
                      : 'Started'}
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
    </section>
  );
}
