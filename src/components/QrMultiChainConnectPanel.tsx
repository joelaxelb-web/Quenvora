import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  buildDirectWalletQrUrl,
  createQrAuthSession,
  pollQrAuthSession,
  verifySignedQrProofAgainstSession,
  type DirectQrWalletId,
  type QrAuthSessionCreateResponse,
} from '../utils/solanaWallet';
import type { WalletProfileState, WalletProviderType } from '../types/solana';

interface QrMultiChainConnectPanelProps {
  preLoginWhales?: unknown[];
  onAuthenticated: (payload: {
    address: string;
    provider: WalletProviderType;
    walletChain?: string;
    isEvm?: boolean;
    verified: boolean;
    authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
    verifiedAt?: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  }) => Promise<void>;
}

const QR_TARGET_CHAINS = [
  { id: 'all', label: 'Semua Multi-Chain' },
  { id: 'solana', label: 'Solana' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'base', label: 'Base' },
  { id: 'bsc', label: 'BNB Chain' },
  { id: 'arbitrum', label: 'Arbitrum' },
  { id: 'polygon', label: 'Polygon' },
  { id: 'avalanche', label: 'Avalanche' },
  { id: 'optimism', label: 'Optimism' },
  { id: 'elysium', label: 'Elysium' },
  { id: 'hyperevm', label: 'HyperEVM' },
  { id: 'ink', label: 'Ink' },
  { id: 'arc', label: 'Arc' },
] as const;

const DIRECT_QR_WALLETS: Array<{
  id: DirectQrWalletId;
  label: string;
  hint: string;
}> = [
  { id: 'phantom', label: 'Phantom', hint: 'SOL + EVM' },
  { id: 'metamask', label: 'MetaMask', hint: 'EVM Multi-Chain' },
  { id: 'okx', label: 'OKX Wallet', hint: 'SOL + EVM' },
  { id: 'bitget', label: 'Bitget Wallet', hint: 'SOL + EVM' },
  { id: 'coinbase', label: 'Coinbase', hint: 'Base + EVM' },
  { id: 'trust', label: 'Trust Wallet', hint: 'EVM + SOL' },
  { id: 'solflare', label: 'Solflare', hint: 'Solana' },
  { id: 'universal', label: 'Universal / DApp Scanner', hint: 'Link Langsung' },
];

