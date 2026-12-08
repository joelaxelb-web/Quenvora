import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { verifyMessage, verifyTypedData } from 'ethers';
import type { Transaction } from '@solana/web3.js';
import {
  classifyEip6963WalletKind,
  deteksiSemuaWalletEVM,
  getDiscoveredEip6963Wallets,
  type DiscoveredEip6963Wallet,
} from '../security/walletDiscovery';
import {
  buatPesanSIWx,
  loginEVMWallet,
  loginSolanaWallet,
} from '../security/multiWalletAuth';
import type {
  PumpFunChainId,
  SavedWalletLoginRecord,
  WalletProfileState,
  WalletProviderType,
} from '../types/solana';

export {
  deteksiSemuaWalletEVM,
  getDiscoveredEip6963Wallets,
  buatPesanSIWx,
  loginEVMWallet,
  loginSolanaWallet,
  type DiscoveredEip6963Wallet,
};

export type ExtensionWalletType =
  | 'phantom'
  | 'solflare'
  | 'backpack'
  | 'bitget'
  | 'okx'
  | 'trust'
  | 'solana_generic';
export type EvmWalletType =
  | 'metamask'
  | 'rabby'
  | 'okx'
  | 'coinbase'
  | 'evm'
  | 'phantom'
  | 'bitget'
  | 'trust';
export type EvmChainKey =
  | 'ethereum'
  | 'base'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'avalanche'
  | 'optimism'
  | 'elysium'
  | 'hyperevm'
  | 'ink'
  | 'arc';

export interface SolanaPublicKeyLike {
  toString(): string;
  toBase58?: () => string;
  toBytes?: () => Uint8Array;
}

export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBitKeep?: boolean;
  isBitget?: boolean;
  isBitgetWallet?: boolean;
  providers?: SolanaWalletProvider[];
  publicKey?: SolanaPublicKeyLike;
  isConnected?: boolean;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: SolanaPublicKeyLike } | void>;
  disconnect?: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: 'utf8' | 'hex'
  ) => Promise<{ signature: Uint8Array | ArrayBuffer | number[] | { data?: number[] } } | Uint8Array | ArrayBuffer | number[] | string>;
  signTransaction?: (transaction: Transaction) => Promise<Transaction>;
  signAndSendTransaction?: (
    transaction: Transaction,
    options?: { skipPreflight?: boolean }
  ) => Promise<{ signature: string } | string>;
}

interface WalletStandardAccount {
  address: string;
  publicKey?: Uint8Array;
  chains?: string[];
  features?: string[];
}

interface WalletStandardWallet {
  name?: string;
  chains?: string[];
  accounts?: WalletStandardAccount[];
  features?: Record<
    string,
    {
      connect?: (input?: { silent?: boolean }) => Promise<{ accounts: WalletStandardAccount[] }>;
      disconnect?: () => Promise<void>;
      signMessage?: (
        ...inputs: Array<{ account: WalletStandardAccount; message: Uint8Array }>
      ) => Promise<Array<{ signature: Uint8Array }>>;
      signTransaction?: (
        ...inputs: Array<{ account: WalletStandardAccount; transaction: Uint8Array }>
      ) => Promise<Array<{ signedTransaction: Uint8Array }>>;
      signAndSendTransaction?: (
        ...inputs: Array<{ account: WalletStandardAccount; transaction: Uint8Array; chain?: string }>
      ) => Promise<Array<{ signature: Uint8Array }>>;
    }
  >;
}

export interface Eip1193Provider {
  isMetaMask?: boolean;
  isRabby?: boolean;
  isPhantom?: boolean;
  isBitKeep?: boolean;
  isBitget?: boolean;
  isBitgetWallet?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  providers?: Eip1193Provider[];
  selectedAddress?: string | null;
  chainId?: string;
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    phantom?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    solflare?: SolanaWalletProvider;
    backpack?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    } & SolanaWalletProvider;
    rabby?: Eip1193Provider;
    bitkeep?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    bitget?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    bitgetWallet?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    okxwallet?: Eip1193Provider & { solana?: SolanaWalletProvider };
    trustwallet?: {
      ethereum?: Eip1193Provider;
      solana?: SolanaWalletProvider;
    };
    coinbaseWalletExtension?: Eip1193Provider;
    ethereum?: Eip1193Provider;
    solana?: SolanaWalletProvider;
  }
  interface Navigator {
    wallets?: Array<
      | ((api: { register: (...wallets: WalletStandardWallet[]) => void }) => void)
      | { get?: () => WalletStandardWallet[] }
      | WalletStandardWallet
    >;
  }
}

export interface WalletEnvironmentDiagnostics {
  inIframe: boolean;
  isMobile: boolean;
  isAndroid: boolean;
  isIos: boolean;
  isInWalletBrowser: boolean;
  inAppWalletId: DirectQrWalletId | null;
  inAppWalletLabel: string | null;
  currentUrl: string;
  phantomBrowseUrl: string;
}

export function getWalletEnvironmentDiagnostics(): WalletEnvironmentDiagnostics {
  if (typeof window === 'undefined') {
    return {
      inIframe: false,
      isMobile: false,
      isAndroid: false,
      isIos: false,
      isInWalletBrowser: false,
      inAppWalletId: null,
      inAppWalletLabel: null,
      currentUrl: '',
      phantomBrowseUrl: 'https://phantom.app',
    };
  }
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const uaLower = ua.toLowerCase();
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
  const currentUrl = window.location.href;
  const phantomBrowseUrl = `https://phantom.app/ul/browse/${encodeURIComponent(
    currentUrl
  )}?ref=${encodeURIComponent(window.location.origin)}`;

  let inAppWalletId: DirectQrWalletId | null = null;
  let inAppWalletLabel: string | null = null;

  if (uaLower.includes('phantom') || (isMobile && Boolean(window.phantom?.solana || window.phantom?.ethereum))) {
    inAppWalletId = 'phantom';
    inAppWalletLabel = 'Phantom';
  } else if (
    uaLower.includes('okapp') ||
    uaLower.includes('okx') ||
    uaLower.includes('okex') ||
    (isMobile && Boolean(window.okxwallet))
  ) {
    inAppWalletId = 'okx';
    inAppWalletLabel = 'OKX Wallet';
  } else if (uaLower.includes('solflare') || (isMobile && Boolean(window.solflare))) {
    inAppWalletId = 'solflare';
    inAppWalletLabel = 'Solflare';
  } else if (
    uaLower.includes('bitkeep') ||
    uaLower.includes('bitget') ||
    (isMobile && Boolean(window.bitget?.solana || window.bitkeep?.solana || window.bitgetWallet?.solana))
  ) {
    inAppWalletId = 'bitget';
    inAppWalletLabel = 'Bitget Wallet';
  } else if (
    uaLower.includes('trust') ||
    (isMobile && Boolean(window.trustwallet || window.ethereum?.isTrust || window.ethereum?.isTrustWallet))
  ) {
    inAppWalletId = 'trust';
    inAppWalletLabel = 'Trust Wallet';
  } else if (
    uaLower.includes('metamaskmobile') ||
    (isMobile && Boolean(window.ethereum?.isMetaMask && !window.phantom?.ethereum && !window.okxwallet))
  ) {
    inAppWalletId = 'metamask';
    inAppWalletLabel = 'MetaMask';
  } else if (
    uaLower.includes('coinbasewallet') ||
    (isMobile && Boolean(window.coinbaseWalletExtension || window.ethereum?.isCoinbaseWallet))
  ) {
    inAppWalletId = 'coinbase';
    inAppWalletLabel = 'Coinbase Wallet';
  } else if (isMobile && Boolean(window.solana || window.ethereum)) {
    inAppWalletId = 'universal';
    inAppWalletLabel = 'Browser Wallet HP';
  }

  const isInWalletBrowser = Boolean(
    inAppWalletId ||
      (isMobile && (window.solana || window.ethereum || window.phantom || window.okxwallet || window.solflare))
  );

  return {
    inIframe,
    isMobile,
    isAndroid,
    isIos,
    isInWalletBrowser,
    inAppWalletId,
    inAppWalletLabel,
    currentUrl,
    phantomBrowseUrl,
  };
}

const walletStandardRegistry = new Map<string, WalletStandardWallet>();
let walletStandardListenerBound = false;
let lastWalletStandardReadyAt = 0;
const invokedNavigatorCallbacks = new WeakSet<object>();

const walletStandardRegisterApi = {
  register: (...wallets: WalletStandardWallet[]) => {
    for (const w of wallets) registerWalletStandardInstance(w);
  },
};

function registerWalletStandardInstance(wallet: WalletStandardWallet | null | undefined) {
  if (!wallet || typeof wallet !== 'object' || !wallet.name) return;
  const chains = wallet.chains ?? [];
  const isSolanaWallet =
    chains.length === 0 || chains.some((c) => String(c).toLowerCase().includes('solana'));
  if (!isSolanaWallet) return;
  walletStandardRegistry.set(String(wallet.name).toLowerCase(), wallet);
}

function scanNavigatorWallets() {
  try {
    const navWallets = navigator.wallets;
    if (Array.isArray(navWallets)) {
      for (const entry of navWallets) {
        if (typeof entry === 'function') {
          if (invokedNavigatorCallbacks.has(entry)) continue;
          invokedNavigatorCallbacks.add(entry);
          try {
            entry(walletStandardRegisterApi);
          } catch {
            // Ignore malformed registration callback
          }
        } else if (entry && typeof entry === 'object' && 'get' in entry && typeof entry.get === 'function') {
          for (const w of entry.get()) registerWalletStandardInstance(w);
        } else {
          registerWalletStandardInstance(entry as WalletStandardWallet);
        }
      }
    }
  } catch {
    // Ignore navigator.wallets access restrictions
  }
}

function dispatchWalletStandardReady(force = false) {
  const now = Date.now();
  if (force && now - lastWalletStandardReadyAt < 2500) {
    return;
  }
  if (!force && lastWalletStandardReadyAt > 0) {
    return;
  }
  lastWalletStandardReadyAt = now;
  try {
    window.dispatchEvent(
      new CustomEvent('wallet-standard:app-ready', { detail: walletStandardRegisterApi })
    );
  } catch {
    // Ignore if environment restricts custom event dispatch
  }
}

function ensureWalletStandardDiscovery() {
  if (typeof window === 'undefined') return;
  if (!walletStandardListenerBound) {
    walletStandardListenerBound = true;
    window.addEventListener('wallet-standard:register-wallet', ((event: Event) => {
      const custom = event as CustomEvent<(api: typeof walletStandardRegisterApi) => void>;
      if (typeof custom.detail === 'function') {
        try {
          custom.detail(walletStandardRegisterApi);
        } catch {
          // Ignore malformed wallet registration callback
        }
      }
    }) as EventListener);

    dispatchWalletStandardReady(false);
    scanNavigatorWallets();
  }
}

function getWalletStandardProvider(type: ExtensionWalletType): WalletStandardWallet | null {
  ensureWalletStandardDiscovery();
  for (const [name, wallet] of walletStandardRegistry.entries()) {
    if (type === 'phantom' && name.includes('phantom')) return wallet;
    if (type === 'solflare' && name.includes('solflare')) return wallet;
    if (type === 'backpack' && name.includes('backpack')) return wallet;
    if (type === 'bitget' && (name.includes('bitget') || name.includes('bitkeep'))) return wallet;
    if (type === 'okx' && name.includes('okx')) return wallet;
    if (type === 'trust' && name.includes('trust')) return wallet;
    if (type === 'solana_generic') return wallet;
  }
  return null;
}

function isBitgetFlagged(p: SolanaWalletProvider | undefined | null): boolean {
  if (!p) return false;
  return Boolean(p.isBitKeep || p.isBitget || p.isBitgetWallet);
}

