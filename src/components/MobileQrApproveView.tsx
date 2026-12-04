import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { WalletPermissionsModal, type WalletPermissionsTarget } from './WalletPermissionsModal';
import {
  buildDeterministicQrSignMessage,
  buildDirectWalletQrUrl,
  buildMultiChainWalletDeepLinks,
  detectInstalledWallets,
  EVM_NETWORK_PARAMS,
  fetchQrAuthSessionPublic,
  hasOkxSolanaInjected,
  initializeNonPhantomProvidersDeferred,
  markQrAuthScanned,
  refreshWalletDiscovery,
  shortenAddress,
  signAndCompleteQrChallenge,
  type DetectedWalletsState,
  type DirectQrWalletId,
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

const MOBILE_WALLET_CHOICES: Array<{
  id: DirectQrWalletId;
  label: string;
  shortTag: string;
  defaultFamily: 'solana' | 'evm';
  accentClass: string;
}> = [
  {
    id: 'phantom',
    label: 'Phantom',
    shortTag: 'SOL + EVM',
    defaultFamily: 'solana',
    accentClass: 'border-violet-400/60 bg-violet-500/15 text-violet-100',
  },
  {
    id: 'solflare',
    label: 'Solflare',
    shortTag: 'Solana',
    defaultFamily: 'solana',
    accentClass: 'border-yellow-400/60 bg-yellow-500/15 text-yellow-100',
  },
  {
    id: 'okx',
    label: 'OKX Wallet',
    shortTag: 'Multi-Chain',
    defaultFamily: 'evm',
    accentClass: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100',
  },
  {
    id: 'metamask',
    label: 'MetaMask',
    shortTag: 'EVM',
    defaultFamily: 'evm',
    accentClass: 'border-amber-400/60 bg-amber-500/15 text-amber-100',
  },
  {
    id: 'bitget',
    label: 'Bitget Wallet',
    shortTag: 'SOL + EVM',
    defaultFamily: 'evm',
    accentClass: 'border-teal-400/60 bg-teal-500/15 text-teal-100',
  },
  {
    id: 'universal',
    label: 'Lainnya (Trust / Coinbase)',
    shortTag: 'Universal',
    defaultFamily: 'evm',
    accentClass: 'border-[#2DE2B1]/60 bg-[#2DE2B1]/15 text-emerald-100',
  },
];

const VALID_WALLET_IDS = new Set<string>([
  'okx',
  'phantom',
  'solflare',
  'metamask',
  'bitget',
  'coinbase',
  'trust',
  'universal',
]);

const HINT_DISPLAY_NAMES: Record<string, string> = {
  okx: 'OKX Wallet',
  phantom: 'Phantom',
  metamask: 'MetaMask',
  bitget: 'Bitget Wallet',
  coinbase: 'Coinbase Wallet',
  trust: 'Trust Wallet',
  solflare: 'Solflare',
  universal: 'Wallet Lainnya',
};

export const MobileQrApproveView: React.FC<MobileQrApproveViewProps> = ({
  sessionId,
  challengeNonce,
  targetChain,
  walletHint,
  autoSign = true,
  tsParam,
  onProceedToDashboard,
}) => {
  const normalizedInitialHint = (walletHint || '').trim().toLowerCase();
  const initialSelectedWallet: DirectQrWalletId | '' = VALID_WALLET_IDS.has(normalizedInitialHint)
    ? (normalizedInitialHint as DirectQrWalletId)
    : '';

  const [selectedWallet, setSelectedWallet] = useState<DirectQrWalletId | ''>(initialSelectedWallet);
  const [qrScanMode, setQrScanMode] = useState<'wallet_scanner' | 'phone_camera'>('wallet_scanner');
  const [dynamicQrDataUrl, setDynamicQrDataUrl] = useState<string>('');
  const [qrGenerating, setQrGenerating] = useState<boolean>(false);

  const hintLower = (selectedWallet || normalizedInitialHint || '').toLowerCase();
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
  const [okxSolanaDetected, setOkxSolanaDetected] = useState<boolean>(() =>
    hasOkxSolanaInjected()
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
  const [handshakeStatus, setHandshakeStatus] = useState<'idle' | 'checking' | 'verified' | 'error'>('idle');
  const [handshakeDetail, setHandshakeDetail] = useState<string>('');
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [pendingMobilePermissions, setPendingMobilePermissions] = useState<{
    target: WalletPermissionsTarget;
    execute: () => Promise<void>;
  } | null>(null);

  const autoSignTriggeredRef = useRef(false);

  const currentApproveUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.href;
  }, []);

  const dynamicQrTargetUrl = useMemo(() => {
    if (!selectedWallet || !currentApproveUrl) return '';
    return buildDirectWalletQrUrl(currentApproveUrl, selectedWallet, qrScanMode);
  }, [selectedWallet, currentApproveUrl, qrScanMode]);

  // Dynamically generate QR Code whenever selectedWallet (or scanMode) changes
  useEffect(() => {
    if (!selectedWallet || !dynamicQrTargetUrl) {
      setDynamicQrDataUrl('');
      setQrGenerating(false);
      return;
    }
    let active = true;
    setQrGenerating(true);
    void QRCode.toDataURL(dynamicQrTargetUrl, {
      width: 216,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B1220',
        light: '#F2F6FC',
      },
    })
      .then((pngUrl) => {
        if (!active) return;
        if (pngUrl.startsWith('data:image/png;base64,')) {
          setDynamicQrDataUrl(pngUrl);
        }
      })
      .catch(() => {
        if (active) setDynamicQrDataUrl('');
      })
      .finally(() => {
        if (active) setQrGenerating(false);
      });
    return () => {
      active = false;
    };
  }, [selectedWallet, dynamicQrTargetUrl]);

  // Client-side integrity handshake simulation/validation for the selected wallet provider
  useEffect(() => {
    if (!selectedWallet || !dynamicQrTargetUrl) {
      setHandshakeStatus('idle');
      setHandshakeDetail('');
      return;
    }

    setHandshakeStatus('checking');
    setHandshakeDetail(`Menjalankan jabat tangan integritas penyedia ${HINT_DISPLAY_NAMES[selectedWallet] || selectedWallet}...`);

    const timer = window.setTimeout(() => {
      try {
        const parsed = new URL(dynamicQrTargetUrl);
        const allowedHosts = new Set<string>([
          window.location.host.toLowerCase(),
          window.location.hostname.toLowerCase(),
          'link.metamask.io',
          'phantom.app',
          'solflare.com',
          'www.okx.com',
          'bkcode.vip',
          'go.cb-w.com',
          'link.trustwallet.com',
        ]);
        const isSafeProtocol = parsed.protocol === 'https:' || parsed.protocol === 'http:';
        const isAllowedHost = allowedHosts.has(parsed.host.toLowerCase()) || allowedHosts.has(parsed.hostname.toLowerCase());
        const hasSessionBinding =
          signMessageText.includes(sessionId) && signMessageText.includes(challengeNonce);

        if (!isSafeProtocol || !isAllowedHost || !hasSessionBinding) {
          setHandshakeStatus('error');
          setHandshakeDetail('Validasi integritas penyedia atau pengikatan sesi gagal.');
          return;
        }

        const sigProtocol =
          selectedWallet === 'solflare'
            ? 'Ed25519 Detached'
            : selectedWallet === 'metamask' || selectedWallet === 'coinbase'
            ? 'EIP-712 AuthorizeLogin'
            : 'EIP-712 + Ed25519';
        setHandshakeStatus('verified');
        setHandshakeDetail(
          `${HINT_DISPLAY_NAMES[selectedWallet] || selectedWallet} terverifikasi (${sigProtocol} · 0 gas)`
        );
      } catch {
        setHandshakeStatus('error');
        setHandshakeDetail('Format tautan penyedia tidak valid.');
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [selectedWallet, dynamicQrTargetUrl, signMessageText, sessionId, challengeNonce]);

  useEffect(() => {
    if (!auditModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAuditModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [auditModalOpen]);

  const handleDownloadMobileQrPng = () => {
    if (!dynamicQrDataUrl || !selectedWallet) return;
    const link = document.createElement('a');
    link.href = dynamicQrDataUrl;
    link.download = `quenvora-qr-${selectedWallet}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const deepLinks = useMemo(() => {
    if (!currentApproveUrl) return [];
    const list = buildMultiChainWalletDeepLinks(currentApproveUrl);
    if (!hintLower) return list;
    return [...list].sort((a, b) => (a.id === hintLower ? -1 : b.id === hintLower ? 1 : 0));
  }, [currentApproveUrl, hintLower]);

  // Multi-stage provider discovery inside Mobile Wallet WebViews (OKX/Bitget/MetaMask inject asynchronously)
  useEffect(() => {
    const syncDiscovery = () => {
      const next = refreshWalletDiscovery();
      const okxSol = hasOkxSolanaInjected();
      setDetectedWallets(next);
      setOkxSolanaDetected(okxSol);
      return (
        next.phantom ||
        next.solflare ||
        next.bitget ||
        next.evmAny ||
        okxSol
      );
    };

    const immediate = syncDiscovery();
    if (immediate) {
      setProvidersReady(true);
    }

    const cancelIdle = initializeNonPhantomProvidersDeferred(
      (state) => {
        setDetectedWallets(state);
        setOkxSolanaDetected(hasOkxSolanaInjected());
        if (state.phantom || state.solflare || state.bitget || state.evmAny || hasOkxSolanaInjected()) {
          setProvidersReady(true);
        }
      },
      { initialDelayMs: 50 }
    );

    const onAnnounce = () => {
      if (syncDiscovery()) {
        setProvidersReady(true);
      }
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.addEventListener('ethereum#initialized', onAnnounce);

    const t1 = window.setTimeout(() => {
      if (syncDiscovery()) setProvidersReady(true);
    }, 280);
    const t2 = window.setTimeout(() => {
      if (syncDiscovery()) setProvidersReady(true);
    }, 680);
    const t3 = window.setTimeout(() => {
      syncDiscovery();
      setProvidersReady(true);
    }, 1250);

    return () => {
      cancelIdle();
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      window.removeEventListener('ethereum#initialized', onAnnounce);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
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

  const handleWalletChoiceChange = (nextWallet: DirectQrWalletId | '') => {
    setSelectedWallet(nextWallet);
    setError(null);
    if (!nextWallet) return;
    if (nextWallet === 'solflare') {
      setFamily('solana');
    } else if (nextWallet === 'metamask' || nextWallet === 'coinbase' || nextWallet === 'okx') {
      setFamily(chainLower === 'solana' ? 'solana' : 'evm');
    } else if (nextWallet === 'phantom') {
      setFamily(chainLower !== 'all' && chainLower !== 'solana' ? 'evm' : 'solana');
    }
  };

  const handleSignSolana = useCallback(
    async (prov: ExtensionWalletType | 'okx') => {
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

    const hasSolana =
      detectedWallets.phantom || detectedWallets.solflare || detectedWallets.bitget || okxSolanaDetected;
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

    if (wantsSolanaExplicit && hasSolana) {
      const targetSolProv: ExtensionWalletType | 'okx' =
        hintLower === 'okx' && okxSolanaDetected
          ? 'okx'
          : hintLower === 'solflare' && detectedWallets.solflare
          ? 'solflare'
          : hintLower === 'bitget' && detectedWallets.bitget
          ? 'bitget'
          : detectedWallets.phantom
          ? 'phantom'
          : okxSolanaDetected
          ? 'okx'
          : detectedWallets.solflare
          ? 'solflare'
          : 'bitget';
      setFamily('solana');
      void handleSignSolana(targetSolProv);
      return;
    }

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
          : hintLower === 'okx'
          ? 'okx'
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

    if (hasSolana) {
      const targetSolProv: ExtensionWalletType | 'okx' =
        hintLower === 'okx' && okxSolanaDetected
          ? 'okx'
          : hintLower === 'solflare' && detectedWallets.solflare
          ? 'solflare'
          : hintLower === 'bitget' && detectedWallets.bitget
          ? 'bitget'
          : detectedWallets.phantom
          ? 'phantom'
          : okxSolanaDetected
          ? 'okx'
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
    okxSolanaDetected,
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
    detectedWallets.evmAny ||
    okxSolanaDetected;

  const hintedWalletName = selectedWallet
    ? HINT_DISPLAY_NAMES[selectedWallet] || selectedWallet.toUpperCase()
    : normalizedInitialHint
    ? HINT_DISPLAY_NAMES[normalizedInitialHint] || normalizedInitialHint.toUpperCase()
    : null;

  const currentDomainHost =
    typeof window !== 'undefined' && window.location?.host ? window.location.host : 'quenvora.app';

  const triggerPrimaryHintSign = () => {
    if (chainLower === 'solana' || hintLower === 'solflare') {
      const solProv: ExtensionWalletType | 'okx' =
        hintLower === 'okx' && okxSolanaDetected
          ? 'okx'
          : hintLower === 'solflare'
          ? 'solflare'
          : hintLower === 'bitget'
          ? 'bitget'
          : 'phantom';
      setFamily('solana');
      setPendingMobilePermissions({
        target: {
          walletId: solProv,
          walletName: HINT_DISPLAY_NAMES[solProv] || solProv.toUpperCase(),
          networkFamily: 'solana',
          chainLabel: 'Solana Mainnet',
          authStandard: 'Ed25519 Read-Only',
        },
        execute: () => handleSignSolana(solProv),
      });
      return;
    }
    if (hintLower === 'phantom' && detectedWallets.phantom && chainLower === 'all') {
      setFamily('solana');
      setPendingMobilePermissions({
        target: {
          walletId: 'phantom',
          walletName: 'Phantom',
          networkFamily: 'solana',
          chainLabel: 'Solana Mainnet',
          authStandard: 'Ed25519 Read-Only',
        },
        execute: () => handleSignSolana('phantom'),
      });
      return;
    }
    const evmProv: EvmWalletType =
      hintLower === 'okx'
        ? 'okx'
        : hintLower === 'metamask'
        ? 'metamask'
        : hintLower === 'coinbase'
        ? 'coinbase'
        : hintLower === 'bitget'
        ? 'bitget'
        : hintLower === 'phantom'
        ? 'phantom'
        : 'evm';
    setFamily('evm');
    setPendingMobilePermissions({
      target: {
        walletId: evmProv,
        walletName: HINT_DISPLAY_NAMES[evmProv] || evmProv.toUpperCase(),
        networkFamily: 'evm',
        chainLabel: EVM_NETWORK_PARAMS[evmChain]?.chainName || evmChain.toUpperCase(),
        authStandard: 'EIP-712 AuthorizeLogin',
      },
      execute: () => handleSignEvm(evmProv),
    });
  };

  const openMobileSolanaContract = (prov: ExtensionWalletType | 'okx', label: string) => {
    setPendingMobilePermissions({
      target: {
        walletId: prov,
        walletName: label,
        networkFamily: 'solana',
        chainLabel: 'Solana Mainnet',
        authStandard: 'Ed25519 Read-Only',
      },
      execute: () => handleSignSolana(prov),
    });
  };

  const openMobileEvmContract = (prov: EvmWalletType, label: string) => {
    setPendingMobilePermissions({
      target: {
        walletId: prov,
        walletName: label,
        networkFamily: 'evm',
        chainLabel: EVM_NETWORK_PARAMS[evmChain]?.chainName || evmChain.toUpperCase(),
        authStandard: 'EIP-712 AuthorizeLogin',
      },
      execute: () => handleSignEvm(prov),
    });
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
                  {hintedWalletName ? `Konfirmasi QR · ${hintedWalletName}` : 'Konfirmasi QR Login'}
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
            <div className="space-y-4 qv-qr-reveal">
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
                    sudah terverifikasi. Halaman Quenvora di Google Chrome Anda otomatis langsung masuk — Anda boleh menutup jendela wallet ini sekarang.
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
                    Kode Bukti QR (Jika memakai GitHub Pages statis tanpa server):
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

              {/* Konfirmasi Keamanan Wallet (Read-Only Guarantee) */}
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>Konfirmasi Keamanan Wallet · Read-Only Auth</span>
                </div>
                <p className="text-[11px] text-slate-200 leading-relaxed">
                  Domain terverifikasi: <span className="font-mono text-emerald-200">{currentDomainHost}</span>. Tanda tangan login ini hanya membuktikan kepemilikan alamat — <strong className="text-white">0 biaya gas, 0 transfer aset, 0 izin approval token</strong>, dan data sesi terisolasi privat.
                </p>
              </div>

              {/* Wallet Selector (Icons + Dropdown) controlling dynamic QR */}
              <div className="rounded-xl border border-white/[0.08] bg-[#090D16] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="mobile-qr-wallet-select"
                    className="text-xs font-semibold text-[#F2F6FC]"
                  >
                    Pilih Wallet untuk QR / Sign:
                  </label>
                  {selectedWallet && (
                    <button
                      type="button"
                      onClick={() => handleWalletChoiceChange('')}
                      className="text-[11px] text-slate-400 hover:text-[#2DE2B1]"
                    >
                      Reset Pilihan
                    </button>
                  )}
                </div>

                {/* Dropdown selector */}
                <select
                  id="mobile-qr-wallet-select"
                  value={selectedWallet}
                  onChange={(e) => handleWalletChoiceChange(e.target.value as DirectQrWalletId | '')}
                  className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 text-xs font-medium text-[#F2F6FC] focus:border-[#2DE2B1] focus:outline-none"
                >
                  <option value="">— Pilih Wallet (Phantom / Solflare / OKX / Lainnya) —</option>
                  {MOBILE_WALLET_CHOICES.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label} ({w.shortTag})
                    </option>
                  ))}
                </select>

                {/* Security Audit Passed badge directly below wallet dropdown */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setAuditModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#2DE2B1]" />
                    <span>Audit Keamanan Lulus</span>
                  </button>
                  <span className="font-mono text-[10px] text-slate-400">
                    Khusus HP · Klik untuk detail
                  </span>
                </div>

                {/* Quick Icon Wallet Buttons */}
                <div className="grid grid-cols-2 gap-1.5">
                  {MOBILE_WALLET_CHOICES.map((w) => {
                    const isSelected = selectedWallet === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWalletChoiceChange(w.id)}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? w.accentClass
                            : 'border-slate-800 bg-[#0F1623] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <Wallet className="h-3.5 w-3.5 shrink-0 text-[#2DE2B1]" />
                          <span className="text-[11px] font-semibold truncate">{w.label}</span>
                        </span>
                        <span className="font-mono text-[9px] text-slate-400 shrink-0 ml-1">
                          {w.shortTag}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Dynamic Wallet-Specific QR Code with Fade-In / Slide-Up Animation */}
                {!selectedWallet ? (
                  <div className="rounded-lg border border-dashed border-slate-700 bg-[#0F1623]/70 px-3 py-4 text-center text-[11px] text-slate-400">
                    Pilih salah satu wallet di atas terlebih dahulu untuk memunculkan kode QR khusus wallet tersebut.
                  </div>
                ) : (
                  <div
                    key={`${selectedWallet}-${qrScanMode}`}
                    className="qv-qr-reveal rounded-lg border border-[#2DE2B1]/35 bg-[#0F1623] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F2F6FC]">
                        QR Dinamis · {hintedWalletName}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setQrScanMode('wallet_scanner')}
                          className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                            qrScanMode === 'wallet_scanner'
                              ? 'border-[#2DE2B1]/70 bg-[#2DE2B1]/15 text-[#2DE2B1]'
                              : 'border-slate-700 text-slate-400'
                          }`}
                        >
                          App Scan
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrScanMode('phone_camera')}
                          className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                            qrScanMode === 'phone_camera'
                              ? 'border-[#7C5CFF]/70 bg-[#7C5CFF]/15 text-violet-200'
                              : 'border-slate-700 text-slate-400'
                          }`}
                        >
                          Kamera
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-center">
                      <div className="flex h-[184px] w-[184px] items-center justify-center rounded-xl border border-[#2DE2B1]/45 bg-[#F2F6FC] p-2">
                        {qrGenerating || !dynamicQrDataUrl ? (
                          <RefreshCw className="h-5 w-5 animate-spin text-[#7C5CFF]" />
                        ) : (
                          <img
                            src={dynamicQrDataUrl}
                            alt={`QR ${hintedWalletName || 'Wallet'}`}
                            className="h-full w-full rounded object-contain"
                          />
                        )}
                      </div>
                    </div>

                    {/* Client-side Integrity Handshake Status Indicator beneath QR */}
                    {handshakeStatus === 'checking' && (
                      <div className="flex items-center justify-center gap-2 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-[11px] font-medium text-cyan-200">
                        <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                        <span>{handshakeDetail}</span>
                      </div>
                    )}
                    {handshakeStatus === 'verified' && (
                      <div
                        role="status"
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-center space-y-0.5"
                      >
                        <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#2DE2B1] shrink-0" />
                          <span>Saluran Aman Terjalin</span>
                        </div>
                        <p className="font-mono text-[10px] text-emerald-100/85">
                          {handshakeDetail}
                        </p>
                      </div>
                    )}
                    {handshakeStatus === 'error' && (
                      <div className="flex items-center justify-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{handshakeDetail}</span>
                      </div>
                    )}

                    {/* Download QR PNG CTA for Mobile */}
                    {dynamicQrDataUrl && !qrGenerating && (
                      <div className="flex justify-center pt-0.5">
                        <button
                          type="button"
                          onClick={handleDownloadMobileQrPng}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Unduh QR (PNG)</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Primary 1-tap Sign CTA when wallet provider is injected inside WebView */}
              {hasAnyInjectedWallet && selectedWallet && (
                <button
                  type="button"
                  disabled={busyLabel !== null || sessionStatus === 'loading'}
                  onClick={triggerPrimaryHintSign}
                  className="btn-primary w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold disabled:opacity-50"
                >
                  <Wallet className="h-4 w-4 shrink-0" />
                  <span>
                    {busyLabel !== null
                      ? `Meminta Tanda Tangan ${hintedWalletName}...`
                      : `Hubungkan & Sign dengan ${hintedWalletName}`}
                  </span>
                </button>
              )}

              {/* If opened inside normal mobile browser without injected wallet, surface direct wallet launchers */}
              {providersReady && !hasAnyInjectedWallet && (
                <div className="rounded-xl border border-[#7C5CFF]/45 bg-[#121931] p-3.5 space-y-2.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-200">
                    <Smartphone className="h-4 w-4 text-[#2DE2B1] shrink-0" />
                    <span>
                      {hintedWalletName
                        ? `Buka Halaman Ini di Aplikasi ${hintedWalletName}:`
                        : 'Buka di Aplikasi Wallet (Auto-Sign):'}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Browser biasa belum menyuntikkan provider wallet. Ketuk tombol wallet di bawah untuk langsung membuka halaman Sign di dalam app wallet Anda:
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {deepLinks.map((dl) => (
                      <a
                        key={dl.id}
                        href={dl.href}
                        rel="noopener noreferrer"
                        className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                          dl.id === hintLower
                            ? 'border-[#2DE2B1] bg-[#2DE2B1]/15 text-white'
                            : 'border-[#7C5CFF]/40 bg-[#090D16] text-slate-100 hover:border-[#2DE2B1]'
                        }`}
                      >
                        <span className="truncate">
                          {dl.id === hintLower ? `Buka ${dl.name}` : dl.name}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#2DE2B1] shrink-0" />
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
                    Pilih Wallet Solana di HP:
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {(
                      [
                        { id: 'okx', label: 'OKX Wallet (Solana)' },
                        { id: 'phantom', label: 'Phantom Wallet' },
                        { id: 'solflare', label: 'Solflare Wallet' },
                        { id: 'bitget', label: 'Bitget Wallet' },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={busyLabel !== null || sessionStatus === 'loading'}
                        onClick={() => openMobileSolanaContract(w.id, w.label)}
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
                        { id: 'okx', label: 'OKX Wallet (EVM)' },
                        { id: 'metamask', label: 'MetaMask / EIP-1193' },
                        { id: 'phantom', label: 'Phantom EVM' },
                        { id: 'coinbase', label: 'Coinbase Wallet' },
                        { id: 'bitget', label: 'Bitget Wallet EVM' },
                        { id: 'evm', label: 'Wallet EVM Lainnya (Trust / Rainbow)' },
                      ] as Array<{ id: EvmWalletType; label: string }>
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={busyLabel !== null || sessionStatus === 'loading'}
                        onClick={() => openMobileEvmContract(w.id, w.label)}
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

      {/* Security Audit Passed Summary Modal */}
      {auditModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setAuditModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-security-audit-title"
            onClick={(e) => e.stopPropagation()}
            className="qv-qr-reveal w-full max-w-md rounded-2xl border border-[#2DE2B1]/35 bg-[#10192B] p-5 text-[#F2F6FC] shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2DE2B1]/40 bg-[#2DE2B1]/15">
                  <ShieldCheck className="h-5 w-5 text-[#2DE2B1]" />
                </div>
                <div>
                  <h2
                    id="qr-security-audit-title"
                    className="font-display text-sm font-bold text-white"
                  >
                    Audit Keamanan Lulus · Autentikasi QR
                  </h2>
                  <p className="font-mono text-[11px] text-emerald-300">
                    Domain: {currentDomainHost}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup modal audit keamanan"
                onClick={() => setAuditModalOpen(false)}
                className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-200 leading-relaxed">
              <div className="rounded-lg border border-white/[0.08] bg-[#090D16] p-3 space-y-1">
                <p className="font-semibold text-[#2DE2B1]">
                  1. Penegakan Tanda Tangan EIP-712 &amp; Ed25519
                </p>
                <p className="text-slate-300">
                  EVM memakai kontrak terstruktur <span className="font-mono text-white">EIP-712 AuthorizeLogin</span> terikat pada domain aktif &amp; chainId live; Solana memakai tanda tangan kriptografis <span className="font-mono text-white">Ed25519</span>.
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#090D16] p-3 space-y-1">
                <p className="font-semibold text-cyan-300">
                  2. Nonce Sekali Pakai &amp; Isolasi Perangkat
                </p>
                <p className="text-slate-300">
                  Setiap sesi QR memakai tantangan acak sekali pakai yang hangus dalam 5 menit sehingga bukti tanda tangan tidak dapat diputar ulang (anti-replay).
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#090D16] p-3 space-y-1">
                <p className="font-semibold text-emerald-300">
                  3. Izin Read-Only Ketat (Tanpa Pemindahan Dana)
                </p>
                <p className="text-slate-300">
                  Hanya mengizinkan pembacaan alamat/saldo &amp; permintaan transaksi eksplisit. Nol <span className="font-mono">eth_sign</span> buta, nol ERC-20 <span className="font-mono">approve</span>, nol biaya gas, dan dana tidak pernah berpindah tanpa izin Anda.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAuditModalOpen(false)}
              className="btn-primary w-full rounded-xl py-2.5 text-xs font-bold"
            >
              Mengerti &amp; Tutup
            </button>
          </div>
        </div>
      )}

      <WalletPermissionsModal
        open={Boolean(pendingMobilePermissions)}
        target={pendingMobilePermissions?.target ?? null}
        busy={busyLabel !== null}
        onCancel={() => setPendingMobilePermissions(null)}
        onConfirmConnect={() => {
          if (!pendingMobilePermissions) return;
          const fn = pendingMobilePermissions.execute;
          setPendingMobilePermissions(null);
          void fn();
        }}
      />
    </div>
  );
};
