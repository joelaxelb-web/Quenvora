import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import {
  buildMobileTradeDestinations,
  clearMobileTradePreferences,
  getWalletEnvironmentDiagnostics,
  readMobileTradePreferences,
  shortenAddress,
  writeMobileTradePreferences,
  type MobileTradeAppTarget,
  type MobileTradeDestinationOption,
} from '../utils/solanaWallet';
import type { WalletProviderType } from '../types/solana';

interface MobileTradeLauncherModalProps {
  open: boolean;
  target: MobileTradeAppTarget | null;
  activeProvider?: WalletProviderType | null;
  onClose: () => void;
  onLaunchOption: (option: MobileTradeDestinationOption) => void;
}

export const MobileTradeLauncherModal: React.FC<MobileTradeLauncherModalProps> = ({
  open,
  target,
  activeProvider,
  onClose,
  onLaunchOption,
}) => {
  const [rememberChoice, setRememberChoice] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [hasSavedPref, setHasSavedPref] = useState(false);

  const env = useMemo(() => getWalletEnvironmentDiagnostics(), [open]);

  useEffect(() => {
    if (!open || !target) return;
    const prefs = readMobileTradePreferences();
    const saved =
      target.platform === 'jupiter' ? prefs.jupiterDefault : prefs.pumpfunDefault;
    setHasSavedPref(Boolean(saved));
    setRememberChoice(Boolean(saved));
    setCopiedUrl(false);
  }, [open, target]);

  const destinations = useMemo(() => {
    if (!target) return [];
    return buildMobileTradeDestinations({
      tradeUrl: target.url,
      platform: target.platform,
      activeProvider,
      env,
    });
  }, [target, activeProvider, env]);

  if (!open || !target) return null;

  const isJupiter = target.platform === 'jupiter';
  const platformTitle = isJupiter ? 'Buy via Jupiter on Mobile' : 'Buy via Pump.fun on Mobile';

  const handleSelectDestination = (option: MobileTradeDestinationOption) => {
    if (rememberChoice) {
      const current = readMobileTradePreferences();
      if (target.platform === 'jupiter') {
        writeMobileTradePreferences({ ...current, jupiterDefault: option.id });
      } else {
        writeMobileTradePreferences({ ...current, pumpfunDefault: option.id });
      }
      setHasSavedPref(true);
    }
    onLaunchOption(option);
  };

  const handleResetPreference = () => {
    clearMobileTradePreferences();
    setHasSavedPref(false);
    setRememberChoice(false);
  };

  const handleCopyTradeUrl = async () => {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-trade-launcher-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-white/12 bg-[#0E131D] text-[#F2F6FC] shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden"
      >
        {/* Mobile bottom-sheet handle */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="h-1.5 w-11 rounded-full bg-slate-600/80" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 pt-3 pb-4 sm:pt-5">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                isJupiter
                  ? 'border-[#2DE2B1]/40 bg-[#2DE2B1]/15 text-[#2DE2B1]'
                  : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="mobile-trade-launcher-title"
                className="font-display text-base font-bold text-white"
              >
                {platformTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-400 leading-snug">
                {target.mint ? (
                  <>
                    Token <span className="font-mono text-slate-200">{shortenAddress(target.mint, 6)}</span>
                    {' · '}
                  </>
                ) : null}
                <span>Select your destination app on mobile</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mobile trading app options"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/80 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable destination choices */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {env.isInWalletBrowser && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#2DE2B1]" />
              <span>
                You are inside the{' '}
                <strong className="text-white">{env.inAppWalletLabel || 'Mobile Wallet'}</strong>{' '}
                browser. Pick the first option to connect your wallet automatically when swapping.
              </span>
            </div>
          )}

          {destinations.map((opt) => {
            const isHighlighted = Boolean(opt.recommended || opt.badge);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectDestination(opt)}
                className={`w-full min-h-[54px] flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors active:scale-[0.99] ${
                  opt.recommended
                    ? 'border-[#2DE2B1]/65 bg-[#2DE2B1]/12 hover:bg-[#2DE2B1]/18'
                    : isHighlighted
                    ? 'border-cyan-400/45 bg-[#131E33] hover:border-cyan-400/70'
                    : 'border-white/[0.08] bg-[#10192B] hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      opt.recommended
                        ? 'border-[#2DE2B1]/45 bg-[#2DE2B1]/20 text-[#2DE2B1]'
                        : opt.walletId
                        ? 'border-cyan-400/35 bg-cyan-500/10 text-cyan-300'
                        : 'border-slate-700 bg-slate-800/70 text-slate-300'
                    }`}
                  >
                    {opt.walletId || opt.isCurrentWebview ? (
                      <Wallet className="h-4 w-4" />
                    ) : (
                      <ExternalLink className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-white">
                        {opt.title}
                      </span>
                      {opt.badge && (
                        <span className="font-mono text-[10px] font-semibold text-[#2DE2B1]">
                          · {opt.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                      {opt.subtitle}
                    </p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-300" />
              </button>
            );
          })}
        </div>

        {/* Footer controls */}
        <div className="border-t border-white/[0.08] bg-[#0B1220] px-5 py-3.5 space-y-3">
          <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 text-xs text-slate-300 select-none">
            <span className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={rememberChoice}
                onChange={(e) => setRememberChoice(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-[#2DE2B1] focus:ring-[#2DE2B1]"
              />
              <span>
                Remember choice for 1-tap app launch ({isJupiter ? 'Jupiter' : 'Pump.fun'})
              </span>
            </span>
          </label>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleCopyTradeUrl()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#10192B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600"
            >
              {copiedUrl ? (
                <Check className="h-3.5 w-3.5 text-[#2DE2B1]" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span>{copiedUrl ? 'Link Copied' : 'Copy Link'}</span>
            </button>

            {hasSavedPref && (
              <button
                type="button"
                onClick={handleResetPreference}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Choice</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