export function getWalletProvider(type: ExtensionWalletType): SolanaWalletProvider | null {
  if (typeof window === 'undefined') return null;

  if (type === 'phantom') {
    if (window.phantom?.solana && typeof window.phantom.solana.connect === 'function') {
      return window.phantom.solana;
    }
    const providersArrayFast = Array.isArray(window.solana?.providers)
      ? window.solana.providers
      : [];
    const fromArray = providersArrayFast.find(
      (p) => p.isPhantom && !isBitgetFlagged(p) && !p.isSolflare && typeof p.connect === 'function'
    );
    if (fromArray) return fromArray;
    if (
      window.solana?.isPhantom &&
      !isBitgetFlagged(window.solana) &&
      !window.solana.isSolflare &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  ensureWalletStandardDiscovery();

  const providersArray = Array.isArray(window.solana?.providers)
    ? window.solana.providers
    : [];

  if (type === 'solflare') {
    if (window.solflare && typeof window.solflare.connect === 'function') {
      return window.solflare;
    }
    const fromArray = providersArray.find((p) => p.isSolflare && typeof p.connect === 'function');
    if (fromArray) return fromArray;
    if (window.solana?.isSolflare && typeof window.solana.connect === 'function') {
      return window.solana;
    }
    return null;
  }

  if (type === 'backpack') {
    if (window.backpack?.solana && typeof window.backpack.solana.connect === 'function') {
      return window.backpack.solana;
    }
    if (window.backpack && typeof window.backpack.connect === 'function') {
      return window.backpack;
    }
    return null;
  }

  if (type === 'bitget') {
    if (window.bitget?.solana && typeof window.bitget.solana.connect === 'function') {
      return window.bitget.solana;
    }
    if (window.bitkeep?.solana && typeof window.bitkeep.solana.connect === 'function') {
      return window.bitkeep.solana;
    }
    if (window.bitgetWallet?.solana && typeof window.bitgetWallet.solana.connect === 'function') {
      return window.bitgetWallet.solana;
    }
    const fromArray = providersArray.find((p) => isBitgetFlagged(p) && typeof p.connect === 'function');
    if (fromArray) return fromArray;
    if (isBitgetFlagged(window.solana) && typeof window.solana?.connect === 'function') {
      return window.solana!;
    }
    return null;
  }

  if (type === 'okx') {
    if (window.okxwallet?.solana && typeof window.okxwallet.solana.connect === 'function') {
      return window.okxwallet.solana;
    }
    const fromArray = providersArray.find(
      (p) =>
        Boolean((p as SolanaWalletProvider & { isOkxWallet?: boolean }).isOkxWallet) &&
        typeof p.connect === 'function'
    );
    if (fromArray) return fromArray;
    if (
      window.solana &&
      (window.solana as SolanaWalletProvider & { isOkxWallet?: boolean }).isOkxWallet &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  if (type === 'trust') {
    if (window.trustwallet?.solana && typeof window.trustwallet.solana.connect === 'function') {
      return window.trustwallet.solana;
    }
    if (
      window.solana &&
      (window.solana as SolanaWalletProvider & { isTrust?: boolean; isTrustWallet?: boolean }) &&
      ((window.solana as SolanaWalletProvider & { isTrust?: boolean }).isTrust ||
        (window.solana as SolanaWalletProvider & { isTrustWallet?: boolean }).isTrustWallet) &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  if (type === 'solana_generic') {
    if (window.solana && typeof window.solana.connect === 'function') {
      return window.solana;
    }
    if (providersArray[0] && typeof providersArray[0].connect === 'function') {
      return providersArray[0];
    }
    return null;
  }

  return null;
}

const eip6963Registry = new Map<string, { name: string; rdns: string; uuid: string; provider: Eip1193Provider }>();
let eip6963ListenerBound = false;
let lastEip6963RequestAt = 0;

function syncEip6963FromSecurityRegistry(list: DiscoveredEip6963Wallet[]) {
  for (const item of list) {
    eip6963Registry.set(item.info.uuid, {
      name: item.info.name,
      rdns: item.info.rdns,
      uuid: item.info.uuid,
      provider: item.provider as Eip1193Provider,
    });
  }
}

function ensureEip6963Discovery(forceRequest = false) {
  if (typeof window === 'undefined') return;
  if (!eip6963ListenerBound) {
    eip6963ListenerBound = true;
    lastEip6963RequestAt = Date.now();
    deteksiSemuaWalletEVM((wallets) => {
      syncEip6963FromSecurityRegistry(wallets);
    });
  } else if (forceRequest && Date.now() - lastEip6963RequestAt >= 2500) {
    lastEip6963RequestAt = Date.now();
    try {
      window.dispatchEvent(new Event('eip6963:requestProvider'));
    } catch {
      // Ignore dispatch restrictions
    }
  }
  syncEip6963FromSecurityRegistry(getDiscoveredEip6963Wallets());
}

export function getEvmProvider(type: EvmWalletType): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;

  ensureEip6963Discovery(false);

  // Prioritize verified EIP-6963 providers first to eliminate window.ethereum spoofing & conflicts
  for (const entry of eip6963Registry.values()) {
    const kind = classifyEip6963WalletKind(entry.rdns, entry.name);
    if (type === kind && type !== 'evm') {
      return entry.provider;
    }
  }

  if (type === 'phantom') {
    if (window.phantom?.ethereum && typeof window.phantom.ethereum.request === 'function') {
      return window.phantom.ethereum;
    }
  }

  const ethProviders = Array.isArray(window.ethereum?.providers)
    ? window.ethereum.providers
    : window.ethereum
    ? [window.ethereum]
    : [];

  if (type === 'metamask') {
    const mm = ethProviders.find(
      (p) => p.isMetaMask && !p.isRabby && !p.isPhantom && !p.isBitKeep && !p.isBitget && !p.isOkxWallet
    );
    if (mm) return mm;
  }

  if (type === 'rabby') {
    if (window.rabby && typeof window.rabby.request === 'function') return window.rabby;
    const rb = ethProviders.find((p) => p.isRabby);
    if (rb) return rb;
  }

  if (type === 'phantom') {
    const ph = ethProviders.find((p) => p.isPhantom);
    if (ph) return ph;
  }

  if (type === 'bitget') {
    const direct =
      window.bitget?.ethereum ?? window.bitkeep?.ethereum ?? window.bitgetWallet?.ethereum;
    if (direct && typeof direct.request === 'function') return direct;
    const bg = ethProviders.find((p) => p.isBitget || p.isBitKeep || p.isBitgetWallet);
    if (bg) return bg;
  }

  if (type === 'okx') {
    if (window.okxwallet && typeof window.okxwallet.request === 'function') return window.okxwallet;
    const okx = ethProviders.find((p) => p.isOkxWallet || p.isOKExWallet);
    if (okx) return okx;
  }

  if (type === 'coinbase') {
    if (window.coinbaseWalletExtension && typeof window.coinbaseWalletExtension.request === 'function') {
      return window.coinbaseWalletExtension;
    }
    const cb = ethProviders.find((p) => p.isCoinbaseWallet);
    if (cb) return cb;
  }

  if (type === 'trust') {
    if (window.trustwallet?.ethereum && typeof window.trustwallet.ethereum.request === 'function') {
      return window.trustwallet.ethereum;
    }
    const tw = ethProviders.find((p) => p.isTrust || p.isTrustWallet);
    if (tw) return tw;
  }

  if (type === 'evm') {
    const first = Array.from(eip6963Registry.values())[0];
    if (first) return first.provider;
    if (window.trustwallet?.ethereum && typeof window.trustwallet.ethereum.request === 'function') {
      return window.trustwallet.ethereum;
    }
    if (window.ethereum && typeof window.ethereum.request === 'function') return window.ethereum;
    if (window.okxwallet && typeof window.okxwallet.request === 'function') return window.okxwallet;
  }

  return null;
}

export interface DetectedWalletsState {
  phantom: boolean;
  solflare: boolean;
  backpack: boolean;
  bitget: boolean;
  okxSolana: boolean;
  trustSolana: boolean;
  solanaAny: boolean;
  metamask: boolean;
  rabby: boolean;
  okx: boolean;
  coinbase: boolean;
  phantomEvm: boolean;
  bitgetEvm: boolean;
  trust: boolean;
  evmAny: boolean;
}

export function detectPhantomInstalledOnly(): { phantom: boolean; phantomEvm: boolean } {
  if (typeof window === 'undefined') {
    return { phantom: false, phantomEvm: false };
  }
  let phantomStd = false;
  for (const name of walletStandardRegistry.keys()) {
    if (name.includes('phantom')) {
      phantomStd = true;
      break;
    }
  }
  let phantomEvmCached = Boolean(
    window.phantom?.ethereum && typeof window.phantom.ethereum.request === 'function'
  );
  if (!phantomEvmCached) {
    for (const entry of eip6963Registry.values()) {
      if (entry.rdns.includes('phantom') || entry.name.toLowerCase().includes('phantom')) {
        phantomEvmCached = true;
        break;
      }
    }
  }
  return {
    phantom: phantomStd || getWalletProvider('phantom') !== null,
    phantomEvm: phantomEvmCached,
  };
}

export function scheduleIdleWork(
  task: () => void,
  options?: { timeoutMs?: number; delayMs?: number }
): () => void {
  if (typeof window === 'undefined') return () => {};
  const delayMs = options?.delayMs ?? 60;
  const timeoutMs = options?.timeoutMs ?? 500;
  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }
  ).requestIdleCallback;

  timerId = window.setTimeout(() => {
    timerId = null;
    if (cancelled) return;
    if (typeof ric === 'function') {
      idleId = ric(
        () => {
          idleId = null;
          if (!cancelled) task();
        },
        { timeout: timeoutMs }
      );
    } else {
      task();
    }
  }, delayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (idleId !== null) {
      const cic = (
        window as Window & {
          cancelIdleCallback?: (id: number) => void;
        }
      ).cancelIdleCallback;
      cic?.(idleId);
      idleId = null;
    }
  };
}

let nonPhantomWarmupDone = false;

export function isNonPhantomDiscoveryReady(): boolean {
  return nonPhantomWarmupDone;
}

export function initializeNonPhantomProvidersDeferred(
  onReady?: (state: DetectedWalletsState) => void,
  options?: { initialDelayMs?: number }
): () => void {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  let cancelStep1: (() => void) | null = null;
  let cancelStep2: (() => void) | null = null;
  let cancelStep3: (() => void) | null = null;

  if (nonPhantomWarmupDone) {
    cancelStep3 = scheduleIdleWork(
      () => {
        if (!cancelled) {
          onReady?.(detectInstalledWallets());
        }
      },
      { delayMs: 20, timeoutMs: 250 }
    );
    return () => {
      cancelled = true;
      cancelStep3?.();
    };
  }

  // Step 1: Wallet Standard registration (non-Phantom Solana wallets) in idle slice
  cancelStep1 = scheduleIdleWork(
    () => {
      if (cancelled) return;
      ensureWalletStandardDiscovery();
      // Step 2: EIP-6963 registration (MetaMask, Bitget, OKX, Coinbase) in next idle slice
      cancelStep2 = scheduleIdleWork(
        () => {
          if (cancelled) return;
          ensureEip6963Discovery(false);
          // Step 3: Read combined state after extension announcement callbacks settle
          cancelStep3 = scheduleIdleWork(
            () => {
              if (cancelled) return;
              nonPhantomWarmupDone = true;
              onReady?.(detectInstalledWallets());
            },
            { delayMs: 120, timeoutMs: 400 }
          );
        },
        { delayMs: 45, timeoutMs: 350 }
      );
    },
    { delayMs: options?.initialDelayMs ?? 120, timeoutMs: 500 }
  );

  return () => {
    cancelled = true;
    cancelStep1?.();
    cancelStep2?.();
    cancelStep3?.();
  };
}

export function detectInstalledWallets(): DetectedWalletsState {
  ensureEip6963Discovery(false);
  nonPhantomWarmupDone = true;
  const phantom =
    getWalletProvider('phantom') !== null || getWalletStandardProvider('phantom') !== null;
  const solflare =
    getWalletProvider('solflare') !== null || getWalletStandardProvider('solflare') !== null;
  const backpack =
    getWalletProvider('backpack') !== null || getWalletStandardProvider('backpack') !== null;
  const bitget =
    getWalletProvider('bitget') !== null || getWalletStandardProvider('bitget') !== null;
  const okxSolana =
    getWalletProvider('okx') !== null || getWalletStandardProvider('okx') !== null;
  const trustSolana =
    getWalletProvider('trust') !== null || getWalletStandardProvider('trust') !== null;
  const solanaAny =
    phantom ||
    solflare ||
    backpack ||
    bitget ||
    okxSolana ||
    trustSolana ||
    getWalletProvider('solana_generic') !== null ||
    getWalletStandardProvider('solana_generic') !== null;

  const metamask = getEvmProvider('metamask') !== null;
  const rabby = getEvmProvider('rabby') !== null;
  const okx = getEvmProvider('okx') !== null;
  const coinbase = getEvmProvider('coinbase') !== null;
  const phantomEvm = getEvmProvider('phantom') !== null;
  const bitgetEvm = getEvmProvider('bitget') !== null;
  const trust = getEvmProvider('trust') !== null;
  const evmAny =
    metamask ||
    rabby ||
    okx ||
    coinbase ||
    phantomEvm ||
    bitgetEvm ||
    trust ||
    getEvmProvider('evm') !== null;
  return {
    phantom,
    solflare,
    backpack,
    bitget,
    okxSolana,
    trustSolana,
    solanaAny,
    metamask,
    rabby,
    okx,
    coinbase,
    phantomEvm,
    bitgetEvm,
    trust,
    evmAny,
  };
}

export function refreshWalletDiscovery(): DetectedWalletsState {
  if (typeof window !== 'undefined') {
    ensureWalletStandardDiscovery();
    dispatchWalletStandardReady(true);
    scanNavigatorWallets();
    ensureEip6963Discovery(true);
  }
  return detectInstalledWallets();
}

export function subscribeWalletDetection(onUpdate: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  // Note: Does NOT force synchronous discovery here when caller defers non-Phantom init;
  // listeners simply observe any delayed extension injections and debounce notifications.
  const events = [
    'solana#initialized',
    'phantom#initialized',
    'solflare#initialized',
    'bitkeep#initialized',
    'bitget#initialized',
    'bitgetWallet#initialized',
    'ethereum#initialized',
    'eip6963:announceProvider',
    'wallet-standard:register-wallet',
    'focus',
  ];
  let scheduledTimer: number | null = null;
  const scheduleNotify = () => {
    if (scheduledTimer !== null) return;
    scheduledTimer = window.setTimeout(() => {
      scheduledTimer = null;
      scanNavigatorWallets();
      onUpdate();
    }, 120);
  };
  const handler = () => {
    scheduleNotify();
  };
  for (const ev of events) {
    window.addEventListener(ev, handler);
  }
  const visHandler = () => {
    if (document.visibilityState === 'visible') {
      scheduleNotify();
    }
  };
  document.addEventListener('visibilitychange', visHandler);
  return () => {
    if (scheduledTimer !== null) {
      window.clearTimeout(scheduledTimer);
      scheduledTimer = null;
    }
    for (const ev of events) {
      window.removeEventListener(ev, handler);
    }
    document.removeEventListener('visibilitychange', visHandler);
  };
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    const trimmed = address.trim();
    if (!trimmed) return false;
    const decoded = bs58.decode(trimmed);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

export function isValidEvmAddress(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(address.trim());
}

export function isValidMoveOrSuiAddress(address: string): boolean {
  const trimmed = address.trim();
  return /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_<>]+$/.test(trimmed) || /^0x[0-9a-fA-F]{64}$/.test(trimmed);
}

export function isValidTonAddress(address: string): boolean {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(address.trim());
}

export function isValidSupportedAddress(address: string): boolean {
  return (
    isValidSolanaAddress(address) ||
    isValidEvmAddress(address) ||
    isValidMoveOrSuiAddress(address) ||
    isValidTonAddress(address)
  );
}

export function shortenAddress(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

const SOL_NATIVE_MINT = 'So11111111111111111111111111111111111111112';

/**
 * Generates a direct Jupiter DEX swap URL with the target coin mint pre-selected.
 * Trade execution remains strictly manual inside Jupiter Wallet / Jupiter DEX for user safety.
 */
export const DEFAULT_JUPITER_ENTRY_SOL = 0.01;

export function buildJupiterSwapUrl(params: {
  action: 'buy' | 'sell';
  mint: string;
  pairAddress?: string;
  amountSol?: number | null;
}): string {
  const targetMint = params.mint.trim();
  if (!targetMint || targetMint === SOL_NATIVE_MINT) {
    return `https://jup.ag/swap?sell=${SOL_NATIVE_MINT}&buy=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`;
  }
  const inputMint = params.action === 'buy' ? SOL_NATIVE_MINT : targetMint;
  const outputMint = params.action === 'buy' ? targetMint : SOL_NATIVE_MINT;
  const query = new URLSearchParams({
    sell: inputMint,
    buy: outputMint,
    inputMint,
    outputMint,
  });
  const effectiveSol =
    params.action === 'buy'
      ? params.amountSol === undefined
        ? DEFAULT_JUPITER_ENTRY_SOL
        : params.amountSol
      : null;
  if (
    typeof effectiveSol === 'number' &&
    Number.isFinite(effectiveSol) &&
    effectiveSol > 0
  ) {
    const lamports = Math.round(effectiveSol * 1e9);
    if (lamports > 0) {
      query.set('inAmount', String(lamports));
      query.set('amount', String(effectiveSol));
    }
  }
  if (params.pairAddress && params.pairAddress.trim()) {
    query.set('pool', params.pairAddress.trim());
  }
  return `https://jup.ag/swap?${query.toString()}`;
}

export interface PumpFunChainMeta {
  id: PumpFunChainId;
  label: string;
  shortLabel: string;
  nativeSymbol: string;
  badgeClass: string;
}

export const PUMPFUN_CHAIN_LIST: PumpFunChainMeta[] = [
  {
    id: 'all',
    label: 'Semua Chain',
    shortLabel: 'ALL',
    nativeSymbol: 'MULTI',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'solana',
    label: 'Solana',
    shortLabel: 'SOL',
    nativeSymbol: 'SOL',
    badgeClass: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  },
  {
    id: 'ethereum',
    label: 'Ethereum',
    shortLabel: 'ETH',
    nativeSymbol: 'ETH',
    badgeClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  {
    id: 'base',
    label: 'Base',
    shortLabel: 'BASE',
    nativeSymbol: 'ETH',
    badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'bsc',
    label: 'BNB Chain',
    shortLabel: 'BSC',
    nativeSymbol: 'BNB',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  {
    id: 'elysium',
    label: 'Elysium',
    shortLabel: 'ELYS',
    nativeSymbol: 'LAVA',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'hyperevm',
    label: 'HyperEVM',
    shortLabel: 'HYPE',
    nativeSymbol: 'HYPE',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  },
  {
    id: 'arbitrum',
    label: 'Arbitrum',
    shortLabel: 'ARB',
    nativeSymbol: 'ETH',
    badgeClass: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  },
  {
    id: 'polygon',
    label: 'Polygon',
    shortLabel: 'POL',
    nativeSymbol: 'POL',
    badgeClass: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  },
  {
    id: 'avalanche',
    label: 'Avalanche',
    shortLabel: 'AVAX',
    nativeSymbol: 'AVAX',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  {
    id: 'optimism',
    label: 'Optimism',
    shortLabel: 'OP',
    nativeSymbol: 'ETH',
    badgeClass: 'border-red-500/40 bg-red-500/15 text-red-300',
  },
  {
    id: 'sui',
    label: 'Sui',
    shortLabel: 'SUI',
    nativeSymbol: 'SUI',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  {
    id: 'ton',
    label: 'TON',
    shortLabel: 'TON',
    nativeSymbol: 'TON',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  },
  {
    id: 'unichain',
    label: 'Unichain',
    shortLabel: 'UNI',
    nativeSymbol: 'ETH',
    badgeClass: 'border-pink-500/40 bg-pink-500/15 text-pink-300',
  },
  {
    id: 'berachain',
    label: 'Berachain',
    shortLabel: 'BERA',
    nativeSymbol: 'BERA',
    badgeClass: 'border-yellow-500/40 bg-yellow-500/15 text-yellow-200',
  },
  {
    id: 'sonic',
    label: 'Sonic',
    shortLabel: 'S',
    nativeSymbol: 'S',
    badgeClass: 'border-teal-500/40 bg-teal-500/15 text-teal-200',
  },
  {
    id: 'abstract',
    label: 'Abstract',
    shortLabel: 'ABS',
    nativeSymbol: 'ETH',
    badgeClass: 'border-lime-500/40 bg-lime-500/15 text-lime-200',
  },
  {
    id: 'monad',
    label: 'Monad',
    shortLabel: 'MON',
    nativeSymbol: 'MON',
    badgeClass: 'border-purple-400/40 bg-purple-500/15 text-purple-200',
  },
  {
    id: 'cronos',
    label: 'Cronos',
    shortLabel: 'CRO',
    nativeSymbol: 'CRO',
    badgeClass: 'border-slate-500/40 bg-slate-500/15 text-slate-200',
  },
  {
    id: 'linea',
    label: 'Linea',
    shortLabel: 'LINEA',
    nativeSymbol: 'ETH',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'blast',
    label: 'Blast',
    shortLabel: 'BLAST',
    nativeSymbol: 'ETH',
    badgeClass: 'border-yellow-400/40 bg-yellow-500/15 text-yellow-200',
  },
  {
    id: 'arc',
    label: 'Arc',
    shortLabel: 'ARC',
    nativeSymbol: 'ARC',
    badgeClass: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
  },
  {
    id: 'ink',
    label: 'Ink',
    shortLabel: 'INK',
    nativeSymbol: 'ETH',
    badgeClass: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
];

export function normalizeCanonicalChainId(raw?: string): string {
  const c = (raw ?? '').trim().toLowerCase();
  if (!c) return '';
  if (c === 'eth') return 'ethereum';
  if (c === 'bnb') return 'bsc';
  if (c === 'avax') return 'avalanche';
  if (c === 'matic' || c === 'polygon_pos') return 'polygon';
  if (c === 'arb') return 'arbitrum';
  if (c === 'op') return 'optimism';
  if (c === 'hyperliquid' || c === 'hyperevm') return 'hyperevm';
  if (c === 'sui-network') return 'sui';
  return c;
}

export function getPumpFunChainMeta(chainId?: string, address?: string): PumpFunChainMeta {
  const normalized = normalizeCanonicalChainId(chainId);
  if (normalized) {
    const matched = PUMPFUN_CHAIN_LIST.find((c) => c.id === normalized);
    if (matched) return matched;
    if (normalized !== 'all') {
      const label = normalized.charAt(0).toUpperCase() + normalized.slice(1);
      const shortLabel = normalized.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase() || 'CHAIN';
      const nativeSymbol =
        normalized === 'sui'
          ? 'SUI'
          : normalized === 'ton'
          ? 'TON'
          : normalized === 'aptos'
          ? 'APT'
          : normalized === 'tron'
          ? 'TRX'
          : normalized === 'xrpl'
          ? 'XRP'
          : normalized === 'seiv2' || normalized === 'sei'
          ? 'SEI'
          : normalized === 'pulsechain'
          ? 'PLS'
          : normalized === 'celo'
          ? 'CELO'
          : normalized === 'mantle'
          ? 'MNT'
          : 'ETH';
      return {
        id: normalized,
        label,
        shortLabel,
        nativeSymbol,
        badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
      };
    }
  }
  const cleanAddr = address?.trim() ?? '';
  if (cleanAddr.includes('::')) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'sui')!;
  }
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(cleanAddr)) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'ton')!;
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(cleanAddr)) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'ethereum')!;
  }
  return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'solana')!;
}

export function buildPumpFunTradeUrl(mint: string, chainId?: string): string {
  const targetMint = mint.trim();
  const chain = normalizeCanonicalChainId(chainId);
  if (!targetMint || targetMint === SOL_NATIVE_MINT) {
    return 'https://pump.fun/board';
  }
  if (chain && chain !== 'solana') {
    return `https://pump.fun/coin/${encodeURIComponent(targetMint)}?chain=${encodeURIComponent(chain)}`;
  }
  return `https://pump.fun/coin/${encodeURIComponent(targetMint)}`;
}

export function buildChainDexTradeUrl(params: {
  action: 'buy' | 'sell';
  mint: string;
  pairAddress?: string;
  chainId?: string;
  dexUrl?: string;
  amountSol?: number | null;
}): string {
  const chain = normalizeCanonicalChainId(params.chainId);
  const targetMint = params.mint.trim();
  // Solana coins prioritize Jupiter directly
  if (!chain || chain === 'solana') {
    return buildJupiterSwapUrl({
      action: params.action,
      mint: targetMint,
      pairAddress: params.pairAddress,
      amountSol: params.amountSol,
    });
  }
  // Cross-chain tokens (Elysium, ETH, BNB/BSC, Base, etc.) route directly to Pump.fun
  return buildPumpFunTradeUrl(targetMint, chain);
}

export function isPumpFunToken(params: {
  mint?: string;
  dexId?: string;
  url?: string;
  chainId?: string;
}): boolean {
  const mintLower = (params.mint ?? '').trim().toLowerCase();
  const dexLower = (params.dexId ?? '').trim().toLowerCase();
  const urlLower = (params.url ?? '').trim().toLowerCase();
  return (
    mintLower.endsWith('pump') ||
    dexLower.includes('pump') ||
    urlLower.includes('pump.fun')
  );
}

export function getChainDexLabel(chainId?: string, address?: string): string {
  const chain = getPumpFunChainMeta(chainId, address).id;
  if (chain === 'solana') return 'Jupiter';
  return 'Pump.fun';
}

const EXPLORER_LABEL_MAP: Record<string, string> = {
  solana: 'Solscan',
  ethereum: 'Etherscan',
  base: 'BaseScan',
  bsc: 'BscScan',
  elysium: 'ElysiumScan',
  hyperevm: 'HyperEVMScan',
  arbitrum: 'Arbiscan',
  polygon: 'PolygonScan',
  avalanche: 'SnowScan',
  optimism: 'OP Etherscan',
  sui: 'Suiscan',
  ton: 'Tonviewer',
  unichain: 'Uniscan',
  berachain: 'Berascan',
  sonic: 'SonicScan',
  abstract: 'Abscan',
  monad: 'MonadVision',
  cronos: 'Cronoscan',
  linea: 'Lineascan',
  blast: 'Blastscan',
  ink: 'InkScan',
};

export function getChainExplorerLabel(chainId?: string, address?: string): string {
  const chain = String(getPumpFunChainMeta(chainId, address).id);
  return EXPLORER_LABEL_MAP[chain] ?? 'Explorer';
}

const EVM_EXPLORER_BASE_MAP: Record<string, string> = {
  base: 'https://basescan.org',
  ethereum: 'https://etherscan.io',
  bsc: 'https://bscscan.com',
  elysium: 'https://blockscout.l1.elysiumchain.tech',
  hyperevm: 'https://hyperevmscan.io',
  arbitrum: 'https://arbiscan.io',
  polygon: 'https://polygonscan.com',
  avalanche: 'https://snowscan.xyz',
  optimism: 'https://optimistic.etherscan.io',
  unichain: 'https://uniscan.xyz',
  berachain: 'https://berascan.com',
  sonic: 'https://sonicscan.org',
  abstract: 'https://abscan.org',
  monad: 'https://monadvision.com',
  cronos: 'https://cronoscan.com',
  linea: 'https://lineascan.build',
  blast: 'https://blastscan.io',
  ink: 'https://explorer.inkonchain.com',
};

export function buildChainExplorerAccountUrl(
  address: string,
  chainId?: string,
  fallbackUrl?: string
): string {
  const addr = address.trim();
  const chain = String(getPumpFunChainMeta(chainId, addr).id);
  if (chain === 'solana') return `https://solscan.io/account/${encodeURIComponent(addr)}`;
  if (chain === 'sui') {
    return addr.includes('::')
      ? `https://suiscan.xyz/mainnet/coin/${encodeURIComponent(addr)}`
      : `https://suiscan.xyz/mainnet/account/${encodeURIComponent(addr)}`;
  }
  if (chain === 'ton') return `https://tonviewer.com/${encodeURIComponent(addr)}`;
  const evmBase = EVM_EXPLORER_BASE_MAP[chain];
  if (evmBase) return `${evmBase}/address/${encodeURIComponent(addr)}`;
  return fallbackUrl && fallbackUrl.startsWith('http')
    ? fallbackUrl
    : `https://dexscreener.com/${encodeURIComponent(chain)}/${encodeURIComponent(addr)}`;
}

export function buildChainExplorerTxUrl(
  txHash: string,
  chainId?: string,
  fallbackUrl?: string
): string {
  const hash = txHash.trim();
  const inferredChain =
    chainId && chainId.trim()
      ? String(getPumpFunChainMeta(chainId).id)
      : hash.startsWith('0x')
      ? 'ethereum'
      : 'solana';
  if (inferredChain === 'solana' && !hash.startsWith('0x')) {
    return `https://solscan.io/tx/${encodeURIComponent(hash)}`;
  }
  if (inferredChain === 'sui') return `https://suiscan.xyz/mainnet/tx/${encodeURIComponent(hash)}`;
  if (inferredChain === 'ton') return `https://tonviewer.com/transaction/${encodeURIComponent(hash)}`;
  const evmBase = EVM_EXPLORER_BASE_MAP[inferredChain];
  if (evmBase) return `${evmBase}/tx/${encodeURIComponent(hash)}`;
  return fallbackUrl && fallbackUrl.startsWith('http')
    ? fallbackUrl
    : `https://dexscreener.com/search?q=${encodeURIComponent(hash)}`;
}

export class WalletPartialConnectError extends Error {
  connectedAddress?: string;
  providerType: WalletProviderType;
  constructor(message: string, providerType: ExtensionWalletType, connectedAddress?: string) {
    super(message);
    this.name = 'WalletPartialConnectError';
    this.providerType = normalizeWalletProviderForSession(providerType, false);
    this.connectedAddress = connectedAddress;
  }
}

export function getProviderDisplayName(type: ExtensionWalletType): string {
  if (type === 'phantom') return 'Phantom Wallet';
  if (type === 'backpack') return 'Backpack Wallet';
  if (type === 'bitget') return 'Bitget Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'trust') return 'Trust Wallet';
  if (type === 'solana_generic') return 'Mobile Solana Wallet';
  return 'Solflare Wallet';
}

function getProviderShortName(type: ExtensionWalletType): string {
  if (type === 'phantom') return 'Phantom';
  if (type === 'backpack') return 'Backpack';
  if (type === 'bitget') return 'Bitget Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'trust') return 'Trust Wallet';
  if (type === 'solana_generic') return 'Solana Wallet';
  return 'Solflare';
}

export function normalizeWalletProviderForSession(
  raw: ExtensionWalletType | EvmWalletType | WalletProviderType,
  isEvm = false
): WalletProviderType {
  if (raw === 'trust') return 'trust';
  if (raw === 'rabby') return 'rabby';
  if (raw === 'backpack') return 'backpack';
  if (raw === 'solana_generic') return 'phantom';
  if (!isEvm && raw === 'evm') return 'phantom';
  return raw as WalletProviderType;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMsg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(timeoutMsg)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function normalizeSignatureToBase58(signResult: unknown): string | null {
  if (!signResult) return null;
  if (typeof signResult === 'string') {
    const trimmed = signResult.trim();
    if (!trimmed) return null;
    if (/^[0-9a-fA-F]{128}$/.test(trimmed)) {
      const bytes = new Uint8Array(64);
      for (let i = 0; i < 64; i++) {
        bytes[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
      }
      return bs58.encode(bytes);
    }
    if (/[+/=]/.test(trimmed)) {
      try {
        const binary = atob(trimmed);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bs58.encode(bytes);
      } catch {
        // Fall through to returning raw string
      }
    }
    return trimmed;
  }
  if (signResult instanceof Uint8Array) {
    return bs58.encode(signResult);
  }
  if (ArrayBuffer.isView(signResult)) {
    return bs58.encode(
      new Uint8Array(signResult.buffer, signResult.byteOffset, signResult.byteLength)
    );
  }
  if (
    signResult instanceof ArrayBuffer ||
    Object.prototype.toString.call(signResult) === '[object ArrayBuffer]'
  ) {
    return bs58.encode(new Uint8Array(signResult as ArrayBuffer));
  }
  if (Array.isArray(signResult)) {
    return bs58.encode(new Uint8Array(signResult));
  }
  if (typeof signResult === 'object') {
    const obj = signResult as {
      signature?: unknown;
      data?: number[];
      length?: unknown;
      [idx: number]: unknown;
    };
    if (obj.signature !== undefined) {
      return normalizeSignatureToBase58(obj.signature);
    }
    if (Array.isArray(obj.data)) {
      return bs58.encode(new Uint8Array(obj.data));
    }
    if (typeof obj.length === 'number' && obj.length > 0 && obj.length <= 256) {
      const bytes = new Uint8Array(obj.length);
      for (let i = 0; i < obj.length; i++) {
        bytes[i] = Number(obj[i]) & 0xff;
      }
      return bs58.encode(bytes);
    }
  }
  return null;
}

function isUserRejectedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  const errObj = err as { code?: number; error?: { code?: number } } | null;
  const code = errObj?.code ?? errObj?.error?.code;
  return (
    code === 4001 ||
    msg.includes('user rejected') ||
    msg.includes('rejected the request') ||
    msg.includes('declined') ||
    msg.includes('denied') ||
    msg.includes('cancelled') ||
    msg.includes('canceled')
  );
}

function extractAddressFromPublicKey(pk: SolanaPublicKeyLike | undefined | null): string | null {
  if (!pk) return null;
  const addr = typeof pk.toBase58 === 'function' ? pk.toBase58() : pk.toString();
  return isValidSolanaAddress(addr) ? addr : null;
}

async function connectInjectedProviderSpecific(
  provider: SolanaWalletProvider,
  providerType: ExtensionWalletType,
  label: string
): Promise<string> {
  // Fast-path if already connected with valid publicKey
  if (provider.isConnected) {
    const existingAddr = extractAddressFromPublicKey(provider.publicKey);
    if (existingAddr) return existingAddr;
  }

  // Bitget Wallet (and legacy BitKeep) specific connection lifecycle
  if (providerType === 'bitget') {
    let connectResult: { publicKey?: SolanaPublicKeyLike } | void;
    try {
      connectResult = await withTimeout(
        provider.connect(),
        25_000,
        `Koneksi ke ${label} melebihi batas waktu. Buka ekstensi ${label}, pastikan jaringan Solana aktif, lalu setujui koneksi.`
      );
    } catch (bitgetErr) {
      if (isUserRejectedError(bitgetErr)) {
        throw new Error(`Permintaan koneksi dibatalkan di ekstensi ${label}.`);
      }
      const existingAddr = extractAddressFromPublicKey(provider.publicKey);
      if (existingAddr) return existingAddr;

      try {
        await new Promise((r) => window.setTimeout(r, 150));
        connectResult = await withTimeout(
          provider.connect({ onlyIfTrusted: false }),
          25_000,
          `Koneksi ke ${label} timeout. Pastikan ekstensi ${label} tidak terkunci dan akun Solana tersedia.`
        );
      } catch (retryErr) {
        if (isUserRejectedError(retryErr)) {
          throw new Error(`Permintaan koneksi dibatalkan di ekstensi ${label}.`);
        }
        const detail =
          retryErr instanceof Error ? retryErr.message : 'Ekstensi Bitget Wallet tidak merespons.';
        throw new Error(`Gagal menghubungkan ${label}: ${detail}`);
      }
    }

    let pk =
      (connectResult && typeof connectResult === 'object' && 'publicKey' in connectResult
        ? connectResult.publicKey
        : undefined) ?? provider.publicKey;

    if (!pk) {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => window.setTimeout(r, 60));
        if (provider.publicKey) {
          pk = provider.publicKey;
          break;
        }
      }
    }

    const resolvedAddr = extractAddressFromPublicKey(pk);
    if (!resolvedAddr) {
      throw new Error(
        `Gagal membaca public key dari ${label}. Pastikan akun Solana aktif & ekstensi sudah dibuka kuncinya.`
      );
    }
    return resolvedAddr;
  }

  // Phantom & Solflare injected connection flow (never call disconnect() before retrying connect())
  let connectResult: { publicKey?: SolanaPublicKeyLike } | void;
  try {
    connectResult = await withTimeout(
      provider.connect({ onlyIfTrusted: false }),
      25_000,
      `Koneksi ke ${label} melebihi batas waktu. Buka popup ekstensi ${label} untuk menyetujui koneksi, lalu coba lagi.`
    );
  } catch (firstErr) {
    if (isUserRejectedError(firstErr)) {
      throw new Error(`Permintaan koneksi dibatalkan di ekstensi ${label}.`);
    }
    if (provider.publicKey) {
      connectResult = { publicKey: provider.publicKey };
    } else {
      try {
        await new Promise((r) => window.setTimeout(r, 150));
        connectResult = await withTimeout(
          provider.connect(),
          25_000,
          `Koneksi ke ${label} timeout. Pastikan ekstensi ${label} sudah dibuka kuncinya.`
        );
      } catch (retryErr) {
        if (isUserRejectedError(retryErr)) {
          throw new Error(`Permintaan koneksi dibatalkan di ekstensi ${label}.`);
        }
        if (provider.publicKey) {
          connectResult = { publicKey: provider.publicKey };
        } else {
          const detail =
            retryErr instanceof Error ? retryErr.message : 'Gagal terhubung ke provider wallet.';
          throw new Error(`Gagal menghubungkan ${label}: ${detail}`);
        }
      }
    }
  }

  let publicKeyObj =
    (connectResult && typeof connectResult === 'object' && 'publicKey' in connectResult
      ? connectResult.publicKey
      : undefined) ?? provider.publicKey;

  if (!publicKeyObj) {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => window.setTimeout(r, 50));
      if (provider.publicKey) {
        publicKeyObj = provider.publicKey;
        break;
      }
    }
  }

  const addr = extractAddressFromPublicKey(publicKeyObj);
  if (!addr) {
    throw new Error(`Gagal membaca public key dari ${label}. Pastikan akun Solana aktif di ekstensi.`);
  }
  return addr;
}

