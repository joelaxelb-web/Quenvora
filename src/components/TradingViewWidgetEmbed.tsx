import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CandlestickChart, RefreshCw } from 'lucide-react';
import type { OhlcvTimeframe } from '../types/solana';

interface TradingViewWidgetEmbedProps {
  symbol: string;
  timeframe: OhlcvTimeframe;
  height?: number;
  onSwitchToDexChart?: () => void;
}

const KNOWN_TRADINGVIEW_SYMBOLS: Record<string, string> = {
  SOL: 'BINANCE:SOLUSDT',
  WSOL: 'BINANCE:SOLUSDT',
  BTC: 'BINANCE:BTCUSDT',
  WBTC: 'BINANCE:BTCUSDT',
  ETH: 'BINANCE:ETHUSDT',
  WETH: 'BINANCE:ETHUSDT',
  JUP: 'BINANCE:JUPUSDT',
  BONK: 'BINANCE:BONKUSDT',
  WIF: 'BINANCE:WIFUSDT',
  RAY: 'BINANCE:RAYUSDT',
  PYTH: 'BINANCE:PYTHUSDT',
  JTO: 'BINANCE:JTOUSDT',
  ORCA: 'BINANCE:ORCAUSDT',
  PENGU: 'BINANCE:PENGUUSDT',
  TRUMP: 'BINANCE:TRUMPUSDT',
  BOME: 'BINANCE:BOMEUSDT',
  RENDER: 'BINANCE:RENDERUSDT',
  RNDR: 'BINANCE:RENDERUSDT',
  POPCAT: 'OKX:POPCATUSDT',
  MEW: 'OKX:MEWUSDT',
  FARTCOIN: 'BYBIT:FARTCOINUSDT',
  HYPE: 'BYBIT:HYPEUSDT',
  USDC: 'CRYPTOCAP:USDC',
  USDT: 'CRYPTOCAP:USDT',
};

function mapTimeframeToTvInterval(tf: OhlcvTimeframe): string {
  switch (tf) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '1h':
      return '60';
    case '4h':
      return '240';
    case '1d':
      return 'D';
    default:
      return '15';
  }
}

function resolveDefaultTvSymbol(rawSymbol: string): { tvSymbol: string; isDirectMatch: boolean } {
  const clean = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean && KNOWN_TRADINGVIEW_SYMBOLS[clean]) {
    return { tvSymbol: KNOWN_TRADINGVIEW_SYMBOLS[clean], isDirectMatch: true };
  }
  return { tvSymbol: 'BINANCE:SOLUSDT', isDirectMatch: false };
}

export const TradingViewWidgetEmbed: React.FC<TradingViewWidgetEmbedProps> = ({
  symbol,
  timeframe,
  height = 470,
  onSwitchToDexChart,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const defaultResolved = useMemo(() => resolveDefaultTvSymbol(symbol), [symbol]);

  const [customTicker, setCustomTicker] = useState<string>(defaultResolved.tvSymbol);
  const [tickerInput, setTickerInput] = useState<string>(defaultResolved.tvSymbol);
  const [widgetLoading, setWidgetLoading] = useState<boolean>(true);
  const [widgetError, setWidgetError] = useState<string | null>(null);

  useEffect(() => {
    setCustomTicker(defaultResolved.tvSymbol);
    setTickerInput(defaultResolved.tvSymbol);
  }, [defaultResolved.tvSymbol]);

  const tvInterval = useMemo(() => mapTimeframeToTvInterval(timeframe), [timeframe]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = '';
    setWidgetLoading(true);
    setWidgetError(null);

    const widgetSlot = document.createElement('div');
    widgetSlot.className = 'tradingview-widget-container__widget';
    widgetSlot.style.height = `${height}px`;
    widgetSlot.style.width = '100%';
    container.appendChild(widgetSlot);

    const script = document.createElement('script');
    script.src =
      'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: false,
      width: '100%',
      height,
      symbol: customTicker,
      interval: tvInterval,
      timezone: 'Asia/Jakarta',
      theme: 'dark',
      style: '1',
      locale: 'id',
      backgroundColor: '#0F1623',
      gridColor: '#1E293B',
      hide_top_toolbar: false,
      hide_legend: false,
      hide_side_toolbar: false,
      allow_symbol_change: true,
      save_image: true,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    });

    script.onload = () => {
      setWidgetLoading(false);
    };
    script.onerror = () => {
      setWidgetLoading(false);
      setWidgetError(
        'Gagal memuat skrip TradingView Terminal Widget. Periksa koneksi jaringan atau gunakan Chart DEX On-Chain.'
      );
    };

    const fallbackTimer = window.setTimeout(() => {
      setWidgetLoading(false);
    }, 2800);

    container.appendChild(script);

    return () => {
      window.clearTimeout(fallbackTimer);
      container.innerHTML = '';
    };
  }, [customTicker, tvInterval, height]);

  const handleApplyTicker = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tickerInput.trim().toUpperCase();
    if (!trimmed) return;
    setCustomTicker(trimmed);
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#090D16] overflow-hidden">
      {/* Compact Toolbar: Symbol Override + Return to On-Chain DEX Chart */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0B111E] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <CandlestickChart className="h-4 w-4 text-sky-400 shrink-0" />
          <span className="font-semibold text-slate-200">
            TradingView Terminal · Alat Gambar
          </span>
          {!defaultResolved.isDirectMatch && (
            <span className="text-[11px] text-amber-300">
              · {symbol} belum terdaftar di feed CEX TradingView (menampilkan acuan{' '}
              <span className="font-mono">{customTicker}</span>)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleApplyTicker} className="flex items-center gap-1.5">
            <input
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value)}
              aria-label="Simbol TradingView"
              placeholder="Contoh: BINANCE:SOLUSDT"
              className="w-40 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 font-mono text-[11px] text-slate-200 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
            >
              Muat Ticker
            </button>
          </form>

          {onSwitchToDexChart && (
            <button
              type="button"
              onClick={onSwitchToDexChart}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Kembali ke Chart DEX On-Chain</span>
            </button>
          )}
        </div>
      </div>

      {/* Widget Viewport */}
      <div className="relative w-full bg-[#0F1623]" style={{ height: `${height}px` }}>
        {widgetLoading && !widgetError && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#0F1623]/80">
            <div className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs text-slate-300">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-400" />
              <span>Memuat TradingView Advanced Chart &amp; Alat Gambar...</span>
            </div>
          </div>
        )}

        {widgetError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="max-w-md text-xs text-red-300">{widgetError}</p>
            {onSwitchToDexChart && (
              <button
                type="button"
                onClick={onSwitchToDexChart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Gunakan Chart DEX On-Chain Live</span>
              </button>
            )}
          </div>
        ) : (
          <div
            ref={containerRef}
            className="tradingview-widget-container h-full w-full"
          />
        )}
      </div>
    </div>
  );
};
