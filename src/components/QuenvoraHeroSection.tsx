import React from 'react';
import { Snowflake, Target, TrendingUp } from 'lucide-react';
import { WalletSession } from '../types/solana';
import { formatCompactUsd, shortenAddress } from '../utils/solanaWallet';
import {
  HOLIDAY_THEME_MAP,
  type HolidayDesignPreference,
  type ScheduledHolidayResolution,
} from '../utils/festiveTheme';
import { FestiveHeroDecor, HolidayCalendarControls } from './FestiveThemeDecor';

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
  holidayResolution: ScheduledHolidayResolution;
  holidayAmbientEnabled: boolean;
  onToggleHolidayPreference: (nextPref: HolidayDesignPreference) => void;
  onToggleHolidayAmbient: () => void;
  onOpenHolidayCalendar: () => void;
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
    holidayResolution,
    holidayAmbientEnabled,
    onToggleHolidayPreference,
    onToggleHolidayAmbient,
    onOpenHolidayCalendar,
    onSelectDailyTrade,
    onSelectSwingTrade,
    onToggleSentiment,
  }) => {
    const holidayTheme = holidayResolution.effectiveTheme;
    const themeMeta = HOLIDAY_THEME_MAP[holidayTheme];
    const isNatal = holidayTheme === 'natal';

    const heroBgGradient =
      holidayTheme === 'natal'
        ? 'radial-gradient(62% 85% at 75% 32%, rgba(220, 38, 38, 0.22) 0%, rgba(6, 78, 59, 0.56) 46%, rgba(8, 19, 17, 0.96) 100%), radial-gradient(46% 62% at 16% 24%, rgba(251, 191, 36, 0.14) 0%, transparent 72%)'
        : holidayTheme === 'tahun_baru'
        ? 'radial-gradient(62% 85% at 74% 35%, rgba(245, 158, 11, 0.20) 0%, rgba(15, 36, 66, 0.58) 48%, rgba(7, 12, 24, 0.96) 100%), radial-gradient(45% 60% at 18% 20%, rgba(56, 189, 248, 0.16) 0%, transparent 70%)'
        : holidayTheme === 'imlek'
        ? 'radial-gradient(62% 85% at 74% 35%, rgba(220, 38, 38, 0.26) 0%, rgba(69, 10, 10, 0.62) 48%, rgba(19, 7, 9, 0.96) 100%), radial-gradient(45% 60% at 18% 20%, rgba(250, 204, 21, 0.16) 0%, transparent 70%)'
        : holidayTheme === 'idul_fitri'
        ? 'radial-gradient(62% 85% at 74% 35%, rgba(16, 185, 129, 0.22) 0%, rgba(6, 78, 59, 0.58) 48%, rgba(6, 18, 14, 0.96) 100%), radial-gradient(45% 60% at 18% 20%, rgba(234, 179, 8, 0.15) 0%, transparent 70%)'
        : 'radial-gradient(62% 85% at 74% 35%, rgba(45, 226, 177, 0.16) 0%, rgba(16, 48, 56, 0.55) 45%, rgba(11, 18, 32, 0.96) 100%), radial-gradient(45% 60% at 18% 20%, rgba(124, 92, 255, 0.14) 0%, transparent 70%)';

    const sectionBgClass =
      holidayTheme === 'natal'
        ? 'bg-[#081311] border-emerald-400/20'
        : holidayTheme === 'tahun_baru'
        ? 'bg-[#070C18] border-amber-400/20'
        : holidayTheme === 'imlek'
        ? 'bg-[#130709] border-amber-400/20'
        : holidayTheme === 'idul_fitri'
        ? 'bg-[#06120E] border-emerald-400/20'
        : 'bg-[#0B1220] border-white/[0.08]';

    const scrimClass =
      holidayTheme === 'natal'
        ? 'from-[#081311]/90 via-[#081311]/55 to-[#081311]/82'
        : holidayTheme === 'tahun_baru'
        ? 'from-[#070C18]/90 via-[#070C18]/55 to-[#070C18]/82'
        : holidayTheme === 'imlek'
        ? 'from-[#130709]/90 via-[#130709]/55 to-[#130709]/82'
        : holidayTheme === 'idul_fitri'
        ? 'from-[#06120E]/90 via-[#06120E]/55 to-[#06120E]/82'
        : 'from-[#0B1220]/90 via-[#0B1220]/55 to-[#0B1220]/80';

    return (
      <>
        {/* Festive / Standard Engraved Atmospheric Hero Banner */}
        <section
          aria-label="Quenvora Workspace Summary"
          className={`relative overflow-hidden border-b transition-colors duration-300 ${sectionBgClass}`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ background: heroBgGradient }}
          />
          {holidayTheme === 'default' && (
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
          )}
          <FestiveHeroDecor theme={holidayTheme} />
          <div aria-hidden="true" className="qv-engraved-lines pointer-events-none absolute inset-0 opacity-65" />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 bg-gradient-to-r ${scrimClass}`}
          />

          <div
            className={`relative mx-auto max-w-[1440px] px-3.5 sm:px-6 ${
              isNatal ? 'pt-11 sm:pt-14 pb-5 sm:pb-7' : 'pt-5 pb-5 sm:pt-8 sm:pb-7'
            }`}
          >
            <div className="flex flex-col gap-4 sm:gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl space-y-2">
                {holidayTheme !== 'default' ? (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-amber-300">
                    {isNatal && <Snowflake className="h-3.5 w-3.5 text-sky-200 shrink-0" />}
                    <span>{themeMeta.greeting}</span>
                  </p>
                ) : holidayResolution.preference === 'standard' && holidayResolution.activeEvent ? (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-slate-400">
                    <span>
                      Standard Mode active · Calendar event: {holidayResolution.activeEvent.name}
                    </span>
                  </p>
                ) : null}
                <h1 className="font-editorial text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.08] tracking-tight text-[#F2F6FC] [text-wrap:balance]">
                  <span>{heroUpright} </span>
                  <em className="italic font-normal text-[#F2F6FC]">{heroItalic}</em>
                </h1>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-300/95 max-w-xl">
                  {heroSubtitle}
                </p>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-2.5 w-full lg:w-auto lg:shrink-0">
                {/* Automatic Official Calendar Controls & Standard-Mode Toggle */}
                <HolidayCalendarControls
                  resolution={holidayResolution}
                  ambientEnabled={holidayAmbientEnabled}
                  onTogglePreference={onToggleHolidayPreference}
                  onToggleAmbient={onToggleHolidayAmbient}
                  onOpenCalendar={onOpenHolidayCalendar}
                />

                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
                  <div
                    role="tablist"
                    aria-label="Select Trading Mode"
                    className="inline-flex items-center rounded-md border border-white/15 bg-[#0B1220]/80 p-0.5 backdrop-blur-sm"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!isSwingWorkspace}
                      onClick={onSelectDailyTrade}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        !isSwingWorkspace
                          ? isNatal
                            ? 'qv-snow-cap-sm bg-gradient-to-r from-red-600 to-red-700 text-white'
                            : 'bg-[#2DE2B1]/20 text-[#2DE2B1]'
                          : 'text-slate-300 hover:text-[#F2F6FC]'
                      }`}
                    >
                      <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                      <span>Daily Trade</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isSwingWorkspace}
                      onClick={onSelectSwingTrade}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSwingWorkspace
                          ? isNatal
                            ? 'qv-snow-cap-sm bg-gradient-to-r from-emerald-700 to-emerald-600 text-white'
                            : 'bg-[#7C5CFF]/25 text-[#F2F6FC]'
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
                    className={`inline-flex items-center gap-1.5 rounded-md border px-3 sm:px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isNatal
                        ? 'qv-snow-cap border-amber-300/45 bg-gradient-to-r from-emerald-800/90 to-red-800/85 text-white hover:brightness-110'
                        : 'border-white/15 bg-[#0B1220]/75 text-[#F2F6FC] hover:border-[#2DE2B1]/50'
                    }`}
                  >
                    <span>{isSentimentActive ? 'Back to Scanner' : 'Sentiment Analysis'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4-Column Hairline Stat Strip Directly Below Hero */}
        <section
          aria-label="Key Metrics Summary"
          className={`border-b transition-colors duration-300 ${sectionBgClass}`}
        >
          <div className="mx-auto grid max-w-[1440px] grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 px-3.5 sm:px-6 py-4 sm:py-5">
            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Tracked Tokens</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {tokensCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {watchlistCount} coins in Watchlist
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Whales &amp; Copy-Trade</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {followedWhalesCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {copyStrategiesCount} active copy strategies
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">Signals &amp; Price Targets</p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums">
                {alertsCount}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {customPriceAlertsCount} active price targets
              </p>
            </div>

            <div className="border-t border-white/15 pt-3">
              <p className="text-[11px] sm:text-xs text-slate-400">
                {walletSession ? 'Estimated Portfolio' : 'Multi-Chain Wallet Status'}
              </p>
              <p className="mt-1.5 font-editorial text-2xl sm:text-3xl lg:text-[2rem] leading-none text-[#F2F6FC] tabular-nums whitespace-nowrap">
                {walletSession ? formatCompactUsd(walletSession.totalUsdValue) : 'Multi-Chain'}
              </p>
              <p
                className={`mt-1.5 font-mono text-[11px] tabular-nums ${
                  isNatal ? 'text-emerald-300' : 'text-[#2DE2B1]'
                }`}
              >
                {walletSession
                  ? `${shortenAddress(walletSession.address, 4)} · ${walletSession.tokens.length} assets`
                  : 'Phantom · Solflare · EVM Ready'}
              </p>
            </div>
          </div>
        </section>
      </>
    );
  }
);
QuenvoraHeroSection.displayName = 'QuenvoraHeroSection';