export async function safeParseJsonResponse<T>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trimStart();
  const looksLikeHtml =
    trimmed.startsWith('<') ||
    trimmed.toLowerCase().startsWith('<!doctype');

  if (looksLikeHtml) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status}).`);
    }
    throw new Error(
      'Server mengembalikan halaman HTML bukan JSON (kemungkinan server sedang restart atau rute API belum siap).'
    );
  }

  let parsed: unknown = null;
  if (trimmed.length > 0) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(
        res.ok
          ? 'Format respons server bukan JSON yang valid.'
          : `${fallbackError} (HTTP ${res.status}).`
      );
    }
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === 'object' ? (parsed as { error?: string }) : {};
    throw new Error(errObj.error || `${fallbackError} (HTTP ${res.status}).`);
  }

  return (parsed ?? {}) as T;
}

/**
 * Attempts a non-intrusive silent reconnect for existing Phantom/Solflare/Bitget sessions
 * during RPC portfolio refresh without prompting unwanted extension popups.
 */
export async function trySilentReconnectProvider(
  providerType: WalletProviderType,
  isEvm?: boolean
): Promise<{ reconnected: boolean; address?: string }> {
  if (providerType === 'manual') return { reconnected: false };

  if (
    isEvm ||
    providerType === 'metamask' ||
    providerType === 'okx' ||
    providerType === 'coinbase' ||
    providerType === 'evm'
  ) {
    const ethProv = getEvmProvider(providerType as EvmWalletType);
    if (!ethProv) return { reconnected: false };
    try {
      const accounts = (await withTimeout(
        ethProv.request({ method: 'eth_accounts' }),
        1_800,
        'Timeout reconnect EVM'
      )) as string[];
      const addr = Array.isArray(accounts) ? accounts[0] : '';
      if (addr && isValidEvmAddress(addr)) {
        return { reconnected: true, address: addr };
      }
    } catch {
      // Non-fatal silent reconnect
    }
    return { reconnected: false };
  }

  const provider = getWalletProvider(providerType as ExtensionWalletType);
  if (provider) {
    const existing = extractAddressFromPublicKey(provider.publicKey);
    if (provider.isConnected && existing) {
      return { reconnected: true, address: existing };
    }
    try {
      if (providerType === 'bitget') {
        if (provider.isConnected) {
          await withTimeout(provider.connect(), 1_800, 'Timeout reconnect Bitget');
        }
      } else {
        await withTimeout(
          provider.connect({ onlyIfTrusted: true }),
          1_800,
          `Timeout silent reconnect ${providerType}`
        );
      }
      const resolved = extractAddressFromPublicKey(provider.publicKey);
      if (resolved) return { reconnected: true, address: resolved };
    } catch {
      // Non-fatal: silent reconnect failed, caller falls back to existing address
    }
  }

  const standardWallet = getWalletStandardProvider(providerType as ExtensionWalletType);
  const connectFeature = standardWallet?.features?.['standard:connect']?.connect;
  if (connectFeature) {
    try {
      const res = await withTimeout(
        connectFeature({ silent: true }),
        1_800,
        'Timeout Wallet Standard silent reconnect'
      );
      const accAddr = res.accounts?.[0]?.address ?? standardWallet?.accounts?.[0]?.address;
      if (accAddr && isValidSolanaAddress(accAddr)) {
        return { reconnected: true, address: accAddr };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return { reconnected: false };
}

interface CachedAuthNonce {
  nonce: string;
  nonceToken?: string;
  expiresAt: number;
}

let cachedAuthNonce: CachedAuthNonce | null = null;
let noncePrefetchInFlight: Promise<CachedAuthNonce | null> | null = null;

export async function prefetchAuthNonce(): Promise<CachedAuthNonce | null> {
  const now = Date.now();
  if (cachedAuthNonce && cachedAuthNonce.expiresAt - now > 20_000) {
    return cachedAuthNonce;
  }
  if (noncePrefetchInFlight) {
    return noncePrefetchInFlight;
  }
  noncePrefetchInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/nonce');
      const data = await safeParseJsonResponse<{
        nonce?: string;
        nonceToken?: string;
        expiresAt?: number;
      }>(res, 'Gagal mengambil nonce autentikasi');
      if (data.nonce && data.expiresAt) {
        cachedAuthNonce = {
          nonce: data.nonce,
          nonceToken: data.nonceToken,
          expiresAt: data.expiresAt,
        };
        return cachedAuthNonce;
      }
      return null;
    } catch {
      return null;
    } finally {
      noncePrefetchInFlight = null;
    }
  })();
  return noncePrefetchInFlight;
}

function takeValidCachedNonce(): { nonce: string; nonceToken?: string } | null {
  if (!cachedAuthNonce) return null;
  if (cachedAuthNonce.expiresAt - Date.now() < 12_000) {
    cachedAuthNonce = null;
    return null;
  }
  const val = {
    nonce: cachedAuthNonce.nonce,
    nonceToken: cachedAuthNonce.nonceToken,
  };
  cachedAuthNonce = null;
  return val;
}

async function signWithWalletStandard(
  standardWallet: WalletStandardWallet,
  account: WalletStandardAccount,
  encodedMessage: Uint8Array,
  label: string
): Promise<string | null> {
  const signFeature = standardWallet.features?.['solana:signMessage']?.signMessage;
  if (!signFeature) {
    throw new Error(`${label} tidak mendukung metode signMessage.`);
  }
  let accountToUse = account;
  if (!accountToUse.publicKey && accountToUse.address && isValidSolanaAddress(accountToUse.address)) {
    accountToUse = {
      ...accountToUse,
      publicKey: bs58.decode(accountToUse.address),
    };
  }
  const outputs = await withTimeout(
    signFeature({ account: accountToUse, message: encodedMessage }),
    25_000,
    `Tanda tangan di ${label} melebihi batas waktu.`
  );
  const firstOutput = Array.isArray(outputs) ? outputs[0] : outputs;
  return normalizeSignatureToBase58(firstOutput);
}

export async function connectAndAuthenticateWallet(
  providerType: ExtensionWalletType,
  options?: {
    preLoginWhales?: unknown[];
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  signature: string;
  siwxVerified?: boolean;
  siwxStandard?: 'CAIP-122';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const label = getProviderShortName(providerType);
  let provider = getWalletProvider(providerType);
  let standardWallet = getWalletStandardProvider(providerType);

  if (!provider && !standardWallet) {
    refreshWalletDiscovery();
    provider = getWalletProvider(providerType);
    standardWallet = getWalletStandardProvider(providerType);
  }

  if (!provider && !standardWallet) {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => window.setTimeout(r, 120));
      provider = getWalletProvider(providerType);
      standardWallet = getWalletStandardProvider(providerType);
      if (provider || standardWallet) break;
    }
  }

  if (!provider && !standardWallet) {
    const env = getWalletEnvironmentDiagnostics();
    if (env.inIframe) {
      throw new Error(
        `Browser memblokir ekstensi ${label} di dalam frame preview ini. Klik tombol "Buka di Tab Baru" di atas agar ${label} dapat terhubung langsung.`
      );
    }
    if (env.isMobile && providerType === 'phantom') {
      throw new Error(
        `Phantom tidak terdeteksi di browser mobile ini. Buka halaman ini lewat aplikasi Phantom ("Buka di Browser Phantom") atau masukkan alamat wallet secara manual.`
      );
    }
    const hint =
      providerType === 'bitget'
        ? ' Pastikan ekstensi Bitget Wallet sudah terpasang, aktif di browser, dan jaringan Solana diaktifkan.'
        : '';
    throw new Error(
      `Ekstensi wallet ${label} tidak terdeteksi di browser ini.${hint} Pastikan ekstensi ${label} aktif & tidak terkunci lalu tekan "Refresh & Deteksi Ulang", atau masukkan alamat wallet Solana secara manual.`
    );
  }

  // Warm nonce concurrently while user approves extension connect popup
  const nonceWarmPromise = !cachedAuthNonce ? prefetchAuthNonce() : Promise.resolve(cachedAuthNonce);

  options?.onStep?.(`Menghubungkan ${label} (CAIP-122 SIWx)...`);

  let address = '';
  let standardAccount: WalletStandardAccount | null = null;
  let useStandardOnly = !provider;

  if (provider) {
    try {
      address = await connectInjectedProviderSpecific(provider, providerType, label);
    } catch (injectedErr) {
      if (isUserRejectedError(injectedErr) || !standardWallet) {
        throw injectedErr;
      }
      useStandardOnly = true;
    }
  }

  if (useStandardOnly && standardWallet) {
    const preConnectedAcc = standardWallet.accounts?.[0];
    if (preConnectedAcc?.address && isValidSolanaAddress(preConnectedAcc.address)) {
      standardAccount = preConnectedAcc;
      address = preConnectedAcc.address;
    } else {
      const connectFeature = standardWallet.features?.['standard:connect']?.connect;
      if (!connectFeature) {
        throw new Error(`${label} (Wallet Standard) belum siap menerima koneksi.`);
      }
      const res = await withTimeout(
        connectFeature({ silent: false }),
        25_000,
        `Koneksi ke ${label} timeout. Silakan setujui koneksi di ekstensi.`
      );
      const acc = res.accounts?.[0] ?? standardWallet.accounts?.[0];
      if (!acc?.address) {
        throw new Error(`Tidak ada akun Solana aktif pada ${label}.`);
      }
      standardAccount = acc;
      address = acc.address;
    }
  } else if (standardWallet && !standardAccount) {
    standardAccount =
      standardWallet.accounts?.find((acc) => acc.address === address) ??
      standardWallet.accounts?.[0] ??
      (isValidSolanaAddress(address)
        ? { address, publicKey: bs58.decode(address) }
        : null);
  }

  if (!isValidSolanaAddress(address)) {
    throw new Error(`Alamat public key dari ${label} tidak valid (${address || 'kosong'}).`);
  }

  // Step 1: Consume warmed server nonce (0ms) & construct standard CAIP-122 SIWx message
  let usedNonceEntry = takeValidCachedNonce();
  let message = '';
  if (!usedNonceEntry) {
    const awaitedNonce = await nonceWarmPromise;
    if (awaitedNonce?.nonce) {
      usedNonceEntry = takeValidCachedNonce() ?? {
        nonce: awaitedNonce.nonce,
        nonceToken: awaitedNonce.nonceToken,
      };
    }
  }

  if (usedNonceEntry) {
    const siwxPayload = buatPesanSIWx({
      chainName: 'Solana',
      address,
      chainId: 'mainnet-beta',
      nonce: usedNonceEntry.nonce,
    });
    message = siwxPayload.message;
    void prefetchAuthNonce();
  } else {
    const challengeRes = await fetch('/api/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        provider: getProviderDisplayName(providerType),
        standard: 'caip122',
      }),
    });
    const challengeData = await safeParseJsonResponse<{
      nonce: string;
      nonceToken?: string;
      message: string;
    }>(challengeRes, 'Gagal membuat challenge autentikasi');
    usedNonceEntry = {
      nonce: challengeData.nonce,
      nonceToken: challengeData.nonceToken,
    };
    message = challengeData.message;
  }

  const encodedMessage = new TextEncoder().encode(message);

  // Step 2: Immediate off-chain signMessage popup (CAIP-122 SIWx Read-Only)
  options?.onStep?.(
    `Setujui tanda tangan CAIP-122 SIWx di popup ${label} (gratis, masa berlaku 5 menit)...`
  );
  let signatureBase58: string | null = null;
  try {
    if (!useStandardOnly && provider && typeof provider.signMessage === 'function') {
      let signResult: unknown;
      if (providerType === 'bitget') {
        try {
          signResult = await withTimeout(
            provider.signMessage(encodedMessage),
            25_000,
            `Tanda tangan di ${label} melebihi batas waktu.`
          );
        } catch (bitgetSignErr) {
          if (isUserRejectedError(bitgetSignErr)) throw bitgetSignErr;
          signResult = await withTimeout(
            provider.signMessage(encodedMessage, 'utf8'),
            25_000,
            `Tanda tangan di ${label} melebihi batas waktu.`
          );
        }
      } else {
        try {
          signResult = await withTimeout(
            provider.signMessage(encodedMessage, 'utf8'),
            25_000,
            `Tanda tangan di ${label} melebihi batas waktu.`
          );
        } catch (signErr) {
          if (isUserRejectedError(signErr)) throw signErr;
          try {
            signResult = await withTimeout(
              provider.signMessage(encodedMessage),
              25_000,
              `Tanda tangan di ${label} melebihi batas waktu.`
            );
          } catch (fallbackSignErr) {
            if (isUserRejectedError(fallbackSignErr)) throw fallbackSignErr;
            if (standardWallet && standardAccount) {
              signatureBase58 = await signWithWalletStandard(
                standardWallet,
                standardAccount,
                encodedMessage,
                label
              );
            } else {
              throw fallbackSignErr;
            }
          }
        }
      }
      if (!signatureBase58 && signResult !== undefined) {
        signatureBase58 = normalizeSignatureToBase58(signResult);
      }
    } else if (standardWallet && standardAccount) {
      signatureBase58 = await signWithWalletStandard(
        standardWallet,
        standardAccount,
        encodedMessage,
        label
      );
    } else {
      throw new Error(`${label} tidak menyediakan fungsi signMessage.`);
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Gagal menandatangani challenge.';
    const friendly = isUserRejectedError(err)
      ? `Tanda tangan verifikasi dibatalkan di ${label}. Anda dapat mencoba verifikasi ulang atau langsung masuk dengan alamat terdeteksi.`
      : `Wallet ${label} terhubung (${shortenAddress(address, 5)}), namun tanda tangan pesan gagal: ${rawMsg}`;
    throw new WalletPartialConnectError(friendly, providerType, address);
  }

  if (!signatureBase58) {
    throw new WalletPartialConnectError(
      `Wallet ${label} terhubung (${shortenAddress(address, 5)}), tetapi ekstensi tidak mengembalikan signature yang valid.`,
      providerType,
      address
    );
  }

  // Step 3: Single-request CAIP-122 Ed25519 verification + session creation + whale merge
  options?.onStep?.('Memverifikasi tanda tangan CAIP-122 SIWx (Ed25519)...');
  let verifyRes: Response;
  try {
    verifyRes = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        signature: signatureBase58,
        provider: normalizeWalletProviderForSession(providerType, false),
        nonce: usedNonceEntry?.nonce ?? undefined,
        nonceToken: usedNonceEntry?.nonceToken ?? undefined,
        message,
        preLoginWhales: options?.preLoginWhales,
      }),
    });
  } catch {
    throw new WalletPartialConnectError(
      `Wallet ${label} terhubung (${shortenAddress(address, 5)}), namun koneksi ke server verifikasi terputus.`,
      providerType,
      address
    );
  }

  // Self-heal once if pre-warmed nonce was invalidated by a server restart
  if (verifyRes.status === 401 && usedNonceEntry) {
    cachedAuthNonce = null;
    try {
      options?.onStep?.(`Menyegarkan tantangan CAIP-122 SIWx ${label}...`);
      const freshChallengeRes = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address,
          provider: getProviderDisplayName(providerType),
          standard: 'caip122',
        }),
      });
      const freshChallenge = await safeParseJsonResponse<{
        nonce: string;
        nonceToken?: string;
        message: string;
      }>(freshChallengeRes, 'Gagal memperbarui challenge autentikasi');
      const freshEncoded = new TextEncoder().encode(freshChallenge.message);
      let freshSig: string | null = null;
      if (!useStandardOnly && provider && typeof provider.signMessage === 'function') {
        const res2 =
          providerType === 'bitget'
            ? await withTimeout(provider.signMessage(freshEncoded), 25_000, `Tanda tangan di ${label} timeout.`)
            : await withTimeout(provider.signMessage(freshEncoded, 'utf8'), 25_000, `Tanda tangan di ${label} timeout.`);
        freshSig = normalizeSignatureToBase58(res2);
      } else if (standardWallet && standardAccount) {
        freshSig = await signWithWalletStandard(standardWallet, standardAccount, freshEncoded, label);
      }
      if (freshSig) {
        signatureBase58 = freshSig;
        verifyRes = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address,
            signature: signatureBase58,
            provider: normalizeWalletProviderForSession(providerType, false),
            nonce: freshChallenge.nonce,
            nonceToken: freshChallenge.nonceToken,
            message: freshChallenge.message,
            preLoginWhales: options?.preLoginWhales,
          }),
        });
      }
    } catch (retryErr) {
      if (isUserRejectedError(retryErr)) {
        throw new WalletPartialConnectError(
          `Tanda tangan verifikasi dibatalkan di ${label}. Anda dapat mencoba verifikasi ulang atau langsung masuk dengan alamat terdeteksi.`,
          providerType,
          address
        );
      }
    }
  }

  let verifiedPayload: {
    verified: boolean;
    siwxVerified?: boolean;
    siwxStandard?: 'CAIP-122';
    address: string;
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  };
  try {
    verifiedPayload = await safeParseJsonResponse<{
      verified: boolean;
      siwxVerified?: boolean;
      siwxStandard?: 'CAIP-122';
      address: string;
      verifiedAt: string;
      sessionToken?: string;
      profile?: WalletProfileState;
    }>(verifyRes, 'Verifikasi tanda tangan server gagal');
  } catch (verifyErr) {
    throw new WalletPartialConnectError(
      verifyErr instanceof Error ? verifyErr.message : 'Verifikasi tanda tangan server gagal.',
      providerType,
      address
    );
  }

  return {
    address: verifiedPayload.address,
    signature: signatureBase58,
    siwxVerified: verifiedPayload.siwxVerified,
    siwxStandard: verifiedPayload.siwxStandard,
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

const SOLANA_MEMO_PROGRAM_ID_STR = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Signs and submits a real Solana Mainnet Memo transaction on-chain (~0.000005 SOL network fee)
 * and verifies the confirmed transaction + nonce directly via Solana Mainnet RPC.
 */
export async function connectAndAuthenticateWalletOnChain(
  providerType: ExtensionWalletType,
  options?: {
    preLoginWhales?: unknown[];
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  signature: string;
  onChainTxSignature: string;
  onChainVerified: boolean;
  authMethod: 'onchain_tx';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const label = getProviderShortName(providerType);
  let provider = getWalletProvider(providerType);
  let standardWallet = getWalletStandardProvider(providerType);
  if (!provider && !standardWallet) {
    refreshWalletDiscovery();
    provider = getWalletProvider(providerType);
    standardWallet = getWalletStandardProvider(providerType);
  }
  if (!provider && !standardWallet) {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => window.setTimeout(r, 120));
      provider = getWalletProvider(providerType);
      standardWallet = getWalletStandardProvider(providerType);
      if (provider || standardWallet) break;
    }
  }

  if (!provider && !standardWallet) {
    throw new Error(
      `Ekstensi wallet ${label} tidak terdeteksi untuk tanda tangan on-chain.`
    );
  }

  options?.onStep?.(`Menghubungkan ${label} untuk tanda tangan on-chain...`);
  let address = '';
  let standardAccount: WalletStandardAccount | null = null;
  let useStandardOnly = !provider;

  if (provider) {
    try {
      address = await connectInjectedProviderSpecific(provider, providerType, label);
    } catch (injectedErr) {
      if (isUserRejectedError(injectedErr) || !standardWallet) {
        throw injectedErr;
      }
      useStandardOnly = true;
    }
  }

  if (useStandardOnly && standardWallet) {
    const preConnectedAcc = standardWallet.accounts?.[0];
    if (preConnectedAcc?.address && isValidSolanaAddress(preConnectedAcc.address)) {
      standardAccount = preConnectedAcc;
      address = preConnectedAcc.address;
    } else {
      const connectFeature = standardWallet.features?.['standard:connect']?.connect;
      if (!connectFeature) throw new Error(`${label} belum siap menerima koneksi.`);
      const res = await withTimeout(
        connectFeature({ silent: false }),
        25_000,
        `Koneksi ke ${label} timeout.`
      );
      const acc = res.accounts?.[0] ?? standardWallet.accounts?.[0];
      if (!acc?.address) throw new Error(`Tidak ada akun Solana aktif pada ${label}.`);
      standardAccount = acc;
      address = acc.address;
    }
  } else if (standardWallet && !standardAccount) {
    standardAccount =
      standardWallet.accounts?.find((acc) => acc.address === address) ??
      standardWallet.accounts?.[0] ??
      (isValidSolanaAddress(address)
        ? { address, publicKey: bs58.decode(address) }
        : null);
  }

  if (!isValidSolanaAddress(address)) {
    throw new Error(`Alamat public key dari ${label} tidak valid.`);
  }

  // Get fresh server nonce + recent blockhash concurrently
  options?.onStep?.('Menyiapkan transaksi Memo on-chain & blockhash Solana Mainnet...');
  const [nonceData, bhRes] = await Promise.all([
    prefetchAuthNonce().then((n) => n ?? takeValidCachedNonce() ?? null),
    fetch('/api/solana/latest-blockhash'),
  ]);

  const activeNonce = takeValidCachedNonce() ?? nonceData;
  if (!activeNonce?.nonce) {
    throw new Error('Gagal mengambil nonce server untuk autentikasi on-chain.');
  }
  void prefetchAuthNonce();

  const bhJson = await safeParseJsonResponse<{ blockhash: string }>(
    bhRes,
    'Gagal mengambil blockhash Solana Mainnet'
  );

  const { PublicKey, Transaction, TransactionInstruction } = await import('@solana/web3.js');
  const payerPubKey = new PublicKey(address);
  const memoProgramId = new PublicKey(SOLANA_MEMO_PROGRAM_ID_STR);
  const memoPayload = `Quenvora-OnChain-Auth|wallet=${address}|nonce=${activeNonce.nonce}`;
  const tx = new Transaction();
  tx.recentBlockhash = bhJson.blockhash as import('@solana/web3.js').Transaction['recentBlockhash'];
  tx.feePayer = payerPubKey;
  tx.add(
    new TransactionInstruction({
      keys: [{ pubkey: payerPubKey, isSigner: true, isWritable: true }],
      programId: memoProgramId,
      data: new TextEncoder().encode(memoPayload) as unknown as Buffer,
    })
  );

  options?.onStep?.(
    `Setujui transaksi Memo on-chain di popup ${label} (~0.000005 SOL gas)...`
  );

  let txSignature = '';
  try {
    if (!useStandardOnly && provider && typeof provider.signTransaction === 'function') {
      const signedTx = await withTimeout(
        provider.signTransaction(tx),
        35_000,
        `Tanda tangan transaksi on-chain di ${label} melebihi batas waktu.`
      );
      const rawBytes = await Promise.resolve(signedTx.serialize());
      const sendRes = await fetch('/api/solana/send-raw-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: uint8ToBase64(rawBytes) }),
      });
      const sendData = await safeParseJsonResponse<{ signature: string }>(
        sendRes,
        'Gagal menyiarkan transaksi on-chain ke Solana RPC'
      );
      txSignature = sendData.signature;
    } else if (!useStandardOnly && provider && typeof provider.signAndSendTransaction === 'function') {
      const res = await withTimeout(
        provider.signAndSendTransaction(tx),
        35_000,
        `Tanda tangan & kirim transaksi on-chain di ${label} melebihi batas waktu.`
      );
      txSignature = typeof res === 'string' ? res : res?.signature ?? '';
    } else if (
      standardWallet &&
      standardAccount &&
      standardWallet.features?.['solana:signTransaction']?.signTransaction
    ) {
      const unsignedBytes = await Promise.resolve(
        tx.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        })
      );
      const outputs = await withTimeout(
        standardWallet.features['solana:signTransaction'].signTransaction({
          account: standardAccount,
          transaction: unsignedBytes,
        }),
        35_000,
        `Tanda tangan on-chain di ${label} timeout.`
      );
      const signedBytes = outputs?.[0]?.signedTransaction;
      if (!signedBytes) throw new Error('Wallet tidak mengembalikan transaksi bertanda tangan.');
      const sendRes = await fetch('/api/solana/send-raw-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: uint8ToBase64(signedBytes) }),
      });
      const sendData = await safeParseJsonResponse<{ signature: string }>(
        sendRes,
        'Gagal menyiarkan transaksi on-chain ke Solana RPC'
      );
      txSignature = sendData.signature;
    } else {
      throw new Error(`${label} belum mendukung penandatanganan transaksi Solana on-chain.`);
    }
  } catch (err) {
    if (isUserRejectedError(err)) {
      throw new Error(`Tanda tangan transaksi on-chain dibatalkan di ${label}.`);
    }
    const detail = err instanceof Error ? err.message : 'Gagal mengirim transaksi on-chain.';
    throw new Error(
      `Tanda tangan on-chain gagal: ${detail} (Pastikan saldo SOL cukup untuk biaya gas ~0.000005 SOL atau gunakan Tanda Tangan Ed25519 Off-Chain).`
    );
  }

  if (!txSignature) {
    throw new Error('Transaksi berhasil ditandatangani tetapi signature tidak diterima.');
  }

  options?.onStep?.('Mengonfirmasi bukti transaksi langsung di Solana Mainnet RPC...');
  const verifyRes = await fetch('/api/auth/verify-onchain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      txSignature,
      provider: normalizeWalletProviderForSession(providerType, false),
      nonce: activeNonce.nonce,
      nonceToken: activeNonce.nonceToken,
      preLoginWhales: options?.preLoginWhales,
    }),
  });

  const verifiedPayload = await safeParseJsonResponse<{
    verified: boolean;
    onChainVerified: boolean;
    onChainTxSignature: string;
    authMethod: 'onchain_tx';
    address: string;
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  }>(verifyRes, 'Verifikasi transaksi on-chain gagal');

  return {
    address: verifiedPayload.address,
    signature: verifiedPayload.onChainTxSignature,
    onChainTxSignature: verifiedPayload.onChainTxSignature,
    onChainVerified: verifiedPayload.onChainVerified,
    authMethod: 'onchain_tx',
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

const STORAGE_DEVICE_WALLETS_KEY = 'quenvora_device_wallets_v1';

export function readPrivateDeviceWallets(): SavedWalletLoginRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_DEVICE_WALLETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (w): w is SavedWalletLoginRecord =>
          Boolean(w && typeof w.address === 'string' && isValidSupportedAddress(w.address))
      )
      .sort((a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime());
  } catch {
    return [];
  }
}

export function recordPrivateDeviceWallet(params: {
  address: string;
  provider: WalletProviderType;
  walletChain?: string;
  authMethod: SavedWalletLoginRecord['authMethod'];
  onChainVerified?: boolean;
  onChainTxSignature?: string;
}): void {
  const cleanAddr = params.address?.trim();
  if (!cleanAddr || !isValidSupportedAddress(cleanAddr)) return;
  try {
    const list = readPrivateDeviceWallets();
    const nowIso = new Date().toISOString();
    const idx = list.findIndex((item) => item.address.toLowerCase() === cleanAddr.toLowerCase());
    if (idx >= 0) {
      const prev = list[idx];
      list[idx] = {
        address: prev.address,
        provider: params.provider,
        walletChain: params.walletChain || prev.walletChain,
        authMethod:
          params.authMethod === 'onchain_tx'
            ? 'onchain_tx'
            : params.authMethod !== 'manual'
            ? prev.authMethod === 'onchain_tx'
              ? 'onchain_tx'
              : params.authMethod
            : prev.authMethod,
        onChainVerified: Boolean(prev.onChainVerified || params.onChainVerified),
        onChainTxSignature: params.onChainTxSignature || prev.onChainTxSignature,
        label: prev.label,
        firstLoginAt: prev.firstLoginAt,
        lastLoginAt: nowIso,
        loginCount: (prev.loginCount || 0) + 1,
      };
    } else {
      list.unshift({
        address: cleanAddr,
        provider: params.provider,
        walletChain: params.walletChain,
        authMethod: params.authMethod,
        onChainVerified: Boolean(params.onChainVerified),
        onChainTxSignature: params.onChainTxSignature,
        firstLoginAt: nowIso,
        lastLoginAt: nowIso,
        loginCount: 1,
      });
    }
    const sorted = list
      .sort((a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime())
      .slice(0, 30);
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage errors
  }
}

function mergeDeviceAndSessionWallets(
  serverList: SavedWalletLoginRecord[],
  deviceList: SavedWalletLoginRecord[]
): SavedWalletLoginRecord[] {
  const map = new Map<string, SavedWalletLoginRecord>();
  for (const item of deviceList) {
    map.set(item.address.toLowerCase(), item);
  }
  for (const item of serverList) {
    const k = item.address.toLowerCase();
    const prev = map.get(k);
    map.set(k, prev ? { ...prev, ...item, label: item.label ?? prev.label } : item);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime()
  );
}

export async function fetchSavedWalletsRegistry(): Promise<SavedWalletLoginRecord[]> {
  const deviceList = readPrivateDeviceWallets();
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return deviceList;
  }
  try {
    const res = await fetch('/api/auth/saved-wallets', {
      headers: { Accept: 'application/json', ...headers },
    });
    const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
      res,
      'Gagal memuat daftar wallet tersimpan'
    );
    const serverWallets = Array.isArray(data.wallets) ? data.wallets : [];
    return mergeDeviceAndSessionWallets(serverWallets, deviceList);
  } catch {
    return deviceList;
  }
}

export async function updateSavedWalletLabel(
  address: string,
  label: string
): Promise<SavedWalletLoginRecord[]> {
  const cleanAddr = address.trim();
  const cleanLabel = label.trim().slice(0, 48) || undefined;
  let nextDevice = readPrivateDeviceWallets().map((w) =>
    w.address.toLowerCase() === cleanAddr.toLowerCase() ? { ...w, label: cleanLabel } : w
  );
  try {
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(nextDevice));
  } catch {
    // Ignore storage error
  }
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return nextDevice;
  }
  try {
    const res = await fetch(`/api/auth/saved-wallets/${encodeURIComponent(cleanAddr)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ label }),
    });
    if (res.ok) {
      const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
        res,
        'Gagal memperbarui label wallet'
      );
      if (Array.isArray(data.wallets)) {
        nextDevice = mergeDeviceAndSessionWallets(data.wallets, nextDevice);
      }
    }
  } catch {
    // Keep device-local label update
  }
  return nextDevice;
}

