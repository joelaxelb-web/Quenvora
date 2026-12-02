import React from 'react';
import { Target, TrendingUp } from 'lucide-react';
import { WalletSession } from '../types/solana';
import { formatCompactUsd, shortenAddress } from '../utils/solanaWallet';

interface QuenvoraHeroSectionProps {
  heroUpright: string;
  heroItalic: string;
  heroSubtitle: string;
  isSwingWorkspace: boolean;
  isSentimentActive: boolean;
  tokensCount: number;
  watchlistCount: number;
  followedWhalesCount: number;
  copyStrategiesCount: number;
  alertsCount: number;
  customPriceAlertsCount: number;
  walletSession: WalletSession | null;
  onSelectDailyTrade: () => void;
  onSelectSwingTrade: () => void;
  onToggleSentiment: () => void;
}

export const QuenvoraHeroSection: React.FC<QuenvoraHeroSectionProps> = React.memo(
  ({
    heroUpright,
    heroItalic,
    heroSubtitle,
    isSwingWorkspace,
    isSentimentActive,
    tokensCount,
    watchlistCount,
    followedWhalesCount,
    copyStrategiesCount,
    alertsCount,
    customPriceAlertsCount,
    walletSession,
    onSelectDailyTrade,
    onSelectSwingTrade,
    onToggleSentiment,
  }) => {
    return (
      <>
        {/* Montra-Inspired Engraved Atmospheric Hero Banner */}
        <section
          aria-label="Ringkasan Workspace Quenvora"
          className="relative overflow-hidden border-b border-white/[0.08] bg-[#0B1220]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(62% 85% at 74% 35%, rgba(45, 226, 177, 0.16) 0%, rgba(16, 48, 56, 0.55) 45%, rgba(11, 18, 32, 0.96) 100%), radial-gradient(45% 60% at 18% 20%, rgba(124, 92, 255, 0.14) 0%, transparent 70%)',
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 1440 240"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
          >
            <defs>
              <linearGradient id="qvHeroHillA" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#12303A" stopOpacity="0.6" />
                <stop offset="55%" stopColor="#2DE2B1" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#7C5CFF" stopOpacity="0.24" />
              </linearGradient>
              <linearGradient id="qvHeroHillB" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#0D1D2E" stopOpacity="0.88" />
                <stop offset="60%" stopColor="#16353D" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#141835" stopOpacity="0.92" />
              </linearGradient>
            </defs>
            <path
              d="M0,158 C180,104 330,118 490,148 C650,178 820,66 1020,86 C1210,104 1320,142 1440,124 L1440,240 L0,240 Z"
              fill="url(#qvHeroHillA)"
            />
            <path
              d="M0,192 C210,164 410,174 620,188 C840,202 1080,142 1440,176 L1440,240 L0,240 Z"
              fill="url(#qvHeroHillB)"
            />
          </svg>
          <div aria-hidden="true" className="qv-engraved-lines pointer-events-none absolute inset-0 opacity-75" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B1220]/90 via-[#0B1220]/55 to-[#0B1220]/80"
          />

          <div className="relative mx-auto max-w-[1440px] px-3.5 sm:px-6 pt-5 pb-5 sm:pt-8 sm:pb-7">
            <div className="flex flex-col gap-4 sm:gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl space-y-2">
                <h1 className="font-editorial text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.08] tracking-tight text-[#F2F6FC] [text-wrap:balance]">
                  <span>{heroUpright} </span>
                  <em className="italic font-normal text-[#F2F6FC]">{heroItalic}</em>
                </h1>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-300/95 max-w-xl">
                  {heroSubtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto lg:shrink-0">
                <div
                  role="tablist"
                  aria-label="Pilih Mode Trading"
                  className="inline-flex items-center rounded-md border border-white/15 bg-[#0B1220]/75 p-0.5 backdrop-blur-sm"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!isSwingWorkspace}
                    onClick={onSelectDailyTrade}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      !isSwingWorkspace
                        ? 'bg-[#2DE2B1]/20 text-[#2DE2B1]'
                        : 'text-slate-300 hover:text-[#F2F6FC]'
                    }`}
                  >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                    <span>Trade Harian</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isSwingWorkspace}
                    onClick={onSelectSwingTrade}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isSwingWorkspace
                        ? 'bg-[#7C5CFF]/25 text-[#F2F6FC]'
                        : 'text-slate-300 hover:text-[#F2F6FC]'
                    }`}
                  >
                    <Target className="h-3.5 w-3.5 shrink-0" />
                    <span>Swing Trade</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onToggleSentiment}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0B1220]/75 px-3 sm:px-3.5 py-2 text-xs font-medium text-[#F2F6FC] hover:border-[#2DE2B1]/50 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{isSentimentActive ? 'Kembali ke Scanner' : 'Analisa Sentimen'}</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Montra-Style 4-Column Hairline Stat Strip Directly Below Hero */}
        <section
          aria-label="Ringkasan Metrik Utama"
          className="border-b border-white/[0.06] bg-[#0B1220]"
        >
          <div className="mx-auto grid max-w-[1440px] grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 px-3.5 sm:px-6 py-4 sm:py-5">
            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Token Terpantau</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {tokensCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {watchlistCount} koin di Watchlist
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Whale &amp; Copy-Trade</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {followedWhalesCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {copyStrategiesCount} strategi copy aktif
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Sinyal &amp; Target Harga</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {alertsCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {customPriceAlertsCount} target harga aktif
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">
                {walletSession ? 'Estimasi Portofolio' : 'Status Wallet Multi-Chain'}
              </p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums whitespace-nowrap">
                {walletSession ? formatCompactUsd(walletSession.totalUsdValue) : 'Multi-Chain'}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-[#2DE2B1] tabular-nums">
                {walletSession
                  ? `${shortenAddress(walletSession.address, 4)} · ${walletSession.tokens.length} aset`
                  : 'Phantom · Solflare · EVM Siap'}
              </p>
            </div>
          </div>
        </section>
      </>
    );
  }
);
QuenvoraHeroSection.displayName = 'QuenvoraHeroSection';
