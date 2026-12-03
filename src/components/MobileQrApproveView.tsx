import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import {
  buildDeterministicQrSignMessage,
  buildMultiChainWalletDeepLinks,
  detectInstalledWallets,
  EVM_NETWORK_PARAMS,
  fetchQrAuthSessionPublic,
  initializeNonPhantomProvidersDeferred,
  markQrAuthScanned,
  refreshWalletDiscovery,
  shortenAddress,
  signAndCompleteQrChallenge,
  type DetectedWalletsState,
  type EvmChainKey,
  type EvmWalletType,
  type ExtensionWalletType,
} from '../utils/solanaWallet';
import type { WalletProviderType } from '../types/solana';

interface MobileQrApproveViewProps {
  sessionId: string;
  challengeNonce: string;
  targetChain: string;
  walletHint?: string;
  autoSign?: boolean;
  tsParam?: number;
  onProceedToDashboard: (authResult?: {
    address: string;
    provider: WalletProviderType;
    walletChain: string;
    isEvm: boolean;
    verified: boolean;
    authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
    verifiedAt: string;
  }) => void;
}

const EVM_CHAINS: Array<{ id: EvmChainKey; label: string }> = [
  { id: 'base', label: 'Base' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'bsc', label: 'BNB Chain' },
  { id: 'arbitrum', label: 'Arbitrum' },
  { id: 'polygon', label: 'Polygon' },
  { id: 'avalanche', label: 'Avalanche' },
  { id: 'optimism', label: 'Optimism' },
  { id: 'elysium', label: 'Elysium' },
  { id: 'hyperevm', label: 'HyperEVM' },
  { id: 'ink', label: 'Ink' },
  { id: 'arc', label: 'Arc' },
];

