import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calculator,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { OhlcvCandle } from '../types/solana';
import {
  calculatePivotPoints,
  deriveDailyOhlcFromCandles,
  type PivotMethod,
  type PivotPointLevels,
} from '../utils/pivotPoints';
import { formatPrice } from '../utils/solanaWallet';

interface PivotPointCalculatorProps {
  chainId?: string;
  pairAddress: string;
  symbol: string;
  currentPrice: number;
  fallbackCandles: OhlcvCandle[];
  showOnChart: boolean;
  onToggleShowOnChart: () => void;
  onPivotLevelsChange: (levels: PivotPointLevels | null) => void;
  onApplyAlertLevel?: (kind: 'above' | 'below', price: number, levelName: string) => void;
}

const METHODS: Array<{ id: PivotMethod; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'fibonacci', label: 'Fibonacci' },
  { id: 'camarilla', label: 'Camarilla' },
  { id: 'woodie', label: 'Woodie' },
];

function formatInputValue(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '';
  return Number(num.toPrecision(7)).toString();
}

export const PivotPointCalculator: React.FC<PivotPointCalculatorProps> = ({
  chainId,
  pairAddress,
  symbol,
  currentPrice,
  fallbackCandles,
  showOnChart,
  onToggleShowOnChart,
  onPivotLevelsChange,
  onApplyAlertLevel,
}) => {
  const [method, setMethod] = useState<PivotMethod>('classic');
  const [dailyCandles, setDailyCandles] = useState<OhlcvCandle[]>([]);
  const [loadingDaily, setLoadingDaily] = useState(false);
  const [sourceLabel, setSourceLabel] = useState('Memuat OHLC harian...');
  const [isCustomEdited, setIsCustomEdited] = useState(false);

  const [highInput, setHighInput] = useState('');
  const [lowInput, setLowInput] = useState('');
  const [closeInput, setCloseInput] = useState('');

  const syncFromDaily = useCallback(
    async (forceFetch = false) => {
      if (!pairAddress) return;
      if (forceFetch || dailyCandles.length === 0) {
        setLoadingDaily(true);
      }
      try {
        const chainParam = chainId ? `&chain=${encodeURIComponent(chainId)}` : '';
        const res = await fetch(
          `/api/solana/ohlcv/${encodeURIComponent(pairAddress)}?tf=1d${chainParam}`
        );
        let loadedDaily: OhlcvCandle[] = [];
        if (res.ok) {
          const data = (await res.json()) as { candles?: OhlcvCandle[] };
          loadedDaily = data.candles ?? [];
          setDailyCandles(loadedDaily);
        }
        const derived = deriveDailyOhlcFromCandles(loadedDaily, fallbackCandles, currentPrice);
        setHighInput(formatInputValue(derived.high));
        setLowInput(formatInputValue(derived.low));
        setCloseInput(formatInputValue(derived.close));
        setSourceLabel(derived.sourceLabel);
        setIsCustomEdited(false);
      } catch {
        const derived = deriveDailyOhlcFromCandles(dailyCandles, fallbackCandles, currentPrice);
        setHighInput(formatInputValue(derived.high));
        setLowInput(formatInputValue(derived.low));
        setCloseInput(formatInputValue(derived.close));
        setSourceLabel(derived.sourceLabel);
        setIsCustomEdited(false);
      } finally {
        setLoadingDaily(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pairAddress, chainId]
  );

  useEffect(() => {
    void syncFromDaily(true);
  }, [syncFromDaily]);

  // If daily fetch returned empty and fallbackCandles just arrived, populate automatically unless user edited manually
  useEffect(() => {
    if (isCustomEdited || dailyCandles.length > 0 || fallbackCandles.length === 0) return;
    const derived = deriveDailyOhlcFromCandles([], fallbackCandles, currentPrice);
    setHighInput(formatInputValue(derived.high));
    setLowInput(formatInputValue(derived.low));
    setCloseInput(formatInputValue(derived.close));
    setSourceLabel(derived.sourceLabel);
  }, [fallbackCandles, dailyCandles.length, currentPrice, isCustomEdited]);

  const pivotLevels = useMemo(() => {
    const h = Number(highInput);
    const l = Number(lowInput);
    const c = Number(closeInput);
    return calculatePivotPoints({ high: h, low: l, close: c, method });
  }, [highInput, lowInput, closeInput, method]);

  const lastEmittedPivotSigRef = useRef<string>('');
  useEffect(() => {
    const nextSig = pivotLevels
      ? `${pivotLevels.method}:${pivotLevels.p}:${pivotLevels.r1}:${pivotLevels.r2}:${pivotLevels.r3}:${pivotLevels.s1}:${pivotLevels.s2}:${pivotLevels.s3}`
      : 'null';
    if (nextSig === lastEmittedPivotSigRef.current) return;
    lastEmittedPivotSigRef.current = nextSig;
    onPivotLevelsChange(pivotLevels);
  }, [pivotLevels, onPivotLevelsChange]);

  const levelRows = useMemo(() => {
    if (!pivotLevels) return [];
    return [
      {
        code: 'R3',
        role: 'Resistance Ekstrem (Take Profit 3)',
        price: pivotLevels.r3,
        tone: 'resistance' as const,
        colorClass: 'text-red-400',
        borderClass: 'border-red-500/30 bg-red-500/5',
      },
      {
        code: 'R2',
        role: 'Resistance Sekunder (Take Profit 2)',
        price: pivotLevels.r2,
        tone: 'resistance' as const,
        colorClass: 'text-red-300',
        borderClass: 'border-red-500/20 bg-red-500/5',
      },
      {
        code: 'R1',
        role: 'Resistance Terdekat (Target Exit 1)',
        price: pivotLevels.r1,
        tone: 'resistance' as const,
        colorClass: 'text-rose-300',
        borderClass: 'border-rose-500/20 bg-rose-500/5',
      },
      {
        code: 'PP',
        role: 'Pivot Point Harian (Garis Keseimbangan)',
        price: pivotLevels.p,
        tone: 'pivot' as const,
        colorClass: 'text-amber-300',
        borderClass: 'border-amber-500/30 bg-amber-500/10',
      },
      {
        code: 'S1',
        role: 'Support Terdekat (Zona Entry Ideal)',
        price: pivotLevels.s1,
        tone: 'support' as const,
        colorClass: 'text-emerald-300',
        borderClass: 'border-emerald-500/20 bg-emerald-500/5',
      },
      {
        code: 'S2',
        role: 'Support Sekunder (DCA / Re-entry)',
        price: pivotLevels.s2,
        tone: 'support' as const,
        colorClass: 'text-emerald-400',
        borderClass: 'border-emerald-500/20 bg-emerald-500/5',
      },
      {
        code: 'S3',
        role: 'Support Kuat / Batas Invalidation',
        price: pivotLevels.s3,
        tone: 'support' as const,
        colorClass: 'text-teal-300',
        borderClass: 'border-teal-500/30 bg-teal-500/5',
      },
    ];
  }, [pivotLevels]);

  const tradeGuidance = useMemo(() => {
    if (!pivotLevels || currentPrice <= 0) return null;
    const isAbovePivot = currentPrice >= pivotLevels.p;
    const bias = isAbovePivot ? 'Bullish (Di Atas PP)' : 'Bearish / Diskon (Di Bawah PP)';

    // Find nearest support below current price & nearest resistance above current price
    const supportsBelow = [pivotLevels.s1, pivotLevels.s2, pivotLevels.s3, pivotLevels.p].filter(
      (v) => v > 0 && v < currentPrice
    );
    const resistancesAbove = [pivotLevels.r1, pivotLevels.r2, pivotLevels.r3, pivotLevels.p].filter(
      (v) => v > currentPrice
    );

    const nearestSupport =
      supportsBelow.length > 0 ? Math.max(...supportsBelow) : pivotLevels.s1;
    const nearestResistance =
      resistancesAbove.length > 0 ? Math.min(...resistancesAbove) : pivotLevels.r1;

    const reward = Math.max(0, nearestResistance - currentPrice);
    const risk = Math.max(currentPrice * 0.001, currentPrice - nearestSupport);
    const rrRatio = reward > 0 && risk > 0 ? reward / risk : null;

    return {
      isAbovePivot,
      bias,
      nearestSupport,
      nearestResistance,
      rrRatio,
    };
  }, [pivotLevels, currentPrice]);

  return (
    <section
      aria-label={`Kalkulator Pivot Point Harian ${symbol}`}
      className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Calculator className="h-4 w-4 text-amber-400 shrink-0" />
            <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-100">
              Kalkulator Pivot Point Harian · {symbol}
            </h4>
          </div>
          <p className="text-[11px] text-slate-400">
            Sumber: <span className="text-slate-300">{isCustomEdited ? 'Input Manual Kustom' : sourceLabel}</span> · Level Support &amp; Resistance otomatis untuk titik entry &amp; exit presisi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Method Switcher */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0F1623] p-0.5">
            {METHODS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                  method === m.id
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleShowOnChart}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              showOnChart
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
            }`}
          >
            {showOnChart ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{showOnChart ? 'Garis Pivot di Chart: ON' : 'Tampilkan di Chart'}</span>
          </button>

          <button
            type="button"
            onClick={() => void syncFromDaily(true)}
            disabled={loadingDaily}
            title="Sinkronkan ulang dari candle harian 1D"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white disabled:opacity-50"
          >
            {isCustomEdited ? (
              <RotateCcw className="h-3 w-3" />
            ) : (
              <RefreshCw className={`h-3 w-3 ${loadingDaily ? 'animate-spin' : ''}`} />
            )}
            <span>{isCustomEdited ? 'Reset Harian' : 'Sync 1D'}</span>
          </button>
        </div>
      </div>

      {/* Editable High / Low / Close Inputs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="pivot-high" className="block text-[11px] text-slate-400">
            High Harian (USD)
          </label>
          <input
            id="pivot-high"
            type="number"
            step="any"
            min="0"
            value={highInput}
            onChange={(e) => {
              setHighInput(e.target.value);
              setIsCustomEdited(true);
            }}
            className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="pivot-low" className="block text-[11px] text-slate-400">
            Low Harian (USD)
          </label>
          <input
            id="pivot-low"
            type="number"
            step="any"
            min="0"
            value={lowInput}
            onChange={(e) => {
              setLowInput(e.target.value);
              setIsCustomEdited(true);
            }}
            className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="pivot-close" className="block text-[11px] text-slate-400">
            Close Harian (USD)
          </label>
          <input
            id="pivot-close"
            type="number"
            step="any"
            min="0"
            value={closeInput}
            onChange={(e) => {
              setCloseInput(e.target.value);
              setIsCustomEdited(true);
            }}
            className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-amber-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Entry / Exit & Risk/Reward Summary */}
      {tradeGuidance && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4 rounded-lg border border-slate-800 bg-[#0F1623] p-3 text-xs">
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Posisi Harga vs PP
            </span>
            <span
              className={`font-semibold ${
                tradeGuidance.isAbovePivot ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {tradeGuidance.bias}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Support Entry Terdekat
            </span>
            <span className="font-mono font-semibold text-emerald-300 tabular-nums">
              {formatPrice(tradeGuidance.nearestSupport)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Resistance Exit Terdekat
            </span>
            <span className="font-mono font-semibold text-red-300 tabular-nums">
              {formatPrice(tradeGuidance.nearestResistance)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Estimasi Risk / Reward
            </span>
            <span className="font-mono font-semibold text-sky-300 tabular-nums">
              {tradeGuidance.rrRatio !== null
                ? `1 : ${tradeGuidance.rrRatio.toFixed(2)}`
                : '--'}
            </span>
          </div>
        </div>
      )}

      {/* Pivot Ladder Table (R3 -> S3) */}
      {pivotLevels ? (
        <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0F1623]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="px-3 py-2">Level</th>
                <th className="px-3 py-2">Harga Target</th>
                <th className="px-3 py-2 text-right">Jarak vs Harga Live</th>
                <th className="px-3 py-2">Fungsi Entry / Exit</th>
                {onApplyAlertLevel && <th className="px-3 py-2 text-right">Alert</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {levelRows.map((row) => {
                const distPct =
                  currentPrice > 0 ? ((row.price - currentPrice) / currentPrice) * 100 : 0;
                const alertKind: 'above' | 'below' =
                  row.price >= currentPrice ? 'above' : 'below';

                return (
                  <tr key={row.code} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`inline-block w-9 text-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${row.borderClass} ${row.colorClass}`}
                      >
                        {row.code}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2 font-mono font-semibold tabular-nums whitespace-nowrap ${row.colorClass}`}
                    >
                      {formatPrice(row.price)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                        distPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {distPct >= 0 ? '+' : ''}
                      {distPct.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-300">{row.role}</td>
                    {onApplyAlertLevel && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onApplyAlertLevel(alertKind, row.price, row.code)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
                        >
                          <Bell className="h-2.5 w-2.5" />
                          <span>Set Alert</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-4 text-center text-xs text-slate-400">
          Masukkan nilai High, Low, dan Close harian yang valid (&gt; 0) untuk menghitung level Pivot Point.
        </div>
      )}
    </section>
  );
};