export async function deleteSavedWalletRecord(address: string): Promise<SavedWalletLoginRecord[]> {
  const cleanAddr = address.trim();
  const nextDevice = readPrivateDeviceWallets().filter(
    (w) => w.address.toLowerCase() !== cleanAddr.toLowerCase()
  );
  try {
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(nextDevice));
  } catch {
    // Ignore storage error
  }
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return nextDevice;
  }
  try {
    const res = await fetch(`/api/auth/saved-wallets/${encodeURIComponent(cleanAddr)}`, {
      method: 'DELETE',
      headers,
    });
    if (res.ok) {
      const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
        res,
        'Gagal menghapus wallet dari daftar tersimpan'
      );
      if (Array.isArray(data.wallets)) {
        return mergeDeviceAndSessionWallets(data.wallets, nextDevice);
      }
    }
  } catch {
    // Keep device-local deletion
  }
  return nextDevice;
}

export const EVM_NETWORK_PARAMS: Record<
  EvmChainKey,
  {
    chainIdHex: string;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    rpcUrls: string[];
    blockExplorerUrls: string[];
  }
> = {
  ethereum: {
    chainIdHex: '0x1',
    chainName: 'Ethereum Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
  base: {
    chainIdHex: '0x2105',
    chainName: 'Base Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://base-rpc.publicnode.com'],
    blockExplorerUrls: ['https://basescan.org'],
  },
  bsc: {
    chainIdHex: '0x38',
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-rpc.publicnode.com'],
    blockExplorerUrls: ['https://bscscan.com'],
  },
  arbitrum: {
    chainIdHex: '0xa4b1',
    chainName: 'Arbitrum One',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arbitrum-one-rpc.publicnode.com'],
    blockExplorerUrls: ['https://arbiscan.io'],
  },
  polygon: {
    chainIdHex: '0x89',
    chainName: 'Polygon PoS',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com'],
    blockExplorerUrls: ['https://polygonscan.com'],
  },
  avalanche: {
    chainIdHex: '0xa86a',
    chainName: 'Avalanche C-Chain',
    nativeCurrency: { name: 'AVAX', symbol: 'AVAX', decimals: 18 },
    rpcUrls: ['https://avalanche-c-chain-rpc.publicnode.com'],
    blockExplorerUrls: ['https://snowscan.xyz'],
  },
  optimism: {
    chainIdHex: '0xa',
    chainName: 'Optimism Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://optimism-rpc.publicnode.com'],
    blockExplorerUrls: ['https://optimistic.etherscan.io'],
  },
  elysium: {
    chainIdHex: '0x53b',
    chainName: 'Elysium Chain',
    nativeCurrency: { name: 'LAVA', symbol: 'LAVA', decimals: 18 },
    rpcUrls: ['https://rpc.elysiumchain.tech', 'https://elysium-rpc.publicnode.com'],
    blockExplorerUrls: ['https://blockscout.l1.elysiumchain.tech'],
  },
  hyperevm: {
    chainIdHex: '0x3e7',
    chainName: 'HyperEVM (Hyperliquid)',
    nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
    rpcUrls: ['https://rpc.hyperliquid.xyz/evm'],
    blockExplorerUrls: ['https://hyperevmscan.io'],
  },
  ink: {
    chainIdHex: '0xdef1',
    chainName: 'Ink Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://rpc-gel.inkonchain.com'],
    blockExplorerUrls: ['https://explorer.inkonchain.com'],
  },
  arc: {
    chainIdHex: '0x1',
    chainName: 'Arc / EVM Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
};