export const MobileQrApproveView: React.FC<MobileQrApproveViewProps> = ({
  sessionId,
  challengeNonce,
  targetChain,
  walletHint,
  autoSign = true,
  tsParam,
  onProceedToDashboard,
}) => {
  const hintLower = (walletHint || '').toLowerCase();
  const chainLower = (targetChain || 'all').toLowerCase();
  const initialIsEvm =
    hintLower === 'metamask' ||
    hintLower === 'coinbase' ||
    hintLower === 'trust' ||
    hintLower === 'okx' ||
    (chainLower !== 'solana' && chainLower !== 'all');

  const [family, setFamily] = useState<'solana' | 'evm'>(initialIsEvm ? 'evm' : 'solana');
  const [evmChain, setEvmChain] = useState<EvmChainKey>(
    chainLower in EVM_NETWORK_PARAMS ? (chainLower as EvmChainKey) : 'base'
  );
  const [signMessageText, setSignMessageText] = useState<string>(() =>
    buildDeterministicQrSignMessage({
      sessionId,
      targetChain: targetChain || 'all',
      nonce: challengeNonce,
      ts: tsParam || Date.now(),
    })
  );
  const [sessionStatus, setSessionStatus] = useState<'loading' | 'ready' | 'expired' | 'completed'>(
    'loading'
  );
  const [detectedWallets, setDetectedWallets] = useState<DetectedWalletsState>(() =>
    detectInstalledWallets()
  );
  const [providersReady, setProvidersReady] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [stepText, setStepText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<{
    address: string;
    provider: WalletProviderType;
    walletChain: string;
    isEvm: boolean;
    authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
    verifiedAt: string;
    proofCode: string;
  } | null>(null);
  const [copiedProof, setCopiedProof] = useState(false);

  const autoSignTriggeredRef = useRef(false);

  const deepLinks = useMemo(() => {
    if (typeof window === 'undefined') return [];
    return buildMultiChainWalletDeepLinks(window.location.href);
  }, []);

  // Discover injected mobile wallet providers cleanly inside Wallet DApp browser
  useEffect(() => {
    refreshWalletDiscovery();
    setDetectedWallets(detectInstalledWallets());
    const cancel = initializeNonPhantomProvidersDeferred(
      (state) => {
        setDetectedWallets(state);
        setProvidersReady(true);
      },
      { initialDelayMs: 60 }
    );
    const fallbackReadyTimer = window.setTimeout(() => {
      setDetectedWallets(refreshWalletDiscovery());
      setProvidersReady(true);
    }, 380);
    return () => {
      cancel();
      window.clearTimeout(fallbackReadyTimer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        let serverExpired = false;
        const pub = await fetchQrAuthSessionPublic(sessionId).catch((err) => {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          if (msg.includes('404') || msg.includes('410') || msg.includes('tidak ditemukan') || msg.includes('kedaluwarsa')) {
            serverExpired = true;
          }
          return null;
        });
        if (!active) return;
        if (serverExpired) {
          setSessionStatus('expired');
          setError('Sesi QR tidak ditemukan atau sudah kedaluwarsa. Muat ulang kode QR di layar Desktop Anda.');
          return;
        }
        if (pub) {
          if (pub.status === 'expired') {
            setSessionStatus('expired');
            setError('Sesi QR telah kedaluwarsa. Muat ulang QR baru pada layar Desktop Anda.');
            return;
          }
          if (pub.status === 'completed') {
            setSessionStatus('completed');
            return;
          }
          if (pub.message) {
            setSignMessageText(pub.message);
          }
        }
        const scanRes = await markQrAuthScanned(sessionId, challengeNonce).catch(() => null);
        if (!active) return;
        if (scanRes?.message) {
          setSignMessageText(scanRes.message);
        }
        setSessionStatus('ready');
      } catch {
        if (active) setSessionStatus('ready');
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [sessionId, challengeNonce]);

  const handleSignSolana = useCallback(
    async (prov: ExtensionWalletType) => {
      setError(null);
      setBusyLabel(`sol:${prov}`);
      try {
        const result = await signAndCompleteQrChallenge({
          sessionId,
          nonce: challengeNonce,
          message: signMessageText,
          family: 'solana',
          solanaProvider: prov,
          onStep: setStepText,
        });
        setCompletedResult(result);
        setSessionStatus('completed');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menandatangani login QR Solana.');
      } finally {
        setBusyLabel(null);
        setStepText(null);
      }
    },
    [sessionId, challengeNonce, signMessageText]
  );

  const handleSignEvm = useCallback(
    async (prov: EvmWalletType) => {
      setError(null);
      setBusyLabel(`evm:${prov}`);
      try {
        const result = await signAndCompleteQrChallenge({
          sessionId,
          nonce: challengeNonce,
          message: signMessageText,
          family: 'evm',
          evmProvider: prov,
          evmChain,
          onStep: setStepText,
        });
        setCompletedResult(result);
        setSessionStatus('completed');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menandatangani login QR EVM.');
      } finally {
        setBusyLabel(null);
        setStepText(null);
      }
    },
    [sessionId, challengeNonce, signMessageText, evmChain]
  );

  // Zero-click Auto-Connect & Auto-Sign when opened inside a Wallet App DApp Browser
  useEffect(() => {
    if (!autoSign || !providersReady || sessionStatus !== 'ready' || autoSignTriggeredRef.current) {
      return;
    }

    const hasSolana = detectedWallets.phantom || detectedWallets.solflare || detectedWallets.bitget;
    const hasEvm = detectedWallets.evmAny;
    if (!hasSolana && !hasEvm) {
      return;
    }

    autoSignTriggeredRef.current = true;

    const wantsSolanaExplicit = chainLower === 'solana' || hintLower === 'solflare';
    const wantsEvmExplicit =
      (chainLower !== 'all' && chainLower !== 'solana') ||
      hintLower === 'metamask' ||
      hintLower === 'coinbase' ||
      hintLower === 'trust' ||
      hintLower === 'okx';

    // Prefer EVM if explicitly requested and available; otherwise prefer Solana when Phantom/Solflare/Bitget Solana is present
    if ((wantsEvmExplicit && hasEvm) || (!hasSolana && hasEvm)) {
      const targetEvmProv: EvmWalletType =
        hintLower === 'metamask' && detectedWallets.metamask
          ? 'metamask'
          : hintLower === 'phantom' && detectedWallets.phantomEvm
          ? 'phantom'
          : hintLower === 'okx' && detectedWallets.okx
          ? 'okx'
          : hintLower === 'coinbase' && detectedWallets.coinbase
          ? 'coinbase'
          : hintLower === 'bitget' && detectedWallets.bitgetEvm
          ? 'bitget'
          : detectedWallets.phantomEvm
          ? 'phantom'
          : detectedWallets.metamask
          ? 'metamask'
          : detectedWallets.okx
          ? 'okx'
          : detectedWallets.coinbase
          ? 'coinbase'
          : detectedWallets.bitgetEvm
          ? 'bitget'
          : 'evm';
      setFamily('evm');
      void handleSignEvm(targetEvmProv);
      return;
    }

    if ((wantsSolanaExplicit && hasSolana) || hasSolana) {
      const targetSolProv: ExtensionWalletType =
        hintLower === 'solflare' && detectedWallets.solflare
          ? 'solflare'
          : hintLower === 'bitget' && detectedWallets.bitget
          ? 'bitget'
          : detectedWallets.phantom
          ? 'phantom'
          : detectedWallets.solflare
          ? 'solflare'
          : 'bitget';
      setFamily('solana');
      void handleSignSolana(targetSolProv);
    }
  }, [
    autoSign,
    providersReady,
    sessionStatus,
    detectedWallets,
    chainLower,
    hintLower,
    handleSignEvm,
    handleSignSolana,
  ]);

  const handleCopyProof = async () => {
    if (!completedResult?.proofCode) return;
    try {
      await navigator.clipboard.writeText(completedResult.proofCode);
      setCopiedProof(true);
      window.setTimeout(() => setCopiedProof(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const hasAnyInjectedWallet =
    detectedWallets.phantom ||
    detectedWallets.solflare ||
    detectedWallets.bitget ||
    detectedWallets.evmAny;

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F2F6FC] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="rounded-xl border border-white/[0.10] bg-[#10192B] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#2DE2B1]/40 bg-[#2DE2B1]/10">
                <QrCode className="h-5 w-5 text-[#2DE2B1]" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold text-[#F2F6FC]">
                  Konfirmasi QR Login Multi-Chain
                </h1>
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  Quenvora · Sesi #{sessionId.slice(0, 8)}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded border border-[#7C5CFF]/40 bg-[#7C5CFF]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-200 shrink-0">
              <ShieldCheck className="h-3 w-3 text-[#2DE2B1]" />
              {(targetChain || 'MULTI').toUpperCase()}
            </span>
          </div>

          {sessionStatus === 'expired' ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                <p>{error || 'Sesi QR sudah kedaluwarsa. Muat ulang kode QR di Desktop.'}</p>
              </div>
              <button
                type="button"
                onClick={() => onProceedToDashboard()}
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Kembali ke Beranda Quenvora
              </button>
            </div>
          ) : completedResult || sessionStatus === 'completed' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/10 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>Berhasil! Website di Chrome Anda Otomatis Login</span>
                </div>
                {completedResult ? (
                  <p className="text-xs text-slate-200 leading-relaxed">
                    Alamat{' '}
                    <span className="font-mono font-semibold text-emerald-200">
                      {shortenAddress(completedResult.address, 6)}
                    </span>{' '}
                    ({completedResult.provider.toUpperCase()} · {completedResult.walletChain.toUpperCase()})
                    sudah terverifikasi. Halaman Quenvora di Google Chrome / Desktop Anda langsung masuk otomatis — Anda boleh menutup jendela wallet ini sekarang.
                  </p>
                ) : (
                  <p className="text-xs text-slate-200 leading-relaxed">
                    Sesi QR ini telah terverifikasi dan aktif di browser Desktop Anda. Anda boleh menutup layar ini.
                  </p>
                )}
              </div>

              {completedResult && (
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-300">
                    Kode Bukti QR (Hanya jika memakai GitHub Pages statis tanpa server):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-[10px] text-[#2DE2B1]">
                      {completedResult.proofCode}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyProof()}
                      className="inline-flex items-center gap-1 rounded border border-[#2DE2B1]/40 bg-[#2DE2B1]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#2DE2B1] shrink-0"
                    >
                      {copiedProof ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedProof ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              )}

              {completedResult && (
                <button
                  type="button"
                  onClick={() =>
                    onProceedToDashboard({
                      ...completedResult,
                      verified: true,
                    })
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2.5 text-xs font-semibold text-slate-300 hover:border-[#2DE2B1]/50 hover:text-white"
                >
                  <span>Opsional: Buka Dashboard di HP Ini Juga</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 flex items-start gap-2 text-xs text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <p className="leading-relaxed">{error}</p>
                </div>
              )}

              {stepText && (
                <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2.5 flex items-center gap-2 text-xs text-cyan-200">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>{stepText}</span>
                </div>
              )}

              {/* If opened inside normal mobile browser without injected wallet, surface direct wallet launchers FIRST */}
              {providersReady && !hasAnyInjectedWallet && (
                <div className="rounded-xl border border-[#7C5CFF]/45 bg-[#121931] p-3.5 space-y-2.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-200">
                    <Smartphone className="h-4 w-4 text-[#2DE2B1] shrink-0" />
                    <span>Buka di Aplikasi Wallet (Auto-Sign):</span>
                  </p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Browser ini belum menyuntikkan provider wallet. Ketuk wallet Anda di bawah untuk langsung memicu tanda tangan &amp; otomatis login di Desktop:
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {deepLinks.map((dl) => (
                      <a
                        key={dl.id}
                        href={dl.href}
                        rel="noopener noreferrer"
                        className="flex items-center justify-between rounded-lg border border-[#7C5CFF]/40 bg-[#090D16] px-2.5 py-2 text-[11px] font-semibold text-slate-100 hover:border-[#2DE2B1]"
                      >
                        <span className="truncate">{dl.name}</span>
                        <ExternalLink className="h-3 w-3 text-[#2DE2B1] shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Network Switch */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFamily('solana');
                    setError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    family === 'solana'
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400'
                  }`}
                >
                  Solana (SOL)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFamily('evm');
                    setError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    family === 'evm'
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400'
                  }`}
                >
                  EVM Multi-Chain
                </button>
              </div>

              {family === 'solana' ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-slate-300">
                    Sign Cepat Solana (jika popup belum muncul, ketuk wallet di bawah):
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {(
                      [
                        { id: 'phantom', label: 'Phantom Wallet' },
                        { id: 'solflare', label: 'Solflare Wallet' },
                        { id: 'bitget', label: 'Bitget Wallet' },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={busyLabel !== null || sessionStatus === 'loading'}
                        onClick={() => void handleSignSolana(w.id)}
                        className="flex items-center justify-between rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-[#2DE2B1]/50 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-[#2DE2B1]" />
                          <span>{busyLabel === `sol:${w.id}` ? 'Menghubungkan & Sign...' : w.label}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-300">Chain EVM Tujuan:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {EVM_CHAINS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setEvmChain(c.id)}
                          className={`rounded border px-2 py-1 text-[11px] font-medium ${
                            evmChain === c.id
                              ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-800 bg-[#090D16] text-slate-400'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {(
                      [
                        { id: 'metamask', label: 'MetaMask / EIP-1193' },
                        { id: 'phantom', label: 'Phantom EVM' },
                        { id: 'okx', label: 'OKX Wallet' },
                        { id: 'coinbase', label: 'Coinbase Wallet' },
                        { id: 'bitget', label: 'Bitget Wallet EVM' },
                        { id: 'evm', label: 'Wallet EVM Lainnya (Trust / Rainbow)' },
                      ] as Array<{ id: EvmWalletType; label: string }>
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={busyLabel !== null || sessionStatus === 'loading'}
                        onClick={() => void handleSignEvm(w.id)}
                        className="flex items-center justify-between rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:border-cyan-400/50 disabled:opacity-50"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-cyan-300" />
                          <span>{busyLabel === `evm:${w.id}` ? 'Menghubungkan & Sign...' : w.label}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {hasAnyInjectedWallet && (
                <div className="border-t border-white/[0.08] pt-3.5 space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                    <Smartphone className="h-3.5 w-3.5 text-[#7C5CFF]" />
                    <span>Ganti ke Aplikasi Wallet Lain:</span>
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {deepLinks.map((dl) => (
                      <a
                        key={dl.id}
                        href={dl.href}
                        rel="noopener noreferrer"
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2 text-[11px] font-medium text-slate-300 hover:border-[#7C5CFF]/60"
                      >
                        <span className="truncate">{dl.name}</span>
                        <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
