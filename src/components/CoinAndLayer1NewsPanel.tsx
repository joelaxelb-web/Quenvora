import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  MessageSquare,
  Newspaper,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  CoinAndLayer1NewsResponse,
  CoinNewsFeedItem,
  Layer1InterestSummary,
} from '../types/solana';
import { formatPrice, formatSignedPct } from '../utils/solanaWallet';

const ONE_HOUR_MS = 3_600_000;

interface CoinAndLayer1NewsPanelProps {
  symbol: string;
  name?: string;
  mint?: string;
  chainId?: string;
  compact?: boolean;
  defaultTab?: 'coin' | 'layer1';
}

function getSentimentBadgeClass(sentiment: 'Bullish' | 'Bearish' | 'Netral'): string {
  switch (sentiment) {
    case 'Bullish':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'Bearish':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    default:
      return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
  }
}

function getPlatformBadgeClass(platform: CoinNewsFeedItem['platform']): string {
  switch (platform) {
    case 'X (Twitter)':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'Google News':
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300';
    default:
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

function getInterestBarColor(score: number): string {
  if (score >= 72) return 'bg-emerald-500';
  if (score >= 52) return 'bg-sky-500';
  if (score >= 35) return 'bg-amber-500';
  return 'bg-slate-500';
}

function formatShortTimestamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Baru saja';
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CoinAndLayer1NewsPanel: React.FC<CoinAndLayer1NewsPanelProps> = ({
  symbol,
  name,
  mint,
  chainId,
  compact = false,
  defaultTab = 'coin',
}) => {
  const cleanSymbol = (symbol || 'SOL').trim().toUpperCase();
  const cleanName = (name || cleanSymbol).trim();

  const [activeTab, setActiveTab] = useState<'coin' | 'layer1'>(defaultTab);
  const [platformFilter, setPlatformFilter] = useState<
    'ALL' | 'X (Twitter)' | 'Google News' | 'Crypto Media'
  >('ALL');
  const [selectedL1Filter, setSelectedL1Filter] = useState<string>('ALL');
  const [data, setData] = useState<CoinAndLayer1NewsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const fetchNews = useCallback(
    async (forceRefresh = false) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          symbol: cleanSymbol,
          name: cleanName,
        });
        if (mint) params.set('mint', mint);
        if (chainId) params.set('chainId', chainId);
        if (forceRefresh) params.set('refresh', '1');

        const res = await fetch(`/api/news/coin-and-l1?${params.toString()}`);
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Gagal memuat berita X & Google.');
        }
        const json = (await res.json()) as CoinAndLayer1NewsResponse;
        if (seq !== requestSeqRef.current) return;
        setData(json);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Tidak dapat memuat berita per koin & Layer-1 saat ini.'
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [cleanSymbol, cleanName, mint, chainId]
  );

  useEffect(() => {
    void fetchNews(false);
    const intervalId = window.setInterval(() => {
      void fetchNews(false);
    }, ONE_HOUR_MS);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [fetchNews]);

  const coinItems = useMemo(() => {
    const items = Array.isArray(data?.coin?.items) ? data.coin.items : [];
    if (platformFilter === 'ALL') return items;
    return items.filter((item) => item.platform === platformFilter);
  }, [data?.coin?.items, platformFilter]);

  const layer1Coins = useMemo(
    () => (Array.isArray(data?.layer1?.coins) ? data.layer1.coins : []),
    [data?.layer1?.coins]
  );

  const layer1Items = useMemo(() => {
    const items = Array.isArray(data?.layer1?.items) ? data.layer1.items : [];
    return items.filter((item) => {
      if (selectedL1Filter !== 'ALL' && item.coinSymbol.toUpperCase() !== selectedL1Filter) {
        return false;
      }
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) {
        return false;
      }
      return true;
    });
  }, [data?.layer1?.items, selectedL1Filter, platformFilter]);

  const updatedLabel = useMemo(() => {
    if (!data?.updatedAt) return 'Menunggu sinkronisasi';
    const ts = Date.parse(data.updatedAt);
    return Number.isFinite(ts)
      ? new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      : 'Baru saja';
  }, [data?.updatedAt]);

  const nextUpdateLabel = useMemo(() => {
    if (!data?.nextUpdateAt) return '1 jam ke depan';
    const ts = Date.parse(data.nextUpdateAt);
    return Number.isFinite(ts)
      ? new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      : '1 jam ke depan';
  }, [data?.nextUpdateAt]);

  const coinData = data?.coin;
  const fearGreed = data?.layer1?.fearGreedIndex ?? null;

  return (
    <section
      className={`rounded-xl border border-slate-800 bg-[#0F1623] ${
        compact ? 'p-3.5 space-y-3' : 'p-5 space-y-4'
      }`}
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Newspaper className="h-4 w-4 shrink-0 text-sky-400" />
            <h3
              className={`font-display font-semibold text-slate-100 ${
                compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
              }`}
            >
              Berita &amp; Minat Pasar (X &amp; Google) · {cleanSymbol} &amp; Layer-1
            </h3>
          </div>
          <p className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
            <Clock className="h-3 w-3 text-emerald-400 shrink-0" />
            <span>Update otomatis tiap 1 jam</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>Terakhir {updatedLabel}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>Berikutnya {nextUpdateLabel}</span>
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchNews(true)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-sky-400' : ''}`} />
          <span>{loading ? 'Memuat Berita...' : 'Segarkan Berita'}</span>
        </button>
      </div>

      {/* Primary View Switcher & Source Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('coin')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'coin'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Minat {cleanSymbol} ({data?.coin?.items?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('layer1')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'layer1'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Layer-1 Pulse ({layer1Coins.length || 10})
          </button>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
          {(
            [
              { id: 'ALL', label: 'Semua' },
              { id: 'X (Twitter)', label: 'X' },
              { id: 'Google News', label: 'Google' },
              { id: 'Crypto Media', label: 'Media' },
            ] as const
          ).map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => setPlatformFilter(src.id)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                platformFilter === src.id
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {src.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchNews(true)}
            className="rounded border border-red-400/40 px-2 py-1 text-[11px] font-semibold text-red-100 hover:bg-red-500/20 whitespace-nowrap shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {data?.warning && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          {data.warning}
        </div>
      )}

      {/* Loading skeleton when no cached data yet */}
      {loading && !data ? (
        <div className="space-y-2.5">
          <div className="h-20 w-full rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="h-24 rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
            <div className="h-24 rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
          </div>
        </div>
      ) : activeTab === 'coin' ? (
        <div className="space-y-3">
          {/* Per-Coin Interest Gauge & X/Google Readout */}
          {coinData && (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold text-slate-100">
                    Minat Pasar {coinData.symbol}
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${getSentimentBadgeClass(
                      coinData.sentiment
                    )}`}
                  >
                    {coinData.sentiment}
                  </span>
                  <span className="font-mono text-xs text-slate-300">
                    ({coinData.interestLabel})
                  </span>
                </div>
                <span className="font-mono text-sm font-bold text-slate-100 tabular-nums">
                  {Math.round(coinData.interestScore)}{' '}
                  <span className="text-xs font-normal text-slate-500">/ 100</span>
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${getInterestBarColor(
                    coinData.interestScore
                  )}`}
                  style={{
                    width: `${Math.min(100, Math.max(4, Math.round(coinData.interestScore)))}%`,
                  }}
                />
              </div>

              <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                <div className="rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span>Sentimen &amp; Diskusi di X (Twitter)</span>
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {coinData.xBuzzSummary}
                  </p>
                </div>

                <div className="rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300">
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>Liputan Google News &amp; Media</span>
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {coinData.googleNewsSummary}
                  </p>
                </div>
              </div>

              {/* Direct External Search Links */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <a
                  href={coinData.xSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                >
                  <span>Live X Search</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <a
                  href={coinData.googleNewsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20 transition-colors"
                >
                  <span>Google News</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                {coinData.officialXUrl && (
                  <a
                    href={coinData.officialXUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                  >
                    <span>Akun X Resmi</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Coin Headline Cards */}
          {coinItems.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              Belum ada berita terbaru untuk filter sumber tersebut pada {cleanSymbol}. Coba ubah ke &ldquo;Semua&rdquo; atau buka tab Layer-1 Pulse.
            </div>
          ) : (
            <div
              className={`grid gap-2.5 ${
                compact
                  ? 'grid-cols-1 max-h-72 overflow-y-auto pr-1'
                  : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {coinItems.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] p-3 hover:border-sky-500/45 transition-colors"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getPlatformBadgeClass(
                          item.platform
                        )}`}
                      >
                        {item.platform}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getSentimentBadgeClass(
                          item.sentiment
                        )}`}
                      >
                        {item.sentiment}
                      </span>
                    </div>
                    <h4 className="text-xs font-semibold text-slate-100 group-hover:text-sky-300 leading-snug line-clamp-2">
                      {item.title}
                    </h4>
                    {!compact && item.summary && (
                      <p className="text-[11px] leading-relaxed text-slate-400 line-clamp-2">
                        {item.summary}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2 font-mono text-[10px] text-slate-400 tabular-nums">
                    <span className="truncate">{item.sourceName}</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {formatShortTimestamp(item.publishedAt)}
                      <ExternalLink className="h-2.5 w-2.5 text-slate-500 group-hover:text-sky-300" />
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Layer-1 Pulse & News Tab */
        <div className="space-y-3.5">
          {fearGreed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs">
              <span className="text-slate-300 font-medium">
                Indeks Fear &amp; Greed Pasar Kripto Global
              </span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
                {fearGreed.value} / 100 · {fearGreed.classification}
              </span>
            </div>
          )}

          {/* Ranked Layer-1 Cards */}
          {layer1Coins.length > 0 && (
            <div
              className={`grid gap-2.5 ${
                compact
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
              }`}
            >
              {layer1Coins.map((l1: Layer1InterestSummary) => {
                const isSelected = selectedL1Filter === l1.symbol.toUpperCase();
                return (
                  <div
                    key={l1.symbol}
                    className={`rounded-lg border p-3 space-y-2 transition-colors ${
                      isSelected
                        ? 'border-sky-500/60 bg-sky-500/10'
                        : 'border-slate-800 bg-[#090D16] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedL1Filter((prev) =>
                            prev === l1.symbol.toUpperCase() ? 'ALL' : l1.symbol.toUpperCase()
                          )
                        }
                        className="text-left min-w-0"
                        title={`Filter berita Layer-1 khusus ${l1.symbol}`}
                      >
                        <div className="flex items-center gap-1">
                          <span className="font-display text-xs font-bold text-slate-100">
                            {l1.symbol}
                          </span>
                          {l1.isTrendingCoinGecko && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                              <Flame className="h-2.5 w-2.5" />
                              Trend
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[10px] text-slate-400">{l1.name}</p>
                      </button>

                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${getSentimentBadgeClass(
                          l1.sentiment
                        )}`}
                      >
                        {Math.round(l1.interestScore)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-200 font-semibold">
                        {l1.priceUsd > 0 ? formatPrice(l1.priceUsd) : '—'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 font-semibold ${
                          l1.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {l1.priceChange24h >= 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {formatSignedPct(l1.priceChange24h)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px]">
                      <span className="text-slate-400 truncate">{l1.interestLabel}</span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono">
                        <a
                          href={l1.xSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-300 hover:text-sky-200 hover:underline"
                        >
                          X
                        </a>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <a
                          href={l1.googleSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-300 hover:text-indigo-200 hover:underline"
                        >
                          Google
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Filter status strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-300">
              Headline Berita Layer-1 ({layer1Items.length} berita
              {selectedL1Filter !== 'ALL' ? ` · Filter ${selectedL1Filter}` : ''})
            </p>
            {selectedL1Filter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedL1Filter('ALL')}
                className="rounded-md border border-slate-700 bg-[#090D16] px-2 py-0.5 text-[11px] text-slate-300 hover:text-white"
              >
                Tampilkan Semua L1
              </button>
            )}
          </div>

          {/* Layer-1 News Wire */}
          {layer1Items.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              Belum ada headline berita Layer-1 untuk filter saat ini. Klik &ldquo;Segarkan Berita&rdquo; untuk menarik feed X &amp; Google terbaru.
            </div>
          ) : (
            <div
              className={`grid gap-2.5 ${
                compact
                  ? 'grid-cols-1 max-h-72 overflow-y-auto pr-1'
                  : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {layer1Items.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] p-3 hover:border-sky-500/45 transition-colors"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-100">
                          {item.coinSymbol}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getPlatformBadgeClass(
                            item.platform
                          )}`}
                        >
                          {item.platform}
                        </span>
                      </div>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getSentimentBadgeClass(
                          item.sentiment
                        )}`}
                      >
                        {item.sentiment}
                      </span>
                    </div>
                    <h4 className="text-xs font-semibold text-slate-100 group-hover:text-sky-300 leading-snug line-clamp-2">
                      {item.title}
                    </h4>
                    {!compact && item.summary && (
                      <p className="text-[11px] leading-relaxed text-slate-400 line-clamp-2">
                        {item.summary}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2 font-mono text-[10px] text-slate-400 tabular-nums">
                    <span className="truncate">{item.sourceName}</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {formatShortTimestamp(item.publishedAt)}
                      <ExternalLink className="h-2.5 w-2.5 text-slate-500 group-hover:text-sky-300" />
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
