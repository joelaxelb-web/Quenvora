import React, { useMemo, useState } from 'react';
import { SolanaTokenMarket } from '../types/solana';
import { formatCompactUsd, formatPrice, formatSignedPct } from '../utils/solanaWallet';

interface LiveCoinTickerBarProps {
  tokens: SolanaTokenMarket[];
  loading: boolean;
  isSwingWorkspace: boolean;
  totalTokensCount: number;
  watchlistCount: number;
  lastUpdated: string | null;
  isAutoRefreshPaused: boolean;
  onSelectToken: (token: SolanaTokenMarket) => void;
}

const CHAIN_BADGE_MAP: Record<string, string> = {
  solana: 'SOL',
  base: 'BASE',
  ethereum: 'ETH',
  bsc: 'BSC',
  elysium: 'HYPE',
  arc: 'ARC',
  ink: 'INK',
};

export const LiveCoinTickerBar: React.FC<LiveCoinTickerBarProps> = React.memo(
  ({
    tokens,
    loading,
    isSwingWorkspace,
    totalTokensCount,
    watchlistCount,
    lastUpdated,
    isAutoRefreshPaused,
    onSelectToken,
  }) => {
    const [touchPaused, setTouchPaused] = useState(false);

    const tickerTokens = useMemo(() => tokens.slice(0, 16), [tokens]);

    // Keep duration quantized to avoid restarting the CSS marquee on minor count shifts
    const durationSec = useMemo(() => {
      const count = Math.max(8, tickerTokens.length);
      return Math.round(count * 2.5);
    }, [tickerTokens.length]);

    const updatedTimeLabel = useMemo(() => {
      if (!lastUpdated) return 'Sinkronisasi pasar multi-chain...';
      try {
        return `Update ${new Date(lastUpdated).toLocaleTimeString('id-ID')} · Multi-Chain`;
      } catch {
        return 'Live · Multi-Chain';
      }
    }, [lastUpdated]);

    const tickerTrackStyle = useMemo(
      () => ({ '--qv-ticker-duration': `${durationSec}s` }) as React.CSSProperties,
      [durationSec]
    );

    return (
      <div
        aria-label="Live Coin Ticker Real-Time"
        className="border-b border-white/[0.08] bg-[#090F1C] select-none"
      >
        <div className="mx-auto flex max-w-[1440px] items-center">
          {/* Compact LIVE status anchor */}
          <div className="shrink-0 flex items-center gap-1.5 border-r border-white/[0.08] bg-[#090F1C] px-3 sm:px-4 py-2 text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                isAutoRefreshPaused
                  ? 'bg-amber-400'
                  : 'bg-[#2DE2B1] animate-pulse'
              }`}
            />
            <span className={isAutoRefreshPaused ? 'text-amber-300' : 'text-[#2DE2B1]'}>
              {isAutoRefreshPaused ? 'JEDA' : 'LIVE'}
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
                    {tickerTokens.map((tok) => {
                      const pct = Number.isFinite(tok.priceChange5m) ? tok.priceChange5m : 0;
                      const isPos = pct >= 0;
                      const chainShort =
                        CHAIN_BADGE_MAP[(tok.chainId || 'solana').toLowerCase()] ||
                        (tok.chainId || 'SOL').slice(0, 4).toUpperCase();
                      const mcapOrLiq =
                        tok.marketCap > 0 ? tok.marketCap : tok.liquidityUsd;

                      return (
                        <button
                          key={`${passIdx}-${tok.mint}`}
                          type="button"
                          tabIndex={passIdx === 1 ? -1 : undefined}
                          onClick={() => onSelectToken(tok)}
                          className="group inline-flex items-baseline gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 text-left text-xs transition-opacity hover:opacity-90 focus-visible:outline-1 focus-visible:outline-[#2DE2B1] rounded px-1 py-0.5"
                          title={`Buka chart ${tok.symbol} (${chainShort}) · ${formatPrice(tok.priceUsd)}`}
                        >
                          <span className="font-display font-semibold tracking-tight text-[#F2F6FC] group-hover:text-[#2DE2B1] transition-colors">
                            {tok.symbol}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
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

        {/* Context Strip Directly Under Live Coin Bar */}
        <div className="border-t border-white/[0.06] bg-[#0B1220]">
          <div className="mx-auto flex max-w-[1440px] flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 px-3.5 sm:px-6 py-1.5 text-[11px] text-slate-400">
            <div className="flex items-center gap-2.5 min-w-0 max-w-full">
              <span className="font-semibold text-[#F2F6FC] whitespace-nowrap shrink-0">
                {isSwingWorkspace ? 'Mode Swing' : 'Mode Harian'}
              </span>
              <span className="truncate font-mono">
                {isSwingWorkspace
                  ? 'Fib 0.618–0.786 + Konfirmasi Oversold Stochastic'
                  : `Target +25%–50% · ${totalTokensCount} token aktif · ${watchlistCount} watchlist`}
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
