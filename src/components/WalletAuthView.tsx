import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  KeyRound,
  Link2,
  Monitor,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { WalletPermissionsModal, type WalletPermissionsTarget } from './WalletPermissionsModal';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  connectAndAuthenticateEvmWallet,
  connectAndAuthenticateWallet,
  connectAndAuthenticateWalletOnChain,
  deleteSavedWalletRecord,
  detectInstalledWallets,
  detectPhantomInstalledOnly,
  EVM_NETWORK_PARAMS,
  EvmWalletPartialConnectError,
  fetchSavedWalletsRegistry,
  getPumpFunChainMeta,
  getWalletEnvironmentDiagnostics,
  initializeNonPhantomProvidersDeferred,
  isValidEvmAddress,
  isValidSupportedAddress,
  prefetchAuthNonce,
  refreshWalletDiscovery,
  scheduleIdleWork,
  shortenAddress,
  subscribeWalletDetection,
  updateSavedWalletLabel,
  WalletPartialConnectError,
  type DetectedWalletsState,
  type EvmChainKey,
  type EvmWalletType,
  type ExtensionWalletType,
} from '../utils/solanaWallet';
import type {
  FollowedWhaleProfile,
  SavedWalletLoginRecord,
  WalletProfileState,
  WalletProviderType,
} from '../types/solana';

interface WalletAuthViewProps {
  onAuthenticated: (payload: {
    address: string;
    provider: WalletProviderType;
    walletChain?: string;
    isEvm?: boolean;
    verified: boolean;
    authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
    onChainVerified?: boolean;
    onChainTxSignature?: string;
    signature?: string;
    verifiedAt?: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  }) => Promise<void>;
  preLoginWhales?: FollowedWhaleProfile[];
  initialError?: string | null;
  nonPhantomReady?: boolean;
}

const QrMultiChainConnectPanel = React.lazy(() =>
  import('./QrMultiChainConnectPanel').then((m) => ({ default: m.QrMultiChainConnectPanel }))
);

