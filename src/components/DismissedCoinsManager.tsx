import React, { useState } from 'react';
import { Eye, EyeOff, Plus, RotateCcw, X } from 'lucide-react';
import type { DismissedEntryCoin } from '../types/solana';
import { shortenAddress } from '../utils/solanaWallet';

interface DismissedCoinsManagerProps {
  dismissedCoins: DismissedEntryCoin[];
  onDismissCoin: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin: (mint: string) => void;
  onClearDismissedCoins: () => void;
  onClose?: () => void;
  knownCoins?: Array<{ mint: string; symbol: string; name?: string }>;
}

export const DismissedCoinsManager: React.FC<DismissedCoinsManagerProps> = ({
  dismissedCoins,
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  onClose,
  knownCoins = [],
}) => {
  const [customInput, setCustomInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = customInput.trim();
    if (!raw) return;
    setFormError(null);

    const matchedKnown = knownCoins.find(
      (c) =>
        c.mint.toLowerCase() === raw.toLowerCase() ||
        c.symbol.toLowerCase() === raw.toLowerCase()
    );

    if (matchedKnown) {
      onDismissCoin({
        mint: matchedKnown.mint,
        symbol: matchedKnown.symbol,
        name: matchedKnown.name,
        reason: 'Disembunyikan manual oleh pengguna',
      });
      setCustomInput('');
      return;
    }

    // Validate base58 Solana mint format (32–44 chars)
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw)) {
      setFormError(
        'Masukkan simbol koin yang sedang dipantau (mis. BONK) atau alamat mint Solana yang valid (32-44 karakter).'
      );
      return;
    }

    onDismissCoin({
      mint: raw,
      symbol: raw.slice(0, 6),
      reason: 'Disembunyikan manual oleh pengguna',
    });
    setCustomInput('');
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <EyeOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>
              Daftar Koin Disembunyikan dari Saran Entry ({dismissedCoins.length})
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Koin di daftar ini tidak akan dimunculkan lagi sebagai saran entry di Scanner, Early Whale Entry, Whale Radar, maupun Sniper sampai Anda mengembalikannya.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {dismissedCoins.length > 0 && (
            <button
              type="button"
              onClick={onClearDismissedCoins}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-500/40 hover:text-amber-200 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span>Reset Semua</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              aria-label="Tutup pengelola koin disembunyikan"
              onClick={onClose}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Manual Hide Form ("bisa diatur sendiri") */}
      <form onSubmit={handleManualAdd} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={customInput}
          onChange={(e) => {
            setCustomInput(e.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="Ketik simbol koin (mis. WIF) atau tempel mint address untuk disembunyikan..."
          className="min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!customInput.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span>Tambahkan ke Daftar Blokir</span>
        </button>
      </form>

      {formError && (
        <p role="alert" className="text-[11px] text-red-300">
          {formError}
        </p>
      )}

      {dismissedCoins.length === 0 ? (
        <p className="text-xs text-slate-500 py-1">
          Belum ada koin yang disembunyikan. Klik tombol <strong className="text-slate-300">Jangan Munculkan</strong> pada kartu saran entry atau tambahkan manual di atas.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {dismissedCoins.map((coin, idx) => (
            <div
              key={`${coin.mint.toLowerCase()}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-100 truncate">
                    {coin.symbol}
                  </span>
                  {coin.name && (
                    <span className="text-[11px] text-slate-400 truncate">
                      · {coin.name}
                    </span>
                  )}
                </div>
                <p className="font-mono text-[10px] text-slate-500 truncate">
                  {shortenAddress(coin.mint, 5)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onRestoreCoin(coin.mint)}
                title={`Munculkan kembali ${coin.symbol} di saran entry`}
                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
              >
                <Eye className="h-3 w-3 shrink-0" />
                <span>Munculkan</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
