import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  KeyRound,
  QrCode,
  RefreshCw,
  ScanLine,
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
  type QrScanMode,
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

const QR_ALL_CHAINS = [
  { id: 'all', label: 'Semua Multi-Chain', family: 'multi' as const },
  { id: 'solana', label: 'Solana', family: 'solana' as const },
  { id: 'ethereum', label: 'Ethereum', family: 'evm' as const },
  { id: 'base', label: 'Base', family: 'evm' as const },
  { id: 'bsc', label: 'BNB Chain', family: 'evm' as const },
  { id: 'arbitrum', label: 'Arbitrum', family: 'evm' as const },
  { id: 'polygon', label: 'Polygon', family: 'evm' as const },
  { id: 'avalanche', label: 'Avalanche', family: 'evm' as const },
  { id: 'optimism', label: 'Optimism', family: 'evm' as const },
  { id: 'elysium', label: 'Elysium', family: 'evm' as const },
  { id: 'hyperevm', label: 'HyperEVM', family: 'evm' as const },
  { id: 'ink', label: 'Ink', family: 'evm' as const },
  { id: 'arc', label: 'Arc', family: 'evm' as const },
] as const;

interface QrWalletConfig {
  id: Exclude<DirectQrWalletId, 'universal'>;
  label: string;
  shortTag: string;
  chainsLabel: string;
  defaultChain: string;
  supportedFamilies: Array<'multi' | 'solana' | 'evm'>;
  accentBorder: string;
  accentBg: string;
  accentText: string;
  scannerTip: string;
}

const WALLET_QR_CONFIGS: QrWalletConfig[] = [
  {
    id: 'okx',
    label: 'OKX Wallet',
    shortTag: 'EVM + SOL',
    chainsLabel: 'ETH · Base · BSC · Arbitrum · Solana',
    defaultChain: 'all',
    supportedFamilies: ['multi', 'evm', 'solana'],
    accentBorder: 'border-cyan-400/50',
    accentBg: 'bg-cyan-500/12',
    accentText: 'text-cyan-200',
    scannerTip: 'Buka aplikasi OKX Wallet → ketuk ikon Scan QR di kanan atas → arahkan ke kode QR.',
  },
  {
    id: 'phantom',
    label: 'Phantom',
    shortTag: 'SOL + EVM',
    chainsLabel: 'Solana · Ethereum · Base · Polygon',
    defaultChain: 'all',
    supportedFamilies: ['multi', 'solana', 'evm'],
    accentBorder: 'border-violet-400/50',
    accentBg: 'bg-violet-500/12',
    accentText: 'text-violet-200',
    scannerTip: 'Buka aplikasi Phantom → ketuk ikon Browser / Scan QR → arahkan ke kode QR.',
  },
  {
    id: 'metamask',
    label: 'MetaMask',
    shortTag: 'EVM Only',
    chainsLabel: 'Ethereum · Base · BSC · Arbitrum · EVM',
    defaultChain: 'base',
    supportedFamilies: ['evm'],
    accentBorder: 'border-amber-400/50',
    accentBg: 'bg-amber-500/12',
    accentText: 'text-amber-200',
    scannerTip: 'Buka aplikasi MetaMask → ketuk ikon Scan QR di pojok kanan atas → arahkan ke kode QR.',
  },
  {
    id: 'bitget',
    label: 'Bitget Wallet',
    shortTag: 'SOL + EVM',
    chainsLabel: 'Solana · BSC · Base · Ethereum',
    defaultChain: 'all',
    supportedFamilies: ['multi', 'solana', 'evm'],
    accentBorder: 'border-teal-400/50',
    accentBg: 'bg-teal-500/12',
    accentText: 'text-teal-200',
    scannerTip: 'Buka Bitget Wallet → ketuk ikon Scan di pojok kanan atas → arahkan ke kode QR.',
  },
  {
    id: 'coinbase',
    label: 'Coinbase Wallet',
    shortTag: 'Base + EVM',
    chainsLabel: 'Base · Ethereum · Arbitrum · Optimism',
    defaultChain: 'base',
    supportedFamilies: ['evm'],
    accentBorder: 'border-blue-400/50',
    accentBg: 'bg-blue-500/12',
    accentText: 'text-blue-200',
    scannerTip: 'Buka Coinbase Wallet → ketuk ikon Scan QR → arahkan ke kode QR.',
  },
  {
    id: 'trust',
    label: 'Trust Wallet',
    shortTag: 'EVM + SOL',
    chainsLabel: 'BSC · Ethereum · Base · Solana',
    defaultChain: 'all',
    supportedFamilies: ['multi', 'evm', 'solana'],
    accentBorder: 'border-sky-400/50',
    accentBg: 'bg-sky-500/12',
    accentText: 'text-sky-200',
    scannerTip: 'Buka Trust Wallet → ketuk ikon Scan di kanan atas → arahkan ke kode QR.',
  },
  {
    id: 'solflare',
    label: 'Solflare',
    shortTag: 'Solana',
    chainsLabel: 'Solana Mainnet',
    defaultChain: 'solana',
    supportedFamilies: ['solana'],
    accentBorder: 'border-yellow-400/50',
    accentBg: 'bg-yellow-500/12',
    accentText: 'text-yellow-200',
    scannerTip: 'Buka aplikasi Solflare → buka tab Browser / Scan QR → arahkan ke kode QR.',
  },
];