class QrPanelErrorBoundary extends React.Component<
  { children: React.ReactNode; onResetNetwork?: () => void },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode; onResetNetwork?: () => void }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err?.message || 'Gagal memuat modul QR Login.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-2.5">
          <p className="font-semibold">Panel QR Multi-Chain mengalami gangguan sementara</p>
          <p className="text-amber-200/90">{this.state.message}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950"
            >
              Muat Ulang Panel QR
            </button>
            {this.props.onResetNetwork && (
              <button
                type="button"
                onClick={this.props.onResetNetwork}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200"
              >
                Kembali ke Koneksi Ekstensi
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const EVM_CHAIN_CHOICES: Array<{ id: EvmChainKey; label: string; symbol: string }> = [
  { id: 'base', label: 'Base', symbol: 'ETH' },
  { id: 'ethereum', label: 'Ethereum', symbol: 'ETH' },
  { id: 'bsc', label: 'BNB Chain', symbol: 'BNB' },
  { id: 'arbitrum', label: 'Arbitrum', symbol: 'ETH' },
  { id: 'polygon', label: 'Polygon', symbol: 'POL' },
  { id: 'avalanche', label: 'Avalanche', symbol: 'AVAX' },
  { id: 'optimism', label: 'Optimism', symbol: 'ETH' },
  { id: 'elysium', label: 'Elysium', symbol: 'LAVA' },
  { id: 'hyperevm', label: 'HyperEVM', symbol: 'HYPE' },
  { id: 'ink', label: 'Ink', symbol: 'ETH' },
  { id: 'arc', label: 'Arc', symbol: 'ARC' },
];

export const WalletAuthView: React.FC<WalletAuthViewProps> = ({
  onAuthenticated,
  preLoginWhales,
  initialError,
  nonPhantomReady = false,
}) => {
  const [installed, setInstalled] = useState<DetectedWalletsState>(() => {
    const fast = detectPhantomInstalledOnly();
    return {
      phantom: fast.phantom,
      solflare: false,
      bitget: false,
      metamask: false,
      okx: false,
      coinbase: false,
      phantomEvm: fast.phantomEvm,
      bitgetEvm: false,
      evmAny: fast.phantomEvm,
    };
  });
  const [networkFamily, setNetworkFamily] = useState<'solana' | 'evm' | 'qr'>('solana');
  const [selectedEvmChain, setSelectedEvmChain] = useState<EvmChainKey>('base');
  const [authMode, setAuthMode] = useState<'onchain_tx' | 'ed25519_sig'>('ed25519_sig');
  const [manualAddress, setManualAddress] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<WalletProviderType | null>('phantom');
  const [loadingProvider, setLoadingProvider] = useState<WalletProviderType | null>(null);
  const loadingProviderRef = React.useRef<WalletProviderType | null>(null);
  loadingProviderRef.current = loadingProvider;
  const [authStepText, setAuthStepText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [partialConnect, setPartialConnect] = useState<{
    address: string;
    provider: WalletProviderType;
    walletChain?: string;
    isEvm?: boolean;
  } | null>(null);

  // Saved Wallets Registry (all wallet addresses that have logged in before, never auto-connected)
  const [savedWallets, setSavedWallets] = useState<SavedWalletLoginRecord[]>([]);
  const [savedWalletsLoading, setSavedWalletsLoading] = useState(true);
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [busySavedAddress, setBusySavedAddress] = useState<string | null>(null);
  const [pendingPermissions, setPendingPermissions] = useState<{
    target: WalletPermissionsTarget;
    execute: () => Promise<void>;
  } | null>(null);

  const envDiagnostics = React.useMemo(() => getWalletEnvironmentDiagnostics(), []);
  const anyExtensionMissing =
    networkFamily === 'qr'
      ? false
      : networkFamily === 'solana'
      ? !installed.phantom || !installed.solflare || !installed.bitget
      : !installed.metamask &&
        !installed.phantomEvm &&
        !installed.bitgetEvm &&
        !installed.okx &&
        !installed.coinbase &&
        !installed.evmAny;

  const updateInstalledIfChanged = useCallback((next: DetectedWalletsState) => {
    React.startTransition(() => {
      setInstalled((prev) => {
        if (
          prev.phantom === next.phantom &&
          prev.solflare === next.solflare &&
          prev.bitget === next.bitget &&
          prev.metamask === next.metamask &&
          prev.okx === next.okx &&
          prev.coinbase === next.coinbase &&
          prev.phantomEvm === next.phantomEvm &&
          prev.bitgetEvm === next.bitgetEvm &&
          prev.evmAny === next.evmAny
        ) {
          return prev;
        }
        return next;
      });
    });
  }, []);

  const loadSavedRegistry = useCallback(async () => {
    setSavedWalletsLoading(true);
    try {
      const list = await fetchSavedWalletsRegistry();
      React.startTransition(() => {
        setSavedWallets(list);
      });
    } catch {
      // Non-blocking registry load
    } finally {
      setSavedWalletsLoading(false);
    }
  }, []);

  useEffect(() => {
    const cancelIdleRegistry = scheduleIdleWork(
      () => {
        void loadSavedRegistry();
        void prefetchAuthNonce();
      },
      { delayMs: 80, timeoutMs: 350 }
    );
    return cancelIdleRegistry;
  }, [loadSavedRegistry]);

  useEffect(() => {
    if (initialError !== undefined) {
      setError(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    // Immediate zero-block Phantom check only (never touches non-Phantom extensions synchronously)
    const fast = detectPhantomInstalledOnly();
    React.startTransition(() => {
      setInstalled((prev) =>
        prev.phantom === fast.phantom && prev.phantomEvm === fast.phantomEvm
          ? prev
          : {
              ...prev,
              phantom: prev.phantom || fast.phantom,
              phantomEvm: prev.phantomEvm || fast.phantomEvm,
              evmAny: prev.evmAny || fast.phantomEvm,
            }
      );
    });

    let active = true;
    let unsubscribeDetection: (() => void) | null = null;
    const cancelDeferredInit = initializeNonPhantomProvidersDeferred(
      (fullState) => {
        if (!active || loadingProviderRef.current !== null) return;
        updateInstalledIfChanged(fullState);
        if (!unsubscribeDetection) {
          unsubscribeDetection = subscribeWalletDetection(() => {
            if (!active || loadingProviderRef.current !== null) return;
            updateInstalledIfChanged(detectInstalledWallets());
          });
        }
      },
      { initialDelayMs: nonPhantomReady ? 40 : 180 }
    );

    return () => {
      active = false;
      cancelDeferredInit();
      unsubscribeDetection?.();
    };
  }, [nonPhantomReady, updateInstalledIfChanged]);

  const [detectRefreshing, setDetectRefreshing] = useState(false);

  const handleRefreshDetection = () => {
    setError(null);
    setPartialConnect(null);
    setLoadingProvider(null);
    setAuthStepText(null);
    setDetectRefreshing(true);
    setInstalled(refreshWalletDiscovery());
    void loadSavedRegistry();
    window.setTimeout(() => {
      setDetectRefreshing(false);
    }, 650);
  };

  const handleExtensionAuth = async (
    provider: ExtensionWalletType,
    overrideMode?: 'onchain_tx' | 'ed25519_sig'
  ) => {
    const modeToUse = overrideMode ?? authMode;
    setError(null);
    setPartialConnect(null);
    setSelectedProvider(provider);
    setLoadingProvider(provider);

    const displayLabel =
      provider === 'phantom'
        ? 'Phantom'
        : provider === 'bitget'
        ? 'Bitget Wallet'
        : 'Solflare';

    setAuthStepText(
      modeToUse === 'onchain_tx'
        ? `Menghubungkan ${displayLabel} & menyiapkan tanda tangan transaksi on-chain...`
        : `Menghubungkan ${displayLabel} & menyiapkan tanda tangan Ed25519 off-chain...`
    );

    try {
      if (modeToUse === 'onchain_tx') {
        const auth = await connectAndAuthenticateWalletOnChain(provider, {
          preLoginWhales,
          onStep: (step) => setAuthStepText(step),
        });
        setAuthStepText('Membuka dashboard portofolio terverifikasi on-chain...');
        await onAuthenticated({
          address: auth.address,
          provider,
          walletChain: 'solana',
          isEvm: false,
          verified: auth.verified,
          authMethod: 'onchain_tx',
          onChainVerified: auth.onChainVerified,
          onChainTxSignature: auth.onChainTxSignature,
          signature: auth.onChainTxSignature,
          verifiedAt: auth.verifiedAt,
          sessionToken: auth.sessionToken,
          profile: auth.profile,
        });
      } else {
        const auth = await connectAndAuthenticateWallet(provider, {
          preLoginWhales,
          onStep: (step) => setAuthStepText(step),
        });
        setAuthStepText('Membuka dashboard portofolio...');
        await onAuthenticated({
          address: auth.address,
          provider,
          walletChain: 'solana',
          isEvm: false,
          verified: auth.verified,
          authMethod: 'ed25519_sig',
          onChainVerified: false,
          signature: auth.signature,
          verifiedAt: auth.verifiedAt,
          sessionToken: auth.sessionToken,
          profile: auth.profile,
        });
      }
      void loadSavedRegistry();
    } catch (err) {
      if (err instanceof WalletPartialConnectError && err.connectedAddress) {
        setPartialConnect({
          address: err.connectedAddress,
          provider: err.providerType,
          walletChain: 'solana',
          isEvm: false,
        });
        setManualAddress(err.connectedAddress);
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal melakukan autentikasi wallet Solana.'
      );
    } finally {
      setLoadingProvider(null);
      setAuthStepText(null);
    }
  };

  const handleEvmExtensionAuth = async (
    provider: EvmWalletType,
    overrideChain?: EvmChainKey
  ) => {
    const chainToUse = overrideChain ?? selectedEvmChain;
    setError(null);
    setPartialConnect(null);
    setSelectedProvider(provider);
    setLoadingProvider(provider);

    const netLabel = EVM_NETWORK_PARAMS[chainToUse]?.chainName || chainToUse.toUpperCase();
    setAuthStepText(`Menghubungkan wallet EVM (${netLabel}) & menyiapkan EIP-712 QuenvoraSignLogin...`);

    try {
      const auth = await connectAndAuthenticateEvmWallet(provider, {
        targetChain: chainToUse,
        preLoginWhales,
        onStep: (step) => setAuthStepText(step),
      });
      setAuthStepText(`Membuka dashboard portofolio ${netLabel}...`);
      await onAuthenticated({
        address: auth.address,
        provider: auth.provider,
        walletChain: auth.walletChain,
        isEvm: true,
        verified: auth.verified,
        authMethod: auth.authMethod,
        onChainVerified: false,
        signature: auth.signature,
        verifiedAt: auth.verifiedAt,
        sessionToken: auth.sessionToken,
        profile: auth.profile,
      });
      void loadSavedRegistry();
    } catch (err) {
      if (err instanceof EvmWalletPartialConnectError && err.connectedAddress) {
        setPartialConnect({
          address: err.connectedAddress,
          provider: err.providerType,
          walletChain: err.walletChain,
          isEvm: true,
        });
        setManualAddress(err.connectedAddress);
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal melakukan autentikasi wallet EVM Multi-Chain.'
      );
    } finally {
      setLoadingProvider(null);
      setAuthStepText(null);
    }
  };

  const getPassiveConnectedAddress = useCallback(
    (family: 'solana' | 'evm', providerId: string): string | null => {
      if (typeof window === 'undefined') return null;
      try {
        if (family === 'solana') {
          const w = window as unknown as {
            phantom?: { solana?: { isConnected?: boolean; publicKey?: { toString(): string } } };
            solflare?: { isConnected?: boolean; publicKey?: { toString(): string } };
            bitgetWallet?: { solana?: { isConnected?: boolean; publicKey?: { toString(): string } } };
            bitkeep?: { solana?: { isConnected?: boolean; publicKey?: { toString(): string } } };
            solana?: { isConnected?: boolean; publicKey?: { toString(): string } };
          };
          const cand =
            providerId === 'phantom'
              ? w.phantom?.solana
              : providerId === 'solflare'
              ? w.solflare
              : w.bitgetWallet?.solana ?? w.bitkeep?.solana ?? w.solana;
          const pk = cand?.publicKey?.toString();
          return pk && pk.length >= 32 ? pk : null;
        }
        const w = window as unknown as {
          ethereum?: { selectedAddress?: string | null };
          okxwallet?: { selectedAddress?: string | null };
          phantom?: { ethereum?: { selectedAddress?: string | null } };
          coinbaseWalletExtension?: { selectedAddress?: string | null };
          bitgetWallet?: { ethereum?: { selectedAddress?: string | null } };
        };
        const evmCand =
          providerId === 'okx'
            ? w.okxwallet
            : providerId === 'phantom'
            ? w.phantom?.ethereum
            : providerId === 'coinbase'
            ? w.coinbaseWalletExtension
            : providerId === 'bitget'
            ? w.bitgetWallet?.ethereum
            : w.ethereum;
        const addr = evmCand?.selectedAddress;
        return typeof addr === 'string' && addr.startsWith('0x') && addr.length === 42 ? addr : null;
      } catch {
        return null;
      }
    },
    []
  );

  const openSolanaPermissions = (
    provider: ExtensionWalletType,
    overrideMode?: 'onchain_tx' | 'ed25519_sig'
  ) => {
    const modeToUse = overrideMode ?? authMode;
    const displayLabel =
      provider === 'phantom'
        ? 'Phantom'
        : provider === 'bitget'
        ? 'Bitget Wallet'
        : 'Solflare';
    setError(null);
    setPartialConnect(null);
    setSelectedProvider(provider);
    void prefetchAuthNonce();
    setPendingPermissions({
      target: {
        walletId: provider,
        walletName: displayLabel,
        networkFamily: 'solana',
        chainLabel: 'Solana Mainnet',
        authStandard: modeToUse === 'onchain_tx' ? 'On-Chain Memo' : 'Ed25519 Read-Only',
        passiveAddress: getPassiveConnectedAddress('solana', provider),
      },
      execute: () => handleExtensionAuth(provider, modeToUse),
    });
  };

  const openEvmPermissions = (provider: EvmWalletType, overrideChain?: EvmChainKey) => {
    const chainToUse = overrideChain ?? selectedEvmChain;
    const netLabel = EVM_NETWORK_PARAMS[chainToUse]?.chainName || chainToUse.toUpperCase();
    const displayNames: Record<EvmWalletType, string> = {
      metamask: 'MetaMask',
      okx: 'OKX Wallet',
      coinbase: 'Coinbase Wallet',
      phantom: 'Phantom',
      bitget: 'Bitget Wallet',
      evm: 'Browser Web3',
    };
    setError(null);
    setPartialConnect(null);
    setSelectedProvider(provider);
    void prefetchAuthNonce();
    setPendingPermissions({
      target: {
        walletId: provider,
        walletName: displayNames[provider] || 'Browser Web3',
        networkFamily: 'evm',
        chainLabel: netLabel,
        authStandard: 'EIP-712 AuthorizeLogin',
        passiveAddress: getPassiveConnectedAddress('evm', provider),
      },
      execute: () => handleEvmExtensionAuth(provider, chainToUse),
    });
  };

  const handleConfirmPermissions = () => {
    if (!pendingPermissions) return;
    const fn = pendingPermissions.execute;
    setPendingPermissions(null);
    void fn();
  };

  const handleContinueDetectedAddress = async () => {
    if (!partialConnect) return;
    setError(null);
    setLoadingProvider(partialConnect.provider);
    setAuthStepText(
      partialConnect.isEvm
        ? `Memuat portofolio EVM (${(partialConnect.walletChain || 'base').toUpperCase()})...`
        : 'Memuat portofolio alamat terdeteksi dari Solana Mainnet...'
    );
    try {
      await onAuthenticated({
        address: partialConnect.address,
        provider: partialConnect.provider,
        walletChain: partialConnect.walletChain,
        isEvm: partialConnect.isEvm,
        verified: false,
        authMethod: 'manual',
        onChainVerified: false,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data wallet dari jaringan RPC.'
      );
    } finally {
      setLoadingProvider(null);
      setAuthStepText(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPartialConnect(null);
    const trimmed = manualAddress.trim();
    if (!isValidSupportedAddress(trimmed)) {
      setError(
        'Format alamat wallet tidak valid. Masukkan Base58 Solana (32-byte) atau alamat EVM Multi-Chain (0x...).'
      );
      return;
    }

    const isEvm = isValidEvmAddress(trimmed);
    const targetChain = isEvm ? selectedEvmChain : 'solana';

    setLoadingProvider('manual');
    setAuthStepText(
      isEvm
        ? `Memverifikasi alamat EVM (${targetChain.toUpperCase()}) & mengambil saldo on-chain...`
        : 'Memverifikasi alamat Solana & mengambil portofolio on-chain...'
    );
    try {
      await onAuthenticated({
        address: trimmed,
        provider: 'manual',
        walletChain: targetChain,
        isEvm,
        verified: false,
        authMethod: 'manual',
        onChainVerified: false,
      });
      void loadSavedRegistry();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data wallet dari jaringan RPC.'
      );
    } finally {
      setLoadingProvider(null);
      setAuthStepText(null);
    }
  };

  const handleReconnectSavedWallet = async (rec: SavedWalletLoginRecord) => {
    const isEvmRec =
      isValidEvmAddress(rec.address) ||
      rec.provider === 'metamask' ||
      rec.provider === 'okx' ||
      rec.provider === 'coinbase' ||
      rec.provider === 'evm';
    const chain = (rec.walletChain || (isEvmRec ? 'base' : 'solana')) as EvmChainKey;

    if (rec.provider === 'manual') {
      setManualAddress(rec.address);
      if (isEvmRec) {
        setNetworkFamily('evm');
        if (chain in EVM_NETWORK_PARAMS) setSelectedEvmChain(chain);
      } else {
        setNetworkFamily('solana');
      }
      setLoadingProvider('manual');
      setAuthStepText(`Memuat ulang alamat tersimpan ${shortenAddress(rec.address, 5)}...`);
      try {
        await onAuthenticated({
          address: rec.address,
          provider: 'manual',
          walletChain: chain,
          isEvm: isEvmRec,
          verified: false,
          authMethod: 'manual',
          onChainVerified: false,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membuka alamat wallet tersimpan.');
      } finally {
        setLoadingProvider(null);
        setAuthStepText(null);
      }
      return;
    }

    if (isEvmRec) {
      setNetworkFamily('evm');
      if (chain in EVM_NETWORK_PARAMS) setSelectedEvmChain(chain);
      openEvmPermissions(rec.provider as EvmWalletType, chain);
      return;
    }

    setNetworkFamily('solana');
    const preferredMode = authMode === 'onchain_tx' ? 'onchain_tx' : 'ed25519_sig';
    openSolanaPermissions(rec.provider as ExtensionWalletType, preferredMode);
  };

  const handleSaveLabel = async (address: string) => {
    setBusySavedAddress(address);
    try {
      const updated = await updateSavedWalletLabel(address, editingLabel.trim());
      setSavedWallets(updated);
      setEditingAddress(null);
      setEditingLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui label wallet.');
    } finally {
      setBusySavedAddress(null);
    }
  };

  const handleDeleteSaved = async (address: string) => {
    setBusySavedAddress(address);
    try {
      const updated = await deleteSavedWalletRecord(address);
      setSavedWallets(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus catatan wallet.');
    } finally {
      setBusySavedAddress(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 py-8 lg:py-12 space-y-6">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Value Proposition & Multi-Chain / Auto-Disconnect Security */}
        <div className="lg:col-span-4 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium tracking-wide text-[#2DE2B1]">
              Multi-Chain (Solana, Base, ETH, BSC, HyperEVM)
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-medium tracking-tight text-[#F2F6FC] [text-wrap:balance]">
              Hubungkan Wallet Multi-Chain Secara Sadar &amp; Terverifikasi
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              Tidak ada wallet dummy atau koneksi otomatis saat masuk ke web. Pilih jaringan Solana (Phantom, Bitget, Solflare) atau EVM Multi-Chain (MetaMask, Phantom EVM, Bitget, OKX, Coinbase) dan konfirmasi tanda tangan.
            </p>
          </div>

          <div className="border-t border-white/10 pt-5 space-y-4">
            <h2 className="text-xs font-semibold tracking-wide text-slate-300">
              Keamanan &amp; Penyimpanan Wallet
            </h2>
            <div className="space-y-3.5 text-sm">
              <div className="flex items-start gap-3">
                <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2DE2B1]" />
                <div>
                  <p className="font-medium text-slate-200">1. QuenvoraSignLogin (EIP-712 &amp; Ed25519)</p>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Mendukung login Phantom via tanda tangan terstruktur <span className="font-mono text-slate-300">EIP-712 (eth_signTypedData_v4)</span>, Solana Ed25519 / Memo On-Chain, serta <span className="font-mono text-slate-300">personal_sign</span> lintas Base, Ethereum, BSC, HyperEVM &amp; Ink — gratis tanpa gas.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#7C5CFF]" />
                <div>
                  <p className="font-medium text-slate-200">2. Sesi Tetap Aktif (Tanpa Auto-Disconnect)</p>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Koneksi wallet tidak akan pernah diputus otomatis saat inaktif. Wallet tetap terhubung dengan aman sampai Anda menekan tombol <span className="text-slate-200 font-medium">Putuskan Wallet</span> secara manual.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2DE2B1]" />
                <div>
                  <p className="font-medium text-slate-200">3. Privasi Terisolasi Ketat Antar-Pengguna</p>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Setiap sesi login terenkripsi &amp; terisolasi penuh. Alamat wallet, aktivitas, dan riwayat login Anda bersifat privat hanya untuk perangkat &amp; sesi Anda—tidak pernah terlihat oleh pengunjung lain.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Multi-Chain Wallet Connect Cards */}
        <div className="lg:col-span-8 space-y-6">
          <div className="rounded-xl border border-white/[0.10] bg-[#10192B] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-[#F2F6FC]">
                    Pilih Jaringan, Ekstensi &amp; Tanda Tangan Wallet
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#090D16] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                    {envDiagnostics.isMobile ? (
                      <>
                        <Smartphone className="h-3 w-3 text-[#2DE2B1]" />
                        <span>Perangkat: HP / Mobile</span>
                      </>
                    ) : (
                      <>
                        <Monitor className="h-3 w-3 text-cyan-300" />
                        <span>Laptop Chrome · Ekstensi Utama</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {envDiagnostics.isMobile
                    ? 'Khusus HP: Gunakan Scan QR / App Wallet HP (OKX, Phantom, Solflare, MetaMask). Laptop tetap memakai Ekstensi Chrome.'
                    : 'Laptop memakai Ekstensi Wallet Chrome (Solana & EVM) dengan kontrak izin EIP-712/Ed25519. Tab QR disediakan khusus untuk scan dari HP.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshDetection}
                disabled={detectRefreshing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-75 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${detectRefreshing ? 'animate-spin' : ''}`} />
                <span>{detectRefreshing ? 'Mendeteksi Ulang...' : 'Refresh & Deteksi Ulang'}</span>
              </button>
            </div>

            {/* Primary Wallet Spotlight: Phantom (EIP-712 QuenvoraSignLogin + Solana Ed25519) */}
            <div className="rounded-xl border border-[#7C5CFF]/45 bg-[#121931] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#7C5CFF]/20 border border-[#7C5CFF]/40">
                  <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
                    <path
                      fill="#AB9FF2"
                      d="M16 3C8.82 3 3 8.82 3 16c0 5.09 2.93 9.5 7.21 11.63.65.32 1.44.04 1.72-.63.16-.38.48-.89.94-.89.49 0 .79.51.96.89.29.66 1.09.94 1.74.61 1.44-.74 2.75-1.76 3.84-2.99.45-.5 1.18-.5 1.63 0 .45.5 1.18.5 1.63 0C26.47 21.6 29 18.96 29 16c0-7.18-5.82-13-13-13zm-3.5 13a1.75 1.75 0 110-3.5 1.75 1.75 0 010 3.5zm7 0a1.75 1.75 0 110-3.5 1.75 1.75 0 010 3.5z"
                    />
                  </svg>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-bold text-[#F2F6FC]">
                      Phantom Wallet
                    </h3>
                    <span className="font-mono text-[11px] font-medium text-[#2DE2B1]">
                      · QuenvoraSignLogin EIP-712
                    </span>
                    {(installed.phantom || installed.phantomEvm) && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#2DE2B1]">
                        <CheckCircle2 className="h-3 w-3" />
                        Terdeteksi
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Login privat terverifikasi EIP-712 (<span className="font-mono text-[#2DE2B1]">QuenvoraSignLogin</span>) atau Solana Ed25519 tanpa gas &amp; tanpa auto-putus.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loadingProvider !== null}
                  onMouseEnter={() => void prefetchAuthNonce()}
                  onClick={() => {
                    setNetworkFamily('evm');
                    openEvmPermissions('phantom', selectedEvmChain);
                  }}
                  className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs disabled:opacity-50 whitespace-nowrap"
                >
                  <span>
                    {loadingProvider === 'phantom' && networkFamily === 'evm'
                      ? 'Menghubungkan...'
                      : `Phantom EIP-712 (${selectedEvmChain.toUpperCase()})`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={loadingProvider !== null}
                  onMouseEnter={() => void prefetchAuthNonce()}
                  onClick={() => {
                    setNetworkFamily('solana');
                    openSolanaPermissions('phantom', 'ed25519_sig');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#7C5CFF]/50 bg-[#7C5CFF]/15 px-3.5 py-2 text-xs font-semibold text-violet-100 hover:bg-[#7C5CFF]/25 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <span>
                    {loadingProvider === 'phantom' && networkFamily === 'solana'
                      ? 'Menghubungkan...'
                      : 'Phantom Solana'}
                  </span>
                </button>
                {envDiagnostics.isMobile && (
                  <button
                    type="button"
                    onClick={() => {
                      setNetworkFamily('qr');
                      setError(null);
                      setPartialConnect(null);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      networkFamily === 'qr'
                        ? 'border-[#2DE2B1] bg-[#2DE2B1]/15 text-[#2DE2B1]'
                        : 'border-[#2DE2B1]/45 bg-[#2DE2B1]/10 text-[#2DE2B1] hover:bg-[#2DE2B1]/20'
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Login QR HP</span>
                  </button>
                )}
              </div>
            </div>

            {/* Network Family Switcher: Desktop Chrome Extensions vs Mobile QR Only */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setNetworkFamily('solana');
                    setError(null);
                    setPartialConnect(null);
                  }}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    networkFamily === 'solana'
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Solana · Ekstensi Chrome</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      Phantom · Bitget · Solflare
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-purple-300 shrink-0 ml-2">SOL</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNetworkFamily('evm');
                    setError(null);
                    setPartialConnect(null);
                  }}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    networkFamily === 'evm'
                      ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">EVM Multi-Chain · Chrome</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      MetaMask · Phantom · OKX · Base
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-cyan-300 shrink-0 ml-2">EVM</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNetworkFamily('qr');
                    setError(null);
                    setPartialConnect(null);
                  }}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    networkFamily === 'qr'
                      ? 'border-[#2DE2B1]/70 bg-[#2DE2B1]/15 text-[#F2F6FC]'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold inline-flex items-center gap-1.5">
                      <QrCode className="h-3.5 w-3.5 text-[#2DE2B1]" />
                      <span>QR Khusus HP</span>
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      Scan &amp; Unduh QR untuk Ponsel
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-[#2DE2B1] shrink-0 ml-2">HP ONLY</span>
                </button>
              </div>

              {networkFamily === 'qr' && (
                <QrPanelErrorBoundary onResetNetwork={() => setNetworkFamily('solana')}>
                  <React.Suspense
                    fallback={
                      <div className="h-64 animate-pulse rounded-xl border border-[#2DE2B1]/25 bg-[#090D16]" />
                    }
                  >
                    <QrMultiChainConnectPanel
                      preLoginWhales={preLoginWhales}
                      onAuthenticated={onAuthenticated}
                    />
                  </React.Suspense>
                </QrPanelErrorBoundary>
              )}

              {networkFamily === 'evm' && (
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-200">
                      Pilih Chain EVM Tujuan:
                    </span>
                    <span className="font-mono text-[11px] text-cyan-300">
                      {EVM_NETWORK_PARAMS[selectedEvmChain]?.chainName} · EIP-712 QuenvoraSignLogin Gratis
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {EVM_CHAIN_CHOICES.map((ch) => {
                      const active = selectedEvmChain === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setSelectedEvmChain(ch.id)}
                          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          {ch.label}{' '}
                          <span className="font-mono text-[10px] opacity-75">({ch.symbol})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Solana Signing Mode Selector */}
            {networkFamily === 'solana' && (
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                    Mode Tanda Tangan Autentikasi Solana:
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {authMode === 'onchain_tx'
                      ? 'On-Chain Solana Memo (~0.000005 SOL)'
                      : 'Off-Chain Ed25519 (Gratis)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setAuthMode('onchain_tx')}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                      authMode === 'onchain_tx'
                        ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-100'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <ShieldCheck
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        authMode === 'onchain_tx' ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Tanda Tangan On-Chain (Solana Memo)</p>
                      <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                        Bukti tanda tangan sah tercatat di Solana Mainnet &amp; diverifikasi RPC.
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('ed25519_sig')}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                      authMode === 'ed25519_sig'
                        ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-100'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <KeyRound
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        authMode === 'ed25519_sig' ? 'text-cyan-400' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Tanda Tangan Off-Chain (Ed25519 Gratis)</p>
                      <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                        Verifikasi pesan kriptografis tanpa transaksi jaringan atau biaya gas SOL.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <div className="space-y-1">
                    <p className="font-medium text-red-300">Informasi Koneksi Wallet</p>
                    <p className="leading-relaxed text-red-200/90">{error}</p>
                  </div>
                </div>
                {partialConnect && (
                  <div className="flex flex-wrap items-center gap-2 pl-7">
                    <button
                      type="button"
                      disabled={loadingProvider !== null}
                      onClick={() => void handleContinueDetectedAddress()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      <span>
                        Masuk dengan Alamat Terdeteksi ({shortenAddress(partialConnect.address, 5)})
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={loadingProvider !== null}
                      onClick={() => {
                        if (partialConnect.isEvm) {
                          openEvmPermissions(partialConnect.provider as EvmWalletType);
                        } else {
                          openSolanaPermissions(partialConnect.provider as ExtensionWalletType);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Coba Tanda Tangan Ulang</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {authStepText && (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                <span>{authStepText}</span>
              </div>
            )}

            {envDiagnostics.inIframe && anyExtensionMissing && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <p className="font-semibold text-amber-200">
                    Mode Preview Iframe Terdeteksi — Ekstensi Wallet Dibatasi Browser
                  </p>
                  <p className="leading-relaxed text-amber-100/90">
                    Ekstensi browser tidak bisa menyuntikkan provider ke dalam frame preview tertanam. Buka aplikasi di tab browser penuh agar ekstensi langsung terdeteksi.
                  </p>
                </div>
                <a
                  href={envDiagnostics.currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Buka di Tab Baru</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {!envDiagnostics.inIframe && envDiagnostics.isMobile && !installed.phantom && networkFamily === 'solana' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet-500/35 bg-violet-500/10 px-4 py-3 text-xs text-violet-100">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <p className="font-semibold text-violet-200">
                    Gunakan Browser Aplikasi Phantom di Mobile
                  </p>
                  <p className="leading-relaxed text-violet-100/90">
                    Di HP/tablet, buka halaman ini langsung dari dApp browser aplikasi Phantom agar koneksi &amp; tanda tangan berjalan instan.
                  </p>
                </div>
                <a
                  href={envDiagnostics.phantomBrowseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#AB9FF2] px-3.5 py-2 text-xs font-semibold text-slate-950 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  <span>Buka di Phantom</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {networkFamily === 'solana' && (
              <>
                {/* Solana Wallet Provider Buttons: Phantom, Bitget Wallet, Solflare */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {/* Phantom Wallet */}
                  <div
                    onClick={() => setSelectedProvider('phantom')}
                    className={`flex flex-col justify-between rounded-lg border bg-[#090D16] p-4 space-y-4 transition-colors ${
                      selectedProvider === 'phantom'
                        ? 'border-emerald-500/60'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#AB9FF2]/15 border border-[#AB9FF2]/30">
                          <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
                            <path
                              fill="#AB9FF2"
                              d="M16 3C8.82 3 3 8.82 3 16c0 5.09 2.93 9.5 7.21 11.63.65.32 1.44.04 1.72-.63.16-.38.48-.89.94-.89.49 0 .79.51.96.89.29.66 1.09.94 1.74.61 1.44-.74 2.75-1.76 3.84-2.99.45-.5 1.18-.5 1.63 0 .45.5 1.18.5 1.63 0C26.47 21.6 29 18.96 29 16c0-7.18-5.82-13-13-13zm-3.5 13a1.75 1.75 0 110-3.5 1.75 1.75 0 010 3.5zm7 0a1.75 1.75 0 110-3.5 1.75 1.75 0 010 3.5z"
                            />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-semibold text-slate-100 truncate">
                            Phantom
                          </h3>
                          <p className="text-[11px] text-slate-400 truncate">
                            {installed.phantom ? 'Terdeteksi' : 'Belum terdeteksi'}
                          </p>
                        </div>
                      </div>
                      {installed.phantom && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Terdeteksi" />
                      )}
                    </div>

                    {installed.phantom ? (
                      <button
                        type="button"
                        disabled={loadingProvider !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          openSolanaPermissions('phantom');
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <span>
                          {loadingProvider === 'phantom'
                            ? 'Memverifikasi...'
                            : authMode === 'onchain_tx'
                            ? 'Sign On-Chain · Phantom'
                            : 'Hubungkan Phantom'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingProvider !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            openSolanaPermissions('phantom');
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          Coba Konek
                        </button>
                        {envDiagnostics.inIframe ? (
                          <a
                            href={envDiagnostics.currentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                          >
                            <span>Tab Baru</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : envDiagnostics.isMobile ? (
                          <a
                            href={envDiagnostics.phantomBrowseUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#AB9FF2]/40 bg-[#AB9FF2]/10 px-2.5 py-2 text-xs font-medium text-[#AB9FF2] hover:bg-[#AB9FF2]/20 transition-colors whitespace-nowrap"
                          >
                            <span>App Phantom</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <a
                            href="https://phantom.app/download"
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap"
                          >
                            <span>Pasang</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bitget Wallet */}
                  <div
                    onClick={() => setSelectedProvider('bitget')}
                    className={`flex flex-col justify-between rounded-lg border bg-[#090D16] p-4 space-y-4 transition-colors ${
                      selectedProvider === 'bitget'
                        ? 'border-cyan-400/70'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/30">
                          <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
                            <path
                              fill="#00F0FF"
                              d="M13.6 5.5L6.5 12.6a1.5 1.5 0 000 2.12l5.8 5.8h4.2l-5.8-5.8 7.1-7.1-4.2-2.12zm4.8 21l7.1-7.1a1.5 1.5 0 000-2.12l-5.8-5.8h-4.2l5.8 5.8-7.1 7.1 4.2 2.12z"
                            />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-semibold text-slate-100 truncate">
                            Bitget Wallet
                          </h3>
                          <p className="text-[11px] text-slate-400 truncate">
                            {installed.bitget ? 'Terdeteksi · Solana' : 'Belum terdeteksi'}
                          </p>
                        </div>
                      </div>
                      {installed.bitget && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Terdeteksi" />
                      )}
                    </div>

                    {installed.bitget ? (
                      <button
                        type="button"
                        disabled={loadingProvider !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          openSolanaPermissions('bitget');
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <span>
                          {loadingProvider === 'bitget'
                            ? 'Memverifikasi...'
                            : authMode === 'onchain_tx'
                            ? 'Sign On-Chain · Bitget'
                            : 'Hubungkan Bitget'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingProvider !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            openSolanaPermissions('bitget');
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          Coba Konek
                        </button>
                        <a
                          href="https://web3.bitget.com/en/wallet-download"
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap"
                        >
                          <span>Pasang</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Solflare Wallet */}
                  <div
                    onClick={() => setSelectedProvider('solflare')}
                    className={`flex flex-col justify-between rounded-lg border bg-[#090D16] p-4 space-y-4 transition-colors ${
                      selectedProvider === 'solflare'
                        ? 'border-amber-400/70'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FC822B]/15 border border-[#FC822B]/30">
                          <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
                            <path
                              fill="#FC822B"
                              d="M16 4L6 10.5l10 5.5 10-5.5L16 4zm-10 12l10 5.5L26 16v5.5L16 27 6 21.5V16z"
                            />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-semibold text-slate-100 truncate">
                            Solflare
                          </h3>
                          <p className="text-[11px] text-slate-400 truncate">
                            {installed.solflare ? 'Terdeteksi' : 'Belum terdeteksi'}
                          </p>
                        </div>
                      </div>
                      {installed.solflare && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Terdeteksi" />
                      )}
                    </div>

                    {installed.solflare ? (
                      <button
                        type="button"
                        disabled={loadingProvider !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          openSolanaPermissions('solflare');
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <span>
                          {loadingProvider === 'solflare'
                            ? 'Memverifikasi...'
                            : authMode === 'onchain_tx'
                            ? 'Sign On-Chain · Solflare'
                            : 'Hubungkan Solflare'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingProvider !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            openSolanaPermissions('solflare');
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          Coba Konek
                        </button>
                        <a
                          href="https://solflare.com/download"
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap"
                        >
                          <span>Pasang</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {selectedProvider === 'bitget' && (
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200/90">
                    <strong className="text-cyan-300">Mode Bitget Wallet:</strong> Pastikan ekstensi Bitget Wallet terbuka kuncinya dan jaringan aktif mendukung <span className="font-mono text-cyan-100">Solana Mainnet</span>.
                  </div>
                )}
              </>
            )}

            {networkFamily === 'evm' && (
              /* EVM Multi-Chain Wallet Cards */
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  {
                    id: 'metamask' as EvmWalletType,
                    title: 'MetaMask',
                    detected: installed.metamask,
                    accent: 'text-amber-300',
                    installUrl: 'https://metamask.io/download/',
                  },
                  {
                    id: 'phantom' as EvmWalletType,
                    title: 'Phantom (EVM)',
                    detected: installed.phantomEvm,
                    accent: 'text-[#AB9FF2]',
                    installUrl: 'https://phantom.app/download',
                  },
                  {
                    id: 'bitget' as EvmWalletType,
                    title: 'Bitget Wallet (EVM)',
                    detected: installed.bitgetEvm,
                    accent: 'text-cyan-300',
                    installUrl: 'https://web3.bitget.com/en/wallet-download',
                  },
                  {
                    id: 'okx' as EvmWalletType,
                    title: 'OKX Wallet',
                    detected: installed.okx,
                    accent: 'text-slate-100',
                    installUrl: 'https://www.okx.com/web3',
                  },
                  {
                    id: 'coinbase' as EvmWalletType,
                    title: 'Coinbase Wallet',
                    detected: installed.coinbase,
                    accent: 'text-sky-300',
                    installUrl: 'https://www.coinbase.com/wallet/downloads',
                  },
                  {
                    id: 'evm' as EvmWalletType,
                    title: 'Browser Web3 (Umum)',
                    detected: installed.evmAny,
                    accent: 'text-emerald-300',
                    installUrl: '',
                  },
                ].map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setSelectedProvider(item.id)}
                    className={`flex flex-col justify-between rounded-lg border bg-[#090D16] p-4 space-y-3.5 transition-colors ${
                      selectedProvider === item.id
                        ? 'border-cyan-400/70'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className={`font-display text-sm font-semibold truncate ${item.accent}`}>
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {item.detected
                            ? `Terdeteksi · ${selectedEvmChain.toUpperCase()}`
                            : 'Belum terdeteksi'}
                        </p>
                      </div>
                      {item.detected && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loadingProvider !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEvmPermissions(item.id);
                        }}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                          item.detected
                            ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
                            : 'border border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <span>
                          {loadingProvider === item.id
                            ? 'Memverifikasi...'
                            : item.detected
                            ? `Sign · ${selectedEvmChain.toUpperCase()}`
                            : 'Coba Konek'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      {!item.detected && item.installUrl && (
                        <a
                          href={item.installUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 px-2.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap"
                        >
                          <span>Pasang</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Divider */}
            <div className="relative flex items-center py-1">
              <div className="grow border-t border-slate-800" />
              <span className="mx-3 text-xs text-slate-500">
                atau masukkan alamat wallet Solana / EVM (0x...) secara manual
              </span>
              <div className="grow border-t border-slate-800" />
            </div>

            {/* Manual Multi-Chain Wallet Address Input */}
            <form onSubmit={handleManualSubmit} className="space-y-2.5">
              <label
                htmlFor="solana-wallet-input"
                className="flex items-center justify-between text-xs font-medium text-slate-300"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                  Alamat Wallet Multi-Chain (Mode Pantau / Read-Only)
                </span>
                <span className="font-mono text-slate-500">Solana Base58 / EVM 0x...</span>
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="solana-wallet-input"
                  type="text"
                  value={manualAddress}
                  onChange={(e) => setManualAddress(e.target.value)}
                  placeholder="Tempel alamat Solana atau EVM (0x...) Anda..."
                  spellCheck={false}
                  autoComplete="off"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  disabled={loadingProvider !== null || manualAddress.trim().length < 32}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{loadingProvider === 'manual' ? 'Memuat...' : 'Masuk & Analisa'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </div>

          {/* Private Per-Device Saved Wallets Panel (strictly invisible to other users/browsers) */}
          <section
            aria-label="Daftar Wallet Tersimpan di Perangkat Ini"
            className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Wallet Privat Perangkat Ini ({savedWallets.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tersimpan privat hanya di browser perangkat Anda untuk koneksi ulang manual cepat (tidak pernah terlihat oleh pengguna lain)
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadSavedRegistry()}
                disabled={savedWalletsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3 w-3 ${savedWalletsLoading ? 'animate-spin' : ''}`} />
                <span>Muat Ulang</span>
              </button>
            </div>

            {savedWalletsLoading && savedWallets.length === 0 ? (
              <div className="h-16 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]" />
            ) : savedWallets.length === 0 ? (
              <p className="text-xs text-slate-400">
                Belum ada riwayat wallet pada perangkat ini. Setiap wallet yang login menggunakan EIP-712 QuenvoraSignLogin, Ed25519, atau on-chain tetap privat hanya milik sesi Anda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {savedWallets.map((rec) => {
                  const isEditing = editingAddress === rec.address;
                  const isBusy = busySavedAddress === rec.address;
                  return (
                    <div
                      key={rec.address}
                      className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingLabel}
                                onChange={(e) => setEditingLabel(e.target.value)}
                                placeholder="Nama / label wallet..."
                                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveLabel(rec.address)}
                                className="rounded bg-emerald-500 p-1 text-slate-950 hover:bg-emerald-400"
                                aria-label="Simpan label wallet"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAddress(null);
                                  setEditingLabel('');
                                }}
                                className="rounded border border-slate-700 p-1 text-slate-400 hover:text-white"
                                aria-label="Batal ubah label"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="font-semibold text-slate-100">
                                {rec.label || `Wallet ${rec.provider.toUpperCase()}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAddress(rec.address);
                                  setEditingLabel(rec.label ?? '');
                                }}
                                className="text-slate-500 hover:text-slate-200"
                                title="Ubah label wallet"
                                aria-label={`Ubah label ${rec.address}`}
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                            </>
                          )}

                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              getPumpFunChainMeta(rec.walletChain, rec.address).badgeClass
                            }`}
                          >
                            {getPumpFunChainMeta(rec.walletChain, rec.address).shortLabel}
                          </span>

                          {rec.onChainVerified ? (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                              <ShieldCheck className="h-3 w-3" />
                              On-Chain Verified
                            </span>
                          ) : rec.authMethod === 'ed25519_sig' ? (
                            <span className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                              Ed25519
                            </span>
                          ) : rec.authMethod === 'evm_typed_data_v4' ? (
                            <span className="inline-flex items-center gap-1 rounded border border-[#2DE2B1]/45 bg-[#2DE2B1]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#2DE2B1]">
                              EIP-712
                            </span>
                          ) : rec.authMethod === 'evm_personal_sign' ? (
                            <span className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                              EVM Signed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              Read-Only
                            </span>
                          )}
                        </div>

                        <p className="font-mono text-xs text-slate-300 break-all">
                          {rec.address}
                        </p>

                        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500 tabular-nums">
                          <span>Provider: {rec.provider.toUpperCase()}</span>
                          <span>Login: {rec.loginCount}x</span>
                          <span>
                            Terakhir: {new Date(rec.lastLoginAt).toLocaleString('id-ID')}
                          </span>
                          <a
                            href={buildChainExplorerAccountUrl(rec.address, rec.walletChain)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                          {rec.onChainTxSignature && (
                            <a
                              href={buildChainExplorerTxUrl(rec.onChainTxSignature, 'solana')}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                            >
                              <span>Bukti TX On-Chain</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={loadingProvider !== null || isBusy}
                          onClick={() => void handleReconnectSavedWallet(rec)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap"
                        >
                          <span>Hubungkan Ulang</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteSaved(rec.address)}
                          aria-label={`Hapus wallet tersimpan ${rec.address}`}
                          className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <WalletPermissionsModal
        open={Boolean(pendingPermissions)}
        target={pendingPermissions?.target ?? null}
        busy={loadingProvider !== null}
        onCancel={() => setPendingPermissions(null)}
        onConfirmConnect={handleConfirmPermissions}
      />
    </div>
  );
};

