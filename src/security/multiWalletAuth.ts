import bs58 from 'bs58';
import type { Eip1193SafeProvider } from './walletDiscovery';

export interface SiwxMessageInput {
  chainName: string;
  address: string;
  chainId: string | number;
  nonce?: string;
  domain?: string;
  origin?: string;
  issuedAt?: string;
  expirationTime?: string;
  ttlMs?: number;
}

export interface BuiltSiwxPayload {
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  domain: string;
  origin: string;
  chainId: string | number;
  message: string;
}

export interface ParsedSiwxMessage {
  domain: string;
  chainName: string;
  address: string;
  statement: string;
  uri: string;
  version: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

export interface SolanaSignProviderLike {
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: { toString(): string } } | void>;
  publicKey?: { toString(): string };
  signMessage?: (
    message: Uint8Array,
    display?: 'utf8' | 'hex'
  ) => Promise<{ signature: Uint8Array | ArrayBuffer | number[] } | Uint8Array | ArrayBuffer | number[]>;
}

const DEFAULT_SIWX_TTL_MS = 5 * 60 * 1000;

function generateSafeNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function utf8ToHex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let hex = '0x';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function extractRawSignatureBytes(signResult: unknown): Uint8Array | null {
  if (!signResult) return null;
  if (signResult instanceof Uint8Array) return signResult;
  if (ArrayBuffer.isView(signResult)) {
    return new Uint8Array(signResult.buffer, signResult.byteOffset, signResult.byteLength);
  }
  if (signResult instanceof ArrayBuffer) {
    return new Uint8Array(signResult);
  }
  if (Array.isArray(signResult)) {
    return new Uint8Array(signResult);
  }
  if (typeof signResult === 'object') {
    const obj = signResult as { signature?: unknown; data?: number[] };
    if (obj.signature !== undefined) {
      return extractRawSignatureBytes(obj.signature);
    }
    if (Array.isArray(obj.data)) {
      return new Uint8Array(obj.data);
    }
  }
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Pembangun pesan standar lintas jaringan CAIP-122 (Sign-In With X / SIWx)
 * untuk Quenvora dengan domain binding dan batas waktu anti-replay 5 menit.
 */
export function buatPesanSIWx({
  chainName,
  address,
  chainId,
  nonce: customNonce,
  domain: customDomain,
  origin: customOrigin,
  issuedAt: customIssuedAt,
  expirationTime: customExpirationTime,
  ttlMs = DEFAULT_SIWX_TTL_MS,
}: SiwxMessageInput): BuiltSiwxPayload {
  const domain =
    customDomain ||
    (typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'quenvora.app');
  const origin =
    customOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : `https://${domain}`);
  const nonce = (customNonce && customNonce.trim()) || generateSafeNonce();
  const nowMs = Date.now();
  const issuedAt = customIssuedAt || new Date(nowMs).toISOString();
  const expirationTime =
    customExpirationTime || new Date(nowMs + Math.max(60_000, ttlMs)).toISOString();

  const message = `${domain} wants you to sign in with your ${chainName} account:\n${address}\n\nStatement: Sign in securely to Quenvora (Read-Only authentication).\nURI: ${origin}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${issuedAt}\nExpiration Time: ${expirationTime}`;

  return {
    nonce,
    issuedAt,
    expirationTime,
    domain,
    origin,
    chainId,
    message,
  };
}

/**
 * Mem-parsing pesan CAIP-122 SIWx untuk validasi struktur dan masa berlaku.
 */
export function parseSiwxMessage(rawMessage: string): ParsedSiwxMessage | null {
  if (typeof rawMessage !== 'string' || !rawMessage.trim()) return null;
  const lines = rawMessage.replace(/\r\n/g, '\n').split('\n');
  if (lines.length < 8) return null;

  const headerMatch = lines[0]?.match(/^([^\s]+)\s+wants you to sign in with your\s+(.+)\s+account:$/);
  if (!headerMatch) return null;

  const domain = headerMatch[1].trim();
  const chainName = headerMatch[2].trim();
  const address = (lines[1] || '').trim();
  if (!domain || !address) return null;

  const fields = new Map<string, string>();
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    fields.set(key, value);
  }

  const statement = fields.get('Statement') || '';
  const uri = fields.get('URI') || '';
  const version = fields.get('Version') || '';
  const chainId = fields.get('Chain ID') || '';
  const nonce = fields.get('Nonce') || '';
  const issuedAt = fields.get('Issued At') || '';
  const expirationTime = fields.get('Expiration Time') || '';

  if (version !== '1' || !uri || !chainId || !nonce || !issuedAt || !expirationTime) {
    return null;
  }

  return {
    domain,
    chainName,
    address,
    statement,
    uri,
    version,
    chainId,
    nonce,
    issuedAt,
    expirationTime,
  };
}