function mapHexChainIdToKey(hexChain?: string): EvmChainKey {
  const norm = (hexChain || '').toLowerCase();
  if (norm === '0x2105' || norm === '8453') return 'base';
  if (norm === '0x38' || norm === '56') return 'bsc';
  if (norm === '0xa4b1' || norm === '42161') return 'arbitrum';
  if (norm === '0x89' || norm === '137') return 'polygon';
  if (norm === '0xa86a' || norm === '43114') return 'avalanche';
  if (norm === '0xa' || norm === '10') return 'optimism';
  if (norm === '0x53b' || norm === '1339' || norm === '0x1863d' || norm === '99901') return 'elysium';
  if (norm === '0x3e7' || norm === '999') return 'hyperevm';
  if (norm === '0xdef1' || norm === '57073') return 'ink';
  return 'ethereum';
}

export function getEvmProviderDisplayName(type: EvmWalletType): string {
  if (type === 'metamask') return 'MetaMask';
  if (type === 'rabby') return 'Rabby Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'coinbase') return 'Coinbase Wallet';
  if (type === 'phantom') return 'Phantom EVM';
  if (type === 'bitget') return 'Bitget Wallet EVM';
  if (type === 'trust') return 'Trust Wallet EVM';
  return 'Browser Web3 Wallet (EVM)';
}

function utf8ToHex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let hex = '0x';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export class EvmWalletPartialConnectError extends Error {
  connectedAddress?: string;
  providerType: WalletProviderType;
  walletChain: EvmChainKey;
  constructor(
    message: string,
    providerType: EvmWalletType | WalletProviderType,
    walletChain: EvmChainKey,
    connectedAddress?: string
  ) {
    super(message);
    this.name = 'EvmWalletPartialConnectError';
    this.providerType = normalizeWalletProviderForSession(providerType, true);
    this.walletChain = walletChain;
    this.connectedAddress = connectedAddress;
  }
}

export interface QuenvoraEip712TypedDataPayload {
  domain: {
    chainId: number;
    name: 'QuenvoraSignLogin';
    verifyingContract: '0x0000000000000000000000000000000000000000';
    version: '1';
  };
  message: {
    quenvoraChain: string;
    signatureChainId: string;
    walletAddress: string;
    appName: 'Quenvora';
    domainHost: string;
    sessionScope: 'Private Read-Only Auth (No Gas / No Transfer)';
    nonce: number;
    type: 'authorizeLogin';
  };
  primaryType: 'AuthorizeLogin';
  types: {
    EIP712Domain: Array<{ name: string; type: string }>;
    AuthorizeLogin: Array<{ name: string; type: string }>;
  };
}

export function deriveEip712UintNonce(hexNonce: string): number {
  const cleaned = hexNonce.replace(/[^0-9a-fA-F]/g, '').slice(0, 12);
  if (cleaned.length >= 6) {
    const parsed = Number.parseInt(cleaned, 16);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return Date.now();
}

export function buildQuenvoraEip712LoginPayload(params: {
  address: string;
  chainIdHex?: string;
  chainName?: string;
  nonceHex: string;
}): QuenvoraEip712TypedDataPayload {
  const rawHex = params.chainIdHex && /^0x[0-9a-fA-F]+$/.test(params.chainIdHex)
    ? params.chainIdHex.toLowerCase()
    : '0x1';
  let chainIdNum = Number.parseInt(rawHex, 16);
  if (!Number.isSafeInteger(chainIdNum) || chainIdNum <= 0) {
    chainIdNum = 1;
  }
  const normalizedHex = `0x${chainIdNum.toString(16)}`;
  const numericNonce = deriveEip712UintNonce(params.nonceHex);
  const resolvedHost =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'quenvora.app';

  return {
    domain: {
      chainId: chainIdNum,
      name: 'QuenvoraSignLogin',
      verifyingContract: '0x0000000000000000000000000000000000000000',
      version: '1',
    },
    message: {
      quenvoraChain: chainIdNum === 1 ? 'Mainnet' : params.chainName || 'Mainnet',
      signatureChainId: normalizedHex,
      walletAddress: params.address,
      appName: 'Quenvora',
      domainHost: resolvedHost,
      sessionScope: 'Private Read-Only Auth (No Gas / No Transfer)',
      nonce: numericNonce,
      type: 'authorizeLogin',
    },
    primaryType: 'AuthorizeLogin',
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      AuthorizeLogin: [
        { name: 'quenvoraChain', type: 'string' },
        { name: 'signatureChainId', type: 'string' },
        { name: 'walletAddress', type: 'address' },
        { name: 'appName', type: 'string' },
        { name: 'domainHost', type: 'string' },
        { name: 'sessionScope', type: 'string' },
        { name: 'nonce', type: 'uint256' },
        { name: 'type', type: 'string' },
      ],
    },
  };
}

