import React, { useMemo, useState } from 'react';
import { SolanaTokenMarket } from '../types/solana';
import {
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getPumpFunChainMeta,
} from '../utils/solanaWallet';

import type { HolidayThemeId } from '../utils/festiveTheme';

interface LiveCoinTickerBarProps {
  tokens: SolanaTokenMarket[];
  loading: boolean;
  isSwingWorkspace: boolean;
  totalTokensCount: number;
  watchlistCount: number;
  lastUpdated: string | null;
  trendingUpdatedAt?: string | null;
  trendingNextUpdateAt?: string | null;
  trendingSourceSummary?: string | null;
  isTrendingFeed?: boolean;
  isAutoRefreshPaused: boolean;
  holidayTheme?: HolidayThemeId;
  onSelectToken: (token: SolanaTokenMarket) => void;
}

export const LiveCoinTickerBar: React.FC<LiveCoinTickerBarProps> = React.memo(
  ({
    tokens,
    loading,
    isSwingWorkspace,
    totalTokensCount,
    watchlistCount,
    lastUpdated,
    trendingUpdatedAt,
    trendingNextUpdateAt,
    trendingSourceSummary,
    isTrendingFeed = false,
    isAutoRefreshPaused,
    holidayTheme = 'natal',
    onSelectToken,
  }) => {
    const [touchPaused, setTouchPaused] = useState(false);

    const tickerTokens = useMemo(() => tokens.slice(0, 24), [tokens]);

    // Keep duration quantized to avoid restarting the CSS marquee on minor count shifts
    const durationSec = useMemo(() => {
      const count = Math.max(10, tickerTokens.length);
      return Math.round(count * 2.4);
    }, [tickerTokens.length]);

    const effectiveUpdatedAt = trendingUpdatedAt || lastUpdated;

    const updatedTimeLabel = useMemo(() => {
      if (!effectiveUpdatedAt) {
        return isTrendingFeed
          ? 'Loading multi-chain trends...'
          : 'Syncing multi-chain market...';
      }
      try {
        const updatedText = new Date(effectiveUpdatedAt).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });
        if (isTrendingFeed && trendingNextUpdateAt) {
          const nextText = new Date(trendingNextUpdateAt).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          });
          return `Trending ${updatedText} · Auto 1h (${nextText})`;
        }
        return `Updated ${updatedText} · Multi-Chain`;
      } catch {
        return isTrendingFeed ? 'Trending · Hourly Update' : 'Live · Multi-Chain';
      }
    }, [effectiveUpdatedAt, isTrendingFeed, trendingNextUpdateAt]);

    const tickerTrackStyle = useMemo(
      () => ({ '--qv-ticker-duration': `${durationSec}s` }) as React.CSSProperties,
      [durationSec]
    );

    const badgeText = isAutoRefreshPaused
      ? 'PAUSED'
      : isTrendingFeed
      ? 'TRENDING'
      : 'LIVE';

    const tickerShellBg =
      holidayTheme === 'natal'
        ? 'bg-[#07110F]'
        : holidayTheme === 'tahun_baru'
        ? 'bg-[#060B15]'
        : holidayTheme === 'imlek'
        ? 'bg-[#100608]'
        : holidayTheme === 'idul_fitri'
        ? 'bg-[#05100C]'
        : holidayTheme === 'moonlit_night'
        ? 'bg-[#111731]/82 backdrop-blur-sm'
        : 'bg-[#090F1C]';

    const tickerBorderClass =
      holidayTheme === 'moonlit_night' ? 'border-indigo-200/20' : 'border-white/[0.08]';

    return (
      <div
        aria-label="Trending Multi-Chain Coin Ticker"
        className={`relative z-10 border-b select-none transition-colors duration-300 ${tickerBorderClass} ${tickerShellBg}`}
      >
        <div className="mx-auto flex max-w-[1440px] items-center">
          {/* Compact TRENDING / LIVE status anchor */}
          <div
            title={
              isTrendingFeed
                ? `Trending Multi-Chain Coins · Auto-refreshed every hour${
                    trendingSourceSummary ? ` (${trendingSourceSummary})` : ''
                  }`
                : 'Real-Time Multi-Chain Price Feed'
            }
            className={`shrink-0 flex items-center gap-1.5 border-r px-2.5 sm:px-4 py-2 text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider ${tickerBorderClass} ${tickerShellBg}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                isAutoRefreshPaused
                  ? 'bg-amber-400'
                  : holidayTheme === 'natal'
                  ? 'bg-red-400 animate-pulse'
                  : holidayTheme === 'moonlit_night'
                  ? 'bg-indigo-300 animate-pulse'
                  : 'bg-[#2DE2B1] animate-pulse'
              }`}
            />
            <span
              className={
                isAutoRefreshPaused
                  ? 'text-amber-300'
                  : holidayTheme === 'natal'
                  ? 'text-amber-300'
                  : holidayTheme === 'moonlit_night'
                  ? 'text-indigo-200'
                  : 'text-[#2DE2B1]'
              }
            >
              {badgeText}
            </span>
          </div>

          {/* Seamless GPU-Accelerated Infinite Marquee */}
          {tickerTokens.length > 0 ? (
            <div
              className="qv-ticker-viewport relative flex-1 min-w-0 py-2"
              onTouchStart={() => setTouchPaused(true)}
              onTouchEnd={() => setTouchPaused(false)}
              onTouchCancel={() => setTouchPaused(false)}
            >
              <div
                className="qv-ticker-track items-center"
                data-paused={touchPaused ? 'true' : 'false'}
                style={tickerTrackStyle}
              >
                {[0, 1].map((passIdx) => (
                  <div
                    key={passIdx}
                    aria-hidden={passIdx === 1}
                    className="flex shrink-0 items-center gap-5 sm:gap-7 pr-5 sm:pr-7"
                  >
                    {tickerTokens.map((tok, idx) => {
                      const pct =
                        isTrendingFeed &&
                        Number.isFinite(tok.priceChange1h) &&
                        Math.abs(tok.priceChange1h) >= 0.01
                          ? tok.priceChange1h
                          : Number.isFinite(tok.priceChange5m) &&
                            Math.abs(tok.priceChange5m) >= 0.01
                          ? tok.priceChange5m
                          : Number.isFinite(tok.priceChange24h)
                          ? tok.priceChange24h
                          : 0;
                      const isPos = pct >= 0;
                      const chainMeta = getPumpFunChainMeta(tok.chainId, tok.mint);
                      const chainShort = chainMeta.shortLabel;
                      const mcapOrLiq =
                        tok.marketCap > 0 ? tok.marketCap : tok.liquidityUsd;

                      return (
                        <button
                          key={`${passIdx}-${tok.chainId || 'chain'}-${tok.mint}-${idx}`}
                          type="button"
                          tabIndex={passIdx === 1 ? -1 : undefined}
                          onClick={() => onSelectToken(tok)}
                          className="group inline-flex items-baseline gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 text-left text-xs transition-opacity hover:opacity-90 focus-visible:outline-1 focus-visible:outline-[#2DE2B1] rounded px-1 py-0.5"
                          title={`#${idx + 1} ${tok.symbol} (${chainMeta.label}) · ${formatPrice(
                            tok.priceUsd
                          )} · 24h Vol ${formatCompactUsd(tok.volume24h)} · Click for chart & analysis`}
                        >
                          <span className="font-mono text-[10px] text-[#7C5CFF] font-semibold">
                            #{idx + 1}
                          </span>
                          <span className="font-display font-semibold tracking-tight text-[#F2F6FC] group-hover:text-[#2DE2B1] transition-colors">
                            {tok.symbol}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {chainShort}
                          </span>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {formatPrice(tok.priceUsd)}
                          </span>
                          {mcapOrLiq > 0 && (
                            <span className="hidden sm:inline font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatCompactUsd(mcapOrLiq)}
                            </span>
                          )}
                          <span
                            className={`font-mono font-medium tabular-nums ${
                              isPos ? 'text-[#2DE2B1]' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(pct)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-w-0 overflow-hidden px-3.5 sm:px-5 py-2">
              <div className="flex items-center gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`h-3.5 rounded bg-slate-800/80 ${
                      loading ? 'animate-pulse' : 'opacity-60'
                    }`}
                    style={{ width: `${76 + (idx % 3) * 18}px` }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Context Strip Directly Under Trending Coin Bar */}
        <div
          className={`border-t transition-colors duration-300 ${
            holidayTheme === 'moonlit_night' ? 'border-indigo-200/15' : 'border-white/[0.06]'
          } ${
            holidayTheme === 'natal'
              ? 'bg-[#081311]'
              : holidayTheme === 'tahun_baru'
              ? 'bg-[#070C18]'
              : holidayTheme === 'imlek'
              ? 'bg-[#130709]'
              : holidayTheme === 'idul_fitri'
              ? 'bg-[#06120E]'
              : holidayTheme === 'moonlit_night'
              ? 'bg-[#141A36]/78 backdrop-blur-sm'
              : 'bg-[#0B1220]'
          }`}
        >
          <div className="mx-auto flex max-w-[1440px] flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 px-3.5 sm:px-6 py-1.5 text-[11px] text-slate-400">
            <div className="flex items-center gap-2.5 min-w-0 max-w-full">
              <span className="font-semibold text-[#F2F6FC] whitespace-nowrap shrink-0">
                {isSwingWorkspace ? 'Swing Mode' : isTrendingFeed ? 'Trending Multi-Chain' : 'Daily Mode'}
              </span>
              <span className="truncate font-mono">
                {isSwingWorkspace
                  ? 'Fib 0.618–0.786 + Oversold Stochastic Confirmation'
                  : isTrendingFeed
                  ? `Auto-updated hourly · ${tickerTokens.length} trending coins · ${totalTokensCount} active · ${watchlistCount} watchlist`
                  : `Target +25%–50% · ${totalTokensCount} active tokens · ${watchlistCount} watchlist`}
              </span>
            </div>
            <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
              {updatedTimeLabel}
            </span>
          </div>
        </div>
      </div>
    );
  }
);
LiveCoinTickerBar.displayName = 'LiveCoinTickerBar';
