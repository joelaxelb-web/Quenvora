import React, { useEffect, useMemo, useState } from 'react';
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
  EVM_NETWORK_PARAMS,
  fetchQrAuthSessionPublic,
  markQrAuthScanned,
  shortenAddress,
  signAndCompleteQrChallenge,
  type EvmChainKey,
  type EvmWalletType,
  type ExtensionWalletType,
} from '../utils/solanaWallet';
import type { WalletProviderType } from '../types/solana';

interface MobileQrApproveViewProps {
  sessionId: string;
  challengeNonce: string;
  targetChain: string;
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
  tsParam,
  onProceedToDashboard,
}) => {
  const initialIsEvm =
    Boolean(targetChain) &&
    targetChain.toLowerCase() !== 'solana' &&
    targetChain.toLowerCase() !== 'all';
  const [family, setFamily] = useState<'solana' | 'evm'>(initialIsEvm ? 'evm' : 'solana');
  const [evmChain, setEvmChain] = useState<EvmChainKey>(
    targetChain && targetChain.toLowerCase() in EVM_NETWORK_PARAMS
      ? (targetChain.toLowerCase() as EvmChainKey)
      : 'base'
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

  const deepLinks = useMemo(() => {
    if (typeof window === 'undefined') return [];
    return buildMultiChainWalletDeepLinks(window.location.href);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const pub = await fetchQrAuthSessionPublic(sessionId).catch(() => null);
        if (!active) return;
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

  const handleSignSolana = async (prov: ExtensionWalletType) => {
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
  };

  const handleSignEvm = async (prov: EvmWalletType) => {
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
  };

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
          ) : completedResult ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/10 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>Wallet Terverifikasi via QR!</span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Alamat{' '}
                  <span className="font-mono font-semibold text-emerald-200">
                    {shortenAddress(completedResult.address, 6)}
                  </span>{' '}
                  ({completedResult.provider.toUpperCase()} · {completedResult.walletChain.toUpperCase()})
                  telah terhubung dan otomatis masuk ke layar Desktop Anda.
                </p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-slate-300">
                  Kode Bukti QR (Khusus Lintas-Perangkat Mode Statis GitHub):
                </p>
                <p className="text-[11px] text-slate-400">
                  Jika Desktop tidak otomatis berpindah dalam 3 detik (saat memakai hosting statis tanpa server), salin &amp; tempel kode terverifikasi berikut ke kolom Kode Bukti di Desktop:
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

              <button
                type="button"
                onClick={() =>
                  onProceedToDashboard({
                    ...completedResult,
                    verified: true,
                  })
                }
                className="btn-primary w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold"
              >
                <span>Buka Dashboard di Perangkat Ini</span>
                <ArrowRight className="h-4 w-4" />
              </button>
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
                    Pilih Wallet Solana di Browser Wallet Ini:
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
                          <span>{busyLabel === `sol:${w.id}` ? 'Menghubungkan...' : w.label}</span>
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
                          <span>{busyLabel === `evm:${w.id}` ? 'Menghubungkan...' : w.label}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Deep link launcher if opened in mobile Safari/Chrome without injected wallet */}
              <div className="border-t border-white/[0.08] pt-3.5 space-y-2">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                  <Smartphone className="h-3.5 w-3.5 text-[#7C5CFF]" />
                  <span>Scan pakai Kamera HP? Buka Langsung di App Wallet:</span>
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {deepLinks.map((dl) => (
                    <a
                      key={dl.id}
                      href={dl.href}
                      rel="noopener noreferrer"
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2 text-[11px] font-medium text-slate-200 hover:border-[#7C5CFF]/60"
                    >
                      <span className="truncate">{dl.name}</span>
                      <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