export async function connectAndAuthenticateEvmWallet(
  providerType: EvmWalletType,
  options?: {
    targetChain?: EvmChainKey;
    preLoginWhales?: unknown[];
    authStandard?: 'caip122' | 'eip712';
    eip6963Detail?: DiscoveredEip6963Wallet;
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  provider: WalletProviderType;
  walletChain: EvmChainKey;
  signature: string;
  authMethod: 'evm_typed_data_v4' | 'evm_personal_sign';
  siwxVerified?: boolean;
  siwxStandard?: 'CAIP-122';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const effectiveProviderType: EvmWalletType = options?.eip6963Detail
    ? (options.eip6963Detail.kind as EvmWalletType)
    : providerType;
  const label = options?.eip6963Detail?.info.name || getEvmProviderDisplayName(effectiveProviderType);
  let ethProv: Eip1193Provider | null = options?.eip6963Detail
    ? (options.eip6963Detail.provider as Eip1193Provider)
    : getEvmProvider(effectiveProviderType) ?? getEvmProvider('evm');

  if (!ethProv) {
    refreshWalletDiscovery();
    await new Promise((r) => window.setTimeout(r, 120));
    ethProv = getEvmProvider(effectiveProviderType) ?? getEvmProvider('evm');
  }
  if (!ethProv) {
    throw new Error(
      `Ekstensi wallet EVM (${label}) tidak terdeteksi via EIP-6963 maupun provider browser. Pasang MetaMask, Rabby, Phantom, Bitget, OKX, atau Coinbase Wallet, lalu klik Refresh & Deteksi Ulang.`
    );
  }

  const useCaip122 = options?.authStandard !== 'eip712';

  // Pre-warm nonce concurrently while user approves wallet popup
  const nonceWarmPromise = !cachedAuthNonce ? prefetchAuthNonce() : Promise.resolve(cachedAuthNonce);

  options?.onStep?.(
    useCaip122
      ? `Menghubungkan ${label} via EIP-6963 (CAIP-122 SIWx)...`
      : `Menghubungkan ${label} (EIP-712 QuenvoraSignLogin)...`
  );
  let accounts: string[] = [];
  try {
    accounts = (await withTimeout(
      ethProv.request({ method: 'eth_requestAccounts' }),
      25_000,
      `Koneksi ke ${label} melebihi batas waktu. Buka popup ekstensi ${label} untuk menyetujui koneksi.`
    )) as string[];
  } catch (err) {
    if (isUserRejectedError(err)) {
      throw new Error(`Permintaan koneksi EVM dibatalkan di ${label}.`);
    }
    throw new Error(
      err instanceof Error ? `Gagal menghubungkan ${label}: ${err.message}` : `Gagal menghubungkan ${label}.`
    );
  }

  const address = Array.isArray(accounts) ? accounts[0]?.trim() || '' : '';
  if (!isValidEvmAddress(address)) {
    throw new Error(`Alamat EVM (0x...) tidak valid atau belum aktif di ${label}.`);
  }

  let activeHex = '';
  try {
    activeHex = String(
      (await withTimeout(
        ethProv.request({ method: 'eth_chainId' }),
        2_500,
        'Timeout chainId'
      )) || ''
    ).toLowerCase();
  } catch {
    activeHex = '';
  }

  const resolvedChain: EvmChainKey = options?.targetChain || mapHexChainIdToKey(activeHex);
  if (options?.targetChain && options.targetChain !== 'arc') {
    const netCfg = EVM_NETWORK_PARAMS[options.targetChain];
    if (netCfg && activeHex && activeHex !== netCfg.chainIdHex.toLowerCase()) {
      options?.onStep?.(`Menyelaraskan jaringan ke ${netCfg.chainName}...`);
      try {
        await withTimeout(
          ethProv.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: netCfg.chainIdHex }],
          }),
          4_500,
          'Timeout switch network'
        );
      } catch (switchErr) {
        const code = (switchErr as { code?: number })?.code;
        if (code === 4902) {
          try {
            await withTimeout(
              ethProv.request({
                method: 'wallet_addEthereumChain',
                params: [netCfg],
              }),
              4_500,
              'Timeout add network'
            );
          } catch {
            // Keep wallet's active chain so signing always opens immediately
          }
        }
      }
      try {
        const refreshedHex = String(
          (await withTimeout(ethProv.request({ method: 'eth_chainId' }), 2_000, 'Timeout chainId')) || ''
        ).toLowerCase();
        if (/^0x[0-9a-f]+$/.test(refreshedHex)) {
          activeHex = refreshedHex;
        }
      } catch {
        // Ignore refresh error
      }
    }
  }

  const signingChainIdHex =
    /^0x[0-9a-f]+$/i.test(activeHex) && activeHex !== '0x0'
      ? activeHex
      : EVM_NETWORK_PARAMS[resolvedChain]?.chainIdHex || '0x1';
  const numericChainId = Number.parseInt(signingChainIdHex, 16) || 1;

  // Consume pre-warmed nonce (0ms wait) or fall back to server challenge
  let usedNonceEntry = takeValidCachedNonce();
  if (!usedNonceEntry) {
    const awaited = await nonceWarmPromise;
    if (awaited?.nonce) {
      usedNonceEntry = takeValidCachedNonce() ?? {
        nonce: awaited.nonce,
        nonceToken: awaited.nonceToken,
      };
    }
  }

  let challengeNonce = '';
  let nonceToken: string | undefined;
  let siwxMessage = '';

  if (usedNonceEntry) {
    challengeNonce = usedNonceEntry.nonce;
    nonceToken = usedNonceEntry.nonceToken;
    const builtSiwx = buatPesanSIWx({
      chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || 'Ethereum / EVM',
      address,
      chainId: numericChainId,
      nonce: challengeNonce,
    });
    siwxMessage = builtSiwx.message;
    void prefetchAuthNonce();
  } else {
    options?.onStep?.(`Membuat challenge CAIP-122 SIWx (${resolvedChain.toUpperCase()})...`);
    const challengeRes = await fetch('/api/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        provider: label,
        chainId: String(numericChainId),
        standard: 'caip122',
      }),
    });
    const challengeData = await safeParseJsonResponse<{ nonce: string; nonceToken?: string; message: string }>(
      challengeRes,
      'Gagal membuat challenge autentikasi EVM'
    );
    challengeNonce = challengeData.nonce;
    nonceToken = challengeData.nonceToken;
    siwxMessage = challengeData.message;
  }

  const typedData = buildQuenvoraEip712LoginPayload({
    address,
    chainIdHex: signingChainIdHex,
    chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || resolvedChain.toUpperCase(),
    nonceHex: challengeNonce,
  });

  let signature = '';
  let usedAuthMethod: 'evm_typed_data_v4' | 'evm_personal_sign' = useCaip122
    ? 'evm_personal_sign'
    : 'evm_typed_data_v4';

  const signPersonalSiwx = async (msg: string): Promise<string> => {
    options?.onStep?.(
      `Setujui tanda tangan CAIP-122 SIWx di ${label} (Read-Only · Gratis · Berlaku 5 Menit)...`
    );
    try {
      const sigRes = await withTimeout(
        ethProv!.request({
          method: 'personal_sign',
          params: [utf8ToHex(msg), address],
        }),
        30_000,
        `Tanda tangan CAIP-122 SIWx di ${label} melebihi batas waktu.`
      );
      return typeof sigRes === 'string' ? sigRes.trim() : '';
    } catch (signErr) {
      if (isUserRejectedError(signErr)) {
        throw signErr;
      }
      const fallbackSig = await withTimeout(
        ethProv!.request({
          method: 'personal_sign',
          params: [msg, address],
        }),
        30_000,
        `Tanda tangan CAIP-122 SIWx di ${label} timeout.`
      );
      return typeof fallbackSig === 'string' ? fallbackSig.trim() : '';
    }
  };

  if (useCaip122) {
    try {
      signature = await signPersonalSiwx(siwxMessage);
    } catch (siwxErr) {
      if (isUserRejectedError(siwxErr)) {
        throw new EvmWalletPartialConnectError(
          `Tanda tangan CAIP-122 SIWx di ${label} dibatalkan. Anda tetap dapat masuk dalam mode pantau menggunakan alamat ${shortenAddress(address, 5)}.`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
      throw new EvmWalletPartialConnectError(
        `Wallet ${label} terhubung (${shortenAddress(address, 5)}), tetapi tanda tangan CAIP-122 gagal: ${
          siwxErr instanceof Error ? siwxErr.message : 'Gagal tanda tangan'
        }`,
        effectiveProviderType,
        resolvedChain,
        address
      );
    }
  } else {
    options?.onStep?.(`Setujui QuenvoraSignLogin (EIP-712) di ${label} — gratis, tanpa gas...`);
    try {
      const typedSigRes = await withTimeout(
        ethProv.request({
          method: 'eth_signTypedData_v4',
          params: [address, JSON.stringify(typedData)],
        }),
        30_000,
        `Tanda tangan QuenvoraSignLogin di ${label} melebihi batas waktu.`
      );
      signature = typeof typedSigRes === 'string' ? typedSigRes.trim() : '';
    } catch (typedErr) {
      if (isUserRejectedError(typedErr)) {
        throw new EvmWalletPartialConnectError(
          `Tanda tangan login di ${label} dibatalkan. Anda tetap dapat masuk dalam mode pantau menggunakan alamat ${shortenAddress(address, 5)}.`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
      usedAuthMethod = 'evm_personal_sign';
      try {
        signature = await signPersonalSiwx(siwxMessage);
      } catch (innerErr) {
        if (isUserRejectedError(innerErr)) {
          throw new EvmWalletPartialConnectError(
            `Tanda tangan EVM dibatalkan di ${label}. Anda tetap dapat masuk dalam mode pantau menggunakan alamat ${shortenAddress(address, 5)}.`,
            effectiveProviderType,
            resolvedChain,
            address
          );
        }
        throw new EvmWalletPartialConnectError(
          `Wallet ${label} terhubung (${shortenAddress(address, 5)}), tetapi tanda tangan login gagal: ${
            innerErr instanceof Error ? innerErr.message : 'Gagal tanda tangan'
          }`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
    }
  }

  if (!/^0x[0-9a-fA-F]{130,}$/.test(signature)) {
    throw new EvmWalletPartialConnectError(
      `Wallet ${label} terhubung (${shortenAddress(address, 5)}), namun ekstensi tidak mengembalikan tanda tangan kriptografis yang valid.`,
      effectiveProviderType,
      resolvedChain,
      address
    );
  }

  options?.onStep?.(
    usedAuthMethod === 'evm_personal_sign'
      ? 'Memverifikasi pesan CAIP-122 SIWx & mengisolasi sesi privat...'
      : 'Memverifikasi tanda tangan EIP-712 & mengisolasi sesi privat...'
  );
  let verifyRes = await fetch('/api/auth/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      signature,
      provider: normalizeWalletProviderForSession(effectiveProviderType, true),
      walletChain: resolvedChain,
      authMethod: usedAuthMethod,
      typedData: usedAuthMethod === 'evm_typed_data_v4' ? typedData : undefined,
      message: usedAuthMethod === 'evm_personal_sign' ? siwxMessage : undefined,
      nonce: challengeNonce,
      nonceToken,
      preLoginWhales: options?.preLoginWhales,
    }),
  });

  if (verifyRes.status === 401 && usedNonceEntry) {
    cachedAuthNonce = null;
    try {
      options?.onStep?.(`Menyegarkan tantangan CAIP-122 di ${label}...`);
      const freshChRes = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address,
          provider: label,
          chainId: String(numericChainId),
          standard: 'caip122',
        }),
      });
      const freshCh = await safeParseJsonResponse<{ nonce: string; nonceToken?: string; message: string }>(
        freshChRes,
        'Gagal memperbarui challenge autentikasi EVM'
      );
      const freshTyped = buildQuenvoraEip712LoginPayload({
        address,
        chainIdHex: signingChainIdHex,
        chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || resolvedChain.toUpperCase(),
        nonceHex: freshCh.nonce,
      });
      let freshSig = '';
      let freshMethod: 'evm_typed_data_v4' | 'evm_personal_sign' = usedAuthMethod;
      if (freshMethod === 'evm_typed_data_v4') {
        try {
          const tdRes = await withTimeout(
            ethProv.request({
              method: 'eth_signTypedData_v4',
              params: [address, JSON.stringify(freshTyped)],
            }),
            30_000,
            `Tanda tangan QuenvoraSignLogin di ${label} timeout.`
          );
          freshSig = typeof tdRes === 'string' ? tdRes.trim() : '';
        } catch (retryTdErr) {
          if (isUserRejectedError(retryTdErr)) {
            throw new EvmWalletPartialConnectError(
              `Tanda tangan login di ${label} dibatalkan.`,
              effectiveProviderType,
              resolvedChain,
              address
            );
          }
          freshMethod = 'evm_personal_sign';
          freshSig = await signPersonalSiwx(freshCh.message);
        }
      } else {
        try {
          freshSig = await signPersonalSiwx(freshCh.message);
        } catch (retrySiwxErr) {
          if (isUserRejectedError(retrySiwxErr)) {
            throw new EvmWalletPartialConnectError(
              `Tanda tangan CAIP-122 SIWx di ${label} dibatalkan.`,
              effectiveProviderType,
              resolvedChain,
              address
            );
          }
        }
      }
      if (/^0x[0-9a-fA-F]{130,}$/.test(freshSig)) {
        signature = freshSig;
        usedAuthMethod = freshMethod;
        verifyRes = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address,
            signature,
            provider: normalizeWalletProviderForSession(effectiveProviderType, true),
            walletChain: resolvedChain,
            authMethod: usedAuthMethod,
            typedData: usedAuthMethod === 'evm_typed_data_v4' ? freshTyped : undefined,
            message: usedAuthMethod === 'evm_personal_sign' ? freshCh.message : undefined,
            nonce: freshCh.nonce,
            nonceToken: freshCh.nonceToken,
            preLoginWhales: options?.preLoginWhales,
          }),
        });
      }
    } catch (err) {
      if (err instanceof EvmWalletPartialConnectError) throw err;
    }
  }

  let verifiedPayload: {
    verified: boolean;
    siwxVerified?: boolean;
    siwxStandard?: 'CAIP-122';
    address: string;
    walletChain?: string;
    authMethod?: 'evm_typed_data_v4' | 'evm_personal_sign';
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  };
  try {
    verifiedPayload = await safeParseJsonResponse<{
      verified: boolean;
      siwxVerified?: boolean;
      siwxStandard?: 'CAIP-122';
      address: string;
      walletChain?: string;
      authMethod?: 'evm_typed_data_v4' | 'evm_personal_sign';
      verifiedAt: string;
      sessionToken?: string;
      profile?: WalletProfileState;
    }>(verifyRes, 'Verifikasi tanda tangan wallet EVM gagal');
  } catch (verifyErr) {
    throw new EvmWalletPartialConnectError(
      verifyErr instanceof Error ? verifyErr.message : 'Verifikasi tanda tangan wallet EVM gagal.',
      effectiveProviderType,
      resolvedChain,
      address
    );
  }

  return {
    address: verifiedPayload.address || address,
    provider: normalizeWalletProviderForSession(effectiveProviderType, true),
    walletChain: (verifiedPayload.walletChain as EvmChainKey) || resolvedChain,
    signature,
    authMethod: verifiedPayload.authMethod || usedAuthMethod,
    siwxVerified: verifiedPayload.siwxVerified,
    siwxStandard: verifiedPayload.siwxStandard,
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

export async function connectAndAuthenticateEip6963Wallet(
  wallet: DiscoveredEip6963Wallet,
  options?: {
    targetChain?: EvmChainKey;
    preLoginWhales?: unknown[];
    authStandard?: 'caip122' | 'eip712';
    onStep?: (stepText: string) => void;
  }
) {
  return connectAndAuthenticateEvmWallet(wallet.kind as EvmWalletType, {
    ...options,
    eip6963Detail: wallet,
  });
}

export async function disconnectWalletProvider(providerType: WalletProviderType): Promise<void> {
  if (
    providerType === 'manual' ||
    providerType === 'metamask' ||
    providerType === 'rabby' ||
    providerType === 'okx' ||
    providerType === 'coinbase' ||
    providerType === 'trust' ||
    providerType === 'evm'
  ) {
    return;
  }
  const provider = getWalletProvider(providerType);
  if (provider && typeof provider.disconnect === 'function') {
    try {
      await provider.disconnect();
    } catch {
      // Ignore disconnect errors when clearing local session
    }
  }
  const standardWallet = getWalletStandardProvider(providerType);
  const stdDisconnect = standardWallet?.features?.['standard:disconnect']?.disconnect;
  if (stdDisconnect) {
    try {
      await stdDisconnect();
    } catch {
      // Ignore standard disconnect errors
    }
  }
}

export function formatPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00';
  if (price >= 1000) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 1) {
    return `$${price.toFixed(3)}`;
  }
  if (price >= 0.01) {
    return `$${price.toFixed(4)}`;
  }
  if (price >= 0.0001) {
    return `$${price.toFixed(6)}`;
  }
  return `$${price.toFixed(8)}`;
}

export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatSignedPct(val: number): string {
  if (!Number.isFinite(val)) return '0.00%';
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(2)}%`;
}

export const STORAGE_SESSION_TOKEN_KEY = 'solscope_session_token_v1';
export const STORAGE_PRICE_ALERTS_KEY = 'solscope_price_alerts_v1';
export const STORAGE_FOLLOWED_WHALES_KEY = 'solscope_followed_whales_v1';

export function getSessionAuthHeaders(tokenOverride?: string | null): Record<string, string> {
  try {
    const token =
      typeof tokenOverride === 'string' && tokenOverride.trim()
        ? tokenOverride.trim()
        : localStorage.getItem(STORAGE_SESSION_TOKEN_KEY) ?? '';
    return token ? { 'X-SolScope-Session': token } : {};
  } catch {
    return {};
  }
}

// Multi-Chain QR Wallet Login Helpers
export interface QrAuthSessionCreateResponse {
  sessionId: string;
  nonce: string;
  pollSecret: string;
  targetChain: string;
  walletHint: string;
  message: string;
  qrPath: string;
  qrUrl: string;
  status: 'pending' | 'scanned' | 'completed' | 'expired';
  expiresAt: number;
  staticMode?: boolean;
}

export interface QrAuthSessionPollResponse {
  sessionId: string;
  nonce?: string;
  targetChain: string;
  message?: string;
  status: 'pending' | 'scanned' | 'completed' | 'expired';
  expiresAt: number;
  scannedAt?: number;
  verified?: boolean;
  address?: string;
  provider?: WalletProviderType;
  walletChain?: string;
  isEvm?: boolean;
  authMethod?: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
  verifiedAt?: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}

export interface QrWalletDeepLinkOption {
  id: string;
  name: string;
  chainsLabel: string;
  href: string;
}

export function buildDeterministicQrSignMessage(params: {
  sessionId: string;
  targetChain: string;
  nonce: string;
  ts: number;
}): string {
  const issuedIso = new Date(
    Number.isFinite(params.ts) && params.ts > 1_600_000_000_000 ? params.ts : Date.now()
  ).toISOString();
  return [
    'QuenvoraSignLogin (QR Multi-Chain v1)',
    'App: Quenvora',
    `Session: ${params.sessionId}`,
    `TargetChain: ${(params.targetChain || 'all').toUpperCase()}`,
    `Nonce: ${params.nonce}`,
    `IssuedAt: ${issuedIso}`,
    'Scope: Private Read-Only Session',
    'Type: authorizeLogin',
  ].join('\n');
}

export type DirectQrWalletId =
  | 'phantom'
  | 'metamask'
  | 'okx'
  | 'coinbase'
  | 'trust'
  | 'bitget'
  | 'solflare'
  | 'universal';

export type QrScanMode = 'wallet_scanner' | 'phone_camera';

export function buildMultiChainWalletDeepLinks(targetUrl: string): QrWalletDeepLinkOption[] {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return [];
    }
  } catch {
    return [];
  }

  const makeWalletUrl = (walletId: DirectQrWalletId): string => {
    const u = new URL(parsed.toString());
    u.searchParams.set('wallet', walletId);
    u.searchParams.set('autoSign', '1');
    return u.toString();
  };

  const buildFor = (walletId: Exclude<DirectQrWalletId, 'universal'>) => {
    const cleanHref = makeWalletUrl(walletId);
    const encUrl = encodeURIComponent(cleanHref);
    const encOrigin = encodeURIComponent(parsed.origin);
    const strippedProto = cleanHref.replace(/^https?:\/\//i, '');
    const okxDapp = encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encUrl}`);
    return { cleanHref, encUrl, encOrigin, strippedProto, okxDapp };
  };

  const p = buildFor('phantom');
  const m = buildFor('metamask');
  const o = buildFor('okx');
  const c = buildFor('coinbase');
  const t = buildFor('trust');
  const b = buildFor('bitget');
  const s = buildFor('solflare');

  return [
    {
      id: 'okx',
      name: 'OKX Wallet',
      chainsLabel: 'Multi-Chain EVM & Solana',
      href: `https://www.okx.com/download?appendQuery=true&deeplink=${o.okxDapp}`,
    },
    {
      id: 'phantom',
      name: 'Phantom',
      chainsLabel: 'Solana · ETH · Base · Polygon',
      href: `https://phantom.app/ul/browse/${p.encUrl}?ref=${p.encOrigin}`,
    },
    {
      id: 'metamask',
      name: 'MetaMask',
      chainsLabel: 'ETH · Base · BSC · Arbitrum · EVM',
      href: `https://link.metamask.io/dapp/${m.strippedProto}`,
    },
    {
      id: 'bitget',
      name: 'Bitget Wallet',
      chainsLabel: 'Solana · BSC · Base · ETH',
      href: `https://bkcode.vip?action=url&url=${b.encUrl}`,
    },
    {
      id: 'coinbase',
      name: 'Coinbase Wallet',
      chainsLabel: 'Base · Ethereum · Arbitrum · EVM',
      href: `https://go.cb-w.com/dapp?cb_url=${c.encUrl}`,
    },
    {
      id: 'trust',
      name: 'Trust Wallet',
      chainsLabel: 'Multi-Chain EVM · BSC · Solana',
      href: `https://link.trustwallet.com/open_url?coin_id=60&url=${t.encUrl}`,
    },
    {
      id: 'solflare',
      name: 'Solflare',
      chainsLabel: 'Solana Mainnet',
      href: `https://solflare.com/ul/v1/browse/${s.encUrl}?ref=${s.encOrigin}`,
    },
  ];
}

