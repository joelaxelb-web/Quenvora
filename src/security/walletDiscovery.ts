export interface Eip1193RequestArgs {
  method: string;
  params?: unknown[] | Record<string, unknown>;
}

export interface Eip1193SafeProvider {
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
  providers?: Eip1193SafeProvider[];
  selectedAddress?: string | null;
  chainId?: string;
  request: (args: Eip1193RequestArgs) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface Eip6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

export type CanonicalEip6963WalletKind =
  | 'metamask'
  | 'rabby'
  | 'phantom'
  | 'okx'
  | 'coinbase'
  | 'trust'
  | 'bitget'
  | 'evm';

export interface DiscoveredEip6963Wallet {
  info: Eip6963ProviderInfo;
  provider: Eip1193SafeProvider;
  kind: CanonicalEip6963WalletKind;
  safeIconUrl: string | null;
  verifiedAt: number;
}

interface RawEip6963AnnounceDetail {
  info?: Partial<Eip6963ProviderInfo>;
  provider?: Eip1193SafeProvider;
}

const VALID_RDNS_REGEX = /^[a-zA-Z0-9._-]{3,128}$/;
const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_DATA_SVG_REGEX =
  /^data:image\/svg\+xml(;charset=utf-8)?(;base64)?,[A-Za-z0-9+/=%\-_.,:\s]+$/i;

/**
 * Sanitizes EIP-6963 provider icon URIs to block javascript:/XSS payloads.
 */
export function sanitizeEip6963IconUrl(rawIcon: unknown): string | null {
  if (typeof rawIcon !== 'string') return null;
  const trimmed = rawIcon.trim();
  if (!trimmed || trimmed.length > 32_768) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.includes('<script') ||
    lower.includes('onload=') ||
    lower.includes('onerror=')
  ) {
    return null;
  }

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed) || SAFE_DATA_SVG_REGEX.test(trimmed)) {
    return trimmed;
  }

  if (lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function classifyEip6963WalletKind(
  rdns: string,
  name: string
): CanonicalEip6963WalletKind {
  const r = rdns.toLowerCase();
  const n = name.toLowerCase();
  if (r.includes('metamask') || n.includes('metamask')) return 'metamask';
  if (r.includes('rabby') || n.includes('rabby')) return 'rabby';
  if (r.includes('phantom') || n.includes('phantom')) return 'phantom';
  if (r.includes('okx') || r.includes('okex') || n.includes('okx')) return 'okx';
  if (r.includes('coinbase') || n.includes('coinbase')) return 'coinbase';
  if (r.includes('trust') || n.includes('trust')) return 'trust';
  if (r.includes('bitget') || r.includes('bitkeep') || n.includes('bitget')) return 'bitget';
  return 'evm';
}

const globalEip6963Wallets = new Map<string, DiscoveredEip6963Wallet>();

function parseValidEip6963Detail(
  detail: RawEip6963AnnounceDetail | undefined | null
): DiscoveredEip6963Wallet | null {
  if (!detail || typeof detail !== 'object') return null;
  const info = detail.info;
  const provider = detail.provider;
  if (!info || !provider || typeof provider.request !== 'function') return null;

  const uuid = typeof info.uuid === 'string' ? info.uuid.trim() : '';
  const name = typeof info.name === 'string' ? info.name.trim() : '';
  const rdns = typeof info.rdns === 'string' ? info.rdns.trim() : '';

  if (!uuid || uuid.length > 128 || !name || name.length > 100) return null;
  if (rdns && !VALID_RDNS_REGEX.test(rdns)) return null;

  const safeIcon = sanitizeEip6963IconUrl(info.icon);
  const resolvedRdns = rdns || `wallet.${uuid.slice(0, 12).toLowerCase()}`;

  return {
    info: {
      uuid,
      name,
      rdns: resolvedRdns,
      icon: safeIcon ?? '',
    },
    provider,
    kind: classifyEip6963WalletKind(resolvedRdns, name),
    safeIconUrl: safeIcon,
    verifiedAt: Date.now(),
  };
}

export function getDiscoveredEip6963Wallets(): DiscoveredEip6963Wallet[] {
  return Array.from(globalEip6963Wallets.values());
}

/**
 * Secure Multi-Wallet Discovery via EIP-6963 (Anti-Wallet Spoofing).
 * Isolates each official provider by info.uuid so it cannot be overwritten
 * by a single injected window.ethereum object.
 */
export function deteksiSemuaWalletEVM(
  onWalletDitemukan: (wallets: DiscoveredEip6963Wallet[]) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const daftarWallet = new Map<string, DiscoveredEip6963Wallet>(globalEip6963Wallets);

  const emitList = () => {
    onWalletDitemukan(Array.from(daftarWallet.values()));
  };

  if (daftarWallet.size > 0) {
    emitList();
  }

  const onAnnounce = (event: Event) => {
    const custom = event as CustomEvent<RawEip6963AnnounceDetail>;
    const parsed = parseValidEip6963Detail(custom.detail);
    if (!parsed) return;

    if (!daftarWallet.has(parsed.info.uuid)) {
      daftarWallet.set(parsed.info.uuid, parsed);
      globalEip6963Wallets.set(parsed.info.uuid, parsed);
      emitList();
    } else if (!globalEip6963Wallets.has(parsed.info.uuid)) {
      globalEip6963Wallets.set(parsed.info.uuid, parsed);
    }
  };

  window.addEventListener('eip6963:announceProvider', onAnnounce);
  try {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  } catch {
    // Ignore dispatch restrictions in sandboxed frames
  }

  return () => {
    window.removeEventListener('eip6963:announceProvider', onAnnounce);
  };
}