/**
 * Login CAIP-122 SIWx non-custodial untuk semua Wallet EVM (MetaMask, Rabby, Trust, OKX, Coinbase)
 * menggunakan provider terisolasi hasil deteksi EIP-6963.
 */
export async function loginEVMWallet(
  provider: Eip1193SafeProvider,
  options?: { nonce?: string; chainName?: string }
): Promise<{
  network: 'evm';
  address: string;
  chainId: number;
  signature: string;
  message: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}> {
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  const address = Array.isArray(accounts) ? accounts[0]?.trim() || '' : '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new Error('Alamat wallet EVM tidak valid atau belum aktif.');
  }

  const chainIdRaw = String(await provider.request({ method: 'eth_chainId' }));
  const chainId = Number.parseInt(chainIdRaw, 16) || 1;

  const { message, nonce, issuedAt, expirationTime } = buatPesanSIWx({
    chainName: options?.chainName || 'Ethereum / EVM',
    address,
    chainId,
    nonce: options?.nonce,
  });

  let signature = '';
  try {
    const res = await provider.request({
      method: 'personal_sign',
      params: [utf8ToHex(message), address],
    });
    signature = typeof res === 'string' ? res.trim() : '';
  } catch (err) {
    const errCode = (err as { code?: number })?.code;
    if (errCode === 4001) throw err;
    const res = await provider.request({
      method: 'personal_sign',
      params: [message, address],
    });
    signature = typeof res === 'string' ? res.trim() : '';
  }

  if (!/^0x[0-9a-fA-F]{130,}$/.test(signature)) {
    throw new Error('Wallet EVM tidak mengembalikan signature kriptografis yang valid.');
  }

  return {
    network: 'evm',
    address,
    chainId,
    signature,
    message,
    nonce,
    issuedAt,
    expirationTime,
  };
}

/**
 * Login CAIP-122 SIWx non-custodial untuk Wallet Solana (Phantom, Solflare, Backpack, Bitget, OKX).
 */
export async function loginSolanaWallet(
  solanaProvider: SolanaSignProviderLike,
  options?: { nonce?: string }
): Promise<{
  network: 'solana';
  address: string;
  chainId: 'mainnet-beta';
  signature: string;
  signatureBase58: string;
  message: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}> {
  const resp = await solanaProvider.connect();
  const pk = (resp && typeof resp === 'object' ? resp.publicKey : undefined) ?? solanaProvider.publicKey;
  const address = pk ? pk.toString().trim() : '';
  if (!address) {
    throw new Error('Public key Solana tidak ditemukan dari wallet.');
  }

  if (typeof solanaProvider.signMessage !== 'function') {
    throw new Error('Wallet Solana tidak mendukung signMessage.');
  }

  const { message, nonce, issuedAt, expirationTime } = buatPesanSIWx({
    chainName: 'Solana',
    address,
    chainId: 'mainnet-beta',
    nonce: options?.nonce,
  });

  const encodedMessage = new TextEncoder().encode(message);
  let signed: unknown;
  try {
    signed = await solanaProvider.signMessage(encodedMessage, 'utf8');
  } catch (err) {
    const errCode = (err as { code?: number })?.code;
    if (errCode === 4001) throw err;
    signed = await solanaProvider.signMessage(encodedMessage);
  }

  const sigBytes = extractRawSignatureBytes(signed);
  if (!sigBytes || sigBytes.length !== 64) {
    throw new Error('Wallet Solana tidak mengembalikan tanda tangan Ed25519 64-byte yang valid.');
  }

  return {
    network: 'solana',
    address,
    chainId: 'mainnet-beta',
    signature: bytesToBase64(sigBytes),
    signatureBase58: bs58.encode(sigBytes),
    message,
    nonce,
    issuedAt,
    expirationTime,
  };
}