export function buildDirectWalletQrUrl(
  approveUrl: string,
  walletId: DirectQrWalletId,
  scanMode: QrScanMode = 'wallet_scanner'
): string {
  let parsed: URL;
  try {
    parsed = new URL(approveUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return approveUrl;
    }
  } catch {
    return approveUrl;
  }

  parsed.searchParams.set('wallet', walletId);
  parsed.searchParams.set('autoSign', '1');
  const cleanApproveUrl = parsed.toString();

  if (walletId === 'universal') {
    return cleanApproveUrl;
  }

  if (scanMode === 'wallet_scanner') {
    // In-app wallet scanners (OKX, Phantom, Bitget, Trust, Coinbase, Solflare) open clean HTTPS URLs directly in their DApp browser without landing on external download pages.
    // MetaMask's built-in QR scanner routes HTTPS dApps reliably via link.metamask.io/dapp/<host/path>.
    if (walletId === 'metamask') {
      const strippedProto = cleanApproveUrl.replace(/^https?:\/\//i, '');
      return `https://link.metamask.io/dapp/${strippedProto}`;
    }
    return cleanApproveUrl;
  }

  const links = buildMultiChainWalletDeepLinks(cleanApproveUrl);
  const matched = links.find((l) => l.id === walletId);
  return matched ? matched.href : cleanApproveUrl;
}

export async function createQrAuthSession(
  targetChain = 'all',
  walletHint = 'multi'
): Promise<QrAuthSessionCreateResponse> {
  const res = await fetch('/api/auth/qr/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetChain, walletHint }),
  });
  const data = await safeParseJsonResponse<Omit<QrAuthSessionCreateResponse, 'qrUrl'>>(
    res,
    'Gagal membuat sesi QR Multi-Chain'
  );
  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://quenvora.app/';
  const cleanSearch = data.qrPath.startsWith('?') ? data.qrPath : `?${data.qrPath}`;
  return {
    ...data,
    qrUrl: `${baseUrl}${cleanSearch}`,
  };
}

export async function pollQrAuthSession(
  sessionId: string,
  pollSecret: string
): Promise<QrAuthSessionPollResponse> {
  const res = await fetch(
    `/api/auth/qr/session/${encodeURIComponent(sessionId)}?secret=${encodeURIComponent(pollSecret)}`,
    {
      headers: {
        'X-QR-Poll-Secret': pollSecret,
      },
    }
  );
  return safeParseJsonResponse<QrAuthSessionPollResponse>(res, 'Gagal memeriksa status sesi QR');
}

export async function fetchQrAuthSessionPublic(
  sessionId: string
): Promise<QrAuthSessionPollResponse> {
  const res = await fetch(`/api/auth/qr/session/${encodeURIComponent(sessionId)}`);
  return safeParseJsonResponse<QrAuthSessionPollResponse>(res, 'Sesi QR tidak ditemukan');
}

export async function markQrAuthScanned(
  sessionId: string,
  nonce: string
): Promise<{ ok: boolean; status: string; message?: string; targetChain?: string; expiresAt?: number }> {
  const res = await fetch(`/api/auth/qr/session/${encodeURIComponent(sessionId)}/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nonce }),
  });
  return safeParseJsonResponse(res, 'Gagal menandai scan QR');
}

export interface SignedQrProofPayload {
  v: 1;
  sessionId: string;
  nonce: string;
  address: string;
  signature: string;
  provider: WalletProviderType;
  walletChain: string;
  isEvm: boolean;
  authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
  typedData?: QuenvoraEip712TypedDataPayload;
}

export function encodeSignedQrProof(proof: SignedQrProofPayload): string {
  const json = JSON.stringify(proof);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  const b64url = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `QVSIG1.${b64url}`;
}

export function verifySignedQrProofAgainstSession(
  rawCode: string,
  expectedSessionId: string,
  expectedNonce: string,
  expectedMessage: string
): SignedQrProofPayload {
  const clean = rawCode.trim();
  if (!clean.startsWith('QVSIG1.')) {
    throw new Error('Format kode bukti QR tidak valid (harus diawali QVSIG1.).');
  }
  const b64Part = clean.slice(7).replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (b64Part.length % 4)) % 4;
  const bin = atob(b64Part + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SignedQrProofPayload;

  if (!parsed || parsed.v !== 1 || parsed.sessionId !== expectedSessionId || parsed.nonce !== expectedNonce) {
    throw new Error('Kode bukti QR tidak cocok dengan sesi atau nonce aktif saat ini.');
  }

  const addr = String(parsed.address ?? '').trim();
  const sig = String(parsed.signature ?? '').trim();
  if (!addr || !sig || !isValidSupportedAddress(addr)) {
    throw new Error('Alamat atau tanda tangan di dalam kode bukti QR tidak valid.');
  }

  if (parsed.isEvm) {
    if (!isValidEvmAddress(addr)) throw new Error('Alamat EVM pada kode bukti tidak valid.');
    if (parsed.authMethod === 'evm_typed_data_v4' && parsed.typedData?.domain && parsed.typedData?.message && parsed.typedData?.types) {
      const tdTypes = parsed.typedData.types as Record<string, Array<{ name: string; type: string }>>;
      const primaryKey = parsed.typedData.primaryType || 'AuthorizeLogin';
      const fields = tdTypes[primaryKey] || tdTypes['AuthorizeLogin'] || tdTypes['QuenvoraAuth:AuthorizeLogin'];
      const expectedUint = deriveEip712UintNonce(expectedNonce);
      if (
        String(parsed.typedData.domain.name ?? '') !== 'QuenvoraSignLogin' ||
        String(parsed.typedData.message.walletAddress ?? '').toLowerCase() !== addr.toLowerCase() ||
        Number(parsed.typedData.message.nonce) !== expectedUint ||
        !Array.isArray(fields)
      ) {
        throw new Error('Payload EIP-712 pada kode bukti QR tidak cocok.');
      }
      const typeName = tdTypes['AuthorizeLogin'] ? 'AuthorizeLogin' : 'QuenvoraAuth:AuthorizeLogin';
      const recovered = verifyTypedData(
        parsed.typedData.domain as Parameters<typeof verifyTypedData>[0],
        { [typeName]: fields },
        parsed.typedData.message,
        sig
      );
      if (recovered.toLowerCase() !== addr.toLowerCase()) {
        throw new Error('Verifikasi tanda tangan EIP-712 kode bukti gagal.');
      }
    } else {
      const recovered = verifyMessage(expectedMessage, sig);
      if (recovered.toLowerCase() !== addr.toLowerCase()) {
        throw new Error('Verifikasi tanda tangan EVM personal_sign kode bukti gagal.');
      }
    }
  } else {
    const pub = bs58.decode(addr);
    const sigBytes = bs58.decode(sig);
    const msgBytes = new TextEncoder().encode(expectedMessage);
    if (pub.length !== 32 || !nacl.sign.detached.verify(msgBytes, sigBytes, pub)) {
      throw new Error('Verifikasi tanda tangan Solana Ed25519 kode bukti gagal.');
    }
  }

  return parsed;
}

export function hasOkxSolanaInjected(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.okxwallet?.solana && typeof window.okxwallet.solana.connect === 'function') {
    return true;
  }
  ensureWalletStandardDiscovery();
  for (const name of walletStandardRegistry.keys()) {
    if (name.includes('okx')) return true;
  }
  return false;
}

export async function signAndCompleteQrChallenge(params: {
  sessionId: string;
  nonce: string;
  message: string;
  family: 'solana' | 'evm';
  solanaProvider?: ExtensionWalletType | 'okx';
  evmProvider?: EvmWalletType;
  evmChain?: EvmChainKey;
  onStep?: (text: string) => void;
}): Promise<{
  verified: boolean;
  address: string;
  provider: WalletProviderType;
  walletChain: string;
  isEvm: boolean;
  authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
  verifiedAt: string;
  proofCode: string;
}> {
  let address = '';
  let signature = '';
  let usedProvider: WalletProviderType =
    params.family === 'evm'
      ? normalizeWalletProviderForSession(params.evmProvider || 'evm', true)
      : normalizeWalletProviderForSession(params.solanaProvider || 'phantom', false);
  let walletChain: string = params.family === 'evm' ? params.evmChain || 'base' : 'solana';
  let isEvm = params.family === 'evm';
  let authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' = isEvm ? 'evm_personal_sign' : 'ed25519_sig';
  let typedDataUsed: QuenvoraEip712TypedDataPayload | undefined;

  if (params.family === 'solana') {
    const provType: ExtensionWalletType | 'okx' = params.solanaProvider || 'phantom';
    const label = provType === 'okx' ? 'OKX Wallet' : getProviderDisplayName(provType);
    const findSolanaPair = () => {
      if (provType === 'okx') {
        const okxSol =
          window.okxwallet?.solana && typeof window.okxwallet.solana.connect === 'function'
            ? window.okxwallet.solana
            : null;
        let okxStd: WalletStandardWallet | null = null;
        ensureWalletStandardDiscovery();
        for (const [name, wallet] of walletStandardRegistry.entries()) {
          if (name.includes('okx')) {
            okxStd = wallet;
            break;
          }
        }
        return { p: okxSol ?? (window.solana && typeof window.solana.connect === 'function' ? window.solana : null), s: okxStd };
      }
      return { p: getWalletProvider(provType), s: getWalletStandardProvider(provType) };
    };
    let { p: prov, s: std } = findSolanaPair();
    if (!prov && !std) {
      refreshWalletDiscovery();
      await new Promise((r) => window.setTimeout(r, 200));
      ({ p: prov, s: std } = findSolanaPair());
    }
    if (!prov && !std) {
      throw new Error(`${label} Solana tidak terdeteksi di browser HP ini. Gunakan tombol Buka Langsung di App Wallet atau pilih EVM Multi-Chain.`);
    }
    params.onStep?.(`Menghubungkan ${label} Solana...`);
    let stdAccount: WalletStandardAccount | null = null;
    let useStandardOnly = !prov;
    if (prov) {
      try {
        const helperType: ExtensionWalletType = provType === 'okx' ? 'phantom' : provType;
        address = await connectInjectedProviderSpecific(prov, helperType, label);
      } catch (err) {
        if (isUserRejectedError(err) || !std) throw err;
        useStandardOnly = true;
      }
    }
    if (useStandardOnly && std) {
      const conn = std.features?.['standard:connect']?.connect;
      if (!conn) throw new Error(`${label} belum siap menerima koneksi.`);
      const res = await withTimeout(conn({ silent: false }), 25_000, `Koneksi ${label} timeout.`);
      const acc = res.accounts?.[0] ?? std.accounts?.[0];
      if (!acc?.address) throw new Error(`Tidak ada akun Solana aktif pada ${label}.`);
      stdAccount = acc;
      address = acc.address;
    } else if (std && !stdAccount) {
      stdAccount =
        std.accounts?.find((acc) => acc.address === address) ??
        std.accounts?.[0] ??
        (isValidSolanaAddress(address) ? { address, publicKey: bs58.decode(address) } : null);
    }
    if (!isValidSolanaAddress(address)) {
      throw new Error(`Alamat Solana dari ${label} tidak valid.`);
    }
    params.onStep?.(`Setujui tanda tangan QR Login di ${label} (gratis)...`);
    const encoded = new TextEncoder().encode(params.message);
    if (!useStandardOnly && prov && typeof prov.signMessage === 'function') {
      let parsedSig: string | null = null;
      try {
        const signRes =
          provType === 'bitget'
            ? await withTimeout(prov.signMessage(encoded), 30_000, `Tanda tangan QR di ${label} timeout.`)
            : await withTimeout(prov.signMessage(encoded, 'utf8'), 30_000, `Tanda tangan QR di ${label} timeout.`);
        parsedSig = normalizeSignatureToBase58(signRes);
      } catch (signErr) {
        if (isUserRejectedError(signErr)) throw signErr;
        try {
          const fallbackRes =
            provType === 'bitget'
              ? await withTimeout(prov.signMessage(encoded, 'utf8'), 30_000, `Tanda tangan QR di ${label} timeout.`)
              : await withTimeout(prov.signMessage(encoded), 30_000, `Tanda tangan QR di ${label} timeout.`);
          parsedSig = normalizeSignatureToBase58(fallbackRes);
        } catch (innerErr) {
          if (isUserRejectedError(innerErr)) throw innerErr;
          if (std && stdAccount) {
            parsedSig = await signWithWalletStandard(std, stdAccount, encoded, label);
          } else {
            throw innerErr;
          }
        }
      }
      if (!parsedSig) {
        throw new Error(`Tanda tangan dari ${label} kosong atau tidak valid.`);
      }
      signature = parsedSig;
    } else if (std && stdAccount) {
      const parsedSig = await signWithWalletStandard(std, stdAccount, encoded, label);
      if (!parsedSig) {
        throw new Error(`Tanda tangan Wallet Standard dari ${label} gagal.`);
      }
      signature = parsedSig;
    } else {
      throw new Error(`${label} tidak mendukung signMessage.`);
    }
    usedProvider = normalizeWalletProviderForSession(provType, false);
    walletChain = 'solana';
    isEvm = false;
    authMethod = 'ed25519_sig';
  } else {
    const evmType: EvmWalletType = params.evmProvider || 'metamask';
    const label = getEvmProviderDisplayName(evmType);
    let ethProv = getEvmProvider(evmType) ?? getEvmProvider('evm');
    if (!ethProv) {
      refreshWalletDiscovery();
      await new Promise((r) => window.setTimeout(r, 150));
      ethProv = getEvmProvider(evmType) ?? getEvmProvider('evm');
    }
    if (!ethProv) {
      throw new Error(`Wallet EVM (${label}) tidak terdeteksi di browser HP ini. Gunakan tombol Buka di Wallet App di bawah.`);
    }
    params.onStep?.(`Menghubungkan ${label} Multi-Chain...`);
    const accRes = await withTimeout(
      ethProv.request({ method: 'eth_requestAccounts' }),
      25_000,
      `Koneksi ke ${label} timeout.`
    );
    const accounts = Array.isArray(accRes) ? (accRes as string[]) : [];
    address = typeof accounts[0] === 'string' ? accounts[0].trim() : '';
    if (!isValidEvmAddress(address)) {
      throw new Error(`Alamat EVM dari ${label} tidak valid.`);
    }

    const chosenChain: EvmChainKey = params.evmChain || 'base';
    const netCfg = EVM_NETWORK_PARAMS[chosenChain];
    let chainHex = netCfg?.chainIdHex || '0x1';
    try {
      const activeChain = await withTimeout(
        ethProv.request({ method: 'eth_chainId' }),
        2_000,
        'Timeout chainId'
      );
      if (typeof activeChain === 'string' && /^0x[0-9a-fA-F]+$/.test(activeChain)) {
        chainHex = activeChain.toLowerCase();
      }
    } catch {
      // keep fallback
    }
    if (netCfg && chainHex !== netCfg.chainIdHex.toLowerCase()) {
      try {
        await withTimeout(
          ethProv.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: netCfg.chainIdHex }] }),
          7_000,
          'Timeout switch chain'
        );
        chainHex = netCfg.chainIdHex;
      } catch {
        // Keep active chainHex so EIP-712 domain.chainId always matches the mobile wallet's active chain
      }
    }

    params.onStep?.(`Konfirmasi tanda tangan QR Login di ${label} (tanpa gas)...`);
    const typedData = buildQuenvoraEip712LoginPayload({
      address,
      chainIdHex: chainHex,
      chainName: netCfg?.chainName || chosenChain.toUpperCase(),
      nonceHex: params.nonce,
    });
    try {
      const tdSig = await withTimeout(
        ethProv.request({
          method: 'eth_signTypedData_v4',
          params: [address, JSON.stringify(typedData)],
        }),
        30_000,
        `Tanda tangan EIP-712 QR di ${label} timeout.`
      );
      if (typeof tdSig === 'string' && /^0x[0-9a-fA-F]{130,}$/.test(tdSig.trim())) {
        signature = tdSig.trim();
        authMethod = 'evm_typed_data_v4';
        typedDataUsed = typedData;
      }
    } catch (tdErr) {
      if (isUserRejectedError(tdErr)) {
        throw new Error(`Tanda tangan QR Login dibatalkan di ${label}.`);
      }
    }

    if (!signature) {
      try {
        const pSig = await withTimeout(
          ethProv.request({
            method: 'personal_sign',
            params: [utf8ToHex(params.message), address],
          }),
          30_000,
          `Tanda tangan personal_sign QR di ${label} timeout.`
        );
        signature = typeof pSig === 'string' ? pSig.trim() : '';
      } catch (hexErr) {
        if (isUserRejectedError(hexErr)) {
          throw new Error(`Tanda tangan QR Login dibatalkan di ${label}.`);
        }
        const pSigRaw = await withTimeout(
          ethProv.request({
            method: 'personal_sign',
            params: [params.message, address],
          }),
          30_000,
          `Tanda tangan personal_sign QR di ${label} timeout.`
        );
        signature = typeof pSigRaw === 'string' ? pSigRaw.trim() : '';
      }
      authMethod = 'evm_personal_sign';
    }

    if (!/^0x[0-9a-fA-F]{130,}$/.test(signature)) {
      throw new Error(`${label} tidak mengembalikan tanda tangan valid.`);
    }
    usedProvider = normalizeWalletProviderForSession(evmType, true);
    walletChain = chosenChain;
    isEvm = true;
  }

  params.onStep?.('Menyinkronkan sesi terverifikasi ke Desktop...');
  const completeRes = await fetch(`/api/auth/qr/session/${encodeURIComponent(params.sessionId)}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nonce: params.nonce,
      message: params.message,
      address,
      signature,
      provider: usedProvider,
      walletChain,
      authMethod,
      typedData: typedDataUsed,
    }),
  });
  const doneData = await safeParseJsonResponse<{
    verified: boolean;
    address: string;
    provider: WalletProviderType;
    walletChain: string;
    isEvm: boolean;
    authMethod: 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign';
    verifiedAt: string;
  }>(completeRes, 'Gagal menyelesaikan verifikasi QR');

  const proofCode = encodeSignedQrProof({
    v: 1,
    sessionId: params.sessionId,
    nonce: params.nonce,
    address: doneData.address || address,
    signature,
    provider: doneData.provider || usedProvider,
    walletChain: doneData.walletChain || walletChain,
    isEvm: doneData.isEvm ?? isEvm,
    authMethod: doneData.authMethod || authMethod,
    typedData: typedDataUsed,
  });

  return {
    verified: doneData.verified,
    address: doneData.address || address,
    provider: doneData.provider || usedProvider,
    walletChain: doneData.walletChain || walletChain,
    isEvm: doneData.isEvm ?? isEvm,
    authMethod: doneData.authMethod || authMethod,
    verifiedAt: doneData.verifiedAt || new Date().toISOString(),
    proofCode,
  };
}

