import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  Bookmark,
  ExternalLink,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  CoinRecentActivityItem,
  SolanaTokenMarket,
  WatchlistAiSentimentInsightsResponse,
} from '../types/solana';
import { formatPrice, formatSignedPct, getPumpFunChainMeta } from '../utils/solanaWallet';

interface WatchlistAiSentimentPanelProps {
  tokens: SolanaTokenMarket[];
  watchlistMints: string[];
  coinActivities: CoinRecentActivityItem[];
  onToggleWatchlist: (mint: string) => void;
  onSelectToken: (token: SolanaTokenMarket) => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
}

interface ResolvedWatchlistPayload {
  mint: string;
  symbol: string;
  name: string;
  chainId?: string;
  priceUsd?: number;
  priceChange1h?: number;
  priceChange24h?: number;
  buyRatio1h?: number;
  volume1h?: number;
  marketToken?: SolanaTokenMarket;
}

export const WatchlistAiSentimentPanel: React.FC<WatchlistAiSentimentPanelProps> = React.memo(({
  tokens,
  watchlistMints,
  coinActivities,
  onToggleWatchlist,
  onSelectToken,
  onOpenChart,
}) => {
  const [insights, setInsights] = useState<WatchlistAiSentimentInsightsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetchedSignatureRef = useRef<string>('');

  const watchlistTokens = useMemo<ResolvedWatchlistPayload[]>(() => {
    if (watchlistMints.length === 0) return [];
    const tokenByMint = new Map<string, SolanaTokenMarket>();
    for (const tok of tokens) {
      if (!tokenByMint.has(tok.mint)) tokenByMint.set(tok.mint, tok);
    }
    const activityByMint = new Map<string, CoinRecentActivityItem>();
    for (const act of coinActivities) {
      if (!activityByMint.has(act.mint)) activityByMint.set(act.mint, act);
    }

    const resolved: ResolvedWatchlistPayload[] = [];
    for (const mint of watchlistMints) {
      const tok = tokenByMint.get(mint);
      if (tok) {
        resolved.push({
          mint: tok.mint,
          symbol: tok.symbol,
          name: tok.name,
          chainId: tok.chainId,
          priceUsd: tok.priceUsd,
          priceChange1h: tok.priceChange1h,
          priceChange24h: tok.priceChange24h,
          buyRatio1h: tok.buyRatio1h,
          volume1h: tok.volume1h,
          marketToken: tok,
        });
        continue;
      }
      const act = activityByMint.get(mint);
      if (act) {
        resolved.push({
          mint: act.mint,
          symbol: act.symbol,
          name: act.name,
          chainId: act.chainId,
          priceUsd: act.priceUsd,
          priceChange1h: act.priceChange1h,
          buyRatio1h: act.buyRatio1h,
        });
      }
    }
    return resolved.slice(0, 6);
  }, [watchlistMints, tokens, coinActivities]);

  const watchlistSignature = useMemo(
    () =>
      watchlistTokens
        .map((t) => `${t.mint}:${t.symbol}`)
        .sort()
        .join('|'),
    [watchlistTokens]
  );

  const fetchInsights = useCallback(
    async (forceRefresh = false) => {
      if (watchlistTokens.length === 0) {
        setInsights(null);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/ai/watchlist-sentiment-insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tokens: watchlistTokens.map((t) => ({
              mint: t.mint,
              symbol: t.symbol,
              name: t.name,
              chainId: t.chainId,
              priceUsd: t.priceUsd,
              priceChange1h: t.priceChange1h,
              priceChange24h: t.priceChange24h,
              buyRatio1h: t.buyRatio1h,
              volume1h: t.volume1h,
            })),
            forceRefresh,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as WatchlistAiSentimentInsightsResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load watchlist AI Sentiment Insights.');
        }
        setInsights(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load watchlist AI Sentiment Insights.');
      } finally {
        setLoading(false);
      }
    },
    [watchlistTokens]
  );

  useEffect(() => {
    if (!watchlistSignature) {
      lastFetchedSignatureRef.current = '';
      setInsights(null);
      return;
    }
    if (lastFetchedSignatureRef.current === watchlistSignature) return;
    lastFetchedSignatureRef.current = watchlistSignature;
    const timer = window.setTimeout(() => {
      void fetchInsights(false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [watchlistSignature, fetchInsights]);

  const quickSuggestTokens = useMemo(() => tokens.slice(0, 4), [tokens]);

  const getBiasBadgeClass = (bias: 'Bullish' | 'Bearish' | 'Neutral') => {
    if (bias === 'Bullish') {
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
    }
    if (bias === 'Bearish') {
      return 'border-red-500/45 bg-red-500/15 text-red-300';
    }
    return 'border-amber-500/40 bg-amber-500/10 text-amber-200';
  };

  return (
    <section
      aria-label="Watchlist AI Sentiment Insights from X and Crypto Media"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4"
    >
      {/* Header Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3.5">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400 shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-50">
              AI Sentiment Insights · Watchlist (X &amp; Crypto Media)
            </h2>
            {insights && !insights.empty && (
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${getBiasBadgeClass(
                  insights.overallBias
                )}`}
              >
                {insights.overallBias === 'Bullish' ? (
                  <TrendingUp className="h-3 w-3 shrink-0" />
                ) : insights.overallBias === 'Bearish' ? (
                  <TrendingDown className="h-3 w-3 shrink-0" />
                ) : null}
                <span>
                  {insights.overallBias} ·{' '}
                  <span translate="no" className="notranslate">
                    {insights.overallScore}/100
                  </span>
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            AI-powered market sentiment summary for coins on your Watchlist, combining real-time{' '}
            <strong className="text-slate-200">X (Twitter)</strong> discussions and{' '}
            <strong className="text-slate-200">crypto news media</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {insights && !insights.empty && (
            <span className="rounded border border-slate-700 bg-[#090D16] px-2.5 py-1 font-mono text-[10px] text-slate-300">
              {insights.engine === 'gemini-search-grounding'
                ? 'Gemini Search & X Grounding'
                : 'Live RSS X & Media Wire'}
            </span>
          )}
          {watchlistTokens.length > 0 && (
            <button
              type="button"
              onClick={() => void fetchInsights(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh AI Insights</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty Watchlist State */}
      {watchlistMints.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 sm:p-4 space-y-3 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2 text-xs text-slate-300 min-w-0">
              <Bookmark className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="min-w-0">
                Your watchlist is empty. Star coins from the scanner table below or quick-select active coins to run X &amp; crypto media AI analysis:
              </span>
            </div>
          </div>
          {quickSuggestTokens.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 max-w-full">
              {quickSuggestTokens.map((tok, idx) => {
                const chainMeta = getPumpFunChainMeta(tok.chainId, tok.mint);
                return (
                  <button
                    key={`${tok.chainId || 'chain'}-${tok.mint.toLowerCase()}-${idx}`}
                    type="button"
                    onClick={() => onToggleWatchlist(tok.mint)}
                    className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 sm:px-3 py-1.5 font-mono text-[11px] sm:text-xs text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors"
                  >
                    <Bookmark className="h-3 w-3 text-amber-400 shrink-0" />
                    <span className="truncate">
                      Watch &amp; Analyze AI ·{' '}
                      <span translate="no" className="notranslate">
                        {tok.symbol}
                      </span>
                    </span>
                    <span translate="no" className="notranslate text-[10px] text-slate-400 shrink-0">
                      ({chainMeta.shortLabel})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : watchlistTokens.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs text-slate-400">
          Loading watchlist coin metadata ({watchlistMints.length} saved addresses) from live market feed...
        </div>
      ) : (
        <>
          {/* Summary Narrative Banner */}
          {insights?.marketSummary && (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed flex flex-wrap items-center justify-between gap-2">
              <span>{insights.marketSummary}</span>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                {insights.coinsAnalyzed} watchlist coins ·{' '}
                {new Date(insights.updatedAt).toLocaleTimeString('en-US')}
              </span>
            </div>
          )}

          {insights?.warning && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              {insights.warning}
            </p>
          )}

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void fetchInsights(true)}
                className="rounded border border-red-400/40 px-2.5 py-1 text-[11px] font-medium hover:bg-red-500/20"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {loading && !insights ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {watchlistTokens.slice(0, 3).map((t, idx) => (
                <div
                  key={`${t.chainId || 'chain'}-${t.mint.toLowerCase()}-${idx}`}
                  className="h-36 animate-pulse rounded-lg border border-slate-800 bg-[#090D16] p-3.5"
                />
              ))}
            </div>
          ) : (
            insights &&
            insights.items.length > 0 && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {insights.items.map((item, idx) => {
                  const matchedMarket = watchlistTokens.find(
                    (wt) => wt.mint === item.mint
                  )?.marketToken;
                  const chainMeta = getPumpFunChainMeta(item.chainId, item.mint);
                  const xSearchUrl = `https://x.com/search?q=${encodeURIComponent(
                    `$${item.symbol} OR ${item.name}`
                  )}&src=typed_query&f=live`;

                  return (
                    <article
                      key={`${item.chainId || 'chain'}-${item.mint.toLowerCase()}-${idx}`}
                      className="min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-[#090D16] p-3.5 flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors"
                    >
                      <div className="space-y-2.5">
                        {/* Coin Header */}
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                translate="no"
                                className="notranslate font-display text-sm font-bold text-slate-50"
                              >
                                {item.symbol}
                              </span>
                              <span
                                translate="no"
                                className="notranslate rounded border border-slate-700 bg-[#0F1623] px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                              >
                                {chainMeta.shortLabel}
                              </span>
                              {typeof item.priceUsd === 'number' && item.priceUsd > 0 && (
                                <span
                                  translate="no"
                                  className="notranslate font-mono text-[11px] text-slate-300 tabular-nums"
                                >
                                  {formatPrice(item.priceUsd)}
                                </span>
                              )}
                              {typeof item.priceChange24h === 'number' && (
                                <span
                                  translate="no"
                                  className={`notranslate font-mono text-[10px] tabular-nums ${
                                    item.priceChange24h >= 0
                                      ? 'text-emerald-400'
                                      : 'text-red-400'
                                  }`}
                                >
                                  {formatSignedPct(item.priceChange24h)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 truncate">{item.name}</p>
                          </div>

                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums shrink-0 ${getBiasBadgeClass(
                              item.sentiment
                            )}`}
                          >
                            {item.sentiment}{' '}
                            <span translate="no" className="notranslate">
                              {item.sentimentScore}
                            </span>
                          </span>
                        </div>

                        {/* AI Summary */}
                        <p className="text-xs text-slate-200 leading-relaxed">{item.aiSummary}</p>

                        {/* X & Media Highlights */}
                        <div className="space-y-1.5 rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 text-[11px]">
                          <div className="flex items-start gap-1.5 text-sky-200">
                            <MessageSquare className="h-3.5 w-3.5 text-sky-400 shrink-0 mt-0.5" />
                            <span className="leading-snug min-w-0 break-words">
                              <strong className="text-sky-300">X:</strong> {item.xBuzzHighlight}
                            </span>
                          </div>
                          <div className="flex items-start gap-1.5 text-slate-300">
                            <Newspaper className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <span className="leading-snug min-w-0 break-words">
                              <strong className="text-slate-200">Media:</strong> {item.mediaHeadline}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {matchedMarket && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectToken(matchedMarket);
                                onOpenChart(matchedMarket);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 shrink-0"
                            >
                              <BarChart2 className="h-3 w-3 shrink-0" />
                              <span>Chart</span>
                            </button>
                          )}
                          <a
                            href={xSearchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 shrink-0"
                          >
                            <span>Live X</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                          {item.sourceUrl && (
                            <a
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white shrink-0"
                            >
                              <span>News</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onToggleWatchlist(item.mint)}
                          title="Remove from Watchlist"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-amber-300 hover:bg-amber-500/10 shrink-0"
                        >
                          <Bookmark className="h-3 w-3 fill-amber-400 text-amber-400 shrink-0" />
                          <span>Saved</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}

          {/* Grounding Sources Strip */}
          {insights && insights.groundingSources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
              <span className="text-slate-400 shrink-0">X &amp; Media Grounding Sources:</span>
              {insights.groundingSources.slice(0, 5).map((src, idx) => (
                <a
                  key={`${src.url}-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#090D16] px-2 py-0.5 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 truncate max-w-[210px]"
                >
                  <span className="truncate">{src.title}</span>
                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
});
