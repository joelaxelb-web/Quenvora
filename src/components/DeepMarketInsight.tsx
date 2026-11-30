import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  MessageSquare,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { DeepMarketInsightResult, SolanaTokenMarket } from '../types/solana';

interface DeepMarketInsightProps {
  selectedToken: SolanaTokenMarket | null;
}

export const DeepMarketInsight: React.FC<DeepMarketInsightProps> = ({ selectedToken }) => {
  const [insight, setInsight] = useState<DeepMarketInsightResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInsight(null);
    setError(null);
  }, [selectedToken?.mint]);

  const handleAnalyze = async () => {
    if (!selectedToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/sentiment/deep-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: selectedToken }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal menjalankan DeepMarketInsight Gemini AI.');
      }
      const data = (await res.json()) as DeepMarketInsightResult;
      setInsight(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menganalisa korelasi sosial & volume.');
    } finally {
      setLoading(false);
    }
  };

  const biasColor =
    insight?.directionalBias === 'bullish'
      ? 'text-emerald-400'
      : insight?.directionalBias === 'bearish'
      ? 'text-red-400'
      : 'text-amber-400';

  const biasBorder =
    insight?.directionalBias === 'bullish'
      ? 'border-emerald-500/30 bg-emerald-500/5'
      : insight?.directionalBias === 'bearish'
      ? 'border-red-500/30 bg-red-500/5'
      : 'border-amber-500/30 bg-amber-500/5';

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-sky-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              DeepMarketInsight · Korelasi Sentimen Twitter/Reddit &amp; Lonjakan Volume
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Analisis AI Gemini terhadap kesesuaian narasi sosial (Twitter/X &amp; Reddit) dengan riwayat candle volume Solana
          </p>
        </div>

        <button
          type="button"
          disabled={!selectedToken || loading}
          onClick={() => void handleAnalyze()}
          className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <BrainCircuit className="h-3.5 w-3.5" />
          )}
          <span>
            {loading
              ? 'Mengkorelasikan...'
              : `Analisa Korelasi ${selectedToken?.symbol ?? 'Token'}`}
          </span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3 py-4">
          <div className="flex items-center gap-2 text-xs text-sky-400">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            <span>Menarik candle volume 15m &amp; mengevaluasi korelasi Twitter/Reddit {selectedToken?.symbol}...</span>
          </div>
          <div className="h-4 w-2/3 rounded bg-slate-800/70" />
          <div className="h-4 w-full rounded bg-slate-800/50" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="h-24 rounded-lg bg-slate-800/40" />
            <div className="h-24 rounded-lg bg-slate-800/40" />
          </div>
        </div>
      ) : insight ? (
        <div className="space-y-5">
          {/* Headline & Bias Summary */}
          <div className={`rounded-lg border p-4 space-y-2 ${biasBorder}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {insight.directionalBias === 'bullish' ? (
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                ) : insight.directionalBias === 'bearish' ? (
                  <TrendingDown className="h-4 w-4 text-red-400" />
                ) : (
                  <BrainCircuit className="h-4 w-4 text-amber-400" />
                )}
                <span className={`font-display text-sm font-bold uppercase ${biasColor}`}>
                  Bias: {insight.directionalBias}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums text-slate-200">
                <span>
                  Keyakinan: <strong>{Math.round(insight.confidencePct)}%</strong>
                </span>
                <span>
                  Korelasi Vol-Sosial:{' '}
                  <strong
                    className={
                      insight.correlationScore >= 20
                        ? 'text-emerald-400'
                        : insight.correlationScore <= -20
                        ? 'text-red-400'
                        : 'text-amber-300'
                    }
                  >
                    {insight.correlationScore >= 0 ? '+' : ''}
                    {Math.round(insight.correlationScore)}/100
                  </strong>
                </span>
              </div>
            </div>

            <p className="text-sm font-semibold text-slate-100">{insight.headline}</p>
            <p className="text-xs leading-relaxed text-slate-200">{insight.descriptiveAnalysis}</p>
          </div>

          {/* Twitter & Reddit Sentiment Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-1.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <MessageSquare className="h-3.5 w-3.5" />
                Dinamika Sentimen Twitter / X
              </p>
              <p className="text-xs leading-relaxed text-slate-300">
                {insight.twitterSentimentSummary}
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-1.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <MessageSquare className="h-3.5 w-3.5" />
                Diskusi Komunitas Reddit
              </p>
              <p className="text-xs leading-relaxed text-slate-300">
                {insight.redditSentimentSummary}
              </p>
            </div>
          </div>

          {/* Volume Spike Correlation & Next Watch Triggers */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-1.5">
              <p className="text-xs font-semibold text-slate-200">
                Korelasi Riwayat Lonjakan Volume On-Chain
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                {insight.volumeSpikeCorrelation}
              </p>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-200">Pemicu Pantauan Lanjutan</p>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {insight.watchTriggers.map((trig, i) => (
                  <li key={i} className="leading-relaxed">
                    {i + 1}. {trig}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Dianalisa pada {new Date(insight.analyzedAt).toLocaleString('id-ID')} · Sumber:{' '}
            {insight.analysisEngine === 'gemini-ai'
              ? 'Sintesis AI Gemini + Metrik Volume DEX & Sinyal Sosial'
              : 'Mesin Korelasi Kuantitatif Sosial & Riwayat Candle Volume DEX'}
          </p>
        </div>
      ) : (
        <p className="text-xs text-slate-400 leading-relaxed">
          Tekan tombol &ldquo;Analisa Korelasi {selectedToken?.symbol ?? 'Token'}&rdquo; untuk mengevaluasi korelasi narasi sosial (Twitter/X &amp; Reddit) dengan riwayat candle volume token ini (bias <span className="text-emerald-400 font-medium">bullish</span> atau <span className="text-red-400 font-medium">bearish</span>).
        </p>
      )}
    </section>
  );
};
