import { generateEmbedToken } from './embedToken';
import { STREAM_SERVERS, type StreamServerMeta } from './streamServers';

export interface StreamBuildContext {
  isSeries: boolean;
  tmdbId: string;
  season?: string;
  episode?: number;
  title: string;
  subtitleUrl?: string | null;
  startTime?: number | null;
}

const trimSlash = (value: string) => value.replace(/\/+$/, '');

const formatTitle = (title: string) =>
  title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const seriesPath = (ctx: StreamBuildContext, movie: string, tv: string) =>
  ctx.isSeries && ctx.season && ctx.episode != null ? tv : movie;

export function resolveStreamServerMeta(serverId?: string): StreamServerMeta {
  return (
    STREAM_SERVERS.find((s) => s.id === serverId && !s.disabled) ||
    STREAM_SERVERS[0]
  );
}

/**
 * Resolve embed URL strictly on the server after user authentication succeeds.
 * For Server 1 (native SaruiMov provider), mints a short-lived ephemeral HMAC embed token.
 */
export function buildAuthorizedEmbedUrl(
  serverId: string | undefined,
  ctx: StreamBuildContext
): { server: StreamServerMeta; embedUrl: string } {
  const server = resolveStreamServerMeta(serverId);
  const formattedTitle = formatTitle(ctx.title || 'stream');

  switch (server.id) {
    case 'server1': {
      const base = trimSlash(
        process.env.STREAM_PROVIDER_URL ||
          process.env.NEXT_PUBLIC_STREAM_PROVIDER_URL ||
          'https://sarui-mov-provider.vercel.app'
      );
      const isTv = Boolean(ctx.isSeries && ctx.season && ctx.episode != null);
      const path = isTv
        ? `/embed/tv/${encodeURIComponent(ctx.tmdbId)}/${encodeURIComponent(ctx.season!)}/${ctx.episode}`
        : `/embed/movie/${encodeURIComponent(ctx.tmdbId)}`;

      const mediaId = isTv
        ? `${ctx.tmdbId}:${ctx.season}:${ctx.episode}`
        : String(ctx.tmdbId);
      const token = generateEmbedToken(mediaId, 180);

      const params = new URLSearchParams({ autoplay: '1', token });
      if (ctx.title) params.set('title', ctx.title);
      if (ctx.startTime && ctx.startTime > 5) {
        params.set('t', String(Math.floor(ctx.startTime)));
      }
      return { server, embedUrl: `${base}${path}?${params.toString()}` };
    }

    case 'server2': {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER2 ||
          'https://media-streaming-ecru.vercel.app'
      );
      const path = seriesPath(
        ctx,
        `${base}/media/tmdb-movie-${ctx.tmdbId}-${formattedTitle}`,
        `${base}/media/tmdb-tv-${ctx.tmdbId}-${formattedTitle}`
      );
      const query = new URLSearchParams();
      if (ctx.isSeries && ctx.season && ctx.episode != null) {
        query.set('s', ctx.season);
        query.set('e', String(ctx.episode));
      }
      if (ctx.startTime && ctx.startTime > 5) {
        query.set('t', String(Math.floor(ctx.startTime)));
      }
      return {
        server,
        embedUrl: query.size ? `${path}?${query.toString()}` : path,
      };
    }

    case 'server3': {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER1 || 'https://embedwave.cc'
      );
      return {
        server,
        embedUrl: seriesPath(
          ctx,
          `${base}/embed/movie/${ctx.tmdbId}`,
          `${base}/embed/tv/${ctx.tmdbId}/${ctx.season}/${ctx.episode}`
        ),
      };
    }

    case 'server4': {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER3 || 'https://watch.embed-api.stream'
      );
      return {
        server,
        embedUrl: seriesPath(
          ctx,
          `${base}/embed/movie/${ctx.tmdbId}`,
          `${base}/embed/tv/${ctx.tmdbId}/${ctx.season}/${ctx.episode}`
        ),
      };
    }

    case 'server5': {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER4 || 'https://vidlink.pro'
      );
      const path = seriesPath(
        ctx,
        `${base}/movie/${ctx.tmdbId}`,
        `${base}/tv/${ctx.tmdbId}/${ctx.season}/${ctx.episode}`
      );
      const query = new URLSearchParams();
      if (ctx.isSeries) query.set('nextbutton', 'true');
      if (ctx.startTime && ctx.startTime > 5) {
        query.set('start', String(Math.floor(ctx.startTime)));
      }
      if (ctx.subtitleUrl) {
        query.set('sub_file', ctx.subtitleUrl);
        query.set('sub_label', 'Custom Subtitle');
      }
      return {
        server,
        embedUrl: query.size ? `${path}?${query.toString()}` : path,
      };
    }

    case 'server6': {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER5 || 'https://multiembed.mov'
      );
      const query = new URLSearchParams({ video_id: ctx.tmdbId, tmdb: '1' });
      if (ctx.isSeries && ctx.season && ctx.episode != null) {
        query.set('s', ctx.season);
        query.set('e', String(ctx.episode));
      }
      return { server, embedUrl: `${base}/?${query.toString()}` };
    }

    case 'server7':
    default: {
      const base = trimSlash(
        process.env.NEXT_PUBLIC_EMBED_SERVER6 || 'https://vidsrc.sh/embed'
      );
      return {
        server,
        embedUrl: seriesPath(
          ctx,
          `${base}/movie/${ctx.tmdbId}`,
          `${base}/tv/${ctx.tmdbId}/${ctx.season}/${ctx.episode}`
        ),
      };
    }
  }
}