export const QrMultiChainConnectPanel: React.FC<QrMultiChainConnectPanelProps> = ({
  preLoginWhales,
  onAuthenticated,
}) => {
  // Step 1: null until user explicitly picks a wallet (e.g. OKX Wallet)
  const [selectedWalletId, setSelectedWalletId] = useState<Exclude<DirectQrWalletId, 'universal'> | null>(null);
  const [targetChain, setTargetChain] = useState<string>('all');
  const [scanMode, setScanMode] = useState<QrScanMode>('wallet_scanner');
  const [session, setSession] = useState<QrAuthSessionCreateResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'pending' | 'scanned' | 'completed' | 'expired'>(
    'idle'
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
  const sessionRequestIdRef = useRef(0);

  const selectedWalletMeta = useMemo(
    () => (selectedWalletId ? WALLET_QR_CONFIGS.find((w) => w.id === selectedWalletId) ?? null : null),
    [selectedWalletId]
  );

  const allowedChainsForWallet = useMemo(() => {
    if (!selectedWalletMeta) return QR_ALL_CHAINS;
    return QR_ALL_CHAINS.filter((c) => selectedWalletMeta.supportedFamilies.includes(c.family));
  }, [selectedWalletMeta]);

  const isPrivateAisDevHost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.location.hostname.toLowerCase().startsWith('ais-dev-');
  }, []);

  const generateQrForWallet = useCallback(
    async (walletId: Exclude<DirectQrWalletId, 'universal'>, chainToUse: string) => {
      const reqId = ++sessionRequestIdRef.current;
      completionFiredRef.current = false;
      setError(null);
      setStatus('loading');
      setQrDataUrl('');
      setSession(null);
      try {
        const created = await createQrAuthSession(chainToUse, walletId);
        if (sessionRequestIdRef.current !== reqId) return;
        setSession(created);
        setStatus('pending');
        setRemainingSec(Math.max(0, Math.round((created.expiresAt - Date.now()) / 1000)));
      } catch (err) {
        if (sessionRequestIdRef.current !== reqId) return;
        setError(err instanceof Error ? err.message : 'Gagal membuat kode QR wallet.');
        setStatus('expired');
      }
    },
    []
  );

  const handleSelectWallet = (wallet: QrWalletConfig) => {
    setSelectedWalletId(wallet.id);
    setTargetChain(wallet.defaultChain);
    setCopiedUrl(false);
    setShowProofInput(false);
    setProofCodeInput('');
    void generateQrForWallet(wallet.id, wallet.defaultChain);
  };

  const handleBackToWalletPicker = () => {
    sessionRequestIdRef.current += 1;
    completionFiredRef.current = false;
    setSelectedWalletId(null);
    setSession(null);
    setQrDataUrl('');
    setStatus('idle');
    setError(null);
  };

  const handleChangeChain = (chainId: string) => {
    if (!selectedWalletId) return;
    setTargetChain(chainId);
    void generateQrForWallet(selectedWalletId, chainId);
  };

  // Compute wallet-differentiated QR URL whenever session, selected wallet, or scanMode changes
  const activeQrUrl = useMemo(() => {
    if (!session?.qrUrl || !selectedWalletId) return '';
    return buildDirectWalletQrUrl(session.qrUrl, selectedWalletId, scanMode);
  }, [session?.qrUrl, selectedWalletId, scanMode]);

  // Render crisp QR image whenever activeQrUrl changes
  useEffect(() => {
    if (!activeQrUrl || status === 'expired' || status === 'idle' || status === 'loading') return;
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
    if (!session || status === 'completed' || status === 'expired' || status === 'idle') return;
    const timer = window.setInterval(() => {
      const secs = Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000));
      setRemainingSec(secs);
      if (secs <= 0) {
        setStatus('expired');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session, status]);

  // Ultra-fast server / BroadcastChannel polling for instant Chrome auto-login
  useEffect(() => {
    if (!session || !selectedWalletId) return;
    let active = true;

    const checkOnce = async () => {
      if (!active || completionFiredRef.current) return;
      if (statusRef.current === 'completed' || statusRef.current === 'expired' || statusRef.current === 'idle') {
        return;
      }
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
  }, [session, selectedWalletId]);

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

  const handleDownloadQrPng = () => {
    if (!qrDataUrl || !selectedWalletMeta) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `quenvora-qr-${selectedWalletMeta.id}-${targetChain || 'multi'}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const countdownText = `${mins}:${secs.toString().padStart(2, '0')}`;

  // STEP 1 VIEW: Wallet Selection FIRST (no QR generated until user picks a wallet)
  if (!selectedWalletMeta) {
    return (
      <div className="rounded-xl border border-[#2DE2B1]/35 bg-[#090D16] p-4 sm:p-5 space-y-4">
        <div className="flex items-start gap-2.5 border-b border-white/[0.08] pb-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2DE2B1]/40 bg-[#2DE2B1]/10">
            <QrCode className="h-4.5 w-4.5 text-[#2DE2B1]" />
          </div>
          <div>
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#F2F6FC]">
              Langkah 1 — Pilih Aplikasi Wallet HP untuk Scan QR
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              <strong className="text-[#2DE2B1]">Khusus untuk scan dari HP</strong> (di laptop tetap gunakan Ekstensi Chrome). Pilih wallet HP yang ingin Anda pakai (misalnya <strong className="text-cyan-200">OKX Wallet</strong>, <strong className="text-violet-200">Phantom</strong>, atau <strong className="text-amber-200">MetaMask</strong>) — QR dapat langsung di-scan atau diunduh sebagai PNG.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {WALLET_QR_CONFIGS.map((wallet) => (
            <button
              key={wallet.id}
              type="button"
              onClick={() => handleSelectWallet(wallet)}
              className="group flex flex-col justify-between gap-2.5 rounded-xl border border-slate-800 bg-[#0F1623] p-3.5 text-left transition-colors hover:border-[#2DE2B1]/60 hover:bg-[#131C2E]"
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div>
                  <span className="text-sm font-semibold text-[#F2F6FC] group-hover:text-white block">
                    {wallet.label}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5 block">
                    {wallet.chainsLabel}
                  </span>
                </div>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0 ${wallet.accentBorder} ${wallet.accentBg} ${wallet.accentText}`}
                >
                  {wallet.shortTag}
                </span>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[11px] font-medium text-[#2DE2B1]">
                <span>Buat QR {wallet.label}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-[#0F1623] px-3.5 py-2.5 text-[11px] text-slate-400 flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-[#2DE2B1] shrink-0 mt-0.5" />
          <span>
            Setiap kode QR hanya berlaku 5 menit untuk satu wallet pilihan Anda. Setelah di-scan dan di-Sign di HP, halaman Chrome ini otomatis langsung login tanpa biaya gas.
          </span>
        </div>
      </div>
    );
  }

  // STEP 2 VIEW: Dedicated QR tailored specifically for the chosen wallet
  return (
    <div className="rounded-xl border border-[#2DE2B1]/35 bg-[#090D16] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] pb-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleBackToWalletPicker}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-[#2DE2B1]/50 hover:text-white shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Ganti Wallet</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm font-semibold text-[#F2F6FC]">
                QR Khusus {selectedWalletMeta.label}
              </h3>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${selectedWalletMeta.accentBorder} ${selectedWalletMeta.accentBg} ${selectedWalletMeta.accentText}`}
              >
                {selectedWalletMeta.shortTag}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {selectedWalletMeta.scannerTip}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Pilih wallet QR"
            value={selectedWalletMeta.id}
            onChange={(e) => {
              const found = WALLET_QR_CONFIGS.find((w) => w.id === e.target.value);
              if (found) handleSelectWallet(found);
            }}
            className="rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-[#2DE2B1] focus:outline-none"
          >
            {WALLET_QR_CONFIGS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void generateQrForWallet(selectedWalletMeta.id, targetChain)}
            disabled={status === 'loading'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#2DE2B1]/50 hover:text-white disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
            <span>Buat QR Baru</span>
          </button>
        </div>
      </div>

      {/* Scan Mode Toggle: Wallet Built-in Scanner vs Phone Camera */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-slate-300">
          Cara Scan yang Anda Pakai di HP:
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setScanMode('wallet_scanner')}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
              scanMode === 'wallet_scanner'
                ? 'border-[#2DE2B1]/75 bg-[#2DE2B1]/15 text-[#F2F6FC]'
                : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <ScanLine className="h-4 w-4 text-[#2DE2B1] shrink-0" />
            <div className="min-w-0">
              <span className="font-semibold block truncate">
                Scan dari Dalam App {selectedWalletMeta.label}
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                Rekomendasi jika pakai tombol Scan di {selectedWalletMeta.label}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('phone_camera')}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
              scanMode === 'phone_camera'
                ? 'border-[#7C5CFF]/75 bg-[#7C5CFF]/15 text-[#F2F6FC]'
                : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Smartphone className="h-4 w-4 text-violet-300 shrink-0" />
            <div className="min-w-0">
              <span className="font-semibold block truncate">
                Scan dari Kamera HP Biasa
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                Universal link untuk membuka app {selectedWalletMeta.label}
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Wallet-Specific Target Chain Selector */}
      {allowedChainsForWallet.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-300">
            Target Jaringan ({selectedWalletMeta.label}):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {allowedChainsForWallet.map((c) => {
              const active = targetChain === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleChangeChain(c.id)}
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
      )}

      {/* Honest Host / Relay Guidance (only when applicable) */}
      {isPrivateAisDevHost && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 flex items-start gap-2 text-[11px] text-amber-100 leading-relaxed">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <p>
            Anda membuka preview privat developer (<span className="font-mono">ais-dev</span>) yang terkunci akun Google. Untuk scan QR dari HP, buka URL aplikasi publik / Shared App URL agar aplikasi wallet di HP dapat mengakses halaman Sign tanpa terhalang login Google.
          </p>
        </div>
      )}

      {session?.staticMode && (
        <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 p-3 flex items-start gap-2 text-[11px] text-cyan-100 leading-relaxed">
          <AlertCircle className="h-4 w-4 text-cyan-300 shrink-0 mt-0.5" />
          <p>
            Mode hosting statis (GitHub Pages) aktif: setelah Sign di <strong className="text-white">{selectedWalletMeta.label}</strong> HP, ketuk <strong className="text-white">Salin Kode Bukti</strong> lalu tempel di kolom <span className="font-mono text-[#2DE2B1]">QVSIG1</span> di bawah untuk login ke browser ini (untuk sync 0-klik otomatis antar perangkat, jalankan melalui server Quenvora).
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 flex items-start gap-2 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      {/* QR Code Card + Instructions (smooth fade-in/slide-up transition per wallet switch) */}
      <div
        key={`${selectedWalletMeta.id}-${scanMode}-${session?.sessionId || 'init'}`}
        className="qv-qr-reveal grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-center"
      >
        <div className="sm:col-span-5 flex flex-col items-center gap-2.5">
          <div className="relative flex h-[228px] w-[228px] items-center justify-center rounded-xl border-2 border-[#2DE2B1]/45 bg-[#F2F6FC] p-2.5 shadow-lg">
            {status === 'loading' ? (
              <div className="flex flex-col items-center gap-2 text-[#0B1220]">
                <RefreshCw className="h-6 w-6 animate-spin text-[#7C5CFF]" />
                <span className="text-[11px] font-semibold">
                  Membuat QR {selectedWalletMeta.label}...
                </span>
              </div>
            ) : status === 'expired' ? (
              <div className="flex flex-col items-center gap-2 text-center px-3 text-[#0B1220]">
                <Clock className="h-6 w-6 text-amber-600" />
                <span className="text-xs font-bold">QR Kedaluwarsa</span>
                <button
                  type="button"
                  onClick={() => void generateQrForWallet(selectedWalletMeta.id, targetChain)}
                  className="rounded-md bg-[#0B1220] px-3 py-1.5 text-[11px] font-semibold text-[#F2F6FC]"
                >
                  Muat Ulang QR
                </button>
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Login ${selectedWalletMeta.label}`}
                className="h-full w-full rounded-md object-contain"
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#2DE2B1]" />
            <span>Berlaku: {status === 'expired' ? '0:00' : countdownText}</span>
            <span>·</span>
            <button
              type="button"
              onClick={() => void handleCopyQrUrl()}
              className="inline-flex items-center gap-1 text-[#2DE2B1] hover:underline"
            >
              {copiedUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedUrl ? 'Link Disalin' : 'Salin Link'}</span>
            </button>
            {qrDataUrl && (
              <>
                <span>·</span>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                >
                  <Download className="h-3 w-3" />
                  <span>Unduh QR (PNG)</span>
                </button>
              </>
            )}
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
                ? `Tanda tangan ${selectedWalletMeta.label} terverifikasi! Website ini otomatis masuk...`
                : status === 'scanned'
                ? `${selectedWalletMeta.label} di HP terbaca! Setujui popup Sign di HP Anda...`
                : status === 'expired'
                ? 'Sesi QR berakhir. Tekan Buat QR Baru untuk menghasilkan tantangan baru.'
                : `Menunggu scan QR dengan ${selectedWalletMeta.label}...`}
            </span>
          </div>

          <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside">
            <li>
              {scanMode === 'wallet_scanner' ? (
                <>
                  Buka aplikasi <span className="font-semibold text-[#2DE2B1]">{selectedWalletMeta.label}</span> di HP, ketuk ikon <span className="font-semibold text-white">Scan QR</span>, lalu arahkan ke kode QR di samping.
                </>
              ) : (
                <>
                  Scan kode QR di samping dengan <span className="font-semibold text-white">Kamera HP</span> — otomatis membuka aplikasi <span className="font-semibold text-[#2DE2B1]">{selectedWalletMeta.label}</span>.
                </>
              )}
            </li>
            <li>
              Popup <span className="font-mono text-[#2DE2B1]">QuenvoraSignLogin</span> muncul di {selectedWalletMeta.label} — ketuk <span className="font-semibold text-white">Sign / Konfirmasi</span> (gratis tanpa biaya gas).
            </li>
            <li>
              Setelah disetujui di HP, halaman Quenvora di browser ini{' '}
              <span className="font-semibold text-emerald-300">otomatis langsung masuk</span>.
            </li>
          </ol>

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

            {(showProofInput || Boolean(session?.staticMode)) && (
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
