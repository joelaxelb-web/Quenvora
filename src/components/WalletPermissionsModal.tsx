import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Lock, ShieldCheck, Wallet, X } from 'lucide-react';
import { prefetchAuthNonce, shortenAddress } from '../utils/solanaWallet';

export interface WalletPermissionsTarget {
  walletId: string;
  walletName: string;
  networkFamily: 'solana' | 'evm';
  chainLabel: string;
  authStandard: string;
  passiveAddress?: string | null;
}

interface WalletPermissionsModalProps {
  open: boolean;
  target: WalletPermissionsTarget | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirmConnect: () => void;
}

const WALLET_ACCENT_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  metamask: {
    bg: 'bg-amber-500/15',
    border: 'border-amber-400/40',
    text: 'text-amber-300',
  },
  phantom: {
    bg: 'bg-[#7C5CFF]/20',
    border: 'border-[#7C5CFF]/45',
    text: 'text-[#AB9FF2]',
  },
  okx: {
    bg: 'bg-cyan-500/15',
    border: 'border-cyan-400/40',
    text: 'text-cyan-200',
  },
  solflare: {
    bg: 'bg-orange-500/15',
    border: 'border-orange-400/40',
    text: 'text-orange-300',
  },
  bitget: {
    bg: 'bg-teal-500/15',
    border: 'border-teal-400/40',
    text: 'text-teal-200',
  },
  coinbase: {
    bg: 'bg-blue-500/15',
    border: 'border-blue-400/40',
    text: 'text-blue-300',
  },
  rabby: {
    bg: 'bg-indigo-500/15',
    border: 'border-indigo-400/40',
    text: 'text-indigo-300',
  },
};

export const WalletPermissionsModal: React.FC<WalletPermissionsModalProps> = ({
  open,
  target,
  busy = false,
  onCancel,
  onConfirmConnect,
}) => {
  const [liveUnlockedBalance, setLiveUnlockedBalance] = useState<string | null>(null);

  const domainHost = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.host) {
      return window.location.host;
    }
    return 'quenvora.app';
  }, []);

  useEffect(() => {
    if (!open || !target) {
      setLiveUnlockedBalance(null);
      return;
    }
    void prefetchAuthNonce();

    let active = true;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // Non-intrusive balance preview only when the wallet address is already passively unlocked
    if (target.passiveAddress) {
      const ctrl = new AbortController();
      const query =
        target.networkFamily === 'evm'
          ? `?chain=${encodeURIComponent(target.chainLabel.toLowerCase())}`
          : '';
      fetch(`/api/solana/wallet/${encodeURIComponent(target.passiveAddress)}${query}`, {
        headers: { Accept: 'application/json' },
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { totalUsdValue?: number } | null) => {
          if (!active || !data || typeof data.totalUsdValue !== 'number') return;
          setLiveUnlockedBalance(
            `$${data.totalUsdValue.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`
          );
        })
        .catch(() => {
          // Non-blocking preview only
        });
      return () => {
        active = false;
        ctrl.abort();
        window.removeEventListener('keydown', handleKeyDown);
      };
    }

    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, target, busy, onCancel]);

  if (!open || !target) return null;

  const accent = WALLET_ACCENT_COLORS[target.walletId.toLowerCase()] ?? {
    bg: 'bg-[#2DE2B1]/15',
    border: 'border-[#2DE2B1]/40',
    text: 'text-[#2DE2B1]',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-permissions-title"
        onClick={(e) => e.stopPropagation()}
        className="qv-qr-reveal w-full max-w-[390px] rounded-2xl border border-white/[0.14] bg-[#0E131D] p-5 sm:p-6 text-[#F2F6FC] shadow-2xl space-y-5"
      >
        {/* Top Site & Wallet Identity Header */}
        <div className="flex flex-col items-center text-center space-y-2.5 pt-1">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#2DE2B1]/35 bg-[#151D2C]">
            <ShieldCheck className="h-5 w-5 text-[#2DE2B1]" />
          </div>
          <div className="space-y-1">
            <h2
              id="wallet-permissions-title"
              className="font-display text-lg font-bold tracking-tight text-white"
            >
              {domainHost}
            </h2>
            <p className="text-xs text-slate-300">
              Connect this website with{' '}
              <span className={`font-semibold ${accent.text}`}>{target.walletName}</span>
            </p>
          </div>
        </div>

        {/* Account & Chain Contract Card */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.10] bg-[#171E2C] px-3.5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${accent.border} ${accent.bg}`}
            >
              <Wallet className={`h-4 w-4 ${accent.text}`} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {target.passiveAddress
                  ? shortenAddress(target.passiveAddress, 6)
                  : `${target.walletName} Account`}
              </p>
              <p className="font-mono text-xs text-slate-300 tabular-nums truncate">
                {liveUnlockedBalance
                  ? `${liveUnlockedBalance} · ${target.chainLabel}`
                  : `${target.chainLabel} · ${target.authStandard}`}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
        </div>

        {/* Exact Contract Permissions Section */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-300">Permissions</p>
          <ul className="space-y-2.5 text-[13px] text-slate-100">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#A3E635]" aria-hidden="true" />
              <span>See addresses, balances, and activity</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#A3E635]" aria-hidden="true" />
              <span>Send requests for transactions</span>
            </li>
            <li className="flex items-start gap-2.5">
              <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span className="text-slate-200">Cannot move funds without your permission</span>
            </li>
          </ul>
        </div>

        {/* Cryptographic Auth Enforcement Box */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-emerald-100 leading-relaxed">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2DE2B1]" />
          <span>
            Read-only login contract (<span className="font-mono text-white">{target.authStandard}</span>) bound to domain{' '}
            <span className="font-mono text-emerald-200">{domainHost}</span> with a single-use nonce. 0 gas fees &amp; 0 fund transfer permissions.
          </span>
        </div>

        {/* Bottom Dual Pill Action Bar (Cancel / Connect) */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-full rounded-full border border-slate-700 bg-[#1B2230] py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirmConnect}
            className="w-full rounded-full bg-[#F2F6FC] py-2.5 text-sm font-bold text-[#0B1220] hover:bg-white disabled:opacity-60 transition-colors"
          >
            {busy ? 'Connecting...' : 'Connect'}
          </button>
        </div>
      </div>
    </div>
  );
};
