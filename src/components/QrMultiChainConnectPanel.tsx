import React, { useCallback, useEffect, useState } from 'react';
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
  createQrAuthSession,
  pollQrAuthSession,
  verifySignedQrProofAgainstSession,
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

const COMPATIBLE_MOBILE_WALLETS = [
  'Phantom',
  'MetaMask',
  'OKX Wallet',
  'Coinbase Wallet',
  'Trust Wallet',
  'Bitget Wallet',
  'Solflare',
];

export const QrMultiChainConnectPanel: React.FC<QrMultiChainConnectPanelProps> = ({
  preLoginWhales,
  onAuthenticated,
}) => {
  const [targetChain, setTargetChain] = useState<string>('all');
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

  const completionFiredRef = React.useRef(false);

  const generateNewQr = useCallback(async (chainOverride?: string) => {
    const chainToUse = chainOverride ?? targetChain;
    completionFiredRef.current = false;
    setError(null);
    setStatus('loading');
    setQrDataUrl('');
    try {
      const created = await createQrAuthSession(chainToUse, 'multi');
      const pngUrl = await QRCode.toDataURL(created.qrUrl, {
        width: 248,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0B1220',
          light: '#F2F6FC',
        },
      });
      if (!pngUrl.startsWith('data:image/png;base64,')) {
        throw new Error('Output QR tidak valid.');
      }
      setSession(created);
      setQrDataUrl(pngUrl);
      setStatus('pending');
      setRemainingSec(Math.max(0, Math.round((created.expiresAt - Date.now()) / 1000)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat kode QR Multi-Chain.');
      setStatus('expired');
    }
  }, [targetChain]);

  useEffect(() => {
    void generateNewQr(targetChain);
  }, [targetChain, generateNewQr]);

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

  // Poll server / BroadcastChannel for real-time completion
  useEffect(() => {
    if (!session || status === 'completed' || status === 'expired') return;
    let active = true;

    const checkOnce = async () => {
      if (!active || completionFiredRef.current) return;
      try {
        const res = await pollQrAuthSession(session.sessionId, session.pollSecret);
        if (!active || completionFiredRef.current) return;
        if (res.status === 'expired') {
          setStatus('expired');
          return;
        }
        if (res.status === 'scanned' && status === 'pending') {
          setStatus('scanned');
        }
        if (res.status === 'completed' && res.verified && res.address) {
          completionFiredRef.current = true;
          setStatus('completed');
          await onAuthenticated({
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
    }, 2000);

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
      bc?.close();
    };
  }, [session, status, onAuthenticated]);

  const handleCopyQrUrl = async () => {
    if (!session?.qrUrl) return;
    try {
      await navigator.clipboard.writeText(session.qrUrl);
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
      // Complete session locally/server via standard QR complete endpoint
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
      await onAuthenticated({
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
              Scan QR untuk Login Wallet Multi-Chain (HP &rarr; Web)
            </h3>
            <p className="text-[11px] text-slate-400">
              Scan menggunakan Kamera HP atau Scanner Wallet (Phantom, MetaMask, OKX, Trust, Coinbase, Bitget, Solflare)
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

      {/* Chain Target Selector */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-slate-300">
          Filter Jaringan Tujuan (Opsional · Mendukung Multi-Chain):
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
                alt="QR Login Wallet Multi-Chain Quenvora"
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
              <RefreshCw className={`h-3.5 w-3.5 text-[#2DE2B1] shrink-0 ${status !== 'expired' ? 'animate-spin' : ''}`} />
            )}
            <span className="font-medium">
              {status === 'completed'
                ? 'Wallet HP terverifikasi! Memasuki Dashboard...'
                : status === 'scanned'
                ? 'QR terbaca di HP! Silakan konfirmasi tanda tangan di aplikasi wallet HP Anda.'
                : status === 'expired'
                ? 'Sesi QR berakhir. Tekan Buat QR Baru untuk menghasilkan tantangan baru.'
                : 'Menunggu scan QR dari kamera atau aplikasi wallet di HP...'}
            </span>
          </div>

          <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside">
            <li>Arahkan kamera HP atau scanner browser wallet ke kode QR di samping.</li>
            <li>Pilih jaringan (Solana atau EVM Multi-Chain) &amp; setujui tanda tangan <span className="font-mono text-[#2DE2B1]">QuenvoraSignLogin</span> (gratis tanpa gas).</li>
            <li>Layar ini otomatis terhubung privat tanpa perlu mengetik alamat manual.</li>
          </ol>

          <div className="space-y-1.5 pt-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-[#7C5CFF]" />
              <span>Kompatibel di semua wallet mobile utama:</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {COMPATIBLE_MOBILE_WALLETS.map((name) => (
                <span
                  key={name}
                  className="rounded border border-slate-800 bg-[#0F1623] px-2 py-0.5 text-[10px] font-medium text-slate-300"
                >
                  {name}
                </span>
              ))}
            </div>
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