export const QrMultiChainConnectPanel: React.FC<QrMultiChainConnectPanelProps> = ({
  preLoginWhales,
  onAuthenticated,
}) => {
  const [targetChain, setTargetChain] = useState<string>('all');
  const [selectedMobileWallet, setSelectedMobileWallet] = useState<DirectQrWalletId>('phantom');
  const [session, setSession] = useState<QrAuthSessionCreateResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<'loading' | 'pending' | 'scanned' | 'completed' | 'expired'>(
    'loading'
  );
  const [remainingSec, setRemainingSec] = useState<number>(300);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showProofInput, setShowProofInput] = useState(false);
  const [proofCodeInput, setProofCodeInput] = useState('');
  const [verifyingProof, setVerifyingProof] = useState(false);

  const completionFiredRef = useRef(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  const onAuthenticatedRef = useRef(onAuthenticated);
  onAuthenticatedRef.current = onAuthenticated;

  const generateNewQr = useCallback(
    async (chainOverride?: string) => {
      const chainToUse = chainOverride ?? targetChain;
      completionFiredRef.current = false;
      setError(null);
      setStatus('loading');
      setQrDataUrl('');
      try {
        const created = await createQrAuthSession(chainToUse, selectedMobileWallet);
        setSession(created);
        setStatus('pending');
        setRemainingSec(Math.max(0, Math.round((created.expiresAt - Date.now()) / 1000)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membuat kode QR Multi-Chain.');
        setStatus('expired');
      }
    },
    [targetChain, selectedMobileWallet]
  );

  // Create session when targetChain changes (do NOT reset session when switching wallet target)
  useEffect(() => {
    void generateNewQr(targetChain);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetChain]);

  // Compute direct wallet QR URI dynamically so changing mobile wallet updates QR in <10ms
  const activeQrUrl = useMemo(() => {
    if (!session?.qrUrl) return '';
    return buildDirectWalletQrUrl(session.qrUrl, selectedMobileWallet);
  }, [session?.qrUrl, selectedMobileWallet]);

  // Render crisp QR image whenever activeQrUrl changes
  useEffect(() => {
    if (!activeQrUrl || status === 'expired') return;
    let active = true;
    void QRCode.toDataURL(activeQrUrl, {
      width: 248,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B1220',
        light: '#F2F6FC',
      },
    })
      .then((pngUrl) => {
        if (!active) return;
        if (!pngUrl.startsWith('data:image/png;base64,')) {
          throw new Error('Output QR tidak valid.');
        }
        setQrDataUrl(pngUrl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal merender gambar QR.');
      });
    return () => {
      active = false;
    };
  }, [activeQrUrl, status]);

  // Countdown timer
  useEffect(() => {
    if (!session || status === 'completed' || status === 'expired') return;
    const timer = window.setInterval(() => {
      const secs = Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000));
      setRemainingSec(secs);
      if (secs <= 0) {
        setStatus('expired');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session, status]);

  // Ultra-fast server / BroadcastChannel polling for instant Desktop Chrome auto-login
  useEffect(() => {
    if (!session) return;
    let active = true;

    const checkOnce = async () => {
      if (!active || completionFiredRef.current) return;
      if (statusRef.current === 'completed' || statusRef.current === 'expired') return;
      try {
        const res = await pollQrAuthSession(session.sessionId, session.pollSecret);
        if (!active || completionFiredRef.current) return;
        if (res.status === 'expired') {
          setStatus('expired');
          return;
        }
        if (res.status === 'scanned' && statusRef.current === 'pending') {
          setStatus('scanned');
        }
        if (res.status === 'completed' && res.verified && res.address) {
          completionFiredRef.current = true;
          setStatus('completed');
          await onAuthenticatedRef.current({
            address: res.address,
            provider: res.provider || (res.isEvm ? 'evm' : 'phantom'),
            walletChain: res.walletChain || (res.isEvm ? 'ethereum' : 'solana'),
            isEvm: Boolean(res.isEvm),
            verified: true,
            authMethod: res.authMethod || (res.isEvm ? 'evm_personal_sign' : 'ed25519_sig'),
            verifiedAt: res.verifiedAt,
            sessionToken: res.sessionToken,
            profile: res.profile,
          });
        }
      } catch {
        // Ignore transient polling errors
      }
    };

    const interval = window.setInterval(() => {
      void checkOnce();
    }, 850);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkOnce();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('quenvora_qr_auth');
        bc.onmessage = () => {
          void checkOnce();
        };
      }
    } catch {
      // Ignore BroadcastChannel restriction
    }

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      bc?.close();
    };
  }, [session]);

  const handleCopyQrUrl = async () => {
    const urlToCopy = activeQrUrl || session?.qrUrl;
    if (!urlToCopy) return;
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleVerifyOfflineProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !proofCodeInput.trim()) return;
    setError(null);
    setVerifyingProof(true);
    try {
      const parsed = verifySignedQrProofAgainstSession(
        proofCodeInput,
        session.sessionId,
        session.nonce,
        session.message
      );
      const res = await fetch(
        `/api/auth/qr/session/${encodeURIComponent(session.sessionId)}/complete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nonce: session.nonce,
            message: session.message,
            address: parsed.address,
            signature: parsed.signature,
            provider: parsed.provider,
            walletChain: parsed.walletChain,
            authMethod: parsed.authMethod,
            typedData: parsed.typedData,
            preLoginWhales,
          }),
        }
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Gagal menyimpan sesi bukti QR.');
      }
      const polled = await pollQrAuthSession(session.sessionId, session.pollSecret).catch(() => null);
      completionFiredRef.current = true;
      setStatus('completed');
      await onAuthenticatedRef.current({
        address: polled?.address || parsed.address,
        provider: polled?.provider || parsed.provider,
        walletChain: polled?.walletChain || parsed.walletChain,
        isEvm: polled?.isEvm ?? parsed.isEvm,
        verified: true,
        authMethod: polled?.authMethod || parsed.authMethod,
        verifiedAt: polled?.verifiedAt || new Date().toISOString(),
        sessionToken: polled?.sessionToken,
        profile: polled?.profile,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kode bukti QR tidak valid.');
    } finally {
      setVerifyingProof(false);
    }
  };

  const selectedWalletMeta =
    DIRECT_QR_WALLETS.find((w) => w.id === selectedMobileWallet) ?? DIRECT_QR_WALLETS[0];
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const countdownText = `${mins}:${secs.toString().padStart(2, '0')}`;

  return (
    <div className="rounded-xl border border-[#2DE2B1]/35 bg-[#090D16] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <QrCode className="h-4 w-4 text-[#2DE2B1] shrink-0" />
          <div>
            <h3 className="font-display text-sm font-semibold text-[#F2F6FC]">
              Scan QR Langsung Sign di Wallet &rarr; Otomatis Login Web ini
            </h3>
            <p className="text-[11px] text-slate-400">
              Scan kamera HP langsung membuka aplikasi wallet &amp; memunculkan Sign tanpa layering browser, lalu halaman Chrome ini otomatis masuk.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void generateNewQr()}
          disabled={status === 'loading'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#2DE2B1]/50 hover:text-white disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
          <span>Buat QR Baru</span>
        </button>
      </div>

      {/* Direct Wallet App Launcher Selector (Eliminates mobile browser layering) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-slate-200">
            1. Pilih Aplikasi Wallet HP (Scan Langsung Buka Wallet &amp; Auto-Sign):
          </p>
          <span className="font-mono text-[10px] text-[#2DE2B1]">
            {selectedWalletMeta.id === 'universal'
              ? 'Mode Link Langsung / Scanner Wallet'
              : `Direct App Link · ${selectedWalletMeta.label}`}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {DIRECT_QR_WALLETS.map((w) => {
            const active = selectedMobileWallet === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  setSelectedMobileWallet(w.id);
                  if (w.id === 'solflare') {
                    setTargetChain('solana');
                  } else if (w.id === 'metamask' && targetChain === 'solana') {
                    setTargetChain('base');
                  }
                }}
                className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  active
                    ? 'border-[#2DE2B1]/75 bg-[#2DE2B1]/15 text-[#F2F6FC]'
                    : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span className="text-[11px] font-semibold truncate w-full">{w.label}</span>
                <span className="font-mono text-[9px] text-slate-400 truncate w-full">{w.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Chain Target Selector */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-slate-300">
          2. Target Jaringan Login:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {QR_TARGET_CHAINS.map((c) => {
            const active = targetChain === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setTargetChain(c.id)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#2DE2B1]/70 bg-[#2DE2B1]/15 text-[#2DE2B1]'
                    : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 flex items-start gap-2 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      {/* QR Code Card + Instructions */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-center">
        <div className="sm:col-span-5 flex flex-col items-center gap-2.5">
          <div className="relative flex h-[228px] w-[228px] items-center justify-center rounded-xl border-2 border-[#2DE2B1]/45 bg-[#F2F6FC] p-2.5 shadow-lg">
            {status === 'loading' ? (
              <div className="flex flex-col items-center gap-2 text-[#0B1220]">
                <RefreshCw className="h-6 w-6 animate-spin text-[#7C5CFF]" />
                <span className="text-[11px] font-semibold">Menyiapkan QR...</span>
              </div>
            ) : status === 'expired' ? (
              <div className="flex flex-col items-center gap-2 text-center px-3 text-[#0B1220]">
                <Clock className="h-6 w-6 text-amber-600" />
                <span className="text-xs font-bold">QR Kedaluwarsa</span>
                <button
                  type="button"
                  onClick={() => void generateNewQr()}
                  className="rounded-md bg-[#0B1220] px-3 py-1.5 text-[11px] font-semibold text-[#F2F6FC]"
                >
                  Muat Ulang QR
                </button>
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Login Langsung ${selectedWalletMeta.label}`}
                className="h-full w-full rounded-md object-contain"
              />
            ) : null}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#2DE2B1]" />
            <span>Berlaku: {status === 'expired' ? '0:00' : countdownText}</span>
            <span>·</span>
            <button
              type="button"
              onClick={() => void handleCopyQrUrl()}
              className="inline-flex items-center gap-1 text-[#2DE2B1] hover:underline"
            >
              {copiedUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedUrl ? 'Link Disalin' : 'Salin Link QR'}</span>
            </button>
          </div>
        </div>

        <div className="sm:col-span-7 space-y-3">
          {/* Status Indicator */}
          <div
            className={`rounded-lg border px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${
              status === 'completed'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : status === 'scanned'
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : status === 'expired'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-800 bg-[#0F1623] text-slate-300'
            }`}
          >
            {status === 'completed' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : status === 'scanned' ? (
              <Smartphone className="h-4 w-4 text-cyan-300 shrink-0 animate-pulse" />
            ) : (
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#2DE2B1] shrink-0 ${
                  status !== 'expired' ? 'animate-spin' : ''
                }`}
              />
            )}
            <span className="font-medium">
              {status === 'completed'
                ? 'Tanda tangan terverifikasi! Website di browser ini otomatis masuk...'
                : status === 'scanned'
                ? 'Wallet HP terbaca! Menunggu Anda menyetujui popup Sign otomatis di HP...'
                : status === 'expired'
                ? 'Sesi QR berakhir. Tekan Buat QR Baru untuk menghasilkan tantangan baru.'
                : `Siap discan — mengarahkan langsung ke ${
                    selectedWalletMeta.id === 'universal'
                      ? 'wallet scanner Anda'
                      : `${selectedWalletMeta.label} HP`
                  }...`}
            </span>
          </div>

          <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside">
            <li>
              Scan QR di samping dengan kamera HP — otomatis membuka{' '}
              <span className="font-semibold text-[#2DE2B1]">
                {selectedWalletMeta.id === 'universal' ? 'aplikasi wallet' : selectedWalletMeta.label}
              </span>{' '}
              tanpa mampir ke Chrome HP.
            </li>
            <li>
              Popup <span className="font-mono text-[#2DE2B1]">QuenvoraSignLogin</span> muncul otomatis — tekan{' '}
              <span className="font-semibold text-white">Sign / Setujui</span> (gratis tanpa gas).
            </li>
            <li>
              Begitu disetujui di HP, website yang sedang berjalan di Google Chrome ini{' '}
              <span className="font-semibold text-emerald-300">otomatis langsung login</span> dalam &lt;1 detik.
            </li>
          </ol>

          <div className="rounded-lg border border-white/[0.06] bg-[#0F1623] px-3 py-2 text-[11px] text-slate-400 flex items-start gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[#7C5CFF] shrink-0 mt-0.5" />
            <span>
              Tip: Jika Anda memakai tombol scan kamera di dalam aplikasi wallet (mis. Phantom/OKX/MetaMask), pilih{' '}
              <strong className="text-slate-200">Universal / DApp Scanner</strong> agar scanner wallet langsung membuka sesi sign.
            </span>
          </div>

          {/* Static Cross-Device Proof Code Fallback */}
          <div className="pt-1 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setShowProofInput((p) => !p)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-[#2DE2B1]"
            >
              <KeyRound className="h-3 w-3" />
              <span>
                {showProofInput
                  ? 'Tutup Input Kode Bukti QR'
                  : 'Pakai GitHub Pages lintas-perangkat? Tempel Kode Bukti (QVSIG1) di sini'}
              </span>
            </button>

            {showProofInput && (
              <form onSubmit={handleVerifyOfflineProof} className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={proofCodeInput}
                  onChange={(e) => setProofCodeInput(e.target.value)}
                  placeholder="Tempel kode QVSIG1... dari layar HP Anda"
                  spellCheck={false}
                  autoComplete="off"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-[#2DE2B1] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={verifyingProof || !proofCodeInput.trim().startsWith('QVSIG1.')}
                  className="btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  {verifyingProof ? 'Memverifikasi...' : 'Verifikasi & Masuk'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