// ============================================================================
// Mobile-First Wallet Login & Direct Pump.fun / Jupiter App Switcher Helpers
// ============================================================================

export type MobileWalletId =
  | 'okx'
  | 'phantom'
  | 'solflare'
  | 'metamask'
  | 'bitget'
  | 'trust'
  | 'coinbase';

export interface MobileWalletAppMeta {
  id: MobileWalletId;
  name: string;
  shortBadge: string;
  chainsLabel: string;
  supportsSolana: boolean;
  supportsEvm: boolean;
  accentClass: string;
  androidPackage?: string;
}

export const MOBILE_WALLET_APP_LIST: MobileWalletAppMeta[] = [
  {
    id: 'okx',
    name: 'OKX Wallet',
    shortBadge: 'SOL + EVM',
    chainsLabel: 'Solana · ETH · Base · BSC · Multi-Chain',
    supportsSolana: true,
    supportsEvm: true,
    accentClass: 'border-white/30 bg-white/10 text-white',
    androidPackage: 'com.okinc.okex.gp',
  },
  {
    id: 'phantom',
    name: 'Phantom',
    shortBadge: 'SOL + EVM',
    chainsLabel: 'Solana · ETH · Base · Polygon',
    supportsSolana: true,
    supportsEvm: true,
    accentClass: 'border-[#AB9FF2]/50 bg-[#AB9FF2]/15 text-violet-100',
  },
  {
    id: 'solflare',
    name: 'Solflare',
    shortBadge: 'SOLANA',
    chainsLabel: 'Solana Mainnet & Jupiter Ready',
    supportsSolana: true,
    supportsEvm: false,
    accentClass: 'border-amber-400/50 bg-amber-500/15 text-amber-100',
  },
  {
    id: 'metamask',
    name: 'MetaMask',
    shortBadge: 'EVM',
    chainsLabel: 'Ethereum · Base · BSC · Arbitrum',
    supportsSolana: false,
    supportsEvm: true,
    accentClass: 'border-orange-400/50 bg-orange-500/15 text-orange-100',
  },
  {
    id: 'bitget',
    name: 'Bitget Wallet',
    shortBadge: 'SOL + EVM',
    chainsLabel: 'Solana · BSC · Base · ETH',
    supportsSolana: true,
    supportsEvm: true,
    accentClass: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100',
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    shortBadge: 'MULTI',
    chainsLabel: 'Solana · BSC · ETH · Multi-Chain',
    supportsSolana: true,
    supportsEvm: true,
    accentClass: 'border-sky-400/50 bg-sky-500/15 text-sky-100',
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    shortBadge: 'EVM',
    chainsLabel: 'Base · Ethereum · Arbitrum',
    supportsSolana: false,
    supportsEvm: true,
    accentClass: 'border-blue-400/50 bg-blue-500/15 text-blue-100',
  },
];

export const STORAGE_PREFERRED_MOBILE_WALLET_KEY = 'quenvora_preferred_mobile_wallet_v1';
export const STORAGE_MOBILE_TRADE_PREF_KEY = 'quenvora_mobile_trade_pref_v1';

export function readPreferredMobileWallet(): MobileWalletId | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFERRED_MOBILE_WALLET_KEY)?.trim().toLowerCase();
    if (
      raw === 'okx' ||
      raw === 'phantom' ||
      raw === 'solflare' ||
      raw === 'metamask' ||
      raw === 'bitget' ||
      raw === 'trust' ||
      raw === 'coinbase'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage failures
  }
  return null;
}

export function writePreferredMobileWallet(walletId: MobileWalletId): void {
  try {
    localStorage.setItem(STORAGE_PREFERRED_MOBILE_WALLET_KEY, walletId);
  } catch {
    // Ignore storage failures
  }
}

export function buildMobileDirectLoginPageUrl(params: {
  walletId?: MobileWalletId | 'universal';
  family?: 'solana' | 'evm';
  chain?: string;
}): string {
  if (typeof window === 'undefined') return 'https://quenvora.app/';
  const base = new URL(`${window.location.origin}${window.location.pathname}`);
  base.searchParams.set('mobileLogin', '1');
  if (params.walletId) base.searchParams.set('wallet', params.walletId);
  if (params.family) base.searchParams.set('family', params.family);
  if (params.chain) base.searchParams.set('chain', params.chain);
  return base.toString();
}

export function buildMobileAppDeepLinkForWallet(
  walletId: MobileWalletId,
  targetUrl: string,
  family: 'solana' | 'evm' = 'solana'
): {
  primaryHref: string;
  fallbackHref: string;
  isCustomScheme: boolean;
} {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { primaryHref: targetUrl, fallbackHref: targetUrl, isCustomScheme: false };
  }

  const cleanHref = parsed.toString();
  const encUrl = encodeURIComponent(cleanHref);
  const encOrigin = encodeURIComponent(parsed.origin);
  const strippedProto = cleanHref.replace(/^https?:\/\//i, '');
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);

  switch (walletId) {
    case 'phantom': {
      const href = `https://phantom.app/ul/browse/${encUrl}?ref=${encOrigin}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'solflare': {
      const href = `https://solflare.com/ul/v1/browse/${encUrl}?ref=${encOrigin}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'metamask': {
      const href = `https://link.metamask.io/dapp/${strippedProto}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'bitget': {
      const href = `https://bkcode.vip?action=url&url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'coinbase': {
      const href = `https://go.cb-w.com/dapp?cb_url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'trust': {
      const coinId = family === 'solana' ? '501' : '60';
      const href = `https://link.trustwallet.com/open_url?coin_id=${coinId}&url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'okx': {
      const okxScheme = `okx://wallet/dapp/url?dappUrl=${encUrl}`;
      const fallbackHref = `https://www.okx.com/download?appendQuery=true&deeplink=${encodeURIComponent(okxScheme)}`;
      if (isAndroid) {
        const androidIntent = `intent://wallet/dapp/url?dappUrl=${encUrl}#Intent;scheme=okx;package=com.okinc.okex.gp;S.browser_fallback_url=${encodeURIComponent(fallbackHref)};end`;
        return {
          primaryHref: androidIntent,
          fallbackHref,
          isCustomScheme: false,
        };
      }
      return {
        primaryHref: okxScheme,
        fallbackHref,
        isCustomScheme: true,
      };
    }
  }
}

export function launchMobileExternalApp(primaryHref: string, fallbackHref?: string): void {
  if (typeof window === 'undefined' || !primaryHref) return;
  const isHttpsOrIntent =
    primaryHref.startsWith('https://') ||
    primaryHref.startsWith('http://') ||
    primaryHref.startsWith('intent://');

  if (isHttpsOrIntent || !fallbackHref || fallbackHref === primaryHref) {
    window.location.href = primaryHref;
    return;
  }

  let leftPage = false;
  const onLeave = () => {
    if (document.visibilityState === 'hidden') leftPage = true;
  };
  const onPageHide = () => {
    leftPage = true;
  };
  document.addEventListener('visibilitychange', onLeave);
  window.addEventListener('pagehide', onPageHide);

  window.setTimeout(() => {
    document.removeEventListener('visibilitychange', onLeave);
    window.removeEventListener('pagehide', onPageHide);
    if (!leftPage && document.visibilityState === 'visible') {
      window.location.href = fallbackHref;
    }
  }, 1350);

  window.location.href = primaryHref;
}

export type MobileTradePlatform = 'jupiter' | 'pumpfun';

export interface MobileTradeAppTarget {
  platform: MobileTradePlatform;
  url: string;
  mint?: string;
}

export type MobileTradeRouteOptionId =
  | 'native_app'
  | 'in_wallet_current'
  | 'wallet_phantom'
  | 'wallet_okx'
  | 'wallet_solflare'
  | 'wallet_bitget'
  | 'wallet_trust'
  | 'wallet_metamask'
  | 'mobile_browser';

export interface MobileTradeDestinationOption {
  id: MobileTradeRouteOptionId;
  title: string;
  subtitle: string;
  badge?: string;
  recommended?: boolean;
  href: string;
  fallbackHref: string;
  isCurrentWebview?: boolean;
  walletId?: MobileWalletId;
}

export interface MobileTradePreferences {
  jupiterDefault?: MobileTradeRouteOptionId;
  pumpfunDefault?: MobileTradeRouteOptionId;
}

export function readMobileTradePreferences(): MobileTradePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_MOBILE_TRADE_PREF_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as MobileTradePreferences;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeMobileTradePreferences(next: MobileTradePreferences): void {
  try {
    localStorage.setItem(STORAGE_MOBILE_TRADE_PREF_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
}

export function clearMobileTradePreferences(): void {
  try {
    localStorage.removeItem(STORAGE_MOBILE_TRADE_PREF_KEY);
  } catch {
    // Ignore storage failures
  }
}

export function parseTradeAppTargetFromUrl(rawHref: string): MobileTradeAppTarget | null {
  if (!rawHref) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawHref, typeof window !== 'undefined' ? window.location.origin : 'https://quenvora.app');
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'jup.ag' || host.endsWith('.jup.ag')) {
    const outMint = parsed.searchParams.get('outputMint') || undefined;
    const inMint = parsed.searchParams.get('inputMint') || undefined;
    const mint =
      outMint && outMint !== 'So11111111111111111111111111111111111111112'
        ? outMint
        : inMint || outMint;
    return {
      platform: 'jupiter',
      url: parsed.toString(),
      mint,
    };
  }
  if (host === 'pump.fun' || host.endsWith('.pump.fun')) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const coinIdx = parts.indexOf('coin');
    const mint = coinIdx >= 0 && parts[coinIdx + 1] ? parts[coinIdx + 1] : parts[parts.length - 1];
    return {
      platform: 'pumpfun',
      url: parsed.toString(),
      mint: mint && mint.length >= 20 ? mint : undefined,
    };
  }
  return null;
}

export function buildMobileTradeDestinations(params: {
  tradeUrl: string;
  platform: MobileTradePlatform;
  activeProvider?: WalletProviderType | null;
  env?: WalletEnvironmentDiagnostics;
}): MobileTradeDestinationOption[] {
  const env = params.env ?? getWalletEnvironmentDiagnostics();
  const preferredWallet = readPreferredMobileWallet();
  const activeId: MobileWalletId | null =
    params.activeProvider &&
    params.activeProvider !== 'manual' &&
    params.activeProvider !== 'evm'
      ? (params.activeProvider as MobileWalletId)
      : env.inAppWalletId && env.inAppWalletId !== 'universal'
      ? (env.inAppWalletId as MobileWalletId)
      : preferredWallet;

  const options: MobileTradeDestinationOption[] = [];

  if (env.isInWalletBrowser) {
    options.push({
      id: 'in_wallet_current',
      title: `Buka Langsung di ${env.inAppWalletLabel || 'Browser Wallet Ini'}`,
      subtitle: 'Tetap di aplikasi wallet ini agar saldo langsung tersambung & siap swap',
      badge: 'Terhubung',
      recommended: true,
      href: params.tradeUrl,
      fallbackHref: params.tradeUrl,
      isCurrentWebview: true,
    });
  }

  options.push({
    id: 'native_app',
    title: params.platform === 'jupiter' ? 'Aplikasi Jupiter Mobile' : 'Aplikasi Pump.fun',
    subtitle:
      params.platform === 'jupiter'
        ? 'Beralih langsung ke app Jupiter di HP (Universal Link)'
        : 'Beralih langsung ke app Pump.fun di HP (Universal Link)',
    badge: !env.isInWalletBrowser ? 'Langsung ke App' : 'App Resmi',
    recommended: !env.isInWalletBrowser,
    href: params.tradeUrl,
    fallbackHref: params.tradeUrl,
  });

  const walletChoices: Array<{
    routeId: MobileTradeRouteOptionId;
    walletId: MobileWalletId;
    label: string;
    subtitle: string;
  }> = [
    {
      routeId: 'wallet_phantom',
      walletId: 'phantom',
      label: 'Buka di App Phantom',
      subtitle: 'Langsung masuk Phantom Browser dengan wallet siap transaksi',
    },
    {
      routeId: 'wallet_okx',
      walletId: 'okx',
      label: 'Buka di App OKX Wallet',
      subtitle: 'Langsung masuk OKX Web3 Browser untuk beli/swap di HP',
    },
    {
      routeId: 'wallet_solflare',
      walletId: 'solflare',
      label: 'Buka di App Solflare',
      subtitle: 'Langsung masuk Solflare Browser dengan wallet Solana aktif',
    },
    {
      routeId: 'wallet_bitget',
      walletId: 'bitget',
      label: 'Buka di App Bitget Wallet',
      subtitle: 'Buka halaman beli langsung di Bitget Wallet HP',
    },
    {
      routeId: 'wallet_trust',
      walletId: 'trust',
      label: 'Buka di App Trust Wallet',
      subtitle: 'Buka halaman beli langsung di Trust Wallet HP',
    },
    {
      routeId: 'wallet_metamask',
      walletId: 'metamask',
      label: 'Buka di App MetaMask',
      subtitle: 'Buka via dApp browser MetaMask di HP',
    },
  ];

  // Prioritize active/preferred wallet first among wallet app choices
  walletChoices.sort((a, b) => {
    if (a.walletId === activeId && b.walletId !== activeId) return -1;
    if (b.walletId === activeId && a.walletId !== activeId) return 1;
    return 0;
  });

  for (const wc of walletChoices) {
    // If already inside this exact wallet browser, no need to bounce out to deep link
    if (env.isInWalletBrowser && env.inAppWalletId === wc.walletId) continue;
    const link = buildMobileAppDeepLinkForWallet(wc.walletId, params.tradeUrl, 'solana');
    const isFav = wc.walletId === activeId;
    options.push({
      id: wc.routeId,
      walletId: wc.walletId,
      title: wc.label,
      subtitle: wc.subtitle,
      badge: isFav ? 'Wallet Aktif' : undefined,
      href: link.primaryHref,
      fallbackHref: link.fallbackHref,
    });
  }

  if (!env.isInWalletBrowser) {
    options.push({
      id: 'mobile_browser',
      title: 'Buka di Browser HP Biasa',
      subtitle: 'Buka tab baru di Chrome / Safari tanpa beralih aplikasi',
      href: params.tradeUrl,
      fallbackHref: params.tradeUrl,
    });
  }

  return options;
}

export function executeMobileTradeDestination(option: MobileTradeDestinationOption): void {
  if (typeof window === 'undefined') return;
  if (option.isCurrentWebview) {
    window.location.href = option.href;
    return;
  }
  if (option.id === 'mobile_browser') {
    window.open(option.href, '_blank', 'noopener,noreferrer') || (window.location.href = option.href);
    return;
  }
  launchMobileExternalApp(option.href, option.fallbackHref);
}

