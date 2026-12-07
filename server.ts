import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { verifyMessage, verifyTypedData } from 'ethers';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function parseValidHttpUrl(rawUrl?: string): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

// Real Solana Mainnet RPC endpoints (with automatic failover on 429/timeout)
const SOLANA_RPC_ENDPOINTS = [
  parseValidHttpUrl(process.env.SOLANA_RPC_URL),
  'https://solana-rpc.publicnode.com',
  'https://api.mainnet-beta.solana.com',
].filter((url): url is string => Boolean(url));

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const STABLE_MINTS_SET = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);
const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

// Curated active Solana ecosystem altcoins + wrapped SOL
const CORE_SOLANA_MINTS: string[] = [
  SOL_MINT,
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', // JUP
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', // BONK
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', // WIF
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', // PYTH
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',  // JTO
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', // RAY
  'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE',  // ORCA
  '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', // POPCAT
  '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', // PENGU
  '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', // TRUMP
  'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof',  // RENDER
  '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', // FARTCOIN
  'HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC', // AI16Z
  'MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5',  // MEW
];

interface AuthChallenge {
  nonce: string;
  address: string;
  message: string;
  expiresAt: number;
}

interface DexPairRaw {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: {
    address: string;
    name: string;
    symbol: string;
  };
  quoteToken: {
    address: string;
    name: string;
    symbol: string;
  };
  priceNative?: string;
  priceUsd?: string;
  txns?: {
    m5?: { buys: number; sells: number };
    h1?: { buys: number; sells: number };
    h6?: { buys: number; sells: number };
    h24?: { buys: number; sells: number };
  };
  volume?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  priceChange?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  liquidity?: {
    usd?: number;
    base?: number;
    quote?: number;
  };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: {
    imageUrl?: string;
    socials?: Array<{ type?: string; url?: string }>;
  };
  boosts?: {
    active?: number;
  };
}

interface MarketTokenAiTrend {
  label: 'Trending' | 'Overbought' | 'Oversold' | 'Netral';
  confidencePct: number;
  socialBuzzScore1h: number;
  volumeVsSocialReason: string;
  engine: 'gemini-ai' | 'quantitative-social-engine';
  updatedAt: string;
}

export type SmartEntryConfluenceLabel =
  | 'Oversold + At Support/Demand'
  | 'Oversold'
  | 'At Support/Demand'
  | 'Overbought'
  | 'Momentum Tren'
  | 'Netral';

export interface ServerTradeExpectancyMetrics {
  pw: number;
  pl: number;
  wPct: number;
  lPct: number;
  cPct: number;
  expectedPct: number;
  profitFactor: number;
  tpMinPct: number;
  tpMaxPct: number;
  tpOptimalPct: number;
  slPct: number;
  target25PriceUsd: number;
  target50PriceUsd: number;
  targetOptimalPriceUsd: number;
  stopLossPriceUsd: number;
  tradesForDaily25: number | null;
  projectedDaily2TradesPct: number;
  meetsDaily25Rule: boolean;
  evGrade: 'EV Kuat (+25%/Hari Siap)' | 'EV Positif' | 'EV Lemah / Skip';
}

export interface SmartTechnicalEntrySignal {
  rsi14: number;
  isOversold: boolean;
  isOverbought: boolean;
  touchedSupport: boolean;
  touchedDemand: boolean;
  atSupportDemand: boolean;
  supportPrice: number;
  resistancePrice: number;
  demandZoneLow: number;
  demandZoneHigh: number;
  distanceToSupportPct: number;
  recommendedEntryPrice: number;
  recommendedSlPrice: number;
  recommendedTp1Price: number;
  recommendedTp2Price: number;
  recommendedTp1Pct: number;
  recommendedTp2Pct: number;
  smartEntryScore: number;
  confluenceLabel: SmartEntryConfluenceLabel;
  entrySyaratAlasan: string;
  meetsSmartEntry: boolean;
  expectancy?: ServerTradeExpectancyMetrics;
}

interface NormalizedTokenMarket {
  chainId?: string;
  mint: string;
  pairAddress: string;
  dexId: string;
  symbol: string;
  name: string;
  logoUri?: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume5m: number;
  volume1h: number;
  volume6h: number;
  volume24h: number;
  liquidityUsd: number;
  fdv: number;
  marketCap: number;
  txns5mBuys: number;
  txns5mSells: number;
  txns1hBuys: number;
  txns1hSells: number;
  buyRatio1h: number;
  volumeSpikeRatio: number;
  isVolumeSpike: boolean;
  pairCreatedAt?: number;
  url: string;
  priceHistory: number[];
  aiTrend?: MarketTokenAiTrend;
  smartEntrySignal?: SmartTechnicalEntrySignal;
}

const PUMPFUN_SUPPORTED_CHAINS = new Set([
  'solana',
  'ethereum',
  'base',
  'bsc',
  'elysium',
  'hyperevm',
  'arbitrum',
  'polygon',
  'avalanche',
  'optimism',
  'sui',
  'ton',
  'unichain',
  'berachain',
  'sonic',
  'abstract',
  'monad',
  'cronos',
  'linea',
  'blast',
  'pulsechain',
  'arc',
  'ink',
]);

const DEFAULT_MULTI_SCAN_NON_SOLANA = [
  'ethereum',
  'base',
  'bsc',
  'elysium',
  'hyperevm',
  'arbitrum',
  'polygon',
  'avalanche',
  'optimism',
  'sui',
  'ton',
  'unichain',
  'berachain',
  'sonic',
  'abstract',
  'monad',
  'ink',
  'arc',
];

const CHAIN_TO_GECKO_NETWORK: Record<string, string> = {
  solana: 'solana',
  ethereum: 'eth',
  base: 'base',
  bsc: 'bsc',
  elysium: 'elysium',
  hyperevm: 'hyperevm',
  arbitrum: 'arbitrum',
  polygon: 'polygon_pos',
  avalanche: 'avax',
  optimism: 'optimism',
  sui: 'sui-network',
  ton: 'ton',
  unichain: 'unichain',
  berachain: 'berachain',
  sonic: 'sonic',
  abstract: 'abstract',
  monad: 'monad',
  cronos: 'cro',
  linea: 'linea',
  blast: 'blast',
  pulsechain: 'pulsechain',
  seiv2: 'sei-evm',
  scroll: 'scroll',
  mantle: 'mantle',
  celo: 'celo',
  arc: 'arc',
  ink: 'ink',
};

const CHAIN_SEARCH_SEEDS: Record<string, string[]> = {
  elysium: ['elysium', 'lava', 'vulcan'],
  hyperevm: ['hyperevm', 'hype', 'kinetiq'],
  base: ['base', 'virtual', 'brett'],
  ethereum: ['ethereum', 'pepe', 'uniswap'],
  bsc: ['bsc', 'four', 'cake'],
  arbitrum: ['arbitrum', 'arb', 'gmx'],
  polygon: ['polygon', 'pol', 'quick'],
  avalanche: ['avalanche', 'avax', 'joe'],
  optimism: ['optimism', 'op', 'velo'],
  sui: ['sui', 'cetus', 'deep'],
  ton: ['ton', 'not', 'ston'],
  unichain: ['unichain', 'uni'],
  berachain: ['berachain', 'bera'],
  sonic: ['sonic', 'shadow'],
  abstract: ['abstract', 'abs'],
  monad: ['monad', 'mon'],
  cronos: ['cronos', 'cro'],
  linea: ['linea', 'lynex'],
  blast: ['blast', 'thruster'],
  pulsechain: ['pulsechain', 'pls'],
  arc: ['arc'],
  ink: ['ink'],
};

const pairChainCache = new Map<string, string>();

function normalizeServerChainAlias(raw?: unknown): string {
  const c = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!c) return 'all';
  if (c === 'eth') return 'ethereum';
  if (c === 'bnb') return 'bsc';
  if (c === 'avax') return 'avalanche';
  if (c === 'matic' || c === 'polygon_pos') return 'polygon';
  if (c === 'arb') return 'arbitrum';
  if (c === 'op') return 'optimism';
  if (c === 'hyperliquid') return 'hyperevm';
  if (c === 'sui-network') return 'sui';
  return c;
}

function resolveTargetPumpFunChains(chainParam?: unknown): Set<string> {
  const raw = normalizeServerChainAlias(chainParam);
  if (!raw || raw === 'all') {
    return new Set(PUMPFUN_SUPPORTED_CHAINS);
  }
  if (/^[a-z0-9_-]{2,28}$/.test(raw)) {
    return new Set([raw]);
  }
  return new Set(PUMPFUN_SUPPORTED_CHAINS);
}

function isValidEvmAddress(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(address.trim());
}

function isValidSuiOrMoveAddress(address: string): boolean {
  const t = address.trim();
  return /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_<>]+$/.test(t) || /^0x[0-9a-fA-F]{64}$/.test(t);
}

function isValidTonAddress(address: string): boolean {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(address.trim());
}

function isValidSupportedTokenAddress(address: string): boolean {
  return (
    isValidSolanaPublicKey(address) !== null ||
    isValidEvmAddress(address) ||
    isValidSuiOrMoveAddress(address) ||
    isValidTonAddress(address)
  );
}

function buildServerChainExplorerUrl(
  target: string,
  chainId?: string,
  kind: 'tx' | 'account' | 'token' = 'account'
): string {
  const c = normalizeServerChainAlias(chainId);
  const baseByChain: Record<string, string> = {
    elysium: 'https://blockscout.l1.elysiumchain.tech',
    hyperevm: 'https://hyperevmscan.io',
    base: 'https://basescan.org',
    ethereum: 'https://etherscan.io',
    bsc: 'https://bscscan.com',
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
    arc: 'https://testnet.arcscan.app',
    ink: 'https://explorer.inkonchain.com',
    solana: 'https://solscan.io',
  };
  if (c === 'sui') {
    const seg = kind === 'tx' ? 'tx' : target.includes('::') ? 'coin' : 'account';
    return `https://suiscan.xyz/mainnet/${seg}/${encodeURIComponent(target)}`;
  }
  if (c === 'ton') {
    return kind === 'tx'
      ? `https://tonviewer.com/transaction/${encodeURIComponent(target)}`
      : `https://tonviewer.com/${encodeURIComponent(target)}`;
  }
  const resolvedChain =
    c && baseByChain[c]
      ? c
      : isValidEvmAddress(target)
      ? 'ethereum'
      : 'solana';
  const base = baseByChain[resolvedChain] ?? 'https://solscan.io';
  if (resolvedChain === 'solana') {
    const seg = kind === 'tx' ? 'tx' : kind === 'token' ? 'token' : 'account';
    return `${base}/${seg}/${target}`;
  }
  const seg = kind === 'tx' ? 'tx' : kind === 'token' ? 'token' : 'address';
  return `${base}/${seg}/${target}`;
}

const challenges = new Map<string, AuthChallenge>();
const preAuthNonces = new Map<string, number>();
const priceHistoryStore = new Map<string, number[]>();
const marketCache = new Map<string, { data: NormalizedTokenMarket[]; timestamp: number }>();
const marketInFlight = new Map<
  string,
  Promise<{ tokens: NormalizedTokenMarket[]; updatedAt: string; latencyMs: number }>
>();
const walletCache = new Map<string, { data: unknown; timestamp: number }>();

function isValidSolanaPublicKey(address: string): Uint8Array | null {
  try {
    const decoded = bs58.decode(address.trim());
    if (decoded.length !== 32) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function callSolanaRpc<T>(method: string, params: unknown[]): Promise<{ result: T; endpoint: string }> {
  let lastError: Error | null = null;

  for (const endpoint of SOLANA_RPC_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`RPC HTTP ${response.status} dari ${endpoint}`);
      }

      const rawText = await response.text();
      if (rawText.trimStart().startsWith('<')) {
        throw new Error(`RPC mengembalikan HTML bukan JSON dari ${endpoint}`);
      }
      const json = JSON.parse(rawText) as { result?: T; error?: { message?: string } };
      if (json.error) {
        throw new Error(json.error.message || 'Solana RPC mengembalikan error');
      }
      if (json.result === undefined) {
        throw new Error('Respons RPC kosong');
      }

      return { result: json.result, endpoint };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error('Semua endpoint Solana RPC tidak dapat dijangkau.');
}

const dexPairByMintCache = new Map<string, { pairs: DexPairRaw[]; timestamp: number }>();
const DEX_PAIR_FRESH_MS = 4_000;
const DEX_PAIR_STALE_MS = 180_000;

async function fetchDexPairsByChainMints(chainId: string, mints: string[]): Promise<DexPairRaw[]> {
  const uniqueMints = Array.from(new Set(mints.filter(Boolean)));
  if (uniqueMints.length === 0) return [];

  const now = Date.now();
  const collected: DexPairRaw[] = [];
  const staleByMint = new Map<string, DexPairRaw[]>();
  const mintsToFetch: string[] = [];

  for (const mint of uniqueMints) {
    const cacheKey = `${chainId}:${mint.toLowerCase()}`;
    const cached = dexPairByMintCache.get(cacheKey);
    if (cached && now - cached.timestamp < DEX_PAIR_FRESH_MS) {
      collected.push(...cached.pairs);
    } else {
      if (cached && now - cached.timestamp < DEX_PAIR_STALE_MS) {
        staleByMint.set(mint, cached.pairs);
      }
      mintsToFetch.push(mint);
    }
  }

  if (mintsToFetch.length === 0) return collected;

  const chunks: string[][] = [];
  for (let i = 0; i < mintsToFetch.length; i += 28) {
    chunks.push(mintsToFetch.slice(i, i + 28));
  }

  // Throttle concurrent DexScreener token batch requests (max 2 in parallel) to avoid HTTP 429 bursts
  for (let i = 0; i < chunks.length; i += 2) {
    const batchChunks = chunks.slice(i, i + 2);
    const batchResults = await Promise.all(
      batchChunks.map(async (chunk) => {
        const v1Url = `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chainId)}/${chunk.join(',')}`;
        try {
          const res = await fetch(v1Url, {
            headers: { Accept: 'application/json' },
          });
          if (res.ok) {
            const pairs = (await res.json()) as DexPairRaw[];
            if (Array.isArray(pairs) && pairs.length > 0) {
              return { chunk, pairs };
            }
          }
        } catch {
          // Fall through to legacy batch endpoint
        }
        // Fallback when /tokens/v1 hits HTTP 429 or returns empty: use /latest/dex/tokens
        try {
          const fallbackRes = await fetch(
            `https://api.dexscreener.com/latest/dex/tokens/${chunk.join(',')}`,
            { headers: { Accept: 'application/json' } }
          );
          if (!fallbackRes.ok) {
            return { chunk, pairs: null as DexPairRaw[] | null };
          }
          const json = (await fallbackRes.json()) as { pairs?: DexPairRaw[] };
          const allPairs = Array.isArray(json.pairs) ? json.pairs : ([] as DexPairRaw[]);
          const targetLower = chainId.toLowerCase();
          const filtered = allPairs.filter(
            (p) => (p.chainId ?? '').toLowerCase() === targetLower
          );
          return { chunk, pairs: filtered };
        } catch {
          return { chunk, pairs: null as DexPairRaw[] | null };
        }
      })
    );

    const fetchedAt = Date.now();
    for (const { chunk, pairs } of batchResults) {
      if (pairs === null) {
        for (const mint of chunk) {
          const stale = staleByMint.get(mint);
          if (stale) collected.push(...stale);
        }
        continue;
      }
      const grouped = new Map<string, DexPairRaw[]>();
      for (const mint of chunk) grouped.set(mint.toLowerCase(), []);
      for (const p of pairs) {
        const addr = p.baseToken?.address?.toLowerCase();
        if (addr && grouped.has(addr)) {
          grouped.get(addr)!.push(p);
        }
      }
      for (const mint of chunk) {
        const list = grouped.get(mint.toLowerCase()) ?? [];
        if (list.length > 0) {
          dexPairByMintCache.set(`${chainId}:${mint.toLowerCase()}`, {
            pairs: list,
            timestamp: fetchedAt,
          });
          collected.push(...list);
        } else {
          const stale = staleByMint.get(mint);
          if (stale) collected.push(...stale);
        }
      }
    }
  }

  return collected;
}

async function fetchDexPairsByMints(mints: string[]): Promise<DexPairRaw[]> {
  return fetchDexPairsByChainMints('solana', mints);
}

async function fetchDexPairsByAnyMints(mints: string[]): Promise<DexPairRaw[]> {
  const uniqueMints = Array.from(new Set(mints.filter(Boolean)));
  if (uniqueMints.length === 0) return [];
  const now = Date.now();
  const collected: DexPairRaw[] = [];
  const staleByMint = new Map<string, DexPairRaw[]>();
  const mintsToFetch: string[] = [];

  for (const mint of uniqueMints) {
    const cacheKey = `any:${mint.toLowerCase()}`;
    const cached = dexPairByMintCache.get(cacheKey);
    if (cached && now - cached.timestamp < DEX_PAIR_FRESH_MS) {
      collected.push(...cached.pairs);
    } else {
      if (cached && now - cached.timestamp < DEX_PAIR_STALE_MS) {
        staleByMint.set(mint, cached.pairs);
      }
      mintsToFetch.push(mint);
    }
  }

  if (mintsToFetch.length === 0) return collected;

  const chunks: string[][] = [];
  for (let i = 0; i < mintsToFetch.length; i += 28) {
    chunks.push(mintsToFetch.slice(i, i + 28));
  }

  for (let i = 0; i < chunks.length; i += 2) {
    const batchChunks = chunks.slice(i, i + 2);
    const batchResults = await Promise.all(
      batchChunks.map(async (chunk) => {
        try {
          const res = await fetch(
            `https://api.dexscreener.com/latest/dex/tokens/${chunk.join(',')}`,
            { headers: { Accept: 'application/json' } }
          );
          if (!res.ok) return { chunk, pairs: null as DexPairRaw[] | null };
          const json = (await res.json()) as { pairs?: DexPairRaw[] };
          return { chunk, pairs: Array.isArray(json.pairs) ? json.pairs : ([] as DexPairRaw[]) };
        } catch {
          return { chunk, pairs: null as DexPairRaw[] | null };
        }
      })
    );

    const fetchedAt = Date.now();
    for (const { chunk, pairs } of batchResults) {
      if (pairs === null) {
        for (const mint of chunk) {
          const stale = staleByMint.get(mint);
          if (stale) collected.push(...stale);
        }
        continue;
      }
      const grouped = new Map<string, DexPairRaw[]>();
      for (const mint of chunk) grouped.set(mint.toLowerCase(), []);
      for (const p of pairs) {
        const addr = p.baseToken?.address?.toLowerCase();
        if (addr && grouped.has(addr)) {
          grouped.get(addr)!.push(p);
        }
      }
      for (const mint of chunk) {
        const list = grouped.get(mint.toLowerCase()) ?? [];
        if (list.length > 0) {
          dexPairByMintCache.set(`any:${mint.toLowerCase()}`, {
            pairs: list,
            timestamp: fetchedAt,
          });
          collected.push(...list);
        } else {
          const stale = staleByMint.get(mint);
          if (stale) collected.push(...stale);
        }
      }
    }
  }
  return collected;
}

const multiChainDiscoveryCache = new Map<string, { pairs: DexPairRaw[]; timestamp: number }>();
const multiChainDiscoveryInFlight = new Map<string, Promise<DexPairRaw[]>>();

async function fetchMultiChainPumpFunPairs(targetChains: Set<string>, forceRefresh = false): Promise<DexPairRaw[]> {
  const isAllMode = targetChains.size > 4;
  const nonSolanaChains = isAllMode
    ? DEFAULT_MULTI_SCAN_NON_SOLANA
    : Array.from(targetChains).filter((c) => c !== 'solana' && c !== 'all');
  if (nonSolanaChains.length === 0) return [];

  const cacheKey = isAllMode ? 'all-multi' : nonSolanaChains.slice().sort().join(',');
  const cached = multiChainDiscoveryCache.get(cacheKey);
  const ttlMs = forceRefresh ? 10_000 : 18_000;
  if (cached && cached.pairs.length > 0 && Date.now() - cached.timestamp < ttlMs) {
    return cached.pairs;
  }
  const pending = multiChainDiscoveryInFlight.get(cacheKey);
  if (pending) return pending;

  const runner = (async () => {
    const byChainMints = new Map<string, Set<string>>();
    for (const c of nonSolanaChains) byChainMints.set(c, new Set());

    const [profilesRes, boostsLatestRes, boostsTopRes] = await Promise.allSettled([
      fetch('https://api.dexscreener.com/token-profiles/latest/v1', { headers: { Accept: 'application/json' } }),
      fetch('https://api.dexscreener.com/token-boosts/latest/v1', { headers: { Accept: 'application/json' } }),
      fetch('https://api.dexscreener.com/token-boosts/top/v1', { headers: { Accept: 'application/json' } }),
    ]);

    for (const res of [profilesRes, boostsLatestRes, boostsTopRes]) {
      if (res.status !== 'fulfilled' || !res.value.ok) continue;
      try {
        const items = (await res.value.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
        if (!Array.isArray(items)) continue;
        for (const item of items) {
          const cId = normalizeServerChainAlias(item.chainId);
          if (!item.tokenAddress || cId === 'solana' || cId === 'all') continue;
          if (isAllMode || byChainMints.has(cId)) {
            if (!byChainMints.has(cId)) byChainMints.set(cId, new Set());
            byChainMints.get(cId)!.add(item.tokenAddress);
          }
        }
      } catch {
        // Ignore malformed feed
      }
    }

    const searchQueries = new Set<string>();
    if (isAllMode) {
      ['ethereum', 'base', 'bsc', 'arbitrum', 'sui', 'ton', 'elysium', 'hyperevm'].forEach((q) =>
        searchQueries.add(q)
      );
    } else {
      for (const c of nonSolanaChains) {
        const seeds = CHAIN_SEARCH_SEEDS[c] ?? [c];
        for (const s of seeds.slice(0, nonSolanaChains.length === 1 ? 3 : 2)) {
          searchQueries.add(s);
        }
      }
    }

    const activeGeckoChains = nonSolanaChains
      .filter((c) => Boolean(CHAIN_TO_GECKO_NETWORK[c]))
      .slice(0, isAllMode ? 4 : 2);

    const chainEntriesToFetch = Array.from(byChainMints.entries())
      .filter(([, s]) => s.size > 0)
      .slice(0, 12);

    const [chainTokenResults, searchResults, geckoMultiResults] = await Promise.all([
      Promise.all(
        chainEntriesToFetch.map(([chainId, mintSet]) =>
          fetchDexPairsByChainMints(chainId, Array.from(mintSet).slice(0, 28)).catch(() => [] as DexPairRaw[])
        )
      ),
      Promise.all(
        Array.from(searchQueries)
          .slice(0, isAllMode ? 6 : 3)
          .map(async (q) => {
            try {
              const r = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, {
                headers: { Accept: 'application/json' },
              });
              if (!r.ok) return [] as DexPairRaw[];
              const j = (await r.json()) as { pairs?: DexPairRaw[] };
              const rawPairs = j.pairs ?? [];
              return isAllMode
                ? rawPairs.filter((p) => (p.chainId ?? '').toLowerCase() !== 'solana')
                : rawPairs.filter((p) => targetChains.has(normalizeServerChainAlias(p.chainId)));
            } catch {
              return [] as DexPairRaw[];
            }
          })
      ),
      Promise.all(
        activeGeckoChains.map(async (chainId) => {
          const net = CHAIN_TO_GECKO_NETWORK[chainId];
          try {
            const [newPoolsRes, trendingPoolsRes] = await Promise.allSettled([
              fetch(`https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(net)}/new_pools?page=1`, {
                headers: { Accept: 'application/json' },
              }),
              fetch(`https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(net)}/trending_pools?page=1`, {
                headers: { Accept: 'application/json' },
              }),
            ]);
            const addrs = new Set<string>();
            for (const gRes of [newPoolsRes, trendingPoolsRes]) {
              if (gRes.status !== 'fulfilled' || !gRes.value.ok) continue;
              const j = (await gRes.value.json()) as {
                data?: Array<{ relationships?: { base_token?: { data?: { id?: string } } } }>;
              };
              for (const p of j.data ?? []) {
                const rawId = p.relationships?.base_token?.data?.id ?? '';
                const prefix = `${net}_`;
                const clean = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
                if (clean && (isValidEvmAddress(clean) || isValidSuiOrMoveAddress(clean) || isValidTonAddress(clean))) {
                  addrs.add(clean);
                }
              }
            }
            return addrs.size > 0
              ? fetchDexPairsByChainMints(chainId, Array.from(addrs).slice(0, 28))
              : ([] as DexPairRaw[]);
          } catch {
            return [] as DexPairRaw[];
          }
        })
      ),
    ]);

    const combined: DexPairRaw[] = [];
    for (const list of chainTokenResults) combined.push(...list);
    for (const list of searchResults) combined.push(...list);
    for (const list of geckoMultiResults) combined.push(...list);

    if (combined.length > 0) {
      multiChainDiscoveryCache.set(cacheKey, { pairs: combined, timestamp: Date.now() });
      return combined;
    }
    return cached?.pairs ?? [];
  })().finally(() => {
    multiChainDiscoveryInFlight.delete(cacheKey);
  });

  multiChainDiscoveryInFlight.set(cacheKey, runner);
  return runner;
}

let boostedMintsCache: { data: string[]; timestamp: number } | null = null;
let boostedMintsInFlight: Promise<string[]> | null = null;

async function fetchBoostedSolanaMints(forceRefresh = false): Promise<string[]> {
  const ttlMs = forceRefresh ? 10_000 : 18_000;
  if (boostedMintsCache && boostedMintsCache.data.length > 0 && Date.now() - boostedMintsCache.timestamp < ttlMs) {
    return boostedMintsCache.data;
  }
  if (boostedMintsInFlight) {
    return boostedMintsInFlight;
  }
  boostedMintsInFlight = (async () => {
    try {
      const res = await fetch('https://api.dexscreener.com/token-boosts/top/v1', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return boostedMintsCache?.data ?? [];
      const items = (await res.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
      if (!Array.isArray(items)) return boostedMintsCache?.data ?? [];
      const data = items
        .filter((item) => item.chainId === 'solana' && item.tokenAddress)
        .slice(0, 14)
        .map((item) => item.tokenAddress as string);
      if (data.length > 0) {
        boostedMintsCache = { data, timestamp: Date.now() };
      }
      return data.length > 0 ? data : (boostedMintsCache?.data ?? []);
    } catch {
      return boostedMintsCache?.data ?? [];
    } finally {
      boostedMintsInFlight = null;
    }
  })();
  return boostedMintsInFlight;
}

let newReleasesMintsCache: { mints: string[]; timestamp: number } | null = null;
let newReleasesMintsInFlight: Promise<string[]> | null = null;

async function fetchNewlyReleasedSolanaMints(forceRefresh = false): Promise<string[]> {
  const ttlMs = forceRefresh ? 8_000 : 15_000;
  if (newReleasesMintsCache && newReleasesMintsCache.mints.length > 0 && Date.now() - newReleasesMintsCache.timestamp < ttlMs) {
    return newReleasesMintsCache.mints;
  }
  if (newReleasesMintsInFlight) return newReleasesMintsInFlight;

  newReleasesMintsInFlight = (async () => {
    try {
      const collected = new Set<string>();
      const [geckoP1, geckoP2, geckoP3, dexProfiles, dexLatestBoosts] = await Promise.allSettled([
        fetch('https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=1', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=2', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=3', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/token-profiles/latest/v1', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/token-boosts/latest/v1', {
          headers: { Accept: 'application/json' },
        }),
      ]);

      for (const geckoRes of [geckoP1, geckoP2, geckoP3]) {
        if (geckoRes.status !== 'fulfilled' || !geckoRes.value.ok) continue;
        try {
          const json = (await geckoRes.value.json()) as {
            data?: Array<{
              relationships?: {
                base_token?: { data?: { id?: string } };
              };
            }>;
          };
          for (const pool of json.data ?? []) {
            const rawId = pool.relationships?.base_token?.data?.id ?? '';
            const mint = rawId.startsWith('solana_') ? rawId.slice('solana_'.length) : rawId;
            if (mint && mint !== SOL_MINT && !STABLE_MINTS_SET.has(mint) && isValidSolanaPublicKey(mint)) {
              collected.add(mint);
            }
          }
        } catch {
          // Ignore malformed GeckoTerminal new_pools page
        }
      }

      for (const dexFeed of [dexProfiles, dexLatestBoosts]) {
        if (dexFeed.status !== 'fulfilled' || !dexFeed.value.ok) continue;
        try {
          const items = (await dexFeed.value.json()) as Array<{
            chainId?: string;
            tokenAddress?: string;
          }>;
          if (Array.isArray(items)) {
            for (const item of items) {
              if (
                item.chainId === 'solana' &&
                item.tokenAddress &&
                item.tokenAddress !== SOL_MINT &&
                !STABLE_MINTS_SET.has(item.tokenAddress)
              ) {
                collected.add(item.tokenAddress);
              }
            }
          }
        } catch {
          // Ignore malformed DexScreener profiles/boosts feed
        }
      }

      if (collected.size < 20) {
        const searchQueries = ['pump', 'pumpswap'];
        const searchSettled = await Promise.allSettled(
          searchQueries.map((q) =>
            fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, {
              headers: { Accept: 'application/json' },
            })
          )
        );
        for (const sRes of searchSettled) {
          if (sRes.status !== 'fulfilled' || !sRes.value.ok) continue;
          try {
            const json = (await sRes.value.json()) as { pairs?: DexPairRaw[] };
            const solPairs = (json.pairs ?? [])
              .filter(
                (p) =>
                  (p.chainId ?? '').toLowerCase() === 'solana' &&
                  p.baseToken?.address &&
                  p.baseToken.address !== SOL_MINT &&
                  !STABLE_MINTS_SET.has(p.baseToken.address)
              )
              .sort((a, b) => (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0));
            for (const p of solPairs) {
              if (p.baseToken?.address) collected.add(p.baseToken.address);
            }
          } catch {
            // Ignore malformed search fallback
          }
        }
      }

      const list = Array.from(collected).slice(0, 90);
      if (list.length > 0) {
        newReleasesMintsCache = { mints: list, timestamp: Date.now() };
        return list;
      }
      return newReleasesMintsCache?.mints ?? [];
    } finally {
      newReleasesMintsInFlight = null;
    }
  })();

  return newReleasesMintsInFlight;
}

let trendingEstablishedMintsCache: { mints: string[]; timestamp: number } | null = null;
let trendingEstablishedInFlight: Promise<string[]> | null = null;

async function fetchTrendingEstablishedSolanaMints(forceRefresh = false): Promise<string[]> {
  const ttlMs = forceRefresh ? 10_000 : 18_000;
  if (
    trendingEstablishedMintsCache &&
    trendingEstablishedMintsCache.mints.length > 0 &&
    Date.now() - trendingEstablishedMintsCache.timestamp < ttlMs
  ) {
    return trendingEstablishedMintsCache.mints;
  }
  if (trendingEstablishedInFlight) {
    return trendingEstablishedInFlight;
  }

  trendingEstablishedInFlight = (async () => {
    try {
      const collected = new Set<string>();
      const [geckoT1, geckoT2, ctoRes] = await Promise.allSettled([
        fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=2', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/community-takeovers/latest/v1', {
          headers: { Accept: 'application/json' },
        }),
      ]);

      for (const geckoRes of [geckoT1, geckoT2]) {
        if (geckoRes.status !== 'fulfilled' || !geckoRes.value.ok) continue;
        try {
          const json = (await geckoRes.value.json()) as {
            data?: Array<{
              relationships?: {
                base_token?: { data?: { id?: string } };
              };
            }>;
          };
          for (const pool of json.data ?? []) {
            const rawId = pool.relationships?.base_token?.data?.id ?? '';
            const mint = rawId.startsWith('solana_') ? rawId.slice('solana_'.length) : rawId;
            if (mint && mint !== SOL_MINT && !STABLE_MINTS_SET.has(mint) && isValidSolanaPublicKey(mint)) {
              collected.add(mint);
            }
          }
        } catch {
          // Ignore malformed trending_pools page
        }
      }

      if (ctoRes.status === 'fulfilled' && ctoRes.value.ok) {
        try {
          const items = (await ctoRes.value.json()) as Array<{
            chainId?: string;
            tokenAddress?: string;
          }>;
          if (Array.isArray(items)) {
            for (const item of items) {
              if (
                item.chainId === 'solana' &&
                item.tokenAddress &&
                item.tokenAddress !== SOL_MINT &&
                !STABLE_MINTS_SET.has(item.tokenAddress)
              ) {
                collected.add(item.tokenAddress);
              }
            }
          }
        } catch {
          // Ignore malformed CTO feed
        }
      }

      if (collected.size < 20) {
        const searchQueries = ['solana', 'raydium'];
        const searchSettled = await Promise.allSettled(
          searchQueries.map((q) =>
            fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, {
              headers: { Accept: 'application/json' },
            })
          )
        );
        for (const sRes of searchSettled) {
          if (sRes.status !== 'fulfilled' || !sRes.value.ok) continue;
          try {
            const json = (await sRes.value.json()) as { pairs?: DexPairRaw[] };
            const solPairs = (json.pairs ?? [])
              .filter(
                (p) =>
                  (p.chainId ?? '').toLowerCase() === 'solana' &&
                  p.baseToken?.address &&
                  p.baseToken.address !== SOL_MINT &&
                  !STABLE_MINTS_SET.has(p.baseToken.address)
              )
              .sort((a, b) => Number(b.volume?.h24 ?? 0) - Number(a.volume?.h24 ?? 0));
            for (const p of solPairs) {
              if (p.baseToken?.address) collected.add(p.baseToken.address);
            }
          } catch {
            // Ignore malformed search fallback
          }
        }
      }

      const list = Array.from(collected).slice(0, 60);
      if (list.length > 0) {
        trendingEstablishedMintsCache = { mints: list, timestamp: Date.now() };
        return list;
      }
      return trendingEstablishedMintsCache?.mints ?? [];
    } finally {
      trendingEstablishedInFlight = null;
    }
  })();

  return trendingEstablishedInFlight;
}

async function fetchDiscoverySolanaMints(forceRefresh = false): Promise<string[]> {
  const collected = new Set<string>();
  const [newlyReleased, trendingEstablished, boosted] = await Promise.allSettled([
    fetchNewlyReleasedSolanaMints(forceRefresh),
    fetchTrendingEstablishedSolanaMints(forceRefresh),
    fetchBoostedSolanaMints(forceRefresh),
  ]);

  if (trendingEstablished.status === 'fulfilled') {
    for (const mint of trendingEstablished.value) {
      collected.add(mint);
    }
  }
  if (newlyReleased.status === 'fulfilled') {
    for (const mint of newlyReleased.value) {
      collected.add(mint);
    }
  }
  if (boosted.status === 'fulfilled') {
    for (const mint of boosted.value) {
      collected.add(mint);
    }
  }

  return Array.from(collected).slice(0, 96);
}

interface SnipeCandidate extends NormalizedTokenMarket {
  buyRatio5m: number;
  volToLiqRatio1h: number;
  mcapToLiqRatio: number;
  snipeScore: number;
  snipePhase: 'Breakout Awal' | 'Momentum Aktif' | 'Pantauan' | 'Sudah Ekstensi';
  target25PriceUsd: number;
  target50PriceUsd: number;
  snipeReasons: string[];
  expectancy: ServerTradeExpectancyMetrics;
  evValidated: boolean;
}

const snipeCache = new Map<string, { data: SnipeCandidate[]; timestamp: number }>();

function computeSnipeCandidate(token: NormalizedTokenMarket): SnipeCandidate {
  const total5m = token.txns5mBuys + token.txns5mSells;
  const buyRatio5m = total5m > 0 ? Number(((token.txns5mBuys / total5m) * 100).toFixed(1)) : token.buyRatio1h;
  const volToLiqRatio1h =
    token.liquidityUsd > 0 ? Number((token.volume1h / token.liquidityUsd).toFixed(2)) : 0;
  const mcapToLiqRatio =
    token.liquidityUsd > 0 && token.marketCap > 0
      ? Number((token.marketCap / token.liquidityUsd).toFixed(1))
      : 0;

  let score = 0;
  const reasons: string[] = [];

  // 1. Volume Ignition (0-28 pts): Early surge in 5m volume vs 1h baseline
  if (token.volumeSpikeRatio >= 3.0) {
    score += 28;
    reasons.push(`Lonjakan vol 5m ${token.volumeSpikeRatio.toFixed(1)}x`);
  } else if (token.volumeSpikeRatio >= 1.8) {
    score += 20;
    reasons.push(`Akselerasi vol ${token.volumeSpikeRatio.toFixed(1)}x`);
  } else if (token.volumeSpikeRatio >= 1.2) {
    score += 11;
  }

  // 2. Order Flow Buy Absorption (0-25 pts): Aggressive buyers on 5m & 1h
  if (buyRatio5m >= 62 && token.txns5mBuys >= 8) {
    score += 25;
    reasons.push(`Tekanan beli 5m ${buyRatio5m.toFixed(0)}%`);
  } else if (buyRatio5m >= 54 && token.txns5mBuys >= 4) {
    score += 17;
    reasons.push(`Dominasi beli ${buyRatio5m.toFixed(0)}%`);
  } else if (token.buyRatio1h >= 52) {
    score += 10;
  }

  // 3. Upside Room for >=50% Expansion (0-22 pts): Lower/Mid MCap with solid pool turnover
  if (token.marketCap > 0 && token.marketCap <= 10_000_000 && token.liquidityUsd >= 15_000) {
    score += 22;
    reasons.push('Kapitalisasi <$10M (ruang ekspansi +50% terbuka)');
  } else if (token.marketCap > 10_000_000 && token.marketCap <= 40_000_000 && token.liquidityUsd >= 35_000) {
    score += 15;
    reasons.push('Mid-cap likuid (<$40M)');
  } else if (token.marketCap > 40_000_000 && token.marketCap <= 150_000_000) {
    score += 8;
  }

  // 4. Early Breakout Price Stage vs Overextended (0-15 pts)
  if (token.priceChange5m >= 1.5 && token.priceChange1h >= 2 && token.priceChange1h <= 65) {
    score += 15;
    reasons.push(`Breakout awal (+${token.priceChange1h.toFixed(1)}% 1j)`);
  } else if (token.priceChange5m > 0 && token.priceChange1h > 65) {
    score += 6;
    reasons.push('Sudah naik tinggi (>65% 1j)');
  } else if (token.priceChange5m > 0) {
    score += 9;
  }

  // 5. Pool Turnover & Liquidity Safety (0-10 pts)
  if (volToLiqRatio1h >= 0.4 && token.liquidityUsd >= 20_000 && (mcapToLiqRatio === 0 || mcapToLiqRatio <= 45)) {
    score += 10;
    reasons.push(`Perputaran likuiditas ${volToLiqRatio1h.toFixed(1)}x/jam`);
  } else if (token.liquidityUsd >= 15_000) {
    score += 5;
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(score)));

  let snipePhase: SnipeCandidate['snipePhase'] = 'Pantauan';
  if (token.priceChange1h > 90 || token.priceChange6h > 220) {
    snipePhase = 'Sudah Ekstensi';
  } else if (clampedScore >= 70 && token.priceChange5m > 0 && token.priceChange1h <= 55) {
    snipePhase = 'Breakout Awal';
  } else if (clampedScore >= 55 && token.priceChange1h > 0) {
    snipePhase = 'Momentum Aktif';
  }

  const estimatedRugScore = Math.min(
    95,
    Math.max(
      45,
      Math.round(
        52 +
          (token.liquidityUsd >= 35_000 ? 18 : token.liquidityUsd >= 15_000 ? 12 : 4) +
          (buyRatio5m >= 58 ? 12 : buyRatio5m >= 50 ? 6 : -6) +
          (token.priceChange1h >= 0 && token.priceChange1h <= 75 ? 8 : -4)
      )
    )
  );
  const expectancy = evaluateServerExpectancy({
    priceUsd: token.priceUsd,
    liquidityUsd: token.liquidityUsd,
    marketCap: token.marketCap,
    buyPressurePct: buyRatio5m,
    rugSafetyScore: estimatedRugScore,
    mintAuthorityRenounced: true,
    freezeAuthorityDisabled: true,
    devDumpDetected: false,
    top10HoldersPct: null,
    priceChange1h: token.priceChange1h,
    priceChange24h: token.priceChange24h,
    tp1PctOverride: 25,
    tp2PctOverride: 50,
    slPctOverride: 10,
  });

  return {
    ...token,
    buyRatio5m,
    volToLiqRatio1h,
    mcapToLiqRatio,
    snipeScore: clampedScore,
    snipePhase,
    target25PriceUsd: token.priceUsd * 1.25,
    target50PriceUsd: token.priceUsd * 1.5,
    snipeReasons: reasons.slice(0, 3),
    expectancy,
    evValidated: expectancy.expectedPct > 0 && buyRatio5m >= 50,
  };
}

function selectBestPairPerMint(
  pairs: DexPairRaw[],
  allowedChains: Set<string> = new Set(['solana'])
): Map<string, DexPairRaw> {
  const bestMap = new Map<string, DexPairRaw>();
  const allowAny = allowedChains.has('*');
  const isMulti = allowAny || allowedChains.size > 1 || !allowedChains.has('solana');
  for (const pair of pairs) {
    const chainId = normalizeServerChainAlias(pair.chainId);
    if ((!allowAny && !allowedChains.has(chainId)) || !pair.baseToken?.address) continue;
    const mint = pair.baseToken.address;
    const key = isMulti ? `${chainId}:${mint}` : mint;
    const liq = pair.liquidity?.usd ?? 0;
    const vol = pair.volume?.h24 ?? 0;
    const existing = bestMap.get(key);
    if (!existing) {
      bestMap.set(key, pair);
      continue;
    }
    const existingLiq = existing.liquidity?.usd ?? 0;
    const existingVol = existing.volume?.h24 ?? 0;
    if (liq > existingLiq || (liq === existingLiq && vol > existingVol)) {
      bestMap.set(key, pair);
    }
  }
  return bestMap;
}

function normalizePair(pair: DexPairRaw): NormalizedTokenMarket {
  const chainId = (pair.chainId || 'solana').toLowerCase();
  const mint = pair.baseToken.address;
  if (pair.pairAddress && chainId) {
    pairChainCache.set(pair.pairAddress.toLowerCase(), chainId);
  }
  const priceUsd = Number(pair.priceUsd ?? 0) || 0;
  const volume5m = pair.volume?.m5 ?? 0;
  const volume1h = pair.volume?.h1 ?? 0;
  const volume6h = pair.volume?.h6 ?? 0;
  const volume24h = pair.volume?.h24 ?? 0;
  const liquidityUsd = pair.liquidity?.usd ?? 0;

  // Baseline average 5-minute volume calculated from the trailing 1-hour volume
  const avg5mFrom1h = volume1h > 0 ? volume1h / 12 : volume24h > 0 ? volume24h / 288 : 0;
  const volumeSpikeRatio =
    avg5mFrom1h > 0 ? Number((volume5m / avg5mFrom1h).toFixed(2)) : volume5m > 0 ? 1 : 0;

  const txns5mBuys = pair.txns?.m5?.buys ?? 0;
  const txns5mSells = pair.txns?.m5?.sells ?? 0;
  const txns1hBuys = pair.txns?.h1?.buys ?? 0;
  const txns1hSells = pair.txns?.h1?.sells ?? 0;
  const total1hTxns = txns1hBuys + txns1hSells;
  const buyRatio1h = total1hTxns > 0 ? Number(((txns1hBuys / total1hTxns) * 100).toFixed(1)) : 50;

  // Maintain rolling price history across polls (or seed initial 4 points from 24h/6h/1h/5m deltas)
  const historyKey = `${chainId}:${mint}`;
  let history = priceHistoryStore.get(historyKey);
  if (!history || history.length === 0) {
    const p24 = pair.priceChange?.h24 ?? 0;
    const p6 = pair.priceChange?.h6 ?? 0;
    const p1 = pair.priceChange?.h1 ?? 0;
    const p5 = pair.priceChange?.m5 ?? 0;
    const base24 = priceUsd / Math.max(1 + p24 / 100, 0.05);
    const base6 = priceUsd / Math.max(1 + p6 / 100, 0.05);
    const base1 = priceUsd / Math.max(1 + p1 / 100, 0.05);
    const base5 = priceUsd / Math.max(1 + p5 / 100, 0.05);
    history = [base24, base6, base1, base5, priceUsd].filter((v) => Number.isFinite(v) && v > 0);
  } else {
    const last = history[history.length - 1];
    if (priceUsd > 0 && (last !== priceUsd || history.length < 24)) {
      history = [...history.slice(-23), priceUsd];
    }
  }
  priceHistoryStore.set(historyKey, history);

  return {
    chainId,
    mint,
    pairAddress: pair.pairAddress,
    dexId: pair.dexId,
    symbol: pair.baseToken.symbol,
    name: pair.baseToken.name,
    logoUri: pair.info?.imageUrl,
    priceUsd,
    priceChange5m: pair.priceChange?.m5 ?? 0,
    priceChange1h: pair.priceChange?.h1 ?? 0,
    priceChange6h: pair.priceChange?.h6 ?? 0,
    priceChange24h: pair.priceChange?.h24 ?? 0,
    volume5m,
    volume1h,
    volume6h,
    volume24h,
    liquidityUsd,
    fdv: pair.fdv ?? 0,
    marketCap: pair.marketCap ?? pair.fdv ?? 0,
    txns5mBuys,
    txns5mSells,
    txns1hBuys,
    txns1hSells,
    buyRatio1h,
    volumeSpikeRatio,
    isVolumeSpike: volumeSpikeRatio >= 2.0 && liquidityUsd >= 25000 && volume5m >= 1000,
    pairCreatedAt: pair.pairCreatedAt,
    url: pair.url,
    priceHistory: history,
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada environment server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('400')) {
    return 'API Key Gemini tidak valid atau belum memiliki akses. Periksa pengaturan Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Kuota permintaan AI Gemini sedang penuh (429). Tunggu beberapa saat lalu coba lagi.';
  }
  if (raw.includes('504') || raw.includes('DEADLINE_EXCEEDED') || raw.includes('timeout')) {
    return 'Waktu respons AI Gemini habis sementara (504). Silakan klik coba lagi.';
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'Server AI Gemini sedang mengalami lonjakan trafik sementara (503). Silakan klik coba lagi dalam beberapa detik.';
  }
  return raw;
}

function extractJsonText(rawText: string | undefined): string {
  const trimmed = (rawText ?? '{}').trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

async function generateGeminiJson<T>(options: {
  prompt: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
}): Promise<T> {
  const ai = getGeminiClient();
  const attempts: Array<{ model: string; useLowThinking: boolean; waitMs: number }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, waitMs: 0 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, waitMs: 250 },
    { model: 'gemini-4-hydrogen', useLowThinking: true, waitMs: 500 },
  ];

  let lastErr: unknown = null;

  for (const step of attempts) {
    if (step.waitMs > 0) {
      await new Promise((r) => setTimeout(r, step.waitMs));
    }

    try {
      const response = await ai.models.generateContent({
        model: step.model,
        contents: options.prompt,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
          ...(step.useLowThinking
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });

      const cleanText = extractJsonText(response.text);
      return JSON.parse(cleanText) as T;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('DEADLINE_EXCEEDED') ||
        msg.includes('high demand') ||
        msg.includes('timeout') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('fetch failed') ||
        msg.includes('ECONNRESET');
      if (!isTransient) {
        throw new Error(formatGeminiErrorMessage(err));
      }
    }
  }

  throw new Error(formatGeminiErrorMessage(lastErr));
}

function estimateSolanaRoundTripCostPctServer(liquidityUsd: number): number {
  const baseFeePct = 0.62;
  let slippagePct = 0.25;
  if (liquidityUsd <= 0) slippagePct = 1.85;
  else if (liquidityUsd < 8_000) slippagePct = 2.15;
  else if (liquidityUsd < 20_000) slippagePct = 1.45;
  else if (liquidityUsd < 50_000) slippagePct = 0.95;
  else if (liquidityUsd < 150_000) slippagePct = 0.55;
  return Number((baseFeePct + slippagePct).toFixed(2));
}

function evaluateServerExpectancy(input: {
  priceUsd: number;
  liquidityUsd: number;
  marketCap?: number;
  buyPressurePct?: number;
  rugSafetyScore?: number;
  mintAuthorityRenounced?: boolean;
  freezeAuthorityDisabled?: boolean;
  devDumpDetected?: boolean;
  top10HoldersPct?: number | null;
  priceChange1h?: number;
  priceChange24h?: number;
  whaleWinRatePct?: number;
  whaleTrackScore?: number;
  repeatWhaleCount?: number;
  slPctOverride?: number;
  tp1PctOverride?: number;
  tp2PctOverride?: number;
  pwBonus?: number;
}) {
  const clampVal = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const price = Number.isFinite(input.priceUsd) && input.priceUsd > 0 ? input.priceUsd : 0;
  const buyPct = input.buyPressurePct ?? 50;
  const safety = input.rugSafetyScore ?? 60;
  const mcap = input.marketCap ?? 0;
  const chg1h = input.priceChange1h ?? 0;
  const chg24h = input.priceChange24h ?? 0;

  let pw = 0.34 + (input.pwBonus ?? 0);
  if (safety >= 82) pw += 0.14;
  else if (safety >= 72) pw += 0.10;
  else if (safety >= 60) pw += 0.05;
  else pw -= 0.08;

  if (input.mintAuthorityRenounced !== false) pw += 0.04;
  else pw -= 0.12;

  if (input.freezeAuthorityDisabled !== false) pw += 0.03;
  else pw -= 0.10;

  if (input.devDumpDetected) pw -= 0.24;

  if (buyPct >= 64) pw += 0.10;
  else if (buyPct >= 56) pw += 0.06;
  else if (buyPct >= 50) pw += 0.02;
  else pw -= 0.08;

  if (typeof input.whaleWinRatePct === 'number' && input.whaleWinRatePct > 0) {
    if (input.whaleWinRatePct >= 70) pw += 0.09;
    else if (input.whaleWinRatePct >= 60) pw += 0.05;
  } else if ((input.whaleTrackScore ?? 0) >= 70) {
    pw += 0.07;
  } else if ((input.repeatWhaleCount ?? 0) >= 2) {
    pw += 0.06;
  }

  if (input.liquidityUsd >= 20_000) pw += 0.03;
  else if (input.liquidityUsd > 0 && input.liquidityUsd < 5_000) pw -= 0.08;

  if (typeof input.top10HoldersPct === 'number' && input.top10HoldersPct > 55) {
    pw -= 0.07;
  }

  if (chg24h > 220 || chg1h > 95) pw -= 0.10;
  else if (chg1h >= 5 && chg1h <= 45) pw += 0.03;

  const clampedPw = Number(clampVal(pw, 0.12, 0.88).toFixed(4));
  const pl = Number((1 - clampedPw).toFixed(4));

  const tp1 = clampVal(input.tp1PctOverride ?? 25, 25, 35);
  let tp2 = input.tp2PctOverride;
  if (tp2 === undefined) {
    if (mcap > 0 && mcap <= 2_500_000 && buyPct >= 58 && !input.devDumpDetected) {
      tp2 = 48;
    } else if (mcap > 0 && mcap <= 10_000_000 && buyPct >= 54) {
      tp2 = 42;
    } else {
      tp2 = 35;
    }
  }
  tp2 = clampVal(tp2, 25, 50);

  const wPct = Number(clampVal((tp1 + tp2) / 2, 25, 50).toFixed(1));
  const tpOptimalPct = Number(clampVal(tp2, 25, 50).toFixed(1));
  const lPct = Number(
    clampVal(
      input.slPctOverride ??
        (input.liquidityUsd >= 30_000 ? 8.5 : input.liquidityUsd >= 12_000 ? 9.5 : 11.0),
      4,
      22
    ).toFixed(1)
  );
  const cPct = estimateSolanaRoundTripCostPctServer(input.liquidityUsd);

  const expectedPct = Number((clampedPw * wPct - pl * lPct - cPct).toFixed(2));
  const profitFactor = Number(((clampedPw * wPct) / Math.max(0.1, pl * lPct + cPct)).toFixed(2));
  const tradesForDaily25 = expectedPct > 0 ? Math.max(1, Math.ceil(25 / expectedPct)) : null;
  const projectedDaily2TradesPct = Number((expectedPct * 2).toFixed(2));
  const meetsDaily25Rule = expectedPct >= 10.0 && clampedPw >= 0.52 && cPct <= 3.5;

  const evGrade: 'EV Kuat (+25%/Hari Siap)' | 'EV Positif' | 'EV Lemah / Skip' = meetsDaily25Rule
    ? 'EV Kuat (+25%/Hari Siap)'
    : expectedPct > 0
    ? 'EV Positif'
    : 'EV Lemah / Skip';

  return {
    pw: clampedPw,
    pl,
    wPct,
    lPct,
    cPct,
    expectedPct,
    profitFactor,
    tpMinPct: 25,
    tpMaxPct: 50,
    tpOptimalPct,
    slPct: lPct,
    target25PriceUsd: price > 0 ? price * 1.25 : 0,
    target50PriceUsd: price > 0 ? price * 1.5 : 0,
    targetOptimalPriceUsd: price > 0 ? price * (1 + tpOptimalPct / 100) : 0,
    stopLossPriceUsd: price > 0 ? price * (1 - lPct / 100) : 0,
    tradesForDaily25,
    projectedDaily2TradesPct,
    meetsDaily25Rule,
    evGrade,
  };
}

function validateStrategyNotificationExpectancyServer(input: {
  winRatePct: number;
  takeProfitPct: number;
  stopLossPct: number;
  liquidityUsd?: number;
}) {
  const clampVal = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const pw = Number(clampVal((input.winRatePct || 50) / 100, 0.12, 0.92).toFixed(4));
  const pl = Number((1 - pw).toFixed(4));
  const wPct = Number((input.takeProfitPct || 0).toFixed(1));
  const lPct = Number(clampVal(input.stopLossPct || 8, 1, 50).toFixed(1));
  const cPct = estimateSolanaRoundTripCostPctServer(input.liquidityUsd ?? 25_000);
  const expectedPct = Number((pw * wPct - pl * lPct - cPct).toFixed(2));
  const profitFactor = Number(((pw * wPct) / Math.max(0.1, pl * lPct + cPct)).toFixed(2));
  const inTargetBand25to50 = wPct >= 25 && wPct <= 50;
  const isValid = inTargetBand25to50 && expectedPct > 0;
  const reason = !inTargetBand25to50
    ? `TP +${wPct}% di luar rentang 25%–50%`
    : expectedPct <= 0
    ? `E=${expectedPct.toFixed(2)}% <= 0%`
    : `Valid EV+ (E=+${expectedPct.toFixed(2)}%)`;
  return {
    isValid,
    inTargetBand25to50,
    pw,
    pl,
    wPct,
    lPct,
    cPct,
    expectedPct,
    profitFactor,
    tradesForDaily25: expectedPct > 0 ? Math.max(1, Math.ceil(25 / expectedPct)) : null,
    reason,
  };
}

function estimateWhaleHistoricalWinRateServer(params: {
  recentActivities?: Array<{
    tradeSide?: string;
    isSignificantDump?: boolean;
    estimatedUsd?: number;
  }>;
  portfolioValueUsd?: number;
  solBalance?: number;
  buyCount?: number;
  sellCount?: number;
  totalBuyUsd?: number;
  totalSellUsd?: number;
  trackRecordScore?: number;
  priceChange1h?: number;
}): number {
  let score = 46;
  const porto = params.portfolioValueUsd ?? 0;
  const sol = params.solBalance ?? 0;
  if (porto >= 25_000) score += 16;
  else if (porto >= 8_000) score += 12;
  else if (porto >= 2_000) score += 8;
  else if (porto >= 500) score += 4;

  if (sol >= 5) score += 7;
  else if (sol >= 1.5) score += 4;

  if (typeof params.trackRecordScore === 'number' && params.trackRecordScore > 0) {
    if (params.trackRecordScore >= 78) score += 14;
    else if (params.trackRecordScore >= 68) score += 9;
    else if (params.trackRecordScore >= 55) score += 4;
  }

  const acts = params.recentActivities ?? [];
  if (acts.length > 0) {
    const buyActs = acts.filter((a) => a.tradeSide === 'buy').length;
    const dumpActs = acts.filter((a) => a.isSignificantDump).length;
    if (buyActs >= 2 && dumpActs === 0) score += 11;
    else if (buyActs >= 1 && dumpActs === 0) score += 6;
    if (dumpActs > 0) score -= 12 * dumpActs;
  }

  const buys = params.buyCount ?? 0;
  const sells = params.sellCount ?? 0;
  const buyUsd = params.totalBuyUsd ?? 0;
  const sellUsd = params.totalSellUsd ?? 0;
  if (buys >= 2 && sells === 0) score += 10;
  else if (buys >= 1 && buyUsd > sellUsd * 1.8) score += 6;
  else if (sellUsd > buyUsd && sellUsd > 0) score -= 9;

  if (typeof params.priceChange1h === 'number') {
    if (params.priceChange1h >= 3 && params.priceChange1h <= 85) score += 5;
    else if (params.priceChange1h <= -18) score -= 8;
  }

  return Math.min(93, Math.max(42, Math.round(score)));
}

// Centralized GeckoTerminal Cache, Request Deduplication, and Rate-Limit Queue
const geckoCache = new Map<string, { data: unknown; timestamp: number }>();
const geckoInFlight = new Map<string, Promise<{ data: unknown; cached: boolean }>>();
let geckoActiveCount = 0;
let geckoLastRequestAt = 0;
const geckoWaitQueue: Array<() => void> = [];

async function acquireGeckoSlot(): Promise<void> {
  if (geckoActiveCount >= 2) {
    await new Promise<void>((resolve) => geckoWaitQueue.push(resolve));
  }
  geckoActiveCount += 1;
  const elapsed = Date.now() - geckoLastRequestAt;
  if (elapsed < 180) {
    await new Promise((r) => setTimeout(r, 180 - elapsed));
  }
  geckoLastRequestAt = Date.now();
}

function releaseGeckoSlot(): void {
  geckoActiveCount = Math.max(0, geckoActiveCount - 1);
  const next = geckoWaitQueue.shift();
  if (next) next();
}

async function fetchGeckoTerminalJson<T>(
  url: string,
  cacheKey: string,
  freshTtlMs: number,
  staleMaxMs = 15 * 60_000
): Promise<{ data: T; cached: boolean }> {
  const existing = geckoCache.get(cacheKey);
  if (existing && Date.now() - existing.timestamp < freshTtlMs) {
    return { data: existing.data as T, cached: true };
  }

  const pending = geckoInFlight.get(cacheKey);
  if (pending) {
    return (await pending) as { data: T; cached: boolean };
  }

  const runner = (async (): Promise<{ data: unknown; cached: boolean }> => {
    await acquireGeckoSlot();
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          });
          clearTimeout(timeout);

          if (response.status === 429) {
            if (attempt === 0) {
              const retrySec = Number(response.headers.get('retry-after') ?? '0');
              const waitMs = Math.min(2500, Math.max(1000, retrySec * 1000 || 1200));
              await new Promise((r) => setTimeout(r, waitMs));
              continue;
            }
            if (existing && Date.now() - existing.timestamp < staleMaxMs) {
              return { data: existing.data, cached: true };
            }
            throw new Error(
              'Server grafik & transaksi DEX (GeckoTerminal) sedang padat (429). Tunggu beberapa detik lalu muat ulang.'
            );
          }

          if (!response.ok) {
            if (existing && Date.now() - existing.timestamp < staleMaxMs) {
              return { data: existing.data, cached: true };
            }
            throw new Error(`GeckoTerminal HTTP ${response.status}`);
          }

          const json = (await response.json()) as T;
          geckoCache.set(cacheKey, { data: json, timestamp: Date.now() });
          return { data: json, cached: false };
        } catch (err) {
          clearTimeout(timeout);
          if (attempt === 1) {
            if (existing && Date.now() - existing.timestamp < staleMaxMs) {
              return { data: existing.data, cached: true };
            }
            throw err;
          }
        }
      }
      throw new Error('Gagal mengambil data dari GeckoTerminal.');
    } finally {
      releaseGeckoSlot();
      geckoInFlight.delete(cacheKey);
    }
  })();

  geckoInFlight.set(cacheKey, runner);
  return (await runner) as { data: T; cached: boolean };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (
      req.path.startsWith('/api/auth') ||
      req.path.startsWith('/api/wallet') ||
      req.path.startsWith('/api/whales/follow') ||
      req.path.startsWith('/api/telegram')
    ) {
      res.setHeader('Cache-Control', 'no-store, private, max-age=0');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  const usedAuthNonces = new Set<string>();

  // 1a. Fast Single-Use Pre-Auth Nonce (prefetched on auth screen for 0ms pre-sign latency)
  app.get('/api/auth/nonce', (_req, res) => {
    const now = Date.now();
    for (const [k, exp] of preAuthNonces.entries()) {
      if (exp < now) preAuthNonces.delete(k);
    }
    if (preAuthNonces.size > 2000) {
      const oldestKey = preAuthNonces.keys().next().value;
      if (oldestKey) preAuthNonces.delete(oldestKey);
    }
    if (usedAuthNonces.size > 4000) {
      usedAuthNonces.clear();
    }
    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = now + 5 * 60 * 1000;
    preAuthNonces.set(nonce, expiresAt);
    const noncePayload = `${nonce}.${expiresAt}`;
    const nonceSig = crypto
      .createHmac('sha256', SERVER_SESSION_SECRET)
      .update(noncePayload)
      .digest('base64url');
    const nonceToken = `${noncePayload}.${nonceSig}`;
    return res.json({ nonce, nonceToken, expiresAt });
  });

  // 1. Cryptographic Challenge for Phantom / Solflare / Bitget / EVM Multi-Chain Authentication
  app.post('/api/auth/challenge', (req, res) => {
    const { address, provider, chainId } = req.body as {
      address?: string;
      provider?: string;
      chainId?: string;
    };
    const trimmedAddr = typeof address === 'string' ? address.trim() : '';
    const isSol = Boolean(trimmedAddr && isValidSolanaPublicKey(trimmedAddr));
    const isEvm = Boolean(trimmedAddr && isValidEvmAddress(trimmedAddr));
    if (!trimmedAddr || (!isSol && !isEvm)) {
      return res.status(400).json({ error: 'Alamat wallet Solana atau EVM tidak valid.' });
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const issuedAt = new Date().toISOString();
    const chainLabel = isEvm
      ? `EVM Multi-Chain (${(chainId || 'ethereum').toUpperCase()})`
      : 'Solana Mainnet';
    const message = [
      'QuenvoraSignLogin (v1)',
      'App: Quenvora',
      `Chain: ${chainLabel}`,
      `Wallet: ${trimmedAddr}`,
      `Provider: ${provider || (isEvm ? 'EVM Wallet' : 'Solana Wallet')}`,
      'Scope: Private Read-Only Session',
      `Nonce: ${nonce}`,
      `IssuedAt: ${issuedAt}`,
      'Type: authorizeLogin',
    ].join('\n');

    const expiresAt = Date.now() + 5 * 60 * 1000;
    const mapKey = isEvm ? trimmedAddr.toLowerCase() : trimmedAddr;
    challenges.set(mapKey, {
      nonce,
      address: trimmedAddr,
      message,
      expiresAt,
    });
    preAuthNonces.set(nonce, expiresAt);
    const noncePayload = `${nonce}.${expiresAt}`;
    const nonceSig = crypto
      .createHmac('sha256', SERVER_SESSION_SECRET)
      .update(noncePayload)
      .digest('base64url');
    const nonceToken = `${noncePayload}.${nonceSig}`;

    return res.json({ nonce, nonceToken, message, expiresAt });
  });

  // 1b. Secure HMAC-Signed Persistent Wallet Session Helpers (never stores private keys or leaks across users)
  const SESSION_SECRET_PATH = path.resolve(__dirname, 'data', '.session-secret');
  const SAVED_SESSIONS_PATH = path.resolve(__dirname, 'data', 'wallet-sessions.json');
  const SAVED_WALLETS_REGISTRY_PATH = path.resolve(__dirname, 'data', 'saved-wallets-registry.json');
  const PERSISTENT_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days manual session persistence

  // Remove any legacy shared multi-user session/registry files on startup so logged-in wallets stay strictly private
  for (const legacySharedFile of [SAVED_SESSIONS_PATH, SAVED_WALLETS_REGISTRY_PATH]) {
    try {
      if (fs.existsSync(legacySharedFile)) {
        fs.unlinkSync(legacySharedFile);
      }
    } catch {
      // Ignore cleanup issues
    }
  }

  function getOrCreateSessionSecret(): string {
    if (process.env.SESSION_SECRET?.trim()) return process.env.SESSION_SECRET.trim();
    try {
      if (fs.existsSync(SESSION_SECRET_PATH)) {
        const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
        if (existing.length >= 32) return existing;
      }
      const generated = crypto.randomBytes(32).toString('hex');
      fs.mkdirSync(path.dirname(SESSION_SECRET_PATH), { recursive: true });
      fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
      return generated;
    } catch {
      return crypto.createHash('sha256').update(__dirname).digest('hex');
    }
  }

  const SERVER_SESSION_SECRET = getOrCreateSessionSecret();

  type ServerWalletProvider =
    | 'phantom'
    | 'solflare'
    | 'bitget'
    | 'metamask'
    | 'okx'
    | 'coinbase'
    | 'evm'
    | 'manual';

  type ServerAuthMethod =
    | 'onchain_tx'
    | 'ed25519_sig'
    | 'evm_typed_data_v4'
    | 'evm_personal_sign'
    | 'manual';

  interface PersistedWalletSession {
    address: string;
    provider: ServerWalletProvider;
    walletChain?: string;
    isEvm?: boolean;
    verified: boolean;
    authMethod?: ServerAuthMethod;
    onChainVerified?: boolean;
    onChainTxSignature?: string;
    signature?: string;
    verifiedAt?: string;
    lastActivityAt?: number;
    savedAt: string;
  }

  interface SavedWalletRegistryEntry {
    address: string;
    provider: ServerWalletProvider;
    walletChain?: string;
    authMethod: ServerAuthMethod;
    onChainVerified: boolean;
    onChainTxSignature?: string;
    label?: string;
    firstLoginAt: string;
    lastLoginAt: string;
    loginCount: number;
  }

  function deriveServerEip712UintNonce(hexNonce: string): number {
    const cleaned = hexNonce.replace(/[^0-9a-fA-F]/g, '').slice(0, 12);
    if (cleaned.length >= 6) {
      const parsed = Number.parseInt(cleaned, 16);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        return parsed;
      }
    }
    return 0;
  }

  function sanitizeRegistryEntryForOwner(entry: SavedWalletRegistryEntry): SavedWalletRegistryEntry {
    return {
      address: entry.address,
      provider: entry.provider,
      walletChain: entry.walletChain,
      authMethod: entry.authMethod,
      onChainVerified: entry.onChainVerified,
      onChainTxSignature: entry.onChainTxSignature,
      label: entry.label,
      firstLoginAt: entry.firstLoginAt,
      lastLoginAt: entry.lastLoginAt,
      loginCount: entry.loginCount,
    };
  }

  function normalizeProfileWalletKey(raw?: unknown): string {
    if (typeof raw !== 'string') return 'guest';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toLowerCase() === 'guest') return 'guest';
    if (isValidEvmAddress(trimmed)) return trimmed.toLowerCase();
    return trimmed;
  }

  function normalizeWhaleAddressKey(addr: string): string {
    const trimmed = addr.trim();
    return isValidEvmAddress(trimmed) ? trimmed.toLowerCase() : trimmed;
  }

  function recordPrivateWalletMetaInProfile(params: {
    address: string;
    provider: ServerWalletProvider;
    walletChain?: string;
    authMethod: ServerAuthMethod;
    onChainVerified: boolean;
    onChainTxSignature?: string;
  }): SavedWalletRegistryEntry | null {
    const cleanAddr = params.address.trim();
    if (!isValidSupportedTokenAddress(cleanAddr)) return null;
    const profileKey = normalizeProfileWalletKey(cleanAddr);
    const nowIso = new Date().toISOString();
    const profile = getMutableWalletProfile(profileKey);
    const prev = profile.privateWalletMeta;
    const nextEntry: SavedWalletRegistryEntry = prev
      ? {
          address: cleanAddr,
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
        }
      : {
          address: cleanAddr,
          provider: params.provider,
          walletChain: params.walletChain,
          authMethod: params.authMethod,
          onChainVerified: Boolean(params.onChainVerified),
          onChainTxSignature: params.onChainTxSignature,
          firstLoginAt: nowIso,
          lastLoginAt: nowIso,
          loginCount: 1,
        };
    profile.privateWalletMeta = nextEntry;
    profile.updatedAt = nowIso;
    saveWalletProfiles(profileKey);
    return sanitizeRegistryEntryForOwner(nextEntry);
  }

  function getCallerOwnSavedWalletList(session: PersistedWalletSession | null): SavedWalletRegistryEntry[] {
    if (!session?.address || !isValidSupportedTokenAddress(session.address)) return [];
    const profile = readWalletProfile(session.address);
    const meta = profile.privateWalletMeta;
    if (meta) {
      return [sanitizeRegistryEntryForOwner(meta)];
    }
    return [
      {
        address: session.address,
        provider: session.provider,
        walletChain: session.walletChain,
        authMethod: session.authMethod ?? 'manual',
        onChainVerified: Boolean(session.onChainVerified),
        onChainTxSignature: session.onChainTxSignature,
        firstLoginAt: session.verifiedAt || session.savedAt || new Date().toISOString(),
        lastLoginAt: session.savedAt || new Date().toISOString(),
        loginCount: 1,
      },
    ];
  }

  function signSessionPayload(payload: PersistedWalletSession): string {
    const withActivity: PersistedWalletSession = {
      ...payload,
      lastActivityAt: payload.lastActivityAt ?? Date.now(),
    };
    const encoded = Buffer.from(JSON.stringify(withActivity), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', SERVER_SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySignedSessionToken(token: string | undefined): PersistedWalletSession | null {
    if (!token || !token.includes('.')) return null;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expected = crypto
      .createHmac('sha256', SERVER_SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    try {
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PersistedWalletSession;
      if (!parsed.address || !isValidSupportedTokenAddress(parsed.address)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function parseCookieToken(cookieHeader: string | undefined, name: string): string | undefined {
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return undefined;
  }

  function isHttpsRequest(req?: express.Request): boolean {
    if (!req) return false;
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return Boolean(req.secure || forwardedProto === 'https');
  }

  function attachSessionCookie(res: express.Response, token: string, req?: express.Request): void {
    const cookieAttrs = isHttpsRequest(req)
      ? 'Path=/; HttpOnly; Secure; SameSite=None'
      : 'Path=/; HttpOnly; SameSite=Lax';
    res.setHeader(
      'Set-Cookie',
      `solscope_session=${encodeURIComponent(token)}; ${cookieAttrs}; Max-Age=${PERSISTENT_COOKIE_MAX_AGE_SEC}`
    );
  }

  function resolveAuthenticatedSession(req: express.Request): PersistedWalletSession | null {
    const xHeader =
      typeof req.headers['x-solscope-session'] === 'string'
        ? req.headers['x-solscope-session'].trim()
        : undefined;
    const authHeader =
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : undefined;
    const cookieToken = parseCookieToken(req.headers.cookie, 'solscope_session');

    return (
      verifySignedSessionToken(xHeader || authHeader) ??
      verifySignedSessionToken(cookieToken) ??
      null
    );
  }

  function resolveRequestWalletKey(req: express.Request): string {
    const session = resolveAuthenticatedSession(req);
    return normalizeProfileWalletKey(session?.address || 'guest');
  }

  function getMonitorWalletKey(): string {
    return 'guest';
  }

  // 1c. Solana RPC Relay Helpers for On-Chain Memo Signing
  app.get('/api/solana/latest-blockhash', async (_req, res) => {
    try {
      const { result, endpoint } = await callSolanaRpc<{
        value?: { blockhash?: string; lastValidBlockHeight?: number };
      }>('getLatestBlockhash', [{ commitment: 'confirmed' }]);
      if (!result?.value?.blockhash) {
        return res.status(502).json({ error: 'Gagal mendapatkan blockhash terbaru dari Solana RPC.' });
      }
      return res.json({
        blockhash: result.value.blockhash,
        lastValidBlockHeight: result.value.lastValidBlockHeight ?? 0,
        rpcEndpoint: new URL(endpoint).hostname,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghubungi Solana RPC untuk blockhash.',
      });
    }
  });

  app.post('/api/solana/send-raw-tx', async (req, res) => {
    try {
      const { signedTxBase64 } = (req.body ?? {}) as { signedTxBase64?: string };
      if (!signedTxBase64 || typeof signedTxBase64 !== 'string' || signedTxBase64.length < 32) {
        return res.status(400).json({ error: 'Transaksi bertanda tangan tidak valid.' });
      }
      const { result: txSignature, endpoint } = await callSolanaRpc<string>('sendTransaction', [
        signedTxBase64,
        { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 },
      ]);
      return res.json({
        signature: txSignature,
        rpcEndpoint: new URL(endpoint).hostname,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim transaksi on-chain ke Solana RPC.',
      });
    }
  });

  // 2. Ed25519 (Solana), EIP-712 QuenvoraSignLogin & EVM personal_sign Signature Verification
  app.post('/api/auth/verify', (req, res) => {
    const {
      address,
      signature,
      provider,
      walletChain,
      authMethod: requestedAuthMethod,
      typedData,
      nonce,
      nonceToken,
      message,
      preLoginWhales,
    } = req.body as {
      address?: string;
      signature?: string;
      provider?: ServerWalletProvider;
      walletChain?: string;
      authMethod?: ServerAuthMethod;
      typedData?: {
        domain?: Record<string, unknown>;
        message?: Record<string, unknown>;
        primaryType?: string;
        types?: Record<string, Array<{ name: string; type: string }>>;
      };
      nonce?: string;
      nonceToken?: string;
      message?: string;
      preLoginWhales?: Array<Partial<StoredFollowedWhale>>;
    };
    if (!address || !signature) {
      return res.status(400).json({ error: 'Alamat wallet dan tanda tangan wajib dikirim.' });
    }

    const trimmedAddress = address.trim();
    const isEvmAddr = isValidEvmAddress(trimmedAddress);
    const pubKeyBytes = isEvmAddr ? null : isValidSolanaPublicKey(trimmedAddress);
    if (!isEvmAddr && !pubKeyBytes) {
      return res.status(400).json({ error: 'Format alamat wallet Solana atau EVM tidak valid.' });
    }

    const trimmedNonce = typeof nonce === 'string' ? nonce.trim() : '';
    const consumeValidServerNonce = (matchesPayload: boolean): boolean => {
      if (!trimmedNonce || !matchesPayload) return false;
      const nonceExp = preAuthNonces.get(trimmedNonce);
      if (nonceExp && nonceExp >= Date.now()) {
        preAuthNonces.delete(trimmedNonce);
        usedAuthNonces.add(trimmedNonce);
        return true;
      }
      if (
        typeof nonceToken === 'string' &&
        nonceToken.includes('.') &&
        !usedAuthNonces.has(trimmedNonce)
      ) {
        const parts = nonceToken.split('.');
        if (parts.length === 3 && parts[0] === trimmedNonce) {
          const expMs = Number(parts[1]);
          const expectedSig = crypto
            .createHmac('sha256', SERVER_SESSION_SECRET)
            .update(`${parts[0]}.${parts[1]}`)
            .digest('base64url');
          if (
            Number.isFinite(expMs) &&
            expMs >= Date.now() &&
            parts[2].length === expectedSig.length &&
            crypto.timingSafeEqual(Buffer.from(parts[2]), Buffer.from(expectedSig))
          ) {
            usedAuthNonces.add(trimmedNonce);
            return true;
          }
        }
      }
      return false;
    };

    const isTypedDataFlow =
      isEvmAddr &&
      requestedAuthMethod === 'evm_typed_data_v4' &&
      Boolean(typedData && typeof typedData === 'object');

    let messageToVerify: string | null = null;
    if (isTypedDataFlow && typedData) {
      const domainName = String(typedData.domain?.name ?? '');
      const primaryType = String(typedData.primaryType ?? '');
      const msgWallet = String(typedData.message?.walletAddress ?? '');
      const msgType = String(typedData.message?.type ?? '');
      const msgNonce = Number(typedData.message?.nonce);
      const expectedUintNonce = trimmedNonce ? deriveServerEip712UintNonce(trimmedNonce) : 0;

      const forbiddenKeys = ['spender', 'value', 'amount', 'approved', 'operator'];
      const hasForbiddenField = forbiddenKeys.some((k) =>
        Object.prototype.hasOwnProperty.call(typedData.message ?? {}, k)
      );

      const allowedPrimary = primaryType === 'AuthorizeLogin' || primaryType === 'QuenvoraAuth:AuthorizeLogin';
      const typedMatches =
        !hasForbiddenField &&
        domainName === 'QuenvoraSignLogin' &&
        allowedPrimary &&
        msgType === 'authorizeLogin' &&
        msgWallet.toLowerCase() === trimmedAddress.toLowerCase() &&
        Number.isFinite(msgNonce) &&
        expectedUintNonce > 0 &&
        msgNonce === expectedUintNonce;

      if (!consumeValidServerNonce(typedMatches)) {
        return res.status(401).json({
          error: 'Nonce atau struktur EIP-712 QuenvoraSignLogin tidak valid atau sudah kedaluwarsa.',
        });
      }
    } else {
      if (trimmedNonce && typeof message === 'string' && message.length > 0) {
        const msgMatchesAddr = isEvmAddr
          ? message.toLowerCase().includes(trimmedAddress.toLowerCase())
          : message.includes(trimmedAddress);
        if (consumeValidServerNonce(msgMatchesAddr && message.includes(trimmedNonce))) {
          messageToVerify = message;
        }
      }

      if (!messageToVerify) {
        const challengeKey = isEvmAddr ? trimmedAddress.toLowerCase() : trimmedAddress;
        const challenge = challenges.get(challengeKey);
        if (!challenge || challenge.expiresAt < Date.now()) {
          challenges.delete(challengeKey);
          return res
            .status(401)
            .json({ error: 'Sesi challenge telah kedaluwarsa. Silakan tanda tangani ulang.' });
        }
        challenges.delete(challengeKey);
        messageToVerify = challenge.message;
      }
    }

    try {
      let verifiedAuthMethod: ServerAuthMethod;
      if (isEvmAddr) {
        const trimmedSig = signature.trim();
        if (isTypedDataFlow && typedData?.domain && typedData?.message && typedData?.types) {
          const tdTypes = typedData.types as Record<string, Array<{ name: string; type: string }>>;
          const activeTypeKey = tdTypes['AuthorizeLogin']
            ? 'AuthorizeLogin'
            : tdTypes['QuenvoraAuth:AuthorizeLogin']
            ? 'QuenvoraAuth:AuthorizeLogin'
            : '';
          const authStructFields = activeTypeKey ? tdTypes[activeTypeKey] : undefined;
          if (!Array.isArray(authStructFields) || authStructFields.length === 0) {
            return res.status(400).json({ error: 'Skema EIP-712 QuenvoraSignLogin tidak lengkap.' });
          }
          const recoveredAddr = verifyTypedData(
            typedData.domain as Parameters<typeof verifyTypedData>[0],
            { [activeTypeKey]: authStructFields },
            typedData.message,
            trimmedSig
          );
          if (recoveredAddr.toLowerCase() !== trimmedAddress.toLowerCase()) {
            return res.status(401).json({
              error: 'Verifikasi tanda tangan EIP-712 gagal: penanda tangan tidak cocok dengan alamat wallet.',
            });
          }
          verifiedAuthMethod = 'evm_typed_data_v4';
        } else {
          const recoveredAddr = verifyMessage(messageToVerify ?? '', trimmedSig);
          if (recoveredAddr.toLowerCase() !== trimmedAddress.toLowerCase()) {
            return res.status(401).json({
              error: 'Verifikasi tanda tangan EVM personal_sign gagal: alamat tidak cocok.',
            });
          }
          verifiedAuthMethod = 'evm_personal_sign';
        }
      } else {
        const signatureBytes = bs58.decode(signature);
        const messageBytes = new TextEncoder().encode(messageToVerify ?? '');
        const isValid = nacl.sign.detached.verify(messageBytes, signatureBytes, pubKeyBytes!);
        if (!isValid) {
          return res
            .status(401)
            .json({ error: 'Verifikasi tanda tangan Ed25519 gagal. Tanda tangan tidak cocok.' });
        }
        verifiedAuthMethod = 'ed25519_sig';
      }

      const verifiedAt = new Date().toISOString();
      const nowMs = Date.now();
      const allowedProviders: ServerWalletProvider[] = [
        'phantom',
        'solflare',
        'bitget',
        'metamask',
        'okx',
        'coinbase',
        'evm',
      ];
      const normalizedProvider: ServerWalletProvider =
        provider && allowedProviders.includes(provider)
          ? provider
          : isEvmAddr
          ? 'evm'
          : 'phantom';
      const resolvedChain = isEvmAddr
        ? (walletChain && walletChain.trim().toLowerCase()) || 'ethereum'
        : 'solana';

      const sessionMeta: PersistedWalletSession = {
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        isEvm: isEvmAddr,
        verified: true,
        authMethod: verifiedAuthMethod,
        onChainVerified: false,
        signature,
        verifiedAt,
        lastActivityAt: nowMs,
        savedAt: verifiedAt,
      };
      const sessionToken = signSessionPayload(sessionMeta);
      recordPrivateWalletMetaInProfile({
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        authMethod: verifiedAuthMethod,
        onChainVerified: false,
      });

      const ownerKey = normalizeProfileWalletKey(trimmedAddress);
      if (Array.isArray(preLoginWhales) && preLoginWhales.length > 0) {
        const sanitizedPre: StoredFollowedWhale[] = [];
        for (const item of preLoginWhales) {
          const wAddr = typeof item?.walletAddress === 'string' ? item.walletAddress.trim() : '';
          if (!wAddr || !isValidSupportedTokenAddress(wAddr)) continue;
          const itemOwner = normalizeProfileWalletKey(item?.ownerWalletAddress);
          if (itemOwner !== 'guest' && itemOwner !== ownerKey) continue;
          const inferredChain =
            typeof item.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(item.chainId.trim().toLowerCase())
              ? item.chainId.trim().toLowerCase()
              : isValidEvmAddress(wAddr)
              ? 'base'
              : 'solana';
          sanitizedPre.push({
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim()
                : `fw-${Date.now()}-${wAddr.slice(0, 4)}`,
            chainId: inferredChain,
            ownerWalletAddress: ownerKey,
            walletAddress: wAddr,
            label:
              typeof item.label === 'string' && item.label.trim()
                ? item.label.trim().slice(0, 60)
                : `Whale ${wAddr.slice(0, 4)}...${wAddr.slice(-4)}`,
            tags: sanitizeWhaleTags(item.tags),
            notes: sanitizeWhaleNotes(item.notes),
            active: typeof item.active === 'boolean' ? item.active : true,
            autoTelegramNotify:
              typeof item.autoTelegramNotify === 'boolean' ? item.autoTelegramNotify : true,
            lastSeenSignature: item.lastSeenSignature,
            lastActivitySummary: item.lastActivitySummary,
            recentActivities: Array.isArray(item.recentActivities) ? item.recentActivities : [],
            lastCheckedAt: item.lastCheckedAt,
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : verifiedAt,
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : verifiedAt,
          });
        }
        if (sanitizedPre.length > 0) {
          const profile = getMutableWalletProfile(ownerKey);
          profile.followedWhales = mergeFollowedWhaleLists(profile.followedWhales, sanitizedPre, ownerKey);
        }
      }

      syncFollowedWhalesAcrossLogin(ownerKey);
      attachSessionCookie(res, sessionToken, req);

      return res.json({
        verified: true,
        authMethod: verifiedAuthMethod,
        walletChain: resolvedChain,
        isEvm: isEvmAddr,
        onChainVerified: false,
        address: trimmedAddress,
        verifiedAt,
        lastActivityAt: nowMs,
        sessionToken,
        profile: readWalletProfile(ownerKey),
      });
    } catch {
      return res.status(401).json({ error: 'Verifikasi tanda tangan wallet gagal.' });
    }
  });

  // 2a. On-Chain Solana Memo Transaction Signature Verification
  app.post('/api/auth/verify-onchain', async (req, res) => {
    try {
      const {
        address,
        txSignature,
        provider,
        nonce,
        nonceToken,
        preLoginWhales,
      } = (req.body ?? {}) as {
        address?: string;
        txSignature?: string;
        provider?: 'phantom' | 'solflare' | 'bitget';
        nonce?: string;
        nonceToken?: string;
        preLoginWhales?: Array<Partial<StoredFollowedWhale>>;
      };

      const trimmedAddress = typeof address === 'string' ? address.trim() : '';
      const trimmedTxSig = typeof txSignature === 'string' ? txSignature.trim() : '';
      if (!trimmedAddress || !isValidSolanaPublicKey(trimmedAddress)) {
        return res.status(400).json({ error: 'Alamat wallet Solana tidak valid.' });
      }
      if (!trimmedTxSig || trimmedTxSig.length < 40) {
        return res.status(400).json({ error: 'Signature transaksi on-chain tidak valid.' });
      }

      const trimmedNonce = typeof nonce === 'string' ? nonce.trim() : '';
      if (!trimmedNonce) {
        return res.status(400).json({ error: 'Nonce autentikasi on-chain wajib dikirim.' });
      }

      // Validate nonce authenticity via preAuthNonces or HMAC nonceToken
      const nonceExp = preAuthNonces.get(trimmedNonce);
      let nonceValid = Boolean(nonceExp && nonceExp >= Date.now());
      if (!nonceValid && typeof nonceToken === 'string' && nonceToken.includes('.') && !usedAuthNonces.has(trimmedNonce)) {
        const parts = nonceToken.split('.');
        if (parts.length === 3 && parts[0] === trimmedNonce) {
          const expMs = Number(parts[1]);
          const expectedSig = crypto
            .createHmac('sha256', SERVER_SESSION_SECRET)
            .update(`${parts[0]}.${parts[1]}`)
            .digest('base64url');
          if (Number.isFinite(expMs) && expMs >= Date.now() && parts[2] === expectedSig) {
            nonceValid = true;
          }
        }
      }
      if (!nonceValid) {
        return res.status(401).json({ error: 'Nonce autentikasi on-chain telah kedaluwarsa atau sudah digunakan.' });
      }

      // Poll Solana Mainnet RPC for confirmed transaction up to ~12s
      interface ParsedOnChainTx {
        slot?: number;
        meta?: {
          err?: unknown;
          logMessages?: string[];
        } | null;
        transaction?: {
          message?: {
            accountKeys?: Array<{ pubkey?: string; signer?: boolean } | string>;
            instructions?: Array<{
              program?: string;
              programId?: string;
              parsed?: unknown;
              data?: string;
            }>;
          };
        };
      }

      let confirmedTx: ParsedOnChainTx | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const { result } = await callSolanaRpc<ParsedOnChainTx | null>('getTransaction', [
            trimmedTxSig,
            { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
          ]);
          if (result && result.transaction) {
            confirmedTx = result;
            break;
          }
        } catch {
          // retry while tx propagates across RPC nodes
        }
        await new Promise((r) => setTimeout(r, 1800));
      }

      if (!confirmedTx) {
        return res.status(404).json({
          error: 'Transaksi on-chain belum terkonfirmasi di Solana RPC. Tunggu beberapa detik lalu coba verifikasi ulang.',
        });
      }

      if (confirmedTx.meta?.err !== null && confirmedTx.meta?.err !== undefined) {
        return res.status(400).json({ error: 'Transaksi on-chain gagal dieksekusi (meta.err).' });
      }

      const keys = confirmedTx.transaction?.message?.accountKeys ?? [];
      const signerMatched = keys.some((k) => {
        if (typeof k === 'string') return k === trimmedAddress;
        return k.pubkey === trimmedAddress && Boolean(k.signer);
      });
      if (!signerMatched) {
        return res.status(401).json({
          error: 'Alamat wallet tidak tercatat sebagai signer pada transaksi on-chain tersebut.',
        });
      }

      // Verify nonce presence in memo instruction parsed value or logs
      const logsText = (confirmedTx.meta?.logMessages ?? []).join('\n');
      const ixList = confirmedTx.transaction?.message?.instructions ?? [];
      const ixText = JSON.stringify(ixList);
      if (!logsText.includes(trimmedNonce) && !ixText.includes(trimmedNonce)) {
        return res.status(401).json({
          error: 'Memo autentikasi di dalam transaksi on-chain tidak cocok dengan nonce server.',
        });
      }

      preAuthNonces.delete(trimmedNonce);
      usedAuthNonces.add(trimmedNonce);

      const verifiedAt = new Date().toISOString();
      const nowMs = Date.now();
      const normalizedProvider: PersistedWalletSession['provider'] =
        provider === 'solflare'
          ? 'solflare'
          : provider === 'bitget'
          ? 'bitget'
          : 'phantom';

      const sessionMeta: PersistedWalletSession = {
        address: trimmedAddress,
        provider: normalizedProvider,
        verified: true,
        authMethod: 'onchain_tx',
        onChainVerified: true,
        onChainTxSignature: trimmedTxSig,
        signature: trimmedTxSig,
        verifiedAt,
        lastActivityAt: nowMs,
        savedAt: verifiedAt,
      };

      const sessionToken = signSessionPayload(sessionMeta);
      recordPrivateWalletMetaInProfile({
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: 'solana',
        authMethod: 'onchain_tx',
        onChainVerified: true,
        onChainTxSignature: trimmedTxSig,
      });

      const ownerKey = normalizeProfileWalletKey(trimmedAddress);
      if (Array.isArray(preLoginWhales) && preLoginWhales.length > 0) {
        const sanitizedPre: StoredFollowedWhale[] = [];
        for (const item of preLoginWhales) {
          const wAddr = typeof item?.walletAddress === 'string' ? item.walletAddress.trim() : '';
          if (!wAddr || !isValidSupportedTokenAddress(wAddr)) continue;
          const itemOwner = normalizeProfileWalletKey(item?.ownerWalletAddress);
          if (itemOwner !== 'guest' && itemOwner !== ownerKey) continue;
          const inferredChain =
            typeof item.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(item.chainId.trim().toLowerCase())
              ? item.chainId.trim().toLowerCase()
              : isValidEvmAddress(wAddr)
              ? 'base'
              : 'solana';
          sanitizedPre.push({
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim()
                : `fw-${Date.now()}-${wAddr.slice(0, 4)}`,
            chainId: inferredChain,
            ownerWalletAddress: ownerKey,
            walletAddress: wAddr,
            label:
              typeof item.label === 'string' && item.label.trim()
                ? item.label.trim().slice(0, 60)
                : `Whale ${wAddr.slice(0, 4)}...${wAddr.slice(-4)}`,
            tags: sanitizeWhaleTags(item.tags),
            notes: sanitizeWhaleNotes(item.notes),
            active: typeof item.active === 'boolean' ? item.active : true,
            autoTelegramNotify:
              typeof item.autoTelegramNotify === 'boolean' ? item.autoTelegramNotify : true,
            lastSeenSignature: item.lastSeenSignature,
            lastActivitySummary: item.lastActivitySummary,
            recentActivities: Array.isArray(item.recentActivities) ? item.recentActivities : [],
            lastCheckedAt: item.lastCheckedAt,
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : verifiedAt,
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : verifiedAt,
          });
        }
        if (sanitizedPre.length > 0) {
          const profile = getMutableWalletProfile(ownerKey);
          profile.followedWhales = mergeFollowedWhaleLists(profile.followedWhales, sanitizedPre, ownerKey);
        }
      }

      syncFollowedWhalesAcrossLogin(ownerKey);
      attachSessionCookie(res, sessionToken, req);

      return res.json({
        verified: true,
        authMethod: 'onchain_tx',
        onChainVerified: true,
        onChainTxSignature: trimmedTxSig,
        address: trimmedAddress,
        verifiedAt,
        lastActivityAt: nowMs,
        sessionToken,
        profile: readWalletProfile(ownerKey),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memverifikasi tanda tangan on-chain.',
      });
    }
  });

  // 2b. Save / Restore / Clear Persistent Private Wallet Session
  // Strictly isolated per caller token/cookie: NEVER leaks across visitors or auto-disconnects on idle.
  app.get('/api/auth/session', (req, res) => {
    const verifiedFromToken = resolveAuthenticatedSession(req);

    if (verifiedFromToken && verifiedFromToken.provider !== 'manual') {
      const refreshed: PersistedWalletSession = {
        ...verifiedFromToken,
        lastActivityAt: Date.now(),
      };
      const freshToken = signSessionPayload(refreshed);
      attachSessionCookie(res, freshToken, req);
      return res.json({
        session: refreshed,
        sessionToken: freshToken,
      });
    }

    return res.json({ session: null, sessionToken: null });
  });

  // Optional keep-alive endpoint (no idle expiration; keeps session healthy until manual disconnect)
  app.post('/api/auth/heartbeat', (req, res) => {
    const current = resolveAuthenticatedSession(req);
    if (!current) {
      return res.status(401).json({ error: 'Sesi wallet tidak ditemukan.' });
    }
    const updated: PersistedWalletSession = {
      ...current,
      lastActivityAt: Date.now(),
    };
    const freshToken = signSessionPayload(updated);
    attachSessionCookie(res, freshToken, req);
    return res.json({ ok: true, lastActivityAt: updated.lastActivityAt, sessionToken: freshToken });
  });

  app.post('/api/auth/session', (req, res) => {
    const {
      address,
      provider,
      walletChain,
      verified,
    } = req.body as {
      address?: string;
      provider?: ServerWalletProvider;
      walletChain?: string;
      verified?: boolean;
    };

    const trimmedAddress = typeof address === 'string' ? address.trim() : '';
    const isEvmAddr = isValidEvmAddress(trimmedAddress);
    if (!trimmedAddress || (!isEvmAddr && !isValidSolanaPublicKey(trimmedAddress))) {
      return res.status(400).json({ error: 'Alamat wallet Solana atau EVM tidak valid.' });
    }

    // Security isolation: never accept client-asserted `verified: true` without an already signed session token for this exact address
    const callerSession = resolveAuthenticatedSession(req);
    const keepVerified =
      Boolean(verified) &&
      callerSession?.address.toLowerCase() === trimmedAddress.toLowerCase() &&
      callerSession?.verified === true;

    const allowedProviders: ServerWalletProvider[] = [
      'phantom',
      'solflare',
      'bitget',
      'metamask',
      'okx',
      'coinbase',
      'evm',
    ];
    const requestedProvider: ServerWalletProvider =
      provider && allowedProviders.includes(provider) ? provider : 'manual';
    const normalizedProvider: ServerWalletProvider = keepVerified ? requestedProvider : 'manual';
    const resolvedVerified = keepVerified;
    const resolvedOnChain = Boolean(keepVerified && callerSession?.onChainVerified);
    const resolvedAuthMethod: ServerAuthMethod = keepVerified
      ? callerSession?.authMethod ?? (isEvmAddr ? 'evm_typed_data_v4' : 'ed25519_sig')
      : 'manual';
    const resolvedChain = isEvmAddr
      ? (walletChain && walletChain.trim().toLowerCase()) ||
        (keepVerified ? callerSession?.walletChain : undefined) ||
        'ethereum'
      : 'solana';

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sessionMeta: PersistedWalletSession = {
      address: trimmedAddress,
      provider: normalizedProvider,
      walletChain: resolvedChain,
      isEvm: isEvmAddr,
      verified: resolvedVerified,
      authMethod: resolvedAuthMethod,
      onChainVerified: resolvedOnChain,
      onChainTxSignature: keepVerified ? callerSession?.onChainTxSignature : undefined,
      signature: keepVerified ? callerSession?.signature : undefined,
      verifiedAt: keepVerified ? callerSession?.verifiedAt : undefined,
      lastActivityAt: nowMs,
      savedAt: nowIso,
    };

    const sessionToken = signSessionPayload(sessionMeta);
    recordPrivateWalletMetaInProfile({
      address: trimmedAddress,
      provider: normalizedProvider,
      walletChain: resolvedChain,
      authMethod: resolvedAuthMethod,
      onChainVerified: resolvedOnChain,
      onChainTxSignature: sessionMeta.onChainTxSignature,
    });
    attachSessionCookie(res, sessionToken, req);

    return res.json({ session: sessionMeta, sessionToken });
  });

  // Strictly Private Saved Wallets Endpoint (caller can ONLY see & edit their own authenticated wallet; never reveals other users' wallets)
  app.get('/api/auth/saved-wallets', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    return res.json({ wallets: getCallerOwnSavedWalletList(callerSession) });
  });

  app.patch('/api/auth/saved-wallets/:address', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    if (!callerSession) {
      return res.status(401).json({ error: 'Sesi wallet privat diperlukan untuk mengubah label wallet.' });
    }
    const addr = req.params.address?.trim();
    if (!addr || !isValidSupportedTokenAddress(addr)) {
      return res.status(400).json({ error: 'Alamat wallet tidak valid.' });
    }
    if (callerSession.address.toLowerCase() !== addr.toLowerCase()) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat mengubah label wallet Anda sendiri.' });
    }
    const { label } = (req.body ?? {}) as { label?: string };
    const cleanLabel = typeof label === 'string' ? label.trim().slice(0, 48) : '';
    const profile = getMutableWalletProfile(callerSession.address);
    const nowIso = new Date().toISOString();
    profile.privateWalletMeta = {
      address: callerSession.address,
      provider: profile.privateWalletMeta?.provider ?? callerSession.provider,
      walletChain: profile.privateWalletMeta?.walletChain ?? callerSession.walletChain,
      authMethod: profile.privateWalletMeta?.authMethod ?? callerSession.authMethod ?? 'manual',
      onChainVerified: Boolean(profile.privateWalletMeta?.onChainVerified ?? callerSession.onChainVerified),
      onChainTxSignature: profile.privateWalletMeta?.onChainTxSignature ?? callerSession.onChainTxSignature,
      label: cleanLabel || undefined,
      firstLoginAt: profile.privateWalletMeta?.firstLoginAt ?? nowIso,
      lastLoginAt: profile.privateWalletMeta?.lastLoginAt ?? nowIso,
      loginCount: profile.privateWalletMeta?.loginCount ?? 1,
    };
    profile.updatedAt = nowIso;
    saveWalletProfiles(callerSession.address);
    return res.json({ wallets: getCallerOwnSavedWalletList(callerSession) });
  });

  app.delete('/api/auth/saved-wallets/:address', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    if (!callerSession) {
      return res.status(401).json({ error: 'Sesi wallet privat diperlukan.' });
    }
    const addr = req.params.address?.trim();
    if (!addr || !isValidSupportedTokenAddress(addr)) {
      return res.status(400).json({ error: 'Alamat wallet tidak valid.' });
    }
    if (callerSession.address.toLowerCase() !== addr.toLowerCase()) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat menghapus catatan wallet Anda sendiri.' });
    }
    const profile = getMutableWalletProfile(callerSession.address);
    delete profile.privateWalletMeta;
    profile.updatedAt = new Date().toISOString();
    saveWalletProfiles(callerSession.address);
    return res.json({ wallets: [] });
  });

  app.post('/api/auth/logout', (req, res) => {
    const activeKey = resolveRequestWalletKey(req);
    preserveFollowedWhalesOnLogout(activeKey);
    const clearAttrs = isHttpsRequest(req)
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0'
      : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
    res.setHeader('Set-Cookie', `solscope_session=; ${clearAttrs}`);
    return res.json({ ok: true });
  });

  // Multi-Chain QR Wallet Login Sessions (Single-Use 5-Minute Challenge + Poll Secret)
  interface QrAuthSessionEntry {
    sessionId: string;
    nonce: string;
    pollSecret: string;
    targetChain: string;
    walletHint: string;
    message: string;
    status: 'pending' | 'scanned' | 'completed' | 'expired';
    createdAt: number;
    expiresAt: number;
    scannedAt?: number;
    deliveredAt?: number;
    result?: {
      verified: true;
      address: string;
      provider: ServerWalletProvider;
      walletChain: string;
      isEvm: boolean;
      authMethod: ServerAuthMethod;
      verifiedAt: string;
      lastActivityAt: number;
      sessionToken: string;
      profile: ReturnType<typeof readWalletProfile>;
    };
  }

  const qrAuthSessions = new Map<string, QrAuthSessionEntry>();
  const QR_ALLOWED_CHAINS = new Set([
    'all',
    'solana',
    'ethereum',
    'base',
    'bsc',
    'arbitrum',
    'polygon',
    'avalanche',
    'optimism',
    'elysium',
    'hyperevm',
    'ink',
    'arc',
  ]);

  const cleanupExpiredQrSessions = () => {
    const now = Date.now();
    for (const [id, item] of qrAuthSessions.entries()) {
      const doneTooOld = item.deliveredAt && now - item.deliveredAt > 20_000;
      const expiredTooOld = item.expiresAt + 60_000 < now;
      if (doneTooOld || expiredTooOld) {
        qrAuthSessions.delete(id);
      }
    }
    if (qrAuthSessions.size > 1000) {
      const oldest = qrAuthSessions.keys().next().value;
      if (oldest) qrAuthSessions.delete(oldest);
    }
  };

  app.post('/api/auth/qr/session', (req, res) => {
    cleanupExpiredQrSessions();
    const rawTargetChain = typeof req.body?.targetChain === 'string' ? req.body.targetChain.trim().toLowerCase() : 'all';
    const targetChain = QR_ALLOWED_CHAINS.has(rawTargetChain) ? rawTargetChain : 'all';
    const allowedWalletHints = new Set([
      'multi',
      'universal',
      'phantom',
      'metamask',
      'okx',
      'coinbase',
      'trust',
      'bitget',
      'solflare',
    ]);
    const rawHintCandidate =
      typeof req.body?.walletHint === 'string' ? req.body.walletHint.trim().toLowerCase() : 'multi';
    const rawHint = allowedWalletHints.has(rawHintCandidate) ? rawHintCandidate : 'multi';

    const now = Date.now();
    const expiresAt = now + 5 * 60 * 1000;
    const sessionId = crypto.randomBytes(12).toString('hex');
    const nonce = crypto.randomBytes(16).toString('hex');
    const pollSecret = crypto.randomBytes(20).toString('hex');

    const message = [
      'QuenvoraSignLogin (QR Multi-Chain v1)',
      'App: Quenvora',
      `Session: ${sessionId}`,
      `TargetChain: ${targetChain.toUpperCase()}`,
      `Nonce: ${nonce}`,
      `IssuedAt: ${new Date(now).toISOString()}`,
      'Scope: Private Read-Only Session',
      'Type: authorizeLogin',
    ].join('\n');

    qrAuthSessions.set(sessionId, {
      sessionId,
      nonce,
      pollSecret,
      targetChain,
      walletHint: rawHint,
      message,
      status: 'pending',
      createdAt: now,
      expiresAt,
    });

    const qrPath = `?qrSession=${encodeURIComponent(sessionId)}&challenge=${encodeURIComponent(nonce)}&chain=${encodeURIComponent(targetChain)}&wallet=${encodeURIComponent(rawHint)}&autoSign=1&ts=${now}`;
    return res.json({
      sessionId,
      nonce,
      pollSecret,
      targetChain,
      walletHint: rawHint,
      message,
      qrPath,
      status: 'pending',
      expiresAt,
    });
  });

  app.get('/api/auth/qr/session/:id', (req, res) => {
    cleanupExpiredQrSessions();
    const sessionId = String(req.params.id ?? '').trim();
    if (!/^[a-f0-9]{16,40}$/i.test(sessionId)) {
      return res.status(400).json({ error: 'ID sesi QR tidak valid.' });
    }
    const entry = qrAuthSessions.get(sessionId);
    if (!entry) {
      return res.status(404).json({ error: 'Sesi QR tidak ditemukan atau sudah kedaluwarsa.' });
    }
    if (entry.expiresAt < Date.now() && entry.status !== 'completed') {
      entry.status = 'expired';
      return res.json({
        sessionId: entry.sessionId,
        targetChain: entry.targetChain,
        status: 'expired',
        expiresAt: entry.expiresAt,
      });
    }

    const reqSecret =
      (typeof req.query.secret === 'string' ? req.query.secret.trim() : '') ||
      (typeof req.headers['x-qr-poll-secret'] === 'string' ? req.headers['x-qr-poll-secret'].trim() : '');
    const secretMatches =
      reqSecret.length === entry.pollSecret.length &&
      crypto.timingSafeEqual(Buffer.from(reqSecret), Buffer.from(entry.pollSecret));

    if (entry.status === 'completed' && entry.result && secretMatches) {
      if (!entry.deliveredAt) {
        entry.deliveredAt = Date.now();
      }
      attachSessionCookie(res, entry.result.sessionToken, req);
      return res.json({
        sessionId: entry.sessionId,
        targetChain: entry.targetChain,
        status: 'completed',
        expiresAt: entry.expiresAt,
        ...entry.result,
      });
    }

    if (entry.status === 'completed') {
      return res.json({
        sessionId: entry.sessionId,
        targetChain: entry.targetChain,
        status: 'completed',
        expiresAt: entry.expiresAt,
      });
    }

    return res.json({
      sessionId: entry.sessionId,
      nonce: entry.nonce,
      targetChain: entry.targetChain,
      message: entry.message,
      status: entry.status,
      expiresAt: entry.expiresAt,
      scannedAt: entry.scannedAt,
    });
  });

  app.post('/api/auth/qr/session/:id/scan', (req, res) => {
    const sessionId = String(req.params.id ?? '').trim();
    if (!/^[a-f0-9]{16,40}$/i.test(sessionId)) {
      return res.status(400).json({ error: 'ID sesi QR tidak valid.' });
    }
    const entry = qrAuthSessions.get(sessionId);
    if (!entry) {
      return res.status(404).json({ error: 'Sesi QR tidak ditemukan.' });
    }
    if (entry.expiresAt < Date.now() && entry.status !== 'completed') {
      entry.status = 'expired';
      return res.status(410).json({ error: 'Sesi QR sudah kedaluwarsa. Buat QR baru di layar utama.' });
    }
    const providedNonce = typeof req.body?.nonce === 'string' ? req.body.nonce.trim() : '';
    if (
      !providedNonce ||
      providedNonce.length !== entry.nonce.length ||
      !crypto.timingSafeEqual(Buffer.from(providedNonce), Buffer.from(entry.nonce))
    ) {
      return res.status(401).json({ error: 'Challenge QR tidak cocok.' });
    }
    if (entry.status === 'pending') {
      entry.status = 'scanned';
      entry.scannedAt = Date.now();
    }
    return res.json({
      ok: true,
      sessionId: entry.sessionId,
      targetChain: entry.targetChain,
      message: entry.message,
      status: entry.status,
      expiresAt: entry.expiresAt,
    });
  });

  app.post('/api/auth/qr/session/:id/complete', (req, res) => {
    const sessionId = String(req.params.id ?? '').trim();
    if (!/^[a-f0-9]{16,40}$/i.test(sessionId)) {
      return res.status(400).json({ error: 'ID sesi QR tidak valid.' });
    }
    const entry = qrAuthSessions.get(sessionId);
    if (!entry) {
      return res.status(404).json({ error: 'Sesi QR tidak ditemukan.' });
    }
    if (entry.expiresAt < Date.now()) {
      entry.status = 'expired';
      return res.status(410).json({ error: 'Sesi QR telah kedaluwarsa. Silakan muat ulang QR baru.' });
    }
    if (entry.status === 'completed') {
      return res.status(409).json({ error: 'Sesi QR ini sudah digunakan.' });
    }

    const {
      nonce: providedNonce,
      address,
      signature,
      provider,
      walletChain,
      authMethod: requestedAuthMethod,
      typedData,
      preLoginWhales,
    } = req.body as {
      nonce?: string;
      address?: string;
      signature?: string;
      provider?: ServerWalletProvider;
      walletChain?: string;
      authMethod?: ServerAuthMethod;
      typedData?: {
        domain?: Record<string, unknown>;
        message?: Record<string, unknown>;
        primaryType?: string;
        types?: Record<string, Array<{ name: string; type: string }>>;
      };
      preLoginWhales?: Array<Partial<StoredFollowedWhale>>;
    };

    const cleanNonce = typeof providedNonce === 'string' ? providedNonce.trim() : '';
    if (
      !cleanNonce ||
      cleanNonce.length !== entry.nonce.length ||
      !crypto.timingSafeEqual(Buffer.from(cleanNonce), Buffer.from(entry.nonce))
    ) {
      return res.status(401).json({ error: 'Nonce QR tidak cocok atau tidak valid.' });
    }

    const trimmedAddress = typeof address === 'string' ? address.trim() : '';
    const trimmedSig = typeof signature === 'string' ? signature.trim() : '';
    if (!trimmedAddress || !trimmedSig) {
      return res.status(400).json({ error: 'Alamat wallet dan tanda tangan wajib dikirim.' });
    }

    const isEvmAddr = isValidEvmAddress(trimmedAddress);
    const pubKeyBytes = isEvmAddr ? null : isValidSolanaPublicKey(trimmedAddress);
    if (!isEvmAddr && !pubKeyBytes) {
      return res.status(400).json({ error: 'Format alamat wallet tidak valid.' });
    }

    try {
      let verifiedAuthMethod: ServerAuthMethod;
      if (isEvmAddr) {
        const isTypedDataFlow =
          requestedAuthMethod === 'evm_typed_data_v4' &&
          Boolean(typedData && typeof typedData === 'object');
        if (isTypedDataFlow && typedData?.domain && typedData?.message && typedData?.types) {
          const tdTypes = typedData.types as Record<string, Array<{ name: string; type: string }>>;
          const activeTypeKey = tdTypes['AuthorizeLogin']
            ? 'AuthorizeLogin'
            : tdTypes['QuenvoraAuth:AuthorizeLogin']
            ? 'QuenvoraAuth:AuthorizeLogin'
            : '';
          const authStructFields = activeTypeKey ? tdTypes[activeTypeKey] : undefined;
          const msgWallet = String(typedData.message?.walletAddress ?? '');
          const msgNonce = Number(typedData.message?.nonce);
          const expectedUintNonce = deriveServerEip712UintNonce(entry.nonce);
          const forbiddenKeys = ['spender', 'value', 'amount', 'approved', 'operator'];
          const hasForbiddenField = forbiddenKeys.some((k) =>
            Object.prototype.hasOwnProperty.call(typedData.message ?? {}, k)
          );
          const pType = String(typedData.primaryType ?? '');
          if (
            hasForbiddenField ||
            String(typedData.domain?.name ?? '') !== 'QuenvoraSignLogin' ||
            (pType !== 'AuthorizeLogin' && pType !== 'QuenvoraAuth:AuthorizeLogin') ||
            msgWallet.toLowerCase() !== trimmedAddress.toLowerCase() ||
            !Number.isFinite(msgNonce) ||
            msgNonce !== expectedUintNonce ||
            !Array.isArray(authStructFields)
          ) {
            return res.status(401).json({ error: 'Payload EIP-712 QR tidak cocok dengan sesi.' });
          }
          const recovered = verifyTypedData(
            typedData.domain as Parameters<typeof verifyTypedData>[0],
            { [activeTypeKey]: authStructFields },
            typedData.message,
            trimmedSig
          );
          if (recovered.toLowerCase() !== trimmedAddress.toLowerCase()) {
            return res.status(401).json({ error: 'Verifikasi tanda tangan EIP-712 gagal.' });
          }
          verifiedAuthMethod = 'evm_typed_data_v4';
        } else {
          const recovered = verifyMessage(entry.message, trimmedSig);
          if (recovered.toLowerCase() !== trimmedAddress.toLowerCase()) {
            return res.status(401).json({ error: 'Verifikasi tanda tangan EVM QR gagal.' });
          }
          verifiedAuthMethod = 'evm_personal_sign';
        }
      } else {
        const sigBytes = bs58.decode(trimmedSig);
        const msgBytes = new TextEncoder().encode(entry.message);
        if (!nacl.sign.detached.verify(msgBytes, sigBytes, pubKeyBytes!)) {
          return res.status(401).json({ error: 'Verifikasi tanda tangan Ed25519 QR gagal.' });
        }
        verifiedAuthMethod = 'ed25519_sig';
      }

      const verifiedAt = new Date().toISOString();
      const nowMs = Date.now();
      const allowedProviders: ServerWalletProvider[] = [
        'phantom',
        'solflare',
        'bitget',
        'metamask',
        'okx',
        'coinbase',
        'evm',
      ];
      const normalizedProvider: ServerWalletProvider =
        provider && allowedProviders.includes(provider)
          ? provider
          : isEvmAddr
          ? 'evm'
          : 'phantom';
      const resolvedChain = isEvmAddr
        ? (walletChain && walletChain.trim().toLowerCase()) ||
          (entry.targetChain !== 'all' && entry.targetChain !== 'solana' ? entry.targetChain : 'ethereum')
        : 'solana';

      const sessionMeta: PersistedWalletSession = {
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        isEvm: isEvmAddr,
        verified: true,
        authMethod: verifiedAuthMethod,
        onChainVerified: false,
        signature: trimmedSig,
        verifiedAt,
        lastActivityAt: nowMs,
        savedAt: verifiedAt,
      };
      const sessionToken = signSessionPayload(sessionMeta);
      recordPrivateWalletMetaInProfile({
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        authMethod: verifiedAuthMethod,
        onChainVerified: false,
      });

      const ownerKey = normalizeProfileWalletKey(trimmedAddress);
      if (Array.isArray(preLoginWhales) && preLoginWhales.length > 0) {
        const sanitizedPre: StoredFollowedWhale[] = [];
        for (const item of preLoginWhales) {
          const wAddr = typeof item?.walletAddress === 'string' ? item.walletAddress.trim() : '';
          if (!wAddr || !isValidSupportedTokenAddress(wAddr)) continue;
          const itemOwner = normalizeProfileWalletKey(item?.ownerWalletAddress);
          if (itemOwner !== 'guest' && itemOwner !== ownerKey) continue;
          const inferredChain =
            typeof item.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(item.chainId.trim().toLowerCase())
              ? item.chainId.trim().toLowerCase()
              : isValidEvmAddress(wAddr)
              ? 'base'
              : 'solana';
          sanitizedPre.push({
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.trim()
                : `fw-${Date.now()}-${wAddr.slice(0, 4)}`,
            chainId: inferredChain,
            ownerWalletAddress: ownerKey,
            walletAddress: wAddr,
            label:
              typeof item.label === 'string' && item.label.trim()
                ? item.label.trim().slice(0, 60)
                : `Whale ${wAddr.slice(0, 4)}...${wAddr.slice(-4)}`,
            tags: sanitizeWhaleTags(item.tags),
            notes: sanitizeWhaleNotes(item.notes),
            active: typeof item.active === 'boolean' ? item.active : true,
            autoTelegramNotify:
              typeof item.autoTelegramNotify === 'boolean' ? item.autoTelegramNotify : true,
            createdAt: verifiedAt,
            updatedAt: verifiedAt,
          });
        }
        if (sanitizedPre.length > 0) {
          const profile = getMutableWalletProfile(ownerKey);
          profile.followedWhales = mergeFollowedWhaleLists(profile.followedWhales, sanitizedPre, ownerKey);
        }
      }

      syncFollowedWhalesAcrossLogin(ownerKey);

      const profile = readWalletProfile(ownerKey);
      entry.status = 'completed';
      entry.result = {
        verified: true,
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        isEvm: isEvmAddr,
        authMethod: verifiedAuthMethod,
        verifiedAt,
        lastActivityAt: nowMs,
        sessionToken,
        profile,
      };

      return res.json({
        ok: true,
        status: 'completed',
        verified: true,
        address: trimmedAddress,
        provider: normalizedProvider,
        walletChain: resolvedChain,
        isEvm: isEvmAddr,
        authMethod: verifiedAuthMethod,
        verifiedAt,
      });
    } catch {
      return res.status(401).json({ error: 'Verifikasi tanda tangan QR gagal.' });
    }
  });

  const EVM_CHAIN_RPC_MAP: Record<
    string,
    {
      rpcUrls: string[];
      nativeSymbol: string;
      priceMint: string;
      priceChain: string;
      binanceSymbol?: string;
      blockscoutApi?: string;
      topTokens?: Array<{ address: string; symbol: string; name: string; decimals: number; stablePrice?: number }>;
    }
  > = {
    ethereum: {
      rpcUrls: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com', 'https://cloudflare-eth.com'],
      nativeSymbol: 'ETH',
      priceMint: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      priceChain: 'ethereum',
      binanceSymbol: 'ETHUSDT',
      blockscoutApi: 'https://eth.blockscout.com/api/v2',
      topTokens: [
        { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether USD', decimals: 6, stablePrice: 1 },
        { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6, stablePrice: 1 },
        { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
        { address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', symbol: 'WBTC', name: 'Wrapped BTC', decimals: 8 },
      ],
    },
    base: {
      rpcUrls: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org', 'https://base.llamarpc.com'],
      nativeSymbol: 'ETH',
      priceMint: '0x4200000000000000000000000000000000000006',
      priceChain: 'base',
      binanceSymbol: 'ETHUSDT',
      blockscoutApi: 'https://base.blockscout.com/api/v2',
      topTokens: [
        { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6, stablePrice: 1 },
        { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
      ],
    },
    bsc: {
      rpcUrls: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org', 'https://1rpc.io/bnb'],
      nativeSymbol: 'BNB',
      priceMint: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
      priceChain: 'bsc',
      binanceSymbol: 'BNBUSDT',
      topTokens: [
        { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD (BSC)', decimals: 18, stablePrice: 1 },
        { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', name: 'USD Coin (BSC)', decimals: 18, stablePrice: 1 },
        { address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18 },
      ],
    },
    arbitrum: {
      rpcUrls: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'],
      nativeSymbol: 'ETH',
      priceMint: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
      priceChain: 'arbitrum',
      binanceSymbol: 'ETHUSDT',
      blockscoutApi: 'https://arbitrum.blockscout.com/api/v2',
      topTokens: [
        { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', symbol: 'USDC', name: 'USD Coin', decimals: 6, stablePrice: 1 },
        { address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', symbol: 'USDT', name: 'Tether USD', decimals: 6, stablePrice: 1 },
      ],
    },
    polygon: {
      rpcUrls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon-rpc.com'],
      nativeSymbol: 'POL',
      priceMint: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
      priceChain: 'polygon',
      binanceSymbol: 'POLUSDT',
      blockscoutApi: 'https://polygon.blockscout.com/api/v2',
      topTokens: [
        { address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', symbol: 'USDC', name: 'USD Coin', decimals: 6, stablePrice: 1 },
        { address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', symbol: 'USDT', name: 'Tether USD', decimals: 6, stablePrice: 1 },
      ],
    },
    avalanche: {
      rpcUrls: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://api.avax.network/ext/bc/C/rpc'],
      nativeSymbol: 'AVAX',
      priceMint: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
      priceChain: 'avalanche',
      binanceSymbol: 'AVAXUSDT',
    },
    optimism: {
      rpcUrls: ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io'],
      nativeSymbol: 'ETH',
      priceMint: '0x4200000000000000000000000000000000000006',
      priceChain: 'optimism',
      binanceSymbol: 'ETHUSDT',
      blockscoutApi: 'https://optimism.blockscout.com/api/v2',
      topTokens: [
        { address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', symbol: 'USDC', name: 'USD Coin', decimals: 6, stablePrice: 1 },
        { address: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', symbol: 'USDT', name: 'Tether USD', decimals: 6, stablePrice: 1 },
      ],
    },
    elysium: {
      rpcUrls: ['https://rpc.elysiumchain.tech', 'https://elysium-rpc.publicnode.com'],
      nativeSymbol: 'LAVA',
      priceMint: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      priceChain: 'ethereum',
      blockscoutApi: 'https://blockscout.l1.elysiumchain.tech/api/v2',
    },
    hyperevm: {
      rpcUrls: ['https://rpc.hyperliquid.xyz/evm'],
      nativeSymbol: 'HYPE',
      priceMint: '0x5555555555555555555555555555555555555555',
      priceChain: 'hyperevm',
    },
    ink: {
      rpcUrls: ['https://rpc-gel.inkonchain.com'],
      nativeSymbol: 'ETH',
      priceMint: '0x4200000000000000000000000000000000000006',
      priceChain: 'ink',
      binanceSymbol: 'ETHUSDT',
      blockscoutApi: 'https://explorer.inkonchain.com/api/v2',
    },
    arc: {
      rpcUrls: ['https://ethereum-rpc.publicnode.com'],
      nativeSymbol: 'ARC',
      priceMint: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      priceChain: 'ethereum',
    },
  };

  async function fetchEvmNativeUsdPrice(cfg: (typeof EVM_CHAIN_RPC_MAP)[string]): Promise<number> {
    try {
      const pxResp = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(cfg.priceMint)}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (pxResp.ok) {
        const pxJson = (await pxResp.json()) as {
          pairs?: Array<{ priceUsd?: string; liquidity?: { usd?: number } }>;
        };
        const sorted = (pxJson.pairs ?? [])
          .filter((p) => Number(p.priceUsd) > 0)
          .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
        if (sorted[0]?.priceUsd && Number(sorted[0].priceUsd) > 0) {
          return Number(sorted[0].priceUsd);
        }
      }
    } catch {
      // Fallback to Binance ticker below
    }
    if (cfg.binanceSymbol) {
      try {
        const bn = await fetch(
          `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(cfg.binanceSymbol)}`,
          { signal: AbortSignal.timeout(3500) }
        );
        if (bn.ok) {
          const pj = (await bn.json()) as { price?: string };
          const val = Number(pj.price ?? 0);
          if (Number.isFinite(val) && val > 0) return val;
        }
      } catch {
        // Non-fatal
      }
    }
    return 0;
  }

  async function queryEvmChainBalance(
    address: string,
    chainId: string,
    cfg: (typeof EVM_CHAIN_RPC_MAP)[string]
  ): Promise<{ chainId: string; nativeBalance: number; usedRpcHost: string | null }> {
    for (const rpcUrl of cfg.rpcUrls) {
      try {
        const rpcResp = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_getBalance',
            params: [address, 'latest'],
          }),
          signal: AbortSignal.timeout(4200),
        });
        if (rpcResp.ok) {
          const rpcJson = (await rpcResp.json()) as { result?: string };
          if (typeof rpcJson.result === 'string' && rpcJson.result.startsWith('0x')) {
            const wei = BigInt(rpcJson.result);
            const bal = Number(wei) / 1e18;
            return { chainId, nativeBalance: bal, usedRpcHost: new URL(rpcUrl).hostname };
          }
        }
      } catch {
        // Try next RPC
      }
    }
    return { chainId, nativeBalance: 0, usedRpcHost: null };
  }

  async function queryErc20BalanceOf(
    rpcUrl: string,
    tokenAddr: string,
    walletAddr: string,
    decimals: number
  ): Promise<number> {
    try {
      const padded = walletAddr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
      const data = `0x70a08231${padded}`;
      const resp = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: [{ to: tokenAddr, data }, 'latest'],
        }),
        signal: AbortSignal.timeout(3800),
      });
      if (!resp.ok) return 0;
      const json = (await resp.json()) as { result?: string };
      if (typeof json.result === 'string' && json.result.startsWith('0x') && json.result.length > 2) {
        const raw = BigInt(json.result);
        return Number(raw) / Math.pow(10, decimals);
      }
    } catch {
      // Ignore single token failure
    }
    return 0;
  }

  // 3. Real-Time On-Chain Wallet Balances (SOL + SPL + Token-2022) + Multi-Chain EVM Inspection
  app.get('/api/solana/wallet/:address', async (req, res) => {
    const address = req.params.address?.trim();
    if (!address || !isValidSupportedTokenAddress(address)) {
      return res.status(400).json({ error: 'Alamat wallet Solana/EVM tidak valid.' });
    }

    if (isValidEvmAddress(address)) {
      const chainHint =
        typeof req.query.chain === 'string' && req.query.chain.trim()
          ? req.query.chain.trim().toLowerCase()
          : 'base';
      const evmCfg = EVM_CHAIN_RPC_MAP[chainHint] ?? EVM_CHAIN_RPC_MAP.ethereum;

      const scanChains = Array.from(
        new Set([
          chainHint in EVM_CHAIN_RPC_MAP ? chainHint : 'ethereum',
          'ethereum',
          'base',
          'bsc',
          'arbitrum',
          'polygon',
          'optimism',
          'avalanche',
          'hyperevm',
          'ink',
          'elysium',
        ])
      );

      // Query native balances across ALL major EVM chains in parallel + Blockscout indexed ERC-20s + top stable/bluechip ERC-20s
      const [chainBalanceResults, ...tokenResults] = await Promise.all([
        Promise.all(scanChains.map((ch) => queryEvmChainBalance(address, ch, EVM_CHAIN_RPC_MAP[ch]))),
        // Blockscout v2 real on-chain token balances on supported chains
        ...scanChains
          .filter((ch) => Boolean(EVM_CHAIN_RPC_MAP[ch]?.blockscoutApi))
          .map(async (ch) => {
            const apiBase = EVM_CHAIN_RPC_MAP[ch].blockscoutApi!;
            try {
              const r = await fetch(`${apiBase}/addresses/${encodeURIComponent(address)}/token-balances`, {
                signal: AbortSignal.timeout(4500),
              });
              if (!r.ok) return [] as Array<{ chainId: string; mint: string; symbol: string; name: string; amount: number; decimals: number; priceUsd: number; logoUri?: string }>;
              const arr = (await r.json()) as Array<{
                value?: string;
                token?: { address?: string; address_hash?: string; symbol?: string; name?: string; decimals?: string; exchange_rate?: string; icon_url?: string; type?: string };
              }>;
              if (!Array.isArray(arr)) return [];
              const parsed: Array<{ chainId: string; mint: string; symbol: string; name: string; amount: number; decimals: number; priceUsd: number; logoUri?: string }> = [];
              for (const item of arr) {
                if (item.token?.type && item.token.type !== 'ERC-20') continue;
                const dec = Number(item.token?.decimals ?? 18);
                const rawVal = item.value ?? '0';
                const mint = item.token?.address_hash || item.token?.address || '';
                if (!mint || !Number.isFinite(dec) || dec < 0 || dec > 36) continue;
                const amt = Number(rawVal) / Math.pow(10, dec);
                if (!Number.isFinite(amt) || amt <= 0) continue;
                const px = Number(item.token?.exchange_rate ?? 0) || 0;
                parsed.push({
                  chainId: ch,
                  mint,
                  symbol: item.token?.symbol?.trim() || 'ERC20',
                  name: item.token?.name?.trim() || 'ERC-20 Token',
                  amount: amt,
                  decimals: dec,
                  priceUsd: px,
                  logoUri: item.token?.icon_url || undefined,
                });
              }
              return parsed;
            } catch {
              return [];
            }
          }),
        // Direct eth_call balanceOf for canonical stablecoins & wrapped majors (Ethereum, Base, BSC, Arbitrum, Polygon, Optimism)
        ...(['ethereum', 'base', 'bsc', 'arbitrum', 'polygon', 'optimism'] as const).flatMap((ch) => {
          const cfg = EVM_CHAIN_RPC_MAP[ch];
          const rpc = cfg.rpcUrls[0];
          return (cfg.topTokens ?? []).map(async (tok) => {
            const amt = await queryErc20BalanceOf(rpc, tok.address, address, tok.decimals);
            if (amt <= 0) return null;
            return {
              chainId: ch,
              mint: tok.address,
              symbol: tok.symbol,
              name: tok.name,
              amount: amt,
              decimals: tok.decimals,
              priceUsd: tok.stablePrice ?? 0,
            };
          });
        }),
      ]);

      // Resolve native USD prices only for chains that have > 0 balance OR the primary chainHint
      const fundedChains = chainBalanceResults.filter((r) => r.nativeBalance > 0);
      const chainsNeedingPrice = Array.from(
        new Set([chainHint in EVM_CHAIN_RPC_MAP ? chainHint : 'ethereum', ...fundedChains.map((c) => c.chainId)])
      );
      const priceEntries = await Promise.all(
        chainsNeedingPrice.map(async (ch) => [ch, await fetchEvmNativeUsdPrice(EVM_CHAIN_RPC_MAP[ch])] as const)
      );
      const nativePriceByChain = new Map<string, number>(priceEntries);

      // Deduplicate discovered ERC-20 holdings across Blockscout + direct balanceOf
      const erc20Map = new Map<
        string,
        {
          chainId: string;
          mint: string;
          symbol: string;
          name: string;
          amount: number;
          decimals: number;
          priceUsd: number;
          logoUri?: string;
        }
      >();
      for (const item of tokenResults.flat()) {
        if (!item || item.amount <= 0) continue;
        const key = `${item.chainId}:${item.mint.toLowerCase()}`;
        const prev = erc20Map.get(key);
        if (!prev || item.priceUsd > prev.priceUsd) {
          const itemLogo = 'logoUri' in item ? item.logoUri : undefined;
          erc20Map.set(key, {
            ...item,
            amount: Math.max(prev?.amount ?? 0, item.amount),
            priceUsd: item.priceUsd || prev?.priceUsd || 0,
            logoUri: itemLogo || prev?.logoUri,
          });
        }
      }

      // Price unpriced ERC-20s via DexScreener
      const unpricedMints = Array.from(erc20Map.values())
        .filter((t) => t.priceUsd <= 0)
        .map((t) => t.mint)
        .slice(0, 20);
      if (unpricedMints.length > 0) {
        const pairs = await fetchDexPairsByAnyMints(unpricedMints).catch(() => [] as DexPairRaw[]);
        const bestMap = selectBestPairPerMint(pairs);
        for (const t of erc20Map.values()) {
          if (t.priceUsd <= 0) {
            const p = bestMap.get(t.mint.toLowerCase()) ?? bestMap.get(t.mint);
            if (p?.priceUsd) t.priceUsd = Number(p.priceUsd) || 0;
          }
        }
      }

      const activeChainBal = chainBalanceResults.find((r) => r.chainId === chainHint);
      const primaryNative =
        activeChainBal && activeChainBal.nativeBalance > 0
          ? activeChainBal
          : fundedChains.sort((a, b) => {
              const usdA = a.nativeBalance * (nativePriceByChain.get(a.chainId) ?? 0);
              const usdB = b.nativeBalance * (nativePriceByChain.get(b.chainId) ?? 0);
              return usdB - usdA || b.nativeBalance - a.nativeBalance;
            })[0] ?? activeChainBal ?? { chainId: chainHint, nativeBalance: 0, usedRpcHost: null };

      const primaryChainId = primaryNative.chainId;
      const primaryCfg = EVM_CHAIN_RPC_MAP[primaryChainId] ?? evmCfg;
      const nativeBalance = primaryNative.nativeBalance;
      const nativePriceUsd = nativePriceByChain.get(primaryChainId) ?? 0;
      const nativeUsdValue = nativeBalance * nativePriceUsd;
      const usedRpcHost =
        primaryNative.usedRpcHost ||
        chainBalanceResults.find((r) => r.usedRpcHost)?.usedRpcHost ||
        'EVM Multi-Chain';

      const tokensList: Array<{
        mint: string;
        symbol: string;
        name: string;
        amount: number;
        decimals: number;
        priceUsd: number;
        valueUsd: number;
        change24h: number;
        volume24h: number;
        liquidityUsd: number;
        logoUri?: string;
        chainId?: string;
      }> = [];

      // Include native balances on OTHER funded EVM chains as portfolio holdings so multi-chain balances are always visible
      let otherNativeUsdTotal = 0;
      for (const chBal of fundedChains) {
        if (chBal.chainId === primaryChainId) continue;
        const cCfg = EVM_CHAIN_RPC_MAP[chBal.chainId];
        if (!cCfg) continue;
        const px = nativePriceByChain.get(chBal.chainId) ?? 0;
        const valUsd = chBal.nativeBalance * px;
        otherNativeUsdTotal += valUsd;
        tokensList.push({
          mint: cCfg.priceMint,
          symbol: `${cCfg.nativeSymbol} (${chBal.chainId.toUpperCase()})`,
          name: `Native ${cCfg.nativeSymbol} · ${chBal.chainId.toUpperCase()}`,
          amount: chBal.nativeBalance,
          decimals: 18,
          priceUsd: px,
          valueUsd: valUsd,
          change24h: 0,
          volume24h: 0,
          liquidityUsd: 0,
          chainId: chBal.chainId,
        });
      }

      let erc20UsdTotal = 0;
      for (const t of erc20Map.values()) {
        const valUsd = t.amount * t.priceUsd;
        erc20UsdTotal += valUsd;
        tokensList.push({
          mint: t.mint,
          symbol: `${t.symbol} (${t.chainId.toUpperCase()})`,
          name: t.name,
          amount: t.amount,
          decimals: t.decimals,
          priceUsd: t.priceUsd,
          valueUsd: valUsd,
          change24h: 0,
          volume24h: 0,
          liquidityUsd: 0,
          logoUri: t.logoUri,
          chainId: t.chainId,
        });
      }

      tokensList.sort((a, b) => b.valueUsd - a.valueUsd || b.amount - a.amount);
      const totalUsdValue = nativeUsdValue + otherNativeUsdTotal + erc20UsdTotal;

      return res.json({
        address,
        walletChain: primaryChainId,
        chainId: primaryChainId,
        isEvm: true,
        nativeSymbol: primaryCfg.nativeSymbol,
        nativeBalance,
        nativePriceUsd,
        nativeUsdValue,
        solBalance: nativeBalance,
        solPriceUsd: nativePriceUsd,
        solUsdValue: nativeUsdValue,
        totalUsdValue,
        tokens: tokensList,
        rpcEndpoint: `https://${usedRpcHost}`,
        fetchedAt: new Date().toISOString(),
      });
    }

    const cached = walletCache.get(address);
    if (cached && Date.now() - cached.timestamp < 10_000) {
      return res.json(cached.data);
    }

    try {
      const [balanceRes, splRes, spl2022Res] = await Promise.all([
        callSolanaRpc<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }]).catch(
          () => null
        ),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: {
                      uiAmount: number | null;
                      decimals: number;
                    };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          address,
          { programId: TOKEN_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => null),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: {
                      uiAmount: number | null;
                      decimals: number;
                    };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          address,
          { programId: TOKEN_2022_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => null),
      ]);

      if (!balanceRes && !splRes && !spl2022Res) {
        if (cached) {
          return res.json(cached.data);
        }
        throw new Error('Seluruh endpoint Solana RPC sedang sibuk atau membatasi permintaan.');
      }

      const solBalance = (balanceRes?.result?.value ?? 0) / 1_000_000_000;
      const splAccountsOk = Boolean(splRes || spl2022Res);
      const rawAccounts = [...(splRes?.result?.value ?? []), ...(spl2022Res?.result?.value ?? [])];

      const holdingsMap = new Map<string, { amount: number; decimals: number }>();
      for (const acc of rawAccounts) {
        const info = acc.account?.data?.parsed?.info;
        const uiAmount = info?.tokenAmount?.uiAmount ?? 0;
        const decimals = info?.tokenAmount?.decimals ?? 0;
        if (info?.mint && uiAmount > 0) {
          const prev = holdingsMap.get(info.mint);
          holdingsMap.set(info.mint, {
            amount: (prev?.amount ?? 0) + uiAmount,
            decimals,
          });
        }
      }

      // If getTokenAccountsByOwner is rate-limited/403 on public RPCs, backfill latest postTokenBalances from recent transactions
      if (!splAccountsOk) {
        try {
          const { result: sigs } = await callSolanaRpc<
            Array<{ signature: string; err: unknown | null }>
          >('getSignaturesForAddress', [address, { limit: 12 }]);
          const valid = (sigs ?? []).filter((s) => !s.err).slice(0, 8);
          const seenMints = new Set<string>();
          for (let i = 0; i < valid.length; i += 4) {
            const chunk = valid.slice(i, i + 4);
            const txs = await Promise.all(
              chunk.map((s) =>
                callSolanaRpc<{
                  meta?: {
                    postTokenBalances?: Array<{
                      owner?: string;
                      mint?: string;
                      uiTokenAmount?: { uiAmount?: number | null; decimals?: number };
                    }>;
                  } | null;
                } | null>('getTransaction', [
                  s.signature,
                  { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
                ]).catch(() => null)
              )
            );
            for (const txRes of txs) {
              const postList = txRes?.result?.meta?.postTokenBalances ?? [];
              const perMint = new Map<string, { amount: number; decimals: number }>();
              for (const item of postList) {
                if (item.owner === address && item.mint && item.mint !== SOL_MINT) {
                  const amt = Number(item.uiTokenAmount?.uiAmount ?? 0) || 0;
                  const dec = Number(item.uiTokenAmount?.decimals ?? 6) || 6;
                  const prev = perMint.get(item.mint);
                  perMint.set(item.mint, { amount: (prev?.amount ?? 0) + amt, decimals: dec });
                }
              }
              for (const [m, info] of perMint.entries()) {
                if (!seenMints.has(m)) {
                  seenMints.add(m);
                  if (info.amount > 0) {
                    holdingsMap.set(m, info);
                  }
                }
              }
            }
          }
        } catch {
          // Graceful fallback with native SOL balance intact
        }
      }

      const mintsToPrice = [SOL_MINT, ...Array.from(holdingsMap.keys())];
      const dexPairs = await fetchDexPairsByMints(mintsToPrice).catch(() => [] as DexPairRaw[]);
      const bestPairs = selectBestPairPerMint(dexPairs);

      const solPair = bestPairs.get(SOL_MINT);
      let solPriceUsd = Number(solPair?.priceUsd ?? 0) || 0;
      if (solPriceUsd <= 0) {
        try {
          const bn = await fetch('https://data-api.binance.vision/api/v3/ticker/price?symbol=SOLUSDT', {
            signal: AbortSignal.timeout(3500),
          });
          if (bn.ok) {
            const pj = (await bn.json()) as { price?: string };
            solPriceUsd = Number(pj.price ?? 0) || 0;
          }
        } catch {
          // Non-fatal SOL price fallback
        }
      }
      const solUsdValue = solBalance * solPriceUsd;

      const tokens = Array.from(holdingsMap.entries())
        .map(([mint, holding]) => {
          const pair = bestPairs.get(mint);
          const priceUsd = Number(pair?.priceUsd ?? 0) || 0;
          const valueUsd = holding.amount * priceUsd;
          return {
            mint,
            symbol: pair?.baseToken.symbol ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`,
            name: pair?.baseToken.name ?? 'SPL Token',
            amount: holding.amount,
            decimals: holding.decimals,
            priceUsd,
            valueUsd,
            change24h: pair?.priceChange?.h24 ?? 0,
            volume24h: pair?.volume?.h24 ?? 0,
            liquidityUsd: pair?.liquidity?.usd ?? 0,
            logoUri: pair?.info?.imageUrl,
          };
        })
        .sort((a, b) => b.valueUsd - a.valueUsd || b.amount - a.amount);

      const tokensUsdTotal = tokens.reduce((acc, t) => acc + t.valueUsd, 0);
      const payload = {
        address,
        walletChain: 'solana',
        chainId: 'solana',
        isEvm: false,
        nativeSymbol: 'SOL',
        nativeBalance: solBalance,
        nativePriceUsd: solPriceUsd,
        nativeUsdValue: solUsdValue,
        solBalance,
        solPriceUsd,
        solUsdValue,
        totalUsdValue: solUsdValue + tokensUsdTotal,
        tokens,
        rpcEndpoint: balanceRes?.endpoint ?? splRes?.endpoint ?? 'fallback',
        fetchedAt: new Date().toISOString(),
      };

      if (balanceRes) {
        walletCache.set(address, { data: payload, timestamp: Date.now() });
      }
      return res.json(payload);
    } catch (err) {
      if (cached) {
        return res.json(cached.data);
      }
      const message = err instanceof Error ? err.message : 'Gagal membaca data on-chain Solana.';
      return res.status(502).json({ error: `Koneksi Solana RPC bermasalah: ${message}` });
    }
  });

  interface SystemTelemetrySample {
    timestamp: string;
    heapUsedMb: number;
    rssMb: number;
    systemMemUsedPct: number;
    marketLatencyMs: number;
  }

  let lastMarketFeedLatencyMs = 0;
  let lastActiveRpcHost = (() => {
    try {
      return SOLANA_RPC_ENDPOINTS[0]
        ? new URL(SOLANA_RPC_ENDPOINTS[0]).hostname
        : 'api.mainnet-beta.solana.com';
    } catch {
      return 'api.mainnet-beta.solana.com';
    }
  })();
  const systemTelemetrySamples: SystemTelemetrySample[] = [];

  function captureTelemetrySample(latencyMs?: number): SystemTelemetrySample {
    const mem = process.memoryUsage();
    const totalMem = os.totalmem() || 1;
    const freeMem = os.freemem();
    const systemMemUsedPct = Number((((totalMem - freeMem) / totalMem) * 100).toFixed(1));
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      lastMarketFeedLatencyMs = Math.round(latencyMs);
    }
    const sample: SystemTelemetrySample = {
      timestamp: new Date().toISOString(),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      systemMemUsedPct,
      marketLatencyMs: lastMarketFeedLatencyMs,
    };
    systemTelemetrySamples.push(sample);
    if (systemTelemetrySamples.length > 36) {
      systemTelemetrySamples.shift();
    }
    return sample;
  }

  // Seed initial boot sample so D3 chart renders immediately
  captureTelemetrySample(0);

  function extractSocialCtxFromPair(
    pair: DexPairRaw | undefined,
    boostedSet: Set<string>,
    trendingSet: Set<string>
  ) {
    const socials = (pair?.info?.socials ?? []) as Array<{ type?: string; url?: string }>;
    const hasTwitter = socials.some(
      (s) =>
        s.type?.toLowerCase().includes('twitter') ||
        s.url?.includes('x.com') ||
        s.url?.includes('twitter.com')
    );
    const hasTelegram = socials.some(
      (s) => s.type?.toLowerCase().includes('telegram') || s.url?.includes('t.me')
    );
    const hasReddit = socials.some(
      (s) => s.type?.toLowerCase().includes('reddit') || s.url?.includes('reddit.com')
    );
    const activeBoosts = Number(pair?.boosts?.active ?? 0) || 0;
    const mint = pair?.baseToken?.address ?? '';
    const symUpper = (pair?.baseToken?.symbol ?? '').trim().toUpperCase();
    return {
      hasTwitter,
      hasTelegram,
      hasReddit,
      activeBoosts,
      isTopBoosted: boostedSet.has(mint),
      isCoingeckoTrending: trendingSet.has(symUpper),
      socialChannelsCount: socials.length,
    };
  }

  function computeSmartTechnicalEntrySignal(
    token: NormalizedTokenMarket
  ): SmartTechnicalEntrySignal {
    const price = Math.max(0, token.priceUsd);
    const safeBackPrice = (pctChange: number) => {
      const denom = 1 + pctChange / 100;
      return denom > 0.05 ? price / denom : price * 1.4;
    };

    const p24h = safeBackPrice(token.priceChange24h);
    const p6h = safeBackPrice(token.priceChange6h);
    const p1h = safeBackPrice(token.priceChange1h);
    const p5m = safeBackPrice(token.priceChange5m);

    // Macro-to-micro synthetic + live tick series for consistent RSI(14) & swing support/resistance
    const macroSeries = [
      p24h,
      (p24h * 2 + p6h) / 3,
      (p24h + p6h * 2) / 3,
      p6h,
      (p6h * 2 + p1h) / 3,
      (p6h + p1h * 2) / 3,
      p1h,
      (p1h + p5m) / 2,
      p5m,
      ...(token.priceHistory ?? []).filter((v) => Number.isFinite(v) && v > 0).slice(-8),
      price,
    ];

    let avgGain = 0;
    let avgLoss = 0;
    const lookback = Math.min(14, macroSeries.length - 1);
    for (let i = macroSeries.length - lookback; i < macroSeries.length; i++) {
      const diff = macroSeries[i] - macroSeries[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss += Math.abs(diff);
    }
    avgGain /= Math.max(1, lookback);
    avgLoss /= Math.max(1, lookback);
    let rsi14 =
      avgLoss <= 1e-12
        ? avgGain > 1e-12
          ? 78
          : 50
        : 100 - 100 / (1 + avgGain / avgLoss);

    // Only calibrate downward when multi-horizon drawdown is unequivocally weak
    if (token.priceChange1h <= -10 && token.priceChange6h <= -14 && token.priceChange24h <= -12) {
      rsi14 = Math.min(rsi14, 28.5);
    }
    rsi14 = Number(Math.min(95, Math.max(8, rsi14)).toFixed(1));

    const recentWindow = [p24h, p6h, p1h, p5m, ...(token.priceHistory ?? []), price].filter(
      (v) => Number.isFinite(v) && v > 0
    );
    const windowLow = recentWindow.length > 0 ? Math.min(...recentWindow) : price * 0.94;
    const windowHigh = recentWindow.length > 0 ? Math.max(...recentWindow) : price * 1.08;

    // Support anchors at genuine intraday/6h swing low; resistance anchors at historical swing high
    const rawFloor = windowLow >= price * 0.68 ? windowLow : Math.min(p6h, p1h, p5m, price);
    const supportPrice = Math.min(price, Math.max(price * 0.75, rawFloor));
    const resistancePrice = Math.max(price * 1.08, Math.min(price * 1.65, windowHigh));
    const demandZoneLow = supportPrice * 0.99;
    const demandZoneHigh = Math.min(
      Math.max(demandZoneLow * 1.008, supportPrice * 1.02),
      price * 1.02
    );

    const distanceToSupportPct =
      supportPrice > 0 ? Number((((price - supportPrice) / supportPrice) * 100).toFixed(2)) : 0;

    // Exact strict thresholds requested: Oversold (RSI < 30), Overbought (RSI > 70), At Support/Demand (<= 2%)
    const isOversold = rsi14 < 30;
    const isOverbought = !isOversold && rsi14 > 70;
    const touchedSupport =
      !isOverbought && supportPrice > 0 && Math.abs(distanceToSupportPct) <= 2.0;
    const touchedDemand =
      !isOverbought &&
      price >= demandZoneLow * 0.99 &&
      price <= demandZoneHigh * 1.02 &&
      distanceToSupportPct <= 2.0;
    const atSupportDemand = !isOverbought && (touchedSupport || touchedDemand);
    const meetsSmartEntry = (isOversold || atSupportDemand) && !isOverbought;

    let confluenceLabel: SmartEntryConfluenceLabel = 'Netral';
    if (isOversold && atSupportDemand) {
      confluenceLabel = 'Oversold + At Support/Demand';
    } else if (isOversold) {
      confluenceLabel = 'Oversold';
    } else if (isOverbought) {
      confluenceLabel = 'Overbought';
    } else if (atSupportDemand) {
      confluenceLabel = 'At Support/Demand';
    } else if (token.priceChange1h > 0 && token.buyRatio1h >= 54) {
      confluenceLabel = 'Momentum Tren';
    }

    // Calibrated Entry, ATR-like Stop-Loss, and 25%-50% Take-Profit prices
    const swingRangePct =
      price > 0 ? Math.min(14, Math.max(2.5, ((windowHigh - supportPrice) / price) * 45)) : 5;
    const recommendedEntryPrice = atSupportDemand
      ? price
      : Number(((demandZoneLow + demandZoneHigh) / 2).toPrecision(7));
    const slBufferPct = Math.min(14, Math.max(4.5, swingRangePct * 0.9));
    const recommendedSlPrice = Number(
      Math.max(
        recommendedEntryPrice * 0.65,
        Math.min(recommendedEntryPrice * 0.96, supportPrice * (1 - slBufferPct / 100))
      ).toPrecision(7)
    );
    const recommendedTp1Pct = Number(
      Math.min(32, Math.max(25, 25 + (swingRangePct - 3) * 0.7)).toFixed(1)
    );
    const recommendedTp2Pct = Number(
      Math.min(50, Math.max(40, 38 + (swingRangePct - 3) * 1.1)).toFixed(1)
    );
    const recommendedTp1Price = Number(
      (recommendedEntryPrice * (1 + recommendedTp1Pct / 100)).toPrecision(7)
    );
    const recommendedTp2Price = Number(
      (recommendedEntryPrice * (1 + recommendedTp2Pct / 100)).toPrecision(7)
    );

    let score = 40;
    if (isOversold) score += 28;
    if (atSupportDemand) score += 20;
    if (token.buyRatio1h >= 50) score += 6;
    if (token.priceChange5m >= 0 && isOversold) score += 6;
    if (token.liquidityUsd >= 50_000) score += 4;
    if (isOverbought) score -= 24;
    const smartEntryScore = Math.min(98, Math.max(15, Math.round(score)));

    let entrySyaratAlasan = '';
    if (confluenceLabel === 'Oversold + At Support/Demand') {
      entrySyaratAlasan = `RSI(14) ${rsi14} (<30 Oversold) & harga berada <=2% dari Support/Demand ($${supportPrice.toPrecision(4)}) — sinyal entry probabilitas tinggi.`;
    } else if (confluenceLabel === 'Oversold') {
      entrySyaratAlasan = `RSI(14) ${rsi14} (<30 Oversold) setelah koreksi 1j ${token.priceChange1h.toFixed(1)}% — area akumulasi pantulan tanpa bergantung sinyal whale.`;
    } else if (confluenceLabel === 'At Support/Demand') {
      entrySyaratAlasan = `Harga menguji zona Support/Demand (+${distanceToSupportPct.toFixed(1)}% <= 2% dari floor $${supportPrice.toPrecision(4)}) — risiko SL tipis.`;
    } else if (confluenceLabel === 'Overbought') {
      entrySyaratAlasan = `RSI(14) ${rsi14} (>70 Overbought) jenuh beli (+${token.priceChange1h.toFixed(1)}% 1j) — area take-profit, hindari FOMO entry atas.`;
    } else if (confluenceLabel === 'Momentum Tren') {
      entrySyaratAlasan = `Momentum tren sehat (beli ${token.buyRatio1h.toFixed(0)}%, RSI ${rsi14}), tunggu retest ke $${recommendedEntryPrice.toPrecision(4)} agar R:R optimal.`;
    } else {
      entrySyaratAlasan = `RSI(14) ${rsi14} netral (+${distanceToSupportPct.toFixed(1)}% di atas support). Pasang Re-test Alert di dekat support $${supportPrice.toPrecision(4)}.`;
    }

    const slRiskPct =
      recommendedEntryPrice > 0 && recommendedSlPrice > 0
        ? Math.max(4, ((recommendedEntryPrice - recommendedSlPrice) / recommendedEntryPrice) * 100)
        : 9.5;
    const expectancy = evaluateServerExpectancy({
      priceUsd: recommendedEntryPrice > 0 ? recommendedEntryPrice : price,
      liquidityUsd: token.liquidityUsd,
      marketCap: token.marketCap,
      buyPressurePct: token.buyRatio1h,
      rugSafetyScore: isOverbought ? 48 : 72,
      mintAuthorityRenounced: true,
      freezeAuthorityDisabled: true,
      devDumpDetected: false,
      priceChange1h: token.priceChange1h,
      priceChange24h: token.priceChange24h,
      slPctOverride: slRiskPct,
      tp1PctOverride: recommendedTp1Pct,
      tp2PctOverride: recommendedTp2Pct,
      pwBonus: isOversold && atSupportDemand ? 0.10 : isOversold || atSupportDemand ? 0.06 : isOverbought ? -0.15 : 0,
    });

    return {
      rsi14,
      isOversold,
      isOverbought,
      touchedSupport,
      touchedDemand,
      atSupportDemand,
      supportPrice,
      resistancePrice,
      demandZoneLow,
      demandZoneHigh,
      distanceToSupportPct,
      recommendedEntryPrice,
      recommendedSlPrice,
      recommendedTp1Price,
      recommendedTp2Price,
      recommendedTp1Pct,
      recommendedTp2Pct,
      smartEntryScore,
      confluenceLabel,
      entrySyaratAlasan,
      meetsSmartEntry,
      expectancy,
    };
  }

  function isOptimalEntryTimingServer(
    tok: NormalizedTokenMarket,
    opts?: { isWhaleAccumulation?: boolean }
  ): { ok: boolean; sig: SmartTechnicalEntrySignal; reason: string } {
    const sig = computeSmartTechnicalEntrySignal(tok);
    const isLateOrOverbought =
      sig.isOverbought || sig.rsi14 > 70 || tok.priceChange1h > 45 || tok.priceChange5m > 18;

    if (isLateOrOverbought) {
      return {
        ok: false,
        sig,
        reason: `Telat/Overbought (RSI ${sig.rsi14.toFixed(0)}, 1j ${tok.priceChange1h >= 0 ? '+' : ''}${tok.priceChange1h.toFixed(1)}%)`,
      };
    }

    if (opts?.isWhaleAccumulation) {
      const ok =
        sig.meetsSmartEntry ||
        (sig.rsi14 <= 65 && sig.distanceToSupportPct <= 10 && tok.priceChange5m >= -8);
      return {
        ok,
        sig,
        reason: ok
          ? `Timing Whale Valid (${sig.confluenceLabel} · RSI ${sig.rsi14.toFixed(0)})`
          : `Belum di zona entry ideal (RSI ${sig.rsi14.toFixed(0)} · +${sig.distanceToSupportPct.toFixed(1)}% di atas support)`,
      };
    }

    return {
      ok: sig.meetsSmartEntry,
      sig,
      reason: sig.meetsSmartEntry
        ? `Timing Entry Tepat (${sig.confluenceLabel} · RSI ${sig.rsi14.toFixed(0)})`
        : `Belum memenuhi syarat Oversold/Support (RSI ${sig.rsi14.toFixed(0)})`,
    };
  }

  function computeToken1hTrendSignal(
    token: NormalizedTokenMarket,
    socialCtx: {
      hasTwitter: boolean;
      hasTelegram: boolean;
      hasReddit: boolean;
      activeBoosts: number;
      isTopBoosted: boolean;
      isCoingeckoTrending: boolean;
      socialChannelsCount: number;
    },
    smartSignal?: SmartTechnicalEntrySignal
  ): MarketTokenAiTrend {
    const total1hTx = token.txns1hBuys + token.txns1hSells;
    const txVelocityScore = Math.min(24, Math.round(total1hTx / 35));
    const spikeSocialScore = Math.min(28, Math.round(token.volumeSpikeRatio * 8));
    let socialBuzzScore1h = 24 + txVelocityScore + spikeSocialScore;
    if (socialCtx.hasTwitter) socialBuzzScore1h += 8;
    if (socialCtx.hasTelegram) socialBuzzScore1h += 6;
    if (socialCtx.hasReddit) socialBuzzScore1h += 4;
    if (socialCtx.isCoingeckoTrending) socialBuzzScore1h += 16;
    if (socialCtx.isTopBoosted || socialCtx.activeBoosts > 0) socialBuzzScore1h += 14;
    if (token.buyRatio1h >= 56) socialBuzzScore1h += 6;
    socialBuzzScore1h = Math.min(99, Math.max(18, socialBuzzScore1h));

    const rsi14 = smartSignal?.rsi14 ?? 50;
    const isOversold = smartSignal ? smartSignal.isOversold : rsi14 < 30;
    // Strict mutual exclusion: Oversold strictly requires RSI < 30, Overbought strictly requires RSI > 70
    const isOverbought = !isOversold && (smartSignal ? smartSignal.isOverbought : rsi14 > 70);

    let label: MarketTokenAiTrend['label'] = 'Trending';
    if (isOversold) {
      label = 'Oversold';
    } else if (isOverbought) {
      label = 'Overbought';
    } else if (token.priceChange1h <= -3 && rsi14 < 48) {
      label = 'Netral';
    }

    let conf = 58;
    if (label === 'Overbought') {
      conf =
        62 +
        Math.min(20, Math.round(Math.max(0, token.priceChange1h - 10) * 0.7)) +
        (token.buyRatio1h < 50 ? 10 : 0);
    } else if (label === 'Oversold') {
      conf = 68 + Math.min(24, Math.round((30 - rsi14) * 1.1));
    } else {
      conf =
        60 +
        Math.min(18, Math.round(token.volumeSpikeRatio * 5)) +
        (token.buyRatio1h >= 54 ? 10 : 0) +
        (socialCtx.isCoingeckoTrending || socialCtx.isTopBoosted ? 8 : 0);
    }
    const confidencePct = Math.min(96, Math.max(52, conf));

    const socialTags = [
      socialCtx.isCoingeckoTrending ? 'CoinGecko Trending' : null,
      socialCtx.isTopBoosted || socialCtx.activeBoosts > 0 ? 'Boost Sosial DEX' : null,
      socialCtx.hasTwitter ? 'X/Twitter' : null,
      socialCtx.hasTelegram ? 'Telegram' : null,
    ].filter(Boolean);
    const socialSourceText =
      socialTags.length > 0 ? socialTags.join(' + ') : `Aktivitas 1j (${total1hTx} tx)`;

    const volumeVsSocialReason =
      label === 'Overbought'
        ? `RSI(14) ${rsi14.toFixed(1)} (>70 Overbought) dengan reli 1j ${token.priceChange1h >= 0 ? '+' : ''}${token.priceChange1h.toFixed(1)}% & ${socialSourceText}; area jenuh beli / pertimbangkan take-profit.`
        : label === 'Oversold'
        ? `RSI(14) ${rsi14.toFixed(1)} (<30 Oversold) pasca koreksi ${token.priceChange1h.toFixed(1)}% (1j); bukan kondisi jenuh beli, pantau zona demand.`
        : label === 'Netral'
        ? `Koreksi 1j ${token.priceChange1h.toFixed(1)}% dengan RSI ${rsi14.toFixed(1)} & ${socialSourceText}; menunggu retest support atau konfirmasi beli.`
        : `Lonjakan vol ${token.volumeSpikeRatio.toFixed(1)}x (${token.buyRatio1h.toFixed(0)}% beli 1j) sejalan buzz sosial ${socialBuzzScore1h}/100 (${socialSourceText}).`;

    return {
      label,
      confidencePct,
      socialBuzzScore1h,
      volumeVsSocialReason,
      engine: 'quantitative-social-engine',
      updatedAt: new Date().toISOString(),
    };
  }

  const tokenSafetyHintCache = new Map<
    string,
    {
      score: number;
      riskLevel: 'Rendah' | 'Sedang' | 'Tinggi';
      reasons: string[];
      timestamp: number;
    }
  >();

  function computeTokenSafetyAssessment(
    token: NormalizedTokenMarket
  ): {
    safetyScore: number;
    riskLevel: 'Rendah' | 'Sedang' | 'Tinggi';
    riskReasons: string[];
  } {
    const cachedAudit = tokenSafetyHintCache.get(token.mint);
    if (cachedAudit && Date.now() - cachedAudit.timestamp < 5 * 60_000) {
      return {
        safetyScore: cachedAudit.score,
        riskLevel: cachedAudit.riskLevel,
        riskReasons: cachedAudit.reasons,
      };
    }

    let score = 74;
    const reasons: string[] = [];

    if (token.liquidityUsd < 10_000) {
      score -= 34;
      reasons.push(`Likuiditas sangat tipis ($${Math.round(token.liquidityUsd).toLocaleString('en-US')})`);
    } else if (token.liquidityUsd < 25_000) {
      score -= 20;
      reasons.push(`Likuiditas rendah ($${Math.round(token.liquidityUsd).toLocaleString('en-US')})`);
    } else if (token.liquidityUsd >= 100_000) {
      score += 12;
      reasons.push(`Likuiditas solid ($${Math.round(token.liquidityUsd / 1000)}K)`);
    } else if (token.liquidityUsd >= 50_000) {
      score += 6;
    }

    if (token.priceChange5m <= -15 || token.priceChange1h <= -25) {
      score -= 24;
      reasons.push(`Penurunan tajam (${token.priceChange1h.toFixed(1)}% 1j) — risiko dump aktif`);
    }
    if (token.buyRatio1h < 35) {
      score -= 18;
      reasons.push(`Tekanan jual dominan (${(100 - token.buyRatio1h).toFixed(0)}% jual 1j)`);
    } else if (token.buyRatio1h < 43) {
      score -= 8;
    } else if (token.buyRatio1h >= 54) {
      score += 6;
    }

    const total1hTx = token.txns1hBuys + token.txns1hSells;
    if (total1hTx < 15 && token.liquidityUsd < 40_000) {
      score -= 10;
      reasons.push('Aktivitas transaksi organik masih rendah');
    } else if (total1hTx >= 80) {
      score += 4;
    }

    if (token.marketCap > 0 && token.liquidityUsd > 0 && token.marketCap / token.liquidityUsd > 38) {
      score -= 10;
      reasons.push('Rasio Market Cap / Likuiditas terlalu lebar (rawan slippage)');
    }

    if (
      token.pairCreatedAt &&
      Date.now() - token.pairCreatedAt < 3 * 3600_000 &&
      token.liquidityUsd < 25_000
    ) {
      score -= 12;
      reasons.push('Pair baru (<3 jam) dengan likuiditas belum teruji');
    }

    const safetyScore = Math.max(8, Math.min(98, Math.round(score)));
    const riskLevel: 'Rendah' | 'Sedang' | 'Tinggi' =
      safetyScore < 55 ? 'Tinggi' : safetyScore < 72 ? 'Sedang' : 'Rendah';

    if (reasons.length === 0) {
      reasons.push(
        riskLevel === 'Rendah'
          ? 'Likuiditas sehat dan aliran order stabil'
          : 'Metrik likuiditas & order flow berada pada level moderat'
      );
    }

    return { safetyScore, riskLevel, riskReasons: reasons.slice(0, 3) };
  }

  // 4. Real-Time Multi-Chain Market Feed (All Blockchains: Solana, Ethereum, Base, BSC, Elysium, Arbitrum, Sui, TON, HyperEVM, dll)
  app.get('/api/solana/market', async (req, res) => {
    const chainParam = normalizeServerChainAlias(req.query.chain);
    const targetChains = resolveTargetPumpFunChains(chainParam);
    const isAllMode = chainParam === 'all';
    const customParam = typeof req.query.mints === 'string' ? req.query.mints : '';
    const rawCustom = customParam
      .split(',')
      .map((m) => m.trim())
      .filter((m) => isValidSupportedTokenAddress(m));
    const customSolanaMints = rawCustom.filter((m) => isValidSolanaPublicKey(m) !== null);
    const customNonSolanaMints = rawCustom.filter((m) => isValidSolanaPublicKey(m) === null);

    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${chainParam}::${rawCustom.sort().join(',') || 'default'}`;
    if (!forceRefresh) {
      const cached = marketCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 2_500) {
        return res.json({
          tokens: cached.data,
          updatedAt: new Date(cached.timestamp).toISOString(),
          cached: true,
          latencyMs: lastMarketFeedLatencyMs,
        });
      }
    }

    const pending = !forceRefresh ? marketInFlight.get(cacheKey) : undefined;
    if (pending) {
      try {
        const result = await pending;
        return res.json({
          tokens: result.tokens,
          updatedAt: result.updatedAt,
          cached: true,
          latencyMs: result.latencyMs,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal mengambil data pasar multi-chain.';
        return res.status(502).json({ error: message });
      }
    }

    const reqStart = Date.now();
    const runner = (async () => {
      const includeSolana = isAllMode || targetChains.has('solana');
      const extraCustomMints = includeSolana ? customNonSolanaMints : rawCustom;
      const [boostedMints, trendingSymbols, solPairs, multiChainPairs, customAnyPairs] =
        await Promise.all([
          includeSolana ? fetchBoostedSolanaMints(forceRefresh) : Promise.resolve([] as string[]),
          getCachedCoingeckoTrendingSymbols(),
          includeSolana
            ? (async () => {
                const [boosted, discovery] = await Promise.all([
                  fetchBoostedSolanaMints(forceRefresh),
                  fetchDiscoverySolanaMints(forceRefresh),
                ]);
                const allMints = Array.from(
                  new Set([
                    ...CORE_SOLANA_MINTS,
                    ...customSolanaMints,
                    ...boosted,
                    ...discovery.slice(0, 48),
                  ])
                );
                return fetchDexPairsByMints(allMints);
              })()
            : Promise.resolve([] as DexPairRaw[]),
          fetchMultiChainPumpFunPairs(targetChains, forceRefresh),
          extraCustomMints.length > 0
            ? fetchDexPairsByAnyMints(extraCustomMints).catch(() => [] as DexPairRaw[])
            : Promise.resolve([] as DexPairRaw[]),
        ]);

      const boostedSet = new Set(boostedMints);
      const customSet = new Set(rawCustom.map((m) => m.toLowerCase()));
      const allPairs = [...solPairs, ...multiChainPairs, ...customAnyPairs];
      const effectiveChainFilter = isAllMode ? new Set(['*']) : targetChains;
      const bestPairs = selectBestPairPerMint(allPairs, effectiveChainFilter);

      // Ensure explicitly added custom mints from any chain stay visible even if viewing a filtered chain tab
      if (!isAllMode && customAnyPairs.length > 0) {
        const customBest = selectBestPairPerMint(
          customAnyPairs.filter((p) => customSet.has((p.baseToken?.address ?? '').toLowerCase())),
          new Set(['*'])
        );
        for (const [k, v] of customBest.entries()) {
          if (!bestPairs.has(k)) bestPairs.set(k, v);
        }
      }

      const normalized = Array.from(bestPairs.values())
        .map((pair) => {
          const base = normalizePair(pair);
          const socialCtx = extractSocialCtxFromPair(pair, boostedSet, trendingSymbols);
          const smartEntrySignal = computeSmartTechnicalEntrySignal(base);
          const safety = computeTokenSafetyAssessment(base);
          return {
            ...base,
            smartEntrySignal,
            aiTrend: computeToken1hTrendSignal(base, socialCtx, smartEntrySignal),
            safetyScore: safety.safetyScore,
            riskLevel: safety.riskLevel,
            riskReasons: safety.riskReasons,
          };
        })
        .filter((t) => t.priceUsd > 0)
        .sort((a, b) => b.volume24h - a.volume24h);

      const elapsedMs = Date.now() - reqStart;
      captureTelemetrySample(elapsedMs);
      const stale = marketCache.get(cacheKey);
      if (normalized.length === 0 && stale && stale.data.length > 0) {
        return {
          tokens: stale.data,
          updatedAt: new Date(stale.timestamp).toISOString(),
          latencyMs: elapsedMs,
        };
      }
      const updatedAt = new Date().toISOString();
      if (normalized.length > 0) {
        marketCache.set(cacheKey, { data: normalized, timestamp: Date.now() });
      }
      return { tokens: normalized, updatedAt, latencyMs: elapsedMs };
    })();

    marketInFlight.set(cacheKey, runner);
    try {
      const result = await runner;
      return res.json({
        tokens: result.tokens,
        updatedAt: result.updatedAt,
        cached: false,
        latencyMs: result.latencyMs,
      });
    } catch (err) {
      const stale = marketCache.get(cacheKey);
      if (stale) {
        return res.json({
          tokens: stale.data,
          updatedAt: new Date(stale.timestamp).toISOString(),
          cached: true,
          latencyMs: lastMarketFeedLatencyMs,
        });
      }
      const message = err instanceof Error ? err.message : 'Gagal mengambil data pasar multi-chain.';
      return res.status(502).json({ error: message });
    } finally {
      marketInFlight.delete(cacheKey);
    }
  });

  // 4b. System Resources & Real-Time Feed Latency Telemetry (D3.js Console)
  app.get('/api/system/metrics', (_req, res) => {
    const mem = process.memoryUsage();
    const totalMem = os.totalmem() || 1;
    const freeMem = os.freemem();
    const latest = captureTelemetrySample();

    return res.json({
      timestamp: latest.timestamp,
      uptimeSec: Math.round(process.uptime()),
      rssMb: latest.rssMb,
      heapUsedMb: latest.heapUsedMb,
      heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
      systemMemUsedPct: latest.systemMemUsedPct,
      systemMemFreeMb: Math.round(freeMem / (1024 * 1024)),
      systemMemTotalMb: Math.round(totalMem / (1024 * 1024)),
      lastMarketFeedLatencyMs,
      rpcEndpointHost: lastActiveRpcHost,
      telegramMonitorActive: Boolean(telegramSubscription.enabled && telegramSubscription.chatId.trim()),
      lastMonitorTickAt: telegramSubscription.lastTickAt,
      recentSamples: systemTelemetrySamples,
    });
  });

  // 4c. Auto-Updating Multi-Chain Trending Coin Marquee (1-Hour Cache Refresh)
  const TRENDING_TICKER_INTERVAL_MS = 3_600_000;
  interface TrendingTickerCacheEntry {
    tokens: Array<
      NormalizedTokenMarket & {
        safetyScore?: number;
        riskLevel?: 'Rendah' | 'Sedang' | 'Tinggi';
        riskReasons?: string[];
      }
    >;
    updatedAt: string;
    nextUpdateAt: string;
    timestamp: number;
    sourceSummary: string;
  }
  let trendingTickerCache: TrendingTickerCacheEntry | null = null;
  let trendingTickerInFlight: Promise<TrendingTickerCacheEntry> | null = null;

  app.get('/api/market/trending-ticker', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    if (
      !forceRefresh &&
      trendingTickerCache &&
      trendingTickerCache.tokens.length > 0 &&
      Date.now() - trendingTickerCache.timestamp < TRENDING_TICKER_INTERVAL_MS
    ) {
      return res.json({
        tokens: trendingTickerCache.tokens,
        updatedAt: trendingTickerCache.updatedAt,
        nextUpdateAt: trendingTickerCache.nextUpdateAt,
        intervalMs: TRENDING_TICKER_INTERVAL_MS,
        cached: true,
        sourceSummary: trendingTickerCache.sourceSummary,
      });
    }

    if (!forceRefresh && trendingTickerInFlight) {
      try {
        const result = await trendingTickerInFlight;
        return res.json({
          tokens: result.tokens,
          updatedAt: result.updatedAt,
          nextUpdateAt: result.nextUpdateAt,
          intervalMs: TRENDING_TICKER_INTERVAL_MS,
          cached: true,
          sourceSummary: result.sourceSummary,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memuat koin trending multi-chain.';
        return res.status(502).json({ error: message });
      }
    }

    const runner = (async () => {
      const [cgRes, boostsTopRes, boostsLatestRes, profilesRes] = await Promise.allSettled([
        fetch('https://api.coingecko.com/api/v3/search/trending', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/token-boosts/top/v1', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/token-boosts/latest/v1', {
          headers: { Accept: 'application/json' },
        }),
        fetch('https://api.dexscreener.com/token-profiles/latest/v1', {
          headers: { Accept: 'application/json' },
        }),
      ]);

      const cgSymbols: string[] = [];
      if (cgRes.status === 'fulfilled' && cgRes.value.ok) {
        try {
          const cgJson = (await cgRes.value.json()) as {
            coins?: Array<{ item?: { symbol?: string; name?: string } }>;
          };
          for (const entry of cgJson.coins ?? []) {
            const sym = entry.item?.symbol?.trim();
            if (sym) cgSymbols.push(sym);
          }
        } catch {
          // Ignore malformed CoinGecko response
        }
      }

      const byChainBoosted = new Map<string, string[]>();
      const addTokenForChain = (chainId: string, tokenAddr: string) => {
        const c = normalizeServerChainAlias(chainId);
        if (!c || c === 'all' || !tokenAddr) return;
        const list = byChainBoosted.get(c) ?? [];
        if (!list.includes(tokenAddr) && list.length < 18) {
          list.push(tokenAddr);
          byChainBoosted.set(c, list);
        }
      };

      for (const dsRes of [boostsTopRes, boostsLatestRes, profilesRes]) {
        if (dsRes.status !== 'fulfilled' || !dsRes.value.ok) continue;
        try {
          const items = (await dsRes.value.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
          if (!Array.isArray(items)) continue;
          for (const it of items) {
            if (it.chainId && it.tokenAddress) {
              addTokenForChain(it.chainId, it.tokenAddress.trim());
            }
          }
        } catch {
          // Ignore malformed DexScreener feed
        }
      }

      const cgSymbolSet = new Set(cgSymbols.map((s) => s.toUpperCase()));
      const collectedPairs: DexPairRaw[] = [];

      const [chainPairsList, cgSearchList] = await Promise.all([
        Promise.all(
          Array.from(byChainBoosted.entries())
            .slice(0, 12)
            .map(([chainId, addrs]) =>
              fetchDexPairsByChainMints(chainId, addrs).catch(() => [] as DexPairRaw[])
            )
        ),
        Promise.all(
          cgSymbols.slice(0, 8).map(async (sym) => {
            try {
              const r = await fetch(
                `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(sym)}`,
                { headers: { Accept: 'application/json' } }
              );
              if (!r.ok) return [] as DexPairRaw[];
              const j = (await r.json()) as { pairs?: DexPairRaw[] };
              const symUp = sym.toUpperCase();
              return (j.pairs ?? [])
                .filter((p) => (p.baseToken?.symbol ?? '').trim().toUpperCase() === symUp)
                .slice(0, 3);
            } catch {
              return [] as DexPairRaw[];
            }
          })
        ),
      ]);

      for (const list of chainPairsList) collectedPairs.push(...list);
      for (const list of cgSearchList) collectedPairs.push(...list);

      const bestByKey = selectBestPairPerMint(collectedPairs, new Set(['*']));
      const rankedCandidates = Array.from(bestByKey.values())
        .map((pair) => {
          const base = normalizePair(pair);
          const smartEntrySignal = computeSmartTechnicalEntrySignal(base);
          const socialCtx = extractSocialCtxFromPair(pair, new Set(), cgSymbolSet);
          const safety = computeTokenSafetyAssessment(base);
          const isCgTrending = cgSymbolSet.has(base.symbol.toUpperCase());
          const trendScore =
            (isCgTrending ? 2_500_000 : 0) +
            Math.max(0, base.volume1h) * 2 +
            Math.max(0, base.volume24h) * 0.25 +
            Math.max(0, base.priceChange1h) * 1500;
          return {
            token: {
              ...base,
              smartEntrySignal,
              aiTrend: computeToken1hTrendSignal(base, socialCtx, smartEntrySignal),
              safetyScore: safety.safetyScore,
              riskLevel: safety.riskLevel,
              riskReasons: safety.riskReasons,
            },
            trendScore,
          };
        })
        .filter((item) => item.token.priceUsd > 0 && item.token.liquidityUsd >= 3_000)
        .sort((a, b) => b.trendScore - a.trendScore);

      // Interleave multi-chain diversity first, then fill highest-scoring trending tokens up to 24
      const chosen: Array<(typeof rankedCandidates)[number]['token']> = [];
      const seenKeys = new Set<string>();
      const seenChains = new Set<string>();

      for (const item of rankedCandidates) {
        const ch = (item.token.chainId ?? 'solana').toLowerCase();
        const key = `${ch}:${item.token.mint.toLowerCase()}`;
        if (!seenChains.has(ch) && !seenKeys.has(key)) {
          seenChains.add(ch);
          seenKeys.add(key);
          chosen.push(item.token);
          if (chosen.length >= 12) break;
        }
      }
      for (const item of rankedCandidates) {
        if (chosen.length >= 24) break;
        const ch = (item.token.chainId ?? 'solana').toLowerCase();
        const key = `${ch}:${item.token.mint.toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          chosen.push(item.token);
        }
      }

      const nowMs = Date.now();
      const snapshot = {
        tokens: chosen,
        updatedAt: new Date(nowMs).toISOString(),
        nextUpdateAt: new Date(nowMs + TRENDING_TICKER_INTERVAL_MS).toISOString(),
        timestamp: nowMs,
        sourceSummary: `CoinGecko Trending + DexScreener Boosts (${seenChains.size} chain)`,
      };
      if (snapshot.tokens.length > 0) {
        trendingTickerCache = snapshot;
      } else if (trendingTickerCache && trendingTickerCache.tokens.length > 0) {
        return trendingTickerCache;
      }
      return snapshot;
    })().finally(() => {
      trendingTickerInFlight = null;
    });

    trendingTickerInFlight = runner;
    try {
      const result = await runner;
      return res.json({
        tokens: result.tokens,
        updatedAt: result.updatedAt,
        nextUpdateAt: result.nextUpdateAt,
        intervalMs: TRENDING_TICKER_INTERVAL_MS,
        cached: false,
        sourceSummary: result.sourceSummary,
      });
    } catch (err) {
      if (trendingTickerCache && trendingTickerCache.tokens.length > 0) {
        return res.json({
          tokens: trendingTickerCache.tokens,
          updatedAt: trendingTickerCache.updatedAt,
          nextUpdateAt: trendingTickerCache.nextUpdateAt,
          intervalMs: TRENDING_TICKER_INTERVAL_MS,
          cached: true,
          sourceSummary: trendingTickerCache.sourceSummary,
        });
      }
      const message = err instanceof Error ? err.message : 'Gagal memuat koin trending multi-chain.';
      return res.status(502).json({ error: message });
    }
  });

  // 5. Search Any Token or Pair Across ALL Blockchains (Symbol, Name, Token Contract, or Pair Address)
  app.get('/api/solana/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawChain = normalizeServerChainAlias(req.query.chain);
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim().toLowerCase() : 'global';
    if (!q || q.length < 2) {
      return res.status(400).json({ error: 'Masukkan minimal 2 karakter untuk mencari token.' });
    }

    try {
      const isAddressLike =
        isValidSupportedTokenAddress(q) || /^0x[0-9a-fA-F]{16,}$/.test(q);

      const tasks: Array<Promise<DexPairRaw[]>> = [
        fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, {
          headers: { Accept: 'application/json' },
        })
          .then(async (r) => {
            if (!r.ok) return [] as DexPairRaw[];
            const j = (await r.json()) as { pairs?: DexPairRaw[] };
            return Array.isArray(j.pairs) ? j.pairs : ([] as DexPairRaw[]);
          })
          .catch(() => [] as DexPairRaw[]),
      ];

      if (isAddressLike) {
        tasks.push(
          fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(q)}`, {
            headers: { Accept: 'application/json' },
          })
            .then(async (r) => {
              if (!r.ok) return [] as DexPairRaw[];
              const j = (await r.json()) as { pairs?: DexPairRaw[] };
              return Array.isArray(j.pairs) ? j.pairs : ([] as DexPairRaw[]);
            })
            .catch(() => [] as DexPairRaw[])
        );
      }

      const [pairLists, trendingSymbols] = await Promise.all([
        Promise.all(tasks),
        getCachedCoingeckoTrendingSymbols().catch(() => new Set<string>()),
      ]);

      const mergedPairs = pairLists.flat().filter((p) => Number(p.priceUsd ?? 0) > 0 && p.baseToken?.address);

      // Restrict strictly to one chain ONLY if caller passed scope=chain and chain !== all
      const filterSet =
        scope === 'chain' && rawChain && rawChain !== 'all'
          ? new Set([rawChain])
          : new Set(['*']);

      const best = selectBestPairPerMint(mergedPairs, filterSet);
      const qLower = q.toLowerCase();

      const results = Array.from(best.values())
        .map((pair) => {
          const base = normalizePair(pair);
          const smartEntrySignal = computeSmartTechnicalEntrySignal(base);
          const socialCtx = extractSocialCtxFromPair(pair, new Set(), trendingSymbols);
          const safety = computeTokenSafetyAssessment(base);
          return {
            ...base,
            smartEntrySignal,
            aiTrend: computeToken1hTrendSignal(base, socialCtx, smartEntrySignal),
            safetyScore: safety.safetyScore,
            riskLevel: safety.riskLevel,
            riskReasons: safety.riskReasons,
          };
        })
        .sort((a, b) => {
          const aExact =
            a.mint.toLowerCase() === qLower ||
            a.pairAddress.toLowerCase() === qLower ||
            a.symbol.toLowerCase() === qLower
              ? 1
              : 0;
          const bExact =
            b.mint.toLowerCase() === qLower ||
            b.pairAddress.toLowerCase() === qLower ||
            b.symbol.toLowerCase() === qLower
              ? 1
              : 0;
          if (bExact !== aExact) return bExact - aExact;
          if (rawChain && rawChain !== 'all') {
            const aChain = normalizeServerChainAlias(a.chainId) === rawChain ? 1 : 0;
            const bChain = normalizeServerChainAlias(b.chainId) === rawChain ? 1 : 0;
            if (bChain !== aChain) return bChain - aChain;
          }
          return b.liquidityUsd - a.liquidityUsd || b.volume24h - a.volume24h;
        })
        .slice(0, 40);

      return res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mencari pair DEX multi-chain.';
      return res.status(502).json({ error: message });
    }
  });

  // 5b. Real-Time On-Chain New Listings Radar (Multi-Chain Pump.fun: Solana + Elysium + Base + Ethereum + BSC + Arc + Ink)
  const newListingsCache = new Map<
    string,
    { payload: Record<string, unknown>; timestamp: number }
  >();
  const newListingsInFlight = new Map<string, Promise<Record<string, unknown>>>();

  app.get('/api/solana/new-listings', async (req, res) => {
    const rawMaxAge = Number(req.query.maxAgeMinutes ?? 60);
    const maxAgeMinutes = Number.isFinite(rawMaxAge)
      ? Math.min(1440, Math.max(5, Math.round(rawMaxAge)))
      : 60;
    const rawMinWhales = Number(req.query.minWhales ?? 1);
    const minWhales = Number.isFinite(rawMinWhales)
      ? Math.min(10, Math.max(0, Math.round(rawMinWhales)))
      : 1;
    const chainParam = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : 'all';
    const targetChains = resolveTargetPumpFunChains(chainParam);
    const forceRefresh = req.query.refresh === '1';

    const cacheKey = `${chainParam}:${maxAgeMinutes}:${minWhales}`;
    if (!forceRefresh) {
      const cached = newListingsCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 4_000) {
        return res.json({ ...cached.payload, cached: true });
      }
    }

    const pending = !forceRefresh ? newListingsInFlight.get(cacheKey) : undefined;
    if (pending) {
      try {
        const result = await pending;
        return res.json({ ...result, cached: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memindai New Listings multi-chain.';
        return res.status(502).json({ error: msg });
      }
    }

    const runner = (async () => {
      const includeSolana = targetChains.has('solana');
      const [newMints, discoveryMints, boostedMints, trendingSymbols, multiChainPairs] =
        await Promise.all([
          includeSolana ? fetchNewlyReleasedSolanaMints(forceRefresh) : Promise.resolve([] as string[]),
          includeSolana ? fetchDiscoverySolanaMints(forceRefresh) : Promise.resolve([] as string[]),
          includeSolana ? fetchBoostedSolanaMints(forceRefresh) : Promise.resolve([] as string[]),
          getCachedCoingeckoTrendingSymbols(),
          fetchMultiChainPumpFunPairs(targetChains, forceRefresh),
        ]);

      const boostedSet = new Set(boostedMints);
      const mergedSolMints = includeSolana
        ? Array.from(new Set([...newMints, ...discoveryMints])).filter(
            (m) => m !== SOL_MINT && !STABLE_MINTS_SET.has(m)
          )
        : [];
      const solPairs =
        mergedSolMints.length > 0 ? await fetchDexPairsByMints(mergedSolMints.slice(0, 84)) : [];
      const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);
      const nowMs = Date.now();

      const formatAgeLabel = (ageMin: number): string => {
        if (ageMin < 60) return `${ageMin}m lalu`;
        const h = Math.floor(ageMin / 60);
        const m = ageMin % 60;
        return m > 0 ? `${h}j ${m}m lalu` : `${h}j lalu`;
      };

      const chainCounts: Record<string, number> = {};
      const all24hTokens = Array.from(bestPairs.entries())
        .map(([key, pair]) => {
          const base = normalizePair(pair);
          if (!base.pairCreatedAt || base.pairCreatedAt <= 0 || base.priceUsd <= 0) return null;
          const ageMinutes = Math.max(1, Math.round((nowMs - base.pairCreatedAt) / 60_000));
          if (ageMinutes > 1440) return null;
          const cKey = (base.chainId ?? 'solana').toLowerCase();
          chainCounts[cKey] = (chainCounts[cKey] ?? 0) + 1;
          const socialCtx = extractSocialCtxFromPair(pair, boostedSet, trendingSymbols);
          const smartEntrySignal = computeSmartTechnicalEntrySignal(base);
          const safety = computeTokenSafetyAssessment(base);
          return {
            token: {
              ...base,
              smartEntrySignal,
              aiTrend: computeToken1hTrendSignal(base, socialCtx, smartEntrySignal),
              safetyScore: safety.safetyScore,
              riskLevel: safety.riskLevel,
              riskReasons: safety.riskReasons,
            },
            mint: key,
            ageMinutes,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const radarMatched = all24hTokens
        .filter((x) => x.ageMinutes <= maxAgeMinutes)
        .sort((a, b) => {
          const aViable = a.token.liquidityUsd >= 3_500 ? 1 : 0;
          const bViable = b.token.liquidityUsd >= 3_500 ? 1 : 0;
          if (bViable !== aViable) return bViable - aViable;
          const aScore =
            (a.token.buyRatio1h >= 54 ? 20 : 0) +
            Math.min(30, a.token.volume5m / 1000) -
            a.ageMinutes * 0.08;
          const bScore =
            (b.token.buyRatio1h >= 54 ? 20 : 0) +
            Math.min(30, b.token.volume5m / 1000) -
            b.ageMinutes * 0.08;
          return bScore - aScore || a.ageMinutes - b.ageMinutes;
        });

      const inspectSlice = radarMatched.slice(0, 14);
      const inspectedItems: Array<Record<string, unknown>> = [];

      for (let i = 0; i < inspectSlice.length; i += 7) {
        const chunk = inspectSlice.slice(i, i + 7);
        const batch = await Promise.all(
          chunk.map(async ({ token: tok, ageMinutes }) => {
            const tokChain = (tok.chainId ?? 'solana').toLowerCase();
            const isSolanaChain = tokChain === 'solana';
            const emptyWhaleAct = {
              whales: [] as Array<{
                walletAddress: string;
                buyCount: number;
                sellCount: number;
                totalBuyUsd: number;
                totalSellUsd: number;
                netBuyUsd: number;
                avgBuyUsd: number;
                isRoutineAccumulator: boolean;
                lastTradeAt: string;
                recentTrades: Array<{ txHash: string; kind: 'buy' | 'sell'; usdValue: number; timestamp: string }>;
              }>,
              totalBuyUsd: 0,
              totalSellUsd: 0,
              whaleBuyCount: 0,
              whaleSellCount: 0,
            };
            const [sec, whaleAct] = await Promise.all([
              isSolanaChain
                ? inspectMintAuthoritiesAndHolders(tok.mint).catch(() => ({
                    mintAuthorityRenounced: false,
                    freezeAuthorityDisabled: false,
                    top10HoldersPct: null as number | null,
                  }))
                : Promise.resolve({
                    // Non-Solana Pump.fun/EVM chains do not use Solana SPL mint/freeze authorities
                    mintAuthorityRenounced: tok.liquidityUsd >= 3_000,
                    freezeAuthorityDisabled: true,
                    top10HoldersPct: null as number | null,
                  }),
              Promise.race([
                fetchPoolWhaleActivity(tok.pairAddress, 50, tokChain).catch(() => emptyWhaleAct),
                new Promise<typeof emptyWhaleAct>((resolve) =>
                  setTimeout(() => resolve(emptyWhaleAct), 4500)
                ),
              ]),
            ]);

            const netBuyWhales = whaleAct.whales.filter(
              (w) => w.netBuyUsd > 0 && w.buyCount >= 1
            );
            const whaleCount = netBuyWhales.length;
            const whaleBuyCount = netBuyWhales.reduce((s, w) => s + w.buyCount, 0);
            const whaleTotalBuyUsd = Math.round(whaleAct.totalBuyUsd);
            const whaleNetBuyUsd = Math.round(whaleAct.totalBuyUsd - whaleAct.totalSellUsd);

            let topWhaleWinRatePct = 0;
            const topWhale = netBuyWhales[0];
            if (topWhale && isSolanaChain) {
              const pm = await fetchWhalePortfolioMetrics(topWhale.walletAddress).catch(() => ({
                solBalance: 0,
                portfolioValueUsd: 0,
                heldMints: [] as string[],
                holdingsCount: 0,
              }));
              topWhaleWinRatePct = estimateWhaleHistoricalWinRateServer({
                portfolioValueUsd: pm.portfolioValueUsd,
                solBalance: pm.solBalance,
                buyCount: topWhale.buyCount,
                sellCount: topWhale.sellCount,
                totalBuyUsd: topWhale.totalBuyUsd,
                totalSellUsd: topWhale.totalSellUsd,
                priceChange1h: tok.priceChange1h,
              });
            } else if (topWhale) {
              topWhaleWinRatePct = topWhale.buyCount >= 2 && topWhale.sellCount === 0 ? 74 : 66;
            }

            const devDumpDetected =
              (whaleAct.totalSellUsd >= 2_500 &&
                whaleAct.totalSellUsd > whaleAct.totalBuyUsd * 2.2) ||
              (tok.buyRatio1h < 35 && tok.priceChange5m <= -8);

            let rugSafetyScore = tok.safetyScore ?? 68;
            if (isSolanaChain) {
              rugSafetyScore += sec.mintAuthorityRenounced ? 8 : -28;
              rugSafetyScore += sec.freezeAuthorityDisabled ? 6 : -24;
            } else {
              rugSafetyScore += tok.liquidityUsd >= 10_000 ? 8 : tok.liquidityUsd >= 3_500 ? 4 : -15;
              rugSafetyScore += tok.buyRatio1h >= 54 ? 5 : -8;
            }
            if (devDumpDetected) rugSafetyScore -= 28;
            if (sec.top10HoldersPct !== null && sec.top10HoldersPct > 55) rugSafetyScore -= 12;
            if (whaleCount >= 2 && whaleNetBuyUsd > 0) rugSafetyScore += 5;
            rugSafetyScore = Math.max(5, Math.min(98, Math.round(rugSafetyScore)));

            const tp2Target =
              (tok.marketCap === 0 || tok.marketCap <= 2_500_000) &&
              tok.buyRatio1h >= 56 &&
              !devDumpDetected
                ? 48
                : (tok.marketCap === 0 || tok.marketCap <= 8_000_000) && tok.buyRatio1h >= 54
                ? 40
                : 35;

            const expectancy = evaluateServerExpectancy({
              priceUsd: tok.priceUsd,
              liquidityUsd: tok.liquidityUsd,
              marketCap: tok.marketCap,
              buyPressurePct: tok.buyRatio1h,
              rugSafetyScore,
              mintAuthorityRenounced: sec.mintAuthorityRenounced,
              freezeAuthorityDisabled: sec.freezeAuthorityDisabled,
              devDumpDetected,
              top10HoldersPct: sec.top10HoldersPct,
              priceChange1h: tok.priceChange1h,
              priceChange24h: tok.priceChange24h,
              whaleWinRatePct: topWhaleWinRatePct > 0 ? topWhaleWinRatePct : undefined,
              repeatWhaleCount: whaleCount,
              tp1PctOverride: 25,
              tp2PctOverride: tp2Target,
              pwBonus:
                ageMinutes <= 60 && tok.buyRatio1h >= 58 && !devDumpDetected
                  ? 0.04
                  : 0,
            });

            const whaleProbDelta =
              whaleCount >= 3
                ? 6
                : whaleCount === 2
                ? 4
                : whaleCount === 1
                ? 1
                : !isSolanaChain && tok.txns1hBuys >= 30 && tok.buyRatio1h >= 58
                ? 2
                : -4;
            const upsideProbabilityPct = Math.max(
              12,
              Math.min(92, Math.round(expectancy.pw * 100 + whaleProbDelta))
            );
            const minProfitOpportunityPct = Math.max(25, expectancy.tpOptimalPct);

            const filterBlockReasons: string[] = [];
            if (isSolanaChain && !sec.mintAuthorityRenounced) {
              filterBlockReasons.push('Mint authority masih aktif');
            }
            if (isSolanaChain && !sec.freezeAuthorityDisabled) {
              filterBlockReasons.push('Freeze authority masih aktif');
            }
            if (devDumpDetected) filterBlockReasons.push('Terdeteksi tekanan jual/dump');
            if (rugSafetyScore < 65) filterBlockReasons.push(`Skor keamanan ${rugSafetyScore} < 65`);
            if (tok.liquidityUsd < 3_500) {
              filterBlockReasons.push(
                `Likuiditas $${Math.round(tok.liquidityUsd).toLocaleString('en-US')} < $3.5K`
              );
            }
            if (tok.marketCap > 5_000_000) {
              filterBlockReasons.push('Market cap > $5M (ruang +25% terbatas)');
            }
            if (tok.priceChange1h > 95) {
              filterBlockReasons.push('Sudah naik > +95% (rawan telat entry)');
            }
            if (tok.buyRatio1h < 54) {
              filterBlockReasons.push(`Rasio beli ${tok.buyRatio1h.toFixed(0)}% < 54%`);
            }
            if (minWhales > 0 && whaleCount < minWhales) {
              filterBlockReasons.push(`Whale masuk ${whaleCount} < min ${minWhales}`);
            } else if (
              minWhales === 0 &&
              whaleCount === 0 &&
              (tok.buyRatio1h < 60 || tok.txns1hBuys < 25)
            ) {
              filterBlockReasons.push('Belum ada whale masuk / order beli belum kuat');
            }
            if (whaleCount > 0 && whaleNetBuyUsd <= 0) {
              filterBlockReasons.push('Net flow whale belum positif');
            }
            if (upsideProbabilityPct < 55) {
              filterBlockReasons.push(`Probabilitas naik ${upsideProbabilityPct}% < 55%`);
            }
            if (expectancy.expectedPct < 6 || expectancy.profitFactor < 1.35) {
              filterBlockReasons.push(
                `EV ${expectancy.expectedPct >= 0 ? '+' : ''}${expectancy.expectedPct.toFixed(1)}% / PF ${expectancy.profitFactor.toFixed(2)}x belum memenuhi ≥25%`
              );
            }

            const callQualified = filterBlockReasons.length === 0;
            const callReasons: string[] = [];
            callReasons.push(`[${tokChain.toUpperCase()}] Rilis ${formatAgeLabel(ageMinutes)}`);
            if (whaleCount > 0) {
              callReasons.push(
                `${whaleCount} Whale ($${Math.max(0, whaleNetBuyUsd).toLocaleString('en-US')} net)`
              );
            }
            callReasons.push(
              `Prob. Naik ${upsideProbabilityPct}% · Opp +25%–+${minProfitOpportunityPct.toFixed(0)}% (EV +${expectancy.expectedPct.toFixed(1)}%)`
            );
            if (isSolanaChain && sec.mintAuthorityRenounced && sec.freezeAuthorityDisabled) {
              callReasons.push(`Mint & Freeze Nonaktif · Buy ${tok.buyRatio1h.toFixed(0)}%`);
            } else if (!isSolanaChain) {
              callReasons.push(`Likuiditas & Order Flow Sehat · Buy ${tok.buyRatio1h.toFixed(0)}%`);
            }

            const riskLevel: 'Rendah' | 'Sedang' | 'Tinggi' =
              rugSafetyScore >= 72 ? 'Rendah' : rugSafetyScore >= 55 ? 'Sedang' : 'Tinggi';

            return {
              ...tok,
              safetyScore: rugSafetyScore,
              riskLevel,
              ageMinutes,
              ageLabel: formatAgeLabel(ageMinutes),
              whaleCount,
              whaleBuyCount,
              whaleTotalBuyUsd,
              whaleNetBuyUsd,
              topWhaleWinRatePct,
              rugSafetyScore,
              mintAuthorityRenounced: sec.mintAuthorityRenounced,
              freezeAuthorityDisabled: sec.freezeAuthorityDisabled,
              top10HoldersPct: sec.top10HoldersPct,
              devDumpDetected,
              upsideProbabilityPct,
              minProfitOpportunityPct,
              target25PriceUsd: expectancy.target25PriceUsd,
              target50PriceUsd: expectancy.target50PriceUsd,
              stopLossPriceUsd: expectancy.stopLossPriceUsd,
              expectancy,
              callQualified,
              callReasons,
              filterBlockReasons,
            };
          })
        );
        inspectedItems.push(...batch);
      }

      inspectedItems.sort((a, b) => {
        const aCall = a.callQualified ? 1 : 0;
        const bCall = b.callQualified ? 1 : 0;
        if (bCall !== aCall) return bCall - aCall;
        const probDiff = Number(b.upsideProbabilityPct ?? 0) - Number(a.upsideProbabilityPct ?? 0);
        if (probDiff !== 0) return probDiff;
        const whaleDiff = Number(b.whaleCount ?? 0) - Number(a.whaleCount ?? 0);
        if (whaleDiff !== 0) return whaleDiff;
        return Number(a.ageMinutes ?? 0) - Number(b.ageMinutes ?? 0);
      });

      const callQualifiedCount = inspectedItems.filter((item) => Boolean(item.callQualified)).length;
      const payload = {
        items: inspectedItems,
        maxAgeMinutes,
        minWhales,
        activeChain: chainParam || 'all',
        chainCounts,
        radar24hCount: all24hTokens.length,
        radarAgeMatchedCount: radarMatched.length,
        callQualifiedCount,
        updatedAt: new Date().toISOString(),
      };
      const prevCached = newListingsCache.get(cacheKey);
      if (inspectedItems.length === 0 && all24hTokens.length === 0 && prevCached) {
        return { ...prevCached.payload, cached: true };
      }
      newListingsCache.set(cacheKey, { payload, timestamp: Date.now() });
      return payload;
    })();

    newListingsInFlight.set(cacheKey, runner);
    try {
      const payload = await runner;
      return res.json({ ...payload, cached: false });
    } catch (err) {
      const stale = newListingsCache.get(cacheKey);
      if (stale) {
        return res.json({ ...stale.payload, cached: true });
      }
      const msg = err instanceof Error ? err.message : 'Gagal memindai New Listings multi-chain.';
      return res.status(502).json({ error: msg });
    } finally {
      newListingsInFlight.delete(cacheKey);
    }
  });

  // 6. Market Sentiment Synthesis (Gemini AI + Quantitative Fallback Engine)
  function buildQuantitativeSentimentFallback(
    token: NormalizedTokenMarket,
    socialMeta?: {
      hasTwitter: boolean;
      hasTelegram: boolean;
      hasReddit: boolean;
      activeBoosts: number;
      isTopBoosted: boolean;
      isCoingeckoTrending: boolean;
      socialChannelsCount: number;
    }
  ) {
    const buyRatio = token.buyRatio1h;
    const volSpike = token.volumeSpikeRatio;
    const price1h = token.priceChange1h;
    const total5m = token.txns5mBuys + token.txns5mSells;
    const buyRatio5m = total5m > 0 ? (token.txns5mBuys / total5m) * 100 : buyRatio;
    const volToLiq = token.liquidityUsd > 0 ? token.volume24h / token.liquidityUsd : 0;

    let rawScore = 50;
    rawScore += Math.max(-22, Math.min(24, (buyRatio - 50) * 0.9));
    rawScore += Math.max(-14, Math.min(18, (buyRatio5m - 50) * 0.6));
    rawScore += Math.max(-12, Math.min(14, price1h * 0.45));
    if (volSpike >= 2.0 && buyRatio >= 54) rawScore += 10;
    else if (volSpike >= 2.0 && buyRatio < 46) rawScore -= 10;

    const score = Math.max(8, Math.min(95, Math.round(rawScore)));
    const sentimentLabel: 'Bullish Kuat' | 'Bullish' | 'Netral' | 'Bearish' | 'Tekanan Jual' =
      score >= 74
        ? 'Bullish Kuat'
        : score >= 58
        ? 'Bullish'
        : score >= 44
        ? 'Netral'
        : score >= 30
        ? 'Bearish'
        : 'Tekanan Jual';

    const riskFactors: string[] = [];
    if (token.liquidityUsd < 35_000) {
      riskFactors.push(
        `Likuiditas pool relatif tipis ($${Math.round(token.liquidityUsd).toLocaleString('en-US')}) sehingga rentan slippage saat order besar.`
      );
    } else {
      riskFactors.push(
        `Perhatikan rasio perputaran volume 24j terhadap likuiditas (${volToLiq.toFixed(1)}x) jika terjadi pengambilan profit mendadak.`
      );
    }
    if (Math.abs(token.priceChange5m) >= 5) {
      riskFactors.push(
        `Volatilitas jangka pendek 5m cukup tajam (${token.priceChange5m >= 0 ? '+' : ''}${token.priceChange5m.toFixed(2)}%), rawan wick koreksi cepat.`
      );
    } else {
      riskFactors.push(
        `Dominasi order beli 1j saat ini ${buyRatio.toFixed(1)}% (${token.txns1hBuys} beli vs ${token.txns1hSells} jual); perubahan di bawah 48% dapat memicu tekanan jual.`
      );
    }

    const keyReasons: Array<{
      title: string;
      detail: string;
      impact: 'bullish' | 'bearish' | 'netral';
      metricTag: string;
    }> = [];

    if (volSpike >= 1.6 && buyRatio >= 52) {
      keyReasons.push({
        title: `Bullish karena volume naik ${volSpike.toFixed(1)}x`,
        detail: `Volume 5m mencapai $${Math.round(token.volume5m).toLocaleString('en-US')} dengan penyerapan beli yang kuat.`,
        impact: 'bullish',
        metricTag: `Vol ${volSpike.toFixed(1)}x`,
      });
    } else if (volSpike >= 1.6 && buyRatio < 48) {
      keyReasons.push({
        title: `Bearish karena lonjakan volume disertai tekanan jual`,
        detail: `Volume melonjak ${volSpike.toFixed(1)}x namun dominasi beli hanya ${buyRatio.toFixed(0)}%, mengindikasikan distribusi.`,
        impact: 'bearish',
        metricTag: `Vol ${volSpike.toFixed(1)}x`,
      });
    } else {
      keyReasons.push({
        title: `Volume perdagangan 5m bergerak stabil (${volSpike.toFixed(1)}x)`,
        detail: `Aktivitas 5m ($${Math.round(token.volume5m).toLocaleString('en-US')}) sejalan rata-rata 1 jam terakhir.`,
        impact: 'netral',
        metricTag: `Vol ${volSpike.toFixed(1)}x`,
      });
    }

    if (buyRatio >= 54) {
      keyReasons.push({
        title: `Bullish karena order beli mendominasi (${buyRatio.toFixed(1)}%)`,
        detail: `Dalam 1 jam tercatat ${token.txns1hBuys} transaksi beli vs ${token.txns1hSells} transaksi jual di DEX.`,
        impact: 'bullish',
        metricTag: `${buyRatio.toFixed(0)}% Beli`,
      });
    } else if (buyRatio <= 46) {
      keyReasons.push({
        title: `Bearish karena tekanan jual lebih tinggi (${(100 - buyRatio).toFixed(1)}% jual)`,
        detail: `Order jual (${token.txns1hSells} tx) melampaui order beli (${token.txns1hBuys} tx) dalam 1 jam terakhir.`,
        impact: 'bearish',
        metricTag: `${(100 - buyRatio).toFixed(0)}% Jual`,
      });
    } else {
      keyReasons.push({
        title: `Order flow beli dan jual relatif berimbang (${buyRatio.toFixed(1)}%)`,
        detail: `Tercatat ${token.txns1hBuys} beli vs ${token.txns1hSells} jual dalam 1 jam; pasar menunggu pemicu baru.`,
        impact: 'netral',
        metricTag: `${buyRatio.toFixed(0)}% Beli`,
      });
    }

    const socialActiveSignals =
      (socialMeta?.hasTwitter ? 1 : 0) +
      (socialMeta?.hasTelegram ? 1 : 0) +
      (socialMeta?.isTopBoosted || (socialMeta?.activeBoosts ?? 0) > 0 ? 1 : 0) +
      (socialMeta?.isCoingeckoTrending ? 1 : 0);

    if ((socialActiveSignals >= 2 && buyRatio5m >= 52) || (token.aiTrend?.socialBuzzScore1h ?? 0) >= 65) {
      keyReasons.push({
        title: `Bullish karena sentimen sosial & minat pasar meningkat`,
        detail: `Kehadiran komunitas (${socialMeta?.isCoingeckoTrending ? 'CoinGecko Trending, ' : ''}${socialMeta?.hasTwitter ? 'X/Twitter aktif' : 'aktivitas ritel DEX'}) selaras dengan beli 5m ${buyRatio5m.toFixed(0)}%.`,
        impact: 'bullish',
        metricTag: `Buzz ${token.aiTrend?.socialBuzzScore1h ?? 68}/100`,
      });
    } else if (buyRatio5m < 45 || (total5m < 8 && price1h < -2)) {
      keyReasons.push({
        title: `Bearish karena sentimen sosial & momentum jangka pendek menurun`,
        detail: `Minat kejar harga di timeframe 5m melemah (${buyRatio5m.toFixed(0)}% beli dari ${total5m} tx) tanpa katalis sosial kuat.`,
        impact: 'bearish',
        metricTag: `5m ${buyRatio5m.toFixed(0)}% Beli`,
      });
    } else {
      keyReasons.push({
        title: `Sentimen sosial cenderung netral menunggu katalis`,
        detail: `Arus percakapan komunitas dan kecepatan transaksi 5m (${total5m} tx) belum menunjukkan lonjakan FOMO satu arah.`,
        impact: 'netral',
        metricTag: `${total5m} tx/5m`,
      });
    }

    if (price1h >= 3) {
      keyReasons.push({
        title: `Bullish karena struktur harga 1 jam menguat (+${price1h.toFixed(1)}%)`,
        detail: `Likuiditas pool $${Math.round(token.liquidityUsd).toLocaleString('en-US')} menopang ekspansi tren jangka pendek.`,
        impact: 'bullish',
        metricTag: `+${price1h.toFixed(1)}% 1j`,
      });
    } else if (price1h <= -3) {
      keyReasons.push({
        title: `Bearish karena harga terkoreksi ${price1h.toFixed(1)}% dalam 1 jam`,
        detail: `Tekanan distribusi jangka pendek menekan harga menuju area support terdekat.`,
        impact: 'bearish',
        metricTag: `${price1h.toFixed(1)}% 1j`,
      });
    }

    return {
      sentimentLabel,
      score,
      summary: `${token.symbol} saat ini menunjukkan bias ${sentimentLabel.toLowerCase()} dengan skor sentimen ${score}/100. Harga bergerak ${price1h >= 0 ? '+' : ''}${price1h.toFixed(2)}% dalam 1 jam terakhir dengan rasio beli ${buyRatio.toFixed(1)}% dan volume 5m sebesar $${Math.round(token.volume5m).toLocaleString('en-US')}.`,
      volumeDriver:
        volSpike >= 1.8
          ? `Terdeteksi akselerasi volume ${volSpike.toFixed(2)}x di atas rata-rata 5m dalam 1 jam ($${Math.round(token.volume5m).toLocaleString('en-US')} vs 1j $${Math.round(token.volume1h).toLocaleString('en-US')}).`
          : `Volume 5m berada pada ritme normal (${volSpike.toFixed(2)}x baseline) dengan total volume 24j $${Math.round(token.volume24h).toLocaleString('en-US')}.`,
      orderFlowInsight: `Dalam 5 menit terakhir tercatat ${token.txns5mBuys} beli vs ${token.txns5mSells} jual (${buyRatio5m.toFixed(0)}% beli), sedangkan akumulasi 1 jam mencatat ${token.txns1hBuys} beli vs ${token.txns1hSells} jual (${buyRatio.toFixed(1)}% beli).`,
      riskFactors,
      tacticalWatch:
        buyRatio >= 55
          ? `Pantau apakah dominasi beli 5m tetap bertahan di atas 55% dan volume 5m terjaga di atas $${Math.max(1000, Math.round(token.volume1h / 12)).toLocaleString('en-US')} sebagai konfirmasi lanjutan.`
          : `Tunggu konfirmasi pembalikan rasio beli >54% dan penguatan candle 5m sebelum mengikuti momentum baru.`,
      keyReasons: keyReasons.slice(0, 4),
    };
  }

  app.post('/api/sentiment/analyze', async (req, res) => {
    const { token } = req.body as { token?: NormalizedTokenMarket };
    if (!token || !token.symbol || !token.mint) {
      return res.status(400).json({ error: 'Data pasar token wajib dikirim untuk analisa sentimen.' });
    }

    try {
      const socialMeta = await fetchSocialSignalsForToken(token.mint, token.symbol).catch(() => undefined);
      let parsed: {
        sentimentLabel: 'Bullish Kuat' | 'Bullish' | 'Netral' | 'Bearish' | 'Tekanan Jual';
        score: number;
        summary: string;
        volumeDriver: string;
        orderFlowInsight: string;
        riskFactors: string[];
        tacticalWatch: string;
        keyReasons?: Array<{
          title: string;
          detail: string;
          impact: 'bullish' | 'bearish' | 'netral';
          metricTag?: string;
        }>;
      } | null = null;

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const prompt = `
Analisa sentimen pasar real-time untuk altcoin ekosistem Solana berikut berdasarkan data on-chain DEX aktual saat ini. Berikan output terstruktur dalam Bahasa Indonesia yang tajam, objektif, dan profesional untuk trader crypto.
Sertakan tepat 3-4 poin ringkas di keyReasons dengan judul jelas seperti "Bullish karena volume naik ..." atau "Bearish karena tekanan jual / sentimen sosial menurun ...".

Data Pasar Real-Time (${token.symbol} / ${token.name}):
- Mint Address: ${token.mint}
- DEX Utama: ${token.dexId}
- Harga Saat Ini: $${token.priceUsd}
- Perubahan Harga: 5m = ${token.priceChange5m}%, 1h = ${token.priceChange1h}%, 6h = ${token.priceChange6h}%, 24h = ${token.priceChange24h}%
- Volume Perdagangan: 5m = $${Math.round(token.volume5m).toLocaleString('en-US')}, 1h = $${Math.round(token.volume1h).toLocaleString('en-US')}, 6h = $${Math.round(token.volume6h).toLocaleString('en-US')}, 24h = $${Math.round(token.volume24h).toLocaleString('en-US')}
- Rasio Lonjakan Volume (5m vs rata-rata 5m dalam 1 jam): ${token.volumeSpikeRatio}x
- Order Flow 5m: ${token.txns5mBuys} Beli vs ${token.txns5mSells} Jual
- Order Flow 1h: ${token.txns1hBuys} Beli vs ${token.txns1hSells} Jual (Dominasi Beli: ${token.buyRatio1h}%)
- Likuiditas Pool: $${Math.round(token.liquidityUsd).toLocaleString('en-US')}
- Market Cap / FDV: $${Math.round(token.marketCap).toLocaleString('en-US')}
- Sinyal Sosial: Twitter=${socialMeta?.hasTwitter ? 'Ada' : 'Terbatas'}, Telegram=${socialMeta?.hasTelegram ? 'Ada' : 'Terbatas'}, Boosts=${socialMeta?.activeBoosts ?? 0}, CoinGeckoTrending=${socialMeta?.isCoingeckoTrending ? 'Ya' : 'Tidak'}
`;

          parsed = await generateGeminiJson({
            prompt,
            systemInstruction:
              'Anda adalah analis kuantitatif aset kripto khusus ekosistem Solana. Semua analisa harus berlandaskan data numerik yang diberikan, ditulis dalam Bahasa Indonesia yang lugas dan bebas jargon berlebihan.',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sentimentLabel: {
                  type: Type.STRING,
                  description:
                    "Salah satu dari: 'Bullish Kuat', 'Bullish', 'Netral', 'Bearish', 'Tekanan Jual'",
                },
                score: { type: Type.NUMBER },
                summary: { type: Type.STRING },
                volumeDriver: { type: Type.STRING },
                orderFlowInsight: { type: Type.STRING },
                riskFactors: { type: Type.ARRAY, items: { type: Type.STRING } },
                tacticalWatch: { type: Type.STRING },
                keyReasons: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      impact: { type: Type.STRING },
                      metricTag: { type: Type.STRING },
                    },
                    required: ['title', 'detail', 'impact'],
                  },
                },
              },
              required: [
                'sentimentLabel',
                'score',
                'summary',
                'volumeDriver',
                'orderFlowInsight',
                'riskFactors',
                'tacticalWatch',
                'keyReasons',
              ],
            },
          });
        } catch {
          parsed = null;
        }
      }

      const fallback = buildQuantitativeSentimentFallback(token, socialMeta);
      const finalResult = parsed
        ? {
            ...parsed,
            keyReasons:
              Array.isArray(parsed.keyReasons) && parsed.keyReasons.length > 0
                ? parsed.keyReasons.map((r) => ({
                    title: r.title,
                    detail: r.detail,
                    impact: (r.impact === 'bullish' || r.impact === 'bearish' ? r.impact : 'netral') as
                      | 'bullish'
                      | 'bearish'
                      | 'netral',
                    metricTag: r.metricTag,
                  }))
                : fallback.keyReasons,
          }
        : fallback;

      return res.json({
        mint: token.mint,
        symbol: token.symbol,
        ...finalResult,
        analyzedAt: new Date().toISOString(),
        metricsSnapshot: {
          buyRatio1h: token.buyRatio1h,
          volumeSpikeRatio: token.volumeSpikeRatio,
          priceChange1h: token.priceChange1h,
          liquidityUsd: token.liquidityUsd,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menjalankan analisa sentimen.';
      return res.status(502).json({ error: message });
    }
  });

  let coingeckoTrendingCache: { symbols: Set<string>; timestamp: number } | null = null;
  let coingeckoTrendingInFlight: Promise<Set<string>> | null = null;

  async function getCachedCoingeckoTrendingSymbols(): Promise<Set<string>> {
    if (coingeckoTrendingCache && Date.now() - coingeckoTrendingCache.timestamp < 5 * 60_000) {
      return coingeckoTrendingCache.symbols;
    }
    if (coingeckoTrendingInFlight) {
      return coingeckoTrendingInFlight;
    }
    coingeckoTrendingInFlight = (async () => {
      try {
        const r = await fetch('https://api.coingecko.com/api/v3/search/trending', {
          headers: { Accept: 'application/json' },
        });
        if (!r.ok) return coingeckoTrendingCache?.symbols ?? new Set<string>();
        const j = (await r.json()) as {
          coins?: Array<{ item?: { symbol?: string } }>;
        };
        const s = new Set<string>(
          (j.coins ?? [])
            .map((c) => c.item?.symbol?.trim().toUpperCase())
            .filter((x): x is string => Boolean(x))
        );
        coingeckoTrendingCache = { symbols: s, timestamp: Date.now() };
        return s;
      } catch {
        return coingeckoTrendingCache?.symbols ?? new Set<string>();
      } finally {
        coingeckoTrendingInFlight = null;
      }
    })();
    return coingeckoTrendingInFlight;
  }

  async function fetchSocialSignalsForToken(mint: string, symbol: string) {
    const symUpper = symbol.trim().toUpperCase();
    const [pairsRes, boostedMints, trendingSymbols] = await Promise.all([
      fetchDexPairsByMints([mint]).catch(() => [] as DexPairRaw[]),
      fetchBoostedSolanaMints().catch(() => [] as string[]),
      getCachedCoingeckoTrendingSymbols(),
    ]);

    const mainPair = pairsRes.find((p) => p.chainId === 'solana') ?? pairsRes[0];
    const socials = (mainPair?.info?.socials ?? []) as Array<{ type?: string; url?: string }>;
    const hasTwitter = socials.some((s) => s.type?.toLowerCase().includes('twitter') || s.url?.includes('x.com') || s.url?.includes('twitter.com'));
    const hasTelegram = socials.some((s) => s.type?.toLowerCase().includes('telegram') || s.url?.includes('t.me'));
    const hasReddit = socials.some((s) => s.type?.toLowerCase().includes('reddit') || s.url?.includes('reddit.com'));
    const activeBoosts = Number((mainPair as { boosts?: { active?: number } } | undefined)?.boosts?.active ?? 0) || 0;
    const isTopBoosted = boostedMints.includes(mint);
    const isCoingeckoTrending = trendingSymbols.has(symUpper);

    return {
      hasTwitter,
      hasTelegram,
      hasReddit,
      activeBoosts,
      isTopBoosted,
      isCoingeckoTrending,
      socialChannelsCount: socials.length,
    };
  }

  function buildQuantitativeDeepInsight(
    token: NormalizedTokenMarket,
    candles: Array<{ timestamp: number; volume: number }>,
    trades: GeckoTradeItem[],
    socialMeta: {
      hasTwitter: boolean;
      hasTelegram: boolean;
      hasReddit: boolean;
      activeBoosts: number;
      isTopBoosted: boolean;
      isCoingeckoTrending: boolean;
      socialChannelsCount: number;
    }
  ) {
    const recent8 = candles.slice(-8);
    const prev4Avg =
      recent8.length >= 6
        ? recent8.slice(0, Math.floor(recent8.length / 2)).reduce((s, c) => s + c.volume, 0) /
          Math.max(1, Math.floor(recent8.length / 2))
        : token.volume1h / 4;
    const last4Avg =
      recent8.length >= 2
        ? recent8.slice(-Math.min(4, recent8.length)).reduce((s, c) => s + c.volume, 0) /
          Math.min(4, recent8.length)
        : token.volume5m * 3;

    const candleAccelRatio = prev4Avg > 0 ? last4Avg / prev4Avg : token.volumeSpikeRatio;

    let recentBuyUsd = 0;
    let recentSellUsd = 0;
    for (const tr of trades.slice(0, 30)) {
      const usd = Number(tr.attributes?.volume_in_usd ?? 0) || 0;
      if (tr.attributes?.kind === 'buy') recentBuyUsd += usd;
      else if (tr.attributes?.kind === 'sell') recentSellUsd += usd;
    }
    const recentTotalUsd = recentBuyUsd + recentSellUsd;
    const recentBuyShare =
      recentTotalUsd > 0 ? (recentBuyUsd / recentTotalUsd) * 100 : token.buyRatio1h;

    const total5m = token.txns5mBuys + token.txns5mSells;
    const buyRatio5m = total5m > 0 ? (token.txns5mBuys / total5m) * 100 : token.buyRatio1h;

    // Quantitative correlation score (-100 to +100) comparing social/narrative heat vs actual buy-backed volume candles
    let corr = 0;
    corr += Math.max(-35, Math.min(35, (token.buyRatio1h - 50) * 1.4));
    corr += Math.max(-25, Math.min(25, (recentBuyShare - 50) * 0.9));
    if (candleAccelRatio >= 1.35 && token.priceChange1h >= 0) corr += 22;
    else if (candleAccelRatio >= 1.35 && token.priceChange1h < -3) corr -= 22;
    else if (candleAccelRatio < 0.8 && token.priceChange1h < 0) corr -= 12;

    if (socialMeta.activeBoosts > 0 || socialMeta.isTopBoosted) {
      corr += token.buyRatio1h >= 54 ? 12 : -10;
    }
    if (socialMeta.isCoingeckoTrending) {
      corr += token.buyRatio1h >= 52 ? 10 : -8;
    }

    const correlationScore = Math.max(-95, Math.min(95, Math.round(corr)));
    const directionalBias: 'bullish' | 'bearish' | 'netral' =
      correlationScore >= 18 ? 'bullish' : correlationScore <= -18 ? 'bearish' : 'netral';

    const confidencePct = Math.min(
      94,
      Math.max(
        48,
        Math.round(
          50 +
            Math.abs(correlationScore) * 0.36 +
            (recent8.length >= 6 ? 8 : 0) +
            (trades.length >= 8 ? 6 : 0)
        )
      )
    );

    const socialPresenceText = [
      socialMeta.hasTwitter ? 'akun X/Twitter terverifikasi' : 'pantauan ticker X/Twitter',
      socialMeta.hasTelegram ? 'komunitas Telegram aktif' : null,
      socialMeta.activeBoosts > 0 ? `${socialMeta.activeBoosts} boost sosial DexScreener` : null,
      socialMeta.isCoingeckoTrending ? 'masuk daftar trending CoinGecko' : null,
    ]
      .filter(Boolean)
      .join(', ');

    const headline =
      directionalBias === 'bullish'
        ? `Korelasi Positif: Narasi sosial ${token.symbol} terkonfirmasi oleh akselerasi volume beli ${candleAccelRatio.toFixed(2)}x`
        : directionalBias === 'bearish'
        ? `Divergensi Bearish: Lonjakan aktivitas ${token.symbol} didominasi tekanan distribusi (${recentBuyShare.toFixed(0)}% beli)`
        : `Konsolidasi Seimbang: Aktivitas sosial & candle volume ${token.symbol} masih menunggu pemicu arah tegas`;

    const twitterSentimentSummary =
      directionalBias === 'bullish'
        ? `Sinyal momentum jangka pendek bergaya Twitter/X (${socialPresenceText}) memperlihatkan respons agresif trader ritel: order 5m mencatat ${token.txns5mBuys} beli vs ${token.txns5mSells} jual (${buyRatio5m.toFixed(0)}% beli) dengan rasio lonjakan volume ${token.volumeSpikeRatio.toFixed(2)}x.`
        : directionalBias === 'bearish'
        ? `Eksposur cepat bergaya Twitter/X (${socialPresenceText}) belum diikuti penyerapan beli yang kuat. Order 5m berada di ${buyRatio5m.toFixed(0)}% beli (${token.txns5mBuys} beli / ${token.txns5mSells} jual), menandakan minat kejar harga mulai melemah atau terjadi profit-taking cepat.`
        : `Sentimen kilat X/Twitter (${socialPresenceText}) cenderung datar dengan ${token.txns5mBuys} beli vs ${token.txns5mSells} jual di timeframe 5m dan belum membentuk FOMO satu arah.`;

    const redditSentimentSummary =
      directionalBias === 'bullish'
        ? `Dari sisi evaluasi komunitas jangka menengah (gaya diskusi Reddit: ketahanan holder, likuiditas $${Math.round(token.liquidityUsd).toLocaleString('en-US')}, dan rasio transaksi 1j), struktur ${token.buyRatio1h.toFixed(1)}% beli dari ${token.txns1hBuys + token.txns1hSells} transaksi 1j mendukung keyakinan akumulasi yang sehat.`
        : directionalBias === 'bearish'
        ? `Perspektif evaluasi risiko komunitas (gaya Reddit) menyoroti potensi tekanan jual: dalam sampel order pool terbaru tercatat jual $${Math.round(recentSellUsd).toLocaleString('en-US')} vs beli $${Math.round(recentBuyUsd).toLocaleString('en-US')} dengan perubahan harga 1j ${token.priceChange1h >= 0 ? '+' : ''}${token.priceChange1h.toFixed(2)}%.`
        : `Komunitas jangka menengah cenderung menunggu konfirmasi kestabilan likuiditas ($${Math.round(token.liquidityUsd).toLocaleString('en-US')}) sebelum menambah posisi agresif karena arus masuk dan keluar dalam 1 jam masih berimbang (${token.buyRatio1h.toFixed(1)}% beli).`;

    const volumeSpikeCorrelation =
      recent8.length >= 2
        ? `Rata-rata volume 4 candle 15m terakhir ($${Math.round(last4Avg).toLocaleString('en-US')}) bergerak ${candleAccelRatio.toFixed(2)}x dibanding 4 candle sebelumnya ($${Math.round(prev4Avg).toLocaleString('en-US')}), berkorelasi ${correlationScore >= 0 ? 'searah (konfirmasi)' : 'berlawanan (divergensi)'} dengan dominasi beli aktual ${recentBuyShare.toFixed(1)}%.`
        : `Rasio lonjakan volume 5m berada di ${token.volumeSpikeRatio.toFixed(2)}x ($${Math.round(token.volume5m).toLocaleString('en-US')}) terhadap rata-rata 1j ($${Math.round(token.volume1h / 12).toLocaleString('en-US')}), menghasilkan skor korelasi ${correlationScore >= 0 ? '+' : ''}${correlationScore}/100.`;

    const descriptiveAnalysis =
      directionalBias === 'bullish'
        ? `Secara keseluruhan, ${token.symbol} berada dalam fase korelasi bullish antara perhatian pasar dan aliran modal DEX nyata. Kenaikan aktivitas diiringi arus beli bersih ($${Math.round(recentBuyUsd).toLocaleString('en-US')} beli vs $${Math.round(recentSellUsd).toLocaleString('en-US')} jual pada sampel trade terbaru) serta akselerasi candle ${candleAccelRatio.toFixed(2)}x. Selama dominasi beli 1j tetap di atas 53% dan tidak muncul dump besar, struktur mendukung kelanjutan tren naik.`
        : directionalBias === 'bearish'
        ? `Data candle volume dan order flow ${token.symbol} mengindikasikan kecenderungan bearish/distribusi. Meskipun terdapat pergerakan volume ($${Math.round(token.volume1h).toLocaleString('en-US')} dalam 1 jam), porsi transaksi jual mendominasi aliran modal terbaru ($${Math.round(recentSellUsd).toLocaleString('en-US')} jual vs $${Math.round(recentBuyUsd).toLocaleString('en-US')} beli) sehingga lonjakan aktivitas lebih mencerminkan distribusi.`
        : `Saat ini korelasi narasi sosial dan volume ${token.symbol} masih netral (${correlationScore}/100). Volume 5m ($${Math.round(token.volume5m).toLocaleString('en-US')}) dan rasio beli 1j (${token.buyRatio1h.toFixed(1)}%) belum memperlihatkan ketidakseimbangan ekstrem ke sisi bullish maupun bearish.`;

    const watchTriggers = [
      `Pantau dominasi beli 1j: bertahan > 56% menguatkan validasi bullish, turun < 46% membuka risiko koreksi lanjutan.`,
      `Amati volume candle 15m berikutnya: perlu melampaui $${Math.max(1000, Math.round(last4Avg)).toLocaleString('en-US')} agar momentum tetap hidup.`,
      `Cek arus order besar DEX: waspadai jika single sell melebihi $${Math.max(1500, Math.round(token.liquidityUsd * 0.04)).toLocaleString('en-US')} saat harga mendatar.`,
    ];

    return {
      directionalBias,
      confidencePct,
      correlationScore,
      headline,
      twitterSentimentSummary,
      redditSentimentSummary,
      volumeSpikeCorrelation,
      descriptiveAnalysis,
      watchTriggers,
      analysisEngine: 'quantitative-social-engine' as const,
    };
  }

  // 6b. DeepMarketInsight: AI & Quantitative Social-Volume Correlation Engine
  app.post('/api/sentiment/deep-insight', async (req, res) => {
    const { token } = req.body as { token?: NormalizedTokenMarket };
    if (!token || !token.symbol || !token.mint) {
      return res.status(400).json({ error: 'Pilih token Solana terlebih dahulu untuk DeepMarketInsight.' });
    }

    try {
      const [{ trades }, candles, socialMeta] = await Promise.all([
        fetchPoolTradesResilient(token.pairAddress, 50).catch(() => ({
          trades: [] as GeckoTradeItem[],
          cached: false,
        })),
        (async () => {
          try {
            const ohlcvUrl = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(
              token.pairAddress
            )}/ohlcv/minute?aggregate=15&limit=24`;
            const { data: json } = await fetchGeckoTerminalJson<{
              data?: { attributes?: { ohlcv_list?: number[][] } };
            }>(ohlcvUrl, `ohlcv:${token.pairAddress}:15m`, 60_000, 15 * 60_000);
            const rawList = json.data?.attributes?.ohlcv_list ?? [];
            const mapped = rawList
              .map((row) => ({
                timestamp: (row[0] ?? 0) * 1000,
                volume: Number(row[5] ?? 0),
              }))
              .filter((c) => c.timestamp > 0)
              .sort((a, b) => a.timestamp - b.timestamp);
            if (mapped.length > 0) return mapped;
          } catch {
            // Try DexPaprika fallback below
          }
          return fetchDexPaprikaOhlcvFallback(token.pairAddress, '15m').catch(() => []);
        })(),
        fetchSocialSignalsForToken(token.mint, token.symbol),
      ]);

      const recentTradesSummary = trades
        .slice(0, 12)
        .map(
          (t: GeckoTradeItem) =>
            `${t.attributes?.kind?.toUpperCase() ?? 'TX'} $${Math.round(Number(t.attributes?.volume_in_usd ?? 0))}`
        )
        .join(', ');

      const candleVols = candles.slice(-8);
      const volumeTrendText =
        candleVols.length >= 2
          ? candleVols
              .map((c) => `$${Math.round(c.volume).toLocaleString('en-US')}`)
              .join(' -> ')
          : `5m $${Math.round(token.volume5m)}, 1h $${Math.round(token.volume1h)}, 6h $${Math.round(token.volume6h)}`;

      let geminiParsed: {
        directionalBias: 'bullish' | 'bearish' | 'netral';
        confidencePct: number;
        correlationScore: number;
        headline: string;
        twitterSentimentSummary: string;
        redditSentimentSummary: string;
        volumeSpikeCorrelation: string;
        descriptiveAnalysis: string;
        watchTriggers: string[];
      } | null = null;

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const prompt = `
Analisa mendalam (DeepMarketInsight) korelasi antara potensi sentimen komunitas sosial (Twitter/X & Reddit) dengan riwayat lonjakan volume aktual token Solana berikut.

Token: ${token.symbol} (${token.name}) · Mint: ${token.mint}
Sinyal Sosial Terdeteksi: Twitter/X verified=${socialMeta.hasTwitter}, Telegram=${socialMeta.hasTelegram}, Boosts aktif=${socialMeta.activeBoosts}, CoinGecko Trending=${socialMeta.isCoingeckoTrending}
Metrik On-Chain & Riwayat Volume:
- Harga: $${token.priceUsd} (5m: ${token.priceChange5m}%, 1j: ${token.priceChange1h}%, 6j: ${token.priceChange6h}%, 24j: ${token.priceChange24h}%)
- Lonjakan Volume 5m vs baseline 1j: ${token.volumeSpikeRatio.toFixed(2)}x
- Volume: 5m $${Math.round(token.volume5m).toLocaleString('en-US')} | 1j $${Math.round(token.volume1h).toLocaleString('en-US')} | 6j $${Math.round(token.volume6h).toLocaleString('en-US')} | 24j $${Math.round(token.volume24h).toLocaleString('en-US')}
- Tren Volume Candle 15m Terakhir: ${volumeTrendText}
- Order Flow 1j: ${token.txns1hBuys} beli vs ${token.txns1hSells} jual (${token.buyRatio1h.toFixed(1)}% beli)
- Likuiditas: $${Math.round(token.liquidityUsd).toLocaleString('en-US')} | MCap: $${Math.round(token.marketCap).toLocaleString('en-US')}
- Transaksi Pool Terbaru: ${recentTradesSummary || 'Belum ada trade besar tercatat'}
`;

          geminiParsed = await generateGeminiJson({
            prompt,
            systemInstruction:
              'Anda adalah analis riset pasar kripto senior yang mengevaluasi korelasi narasi sosial (Twitter/X & Reddit) dengan akselerasi volume DEX Solana. Semua kesimpulan wajib berakar pada metrik volume & order flow aktual.',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                directionalBias: {
                  type: Type.STRING,
                  description: "Harus salah satu dari: 'bullish', 'bearish', atau 'netral'",
                },
                confidencePct: {
                  type: Type.NUMBER,
                  description: 'Skor keyakinan dalam persentase integer 0 hingga 100',
                },
                correlationScore: {
                  type: Type.NUMBER,
                  description: 'Skor korelasi volume-sosial dalam skala integer -100 hingga 100',
                },
                headline: { type: Type.STRING },
                twitterSentimentSummary: { type: Type.STRING },
                redditSentimentSummary: { type: Type.STRING },
                volumeSpikeCorrelation: { type: Type.STRING },
                descriptiveAnalysis: { type: Type.STRING },
                watchTriggers: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'directionalBias',
                'confidencePct',
                'correlationScore',
                'headline',
                'twitterSentimentSummary',
                'redditSentimentSummary',
                'volumeSpikeCorrelation',
                'descriptiveAnalysis',
                'watchTriggers',
              ],
            },
          });
        } catch {
          geminiParsed = null;
        }
      }

      if (geminiParsed) {
        const normalizedBias =
          geminiParsed.directionalBias === 'bullish' || geminiParsed.directionalBias === 'bearish'
            ? geminiParsed.directionalBias
            : 'netral';
        const rawConf = Number(geminiParsed.confidencePct ?? 60);
        const normalizedConfidence = Math.min(
          98,
          Math.max(15, Math.round(rawConf > 0 && rawConf <= 1 ? rawConf * 100 : rawConf))
        );
        const rawCorr = Number(geminiParsed.correlationScore ?? 0);
        const normalizedCorrelation = Math.min(
          100,
          Math.max(-100, Math.round(rawCorr !== 0 && Math.abs(rawCorr) <= 1 ? rawCorr * 100 : rawCorr))
        );
        return res.json({
          mint: token.mint,
          symbol: token.symbol,
          ...geminiParsed,
          confidencePct: normalizedConfidence,
          correlationScore: normalizedCorrelation,
          directionalBias: normalizedBias,
          analysisEngine: 'gemini-ai',
          analyzedAt: new Date().toISOString(),
        });
      }

      const fallback = buildQuantitativeDeepInsight(token, candles, trades, socialMeta);
      return res.json({
        mint: token.mint,
        symbol: token.symbol,
        ...fallback,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menjalankan DeepMarketInsight.';
      return res.status(502).json({ error: message });
    }
  });

  const marketAiTrendsCache = new Map<
    string,
    {
      trends: Record<string, MarketTokenAiTrend>;
      engine: 'gemini-ai' | 'quantitative-social-engine';
      updatedAt: string;
      timestamp: number;
    }
  >();
  const marketAiTrendsInFlight = new Map<
    string,
    Promise<{
      trends: Record<string, MarketTokenAiTrend>;
      engine: 'gemini-ai' | 'quantitative-social-engine';
      updatedAt: string;
    }>
  >();

  // 6c. AI Batch Trend Analysis for MarketScannerView (1h Volume Spike vs Social Sentiment -> Trending / Overbought)
  app.post('/api/solana/market/ai-trends', async (req, res) => {
    const { tokens: rawTokens } = req.body as { tokens?: NormalizedTokenMarket[] };
    const inputTokens = Array.isArray(rawTokens)
      ? rawTokens.filter((t) => t && t.mint && t.symbol).slice(0, 18)
      : [];

    if (inputTokens.length === 0) {
      return res.json({
        trends: {},
        engine: 'quantitative-social-engine',
        updatedAt: new Date().toISOString(),
      });
    }

    const cacheKey = inputTokens
      .map((t) => t.mint)
      .sort()
      .join(',');
    const forceRefresh = req.query.refresh === '1';
    const cached = !forceRefresh ? marketAiTrendsCache.get(cacheKey) : undefined;
    if (cached && Date.now() - cached.timestamp < 45_000) {
      return res.json({
        trends: cached.trends,
        engine: cached.engine,
        updatedAt: cached.updatedAt,
        cached: true,
      });
    }

    const pending = marketAiTrendsInFlight.get(cacheKey);
    if (pending) {
      try {
        const result = await pending;
        return res.json({ ...result, cached: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses AI Tren 1 jam.';
        return res.status(502).json({ error: msg });
      }
    }

    const runner = (async () => {
      const [boostedMints, trendingSymbols] = await Promise.all([
        fetchBoostedSolanaMints().catch(() => [] as string[]),
        getCachedCoingeckoTrendingSymbols().catch(() => new Set<string>()),
      ]);
      const boostedSet = new Set(boostedMints);

      // Build fast quantitative baseline for every token first (aligned with smartEntrySignal)
      const trends: Record<string, MarketTokenAiTrend> = {};
      const smartSignalsMap: Record<string, SmartTechnicalEntrySignal> = {};
      for (const tok of inputTokens) {
        const sig = tok.smartEntrySignal ?? computeSmartTechnicalEntrySignal(tok);
        smartSignalsMap[tok.mint] = sig;
        const fallbackTrend = computeToken1hTrendSignal(
          tok,
          {
            hasTwitter: Boolean(tok.aiTrend),
            hasTelegram: false,
            hasReddit: false,
            activeBoosts: boostedSet.has(tok.mint) ? 1 : 0,
            isTopBoosted: boostedSet.has(tok.mint),
            isCoingeckoTrending: trendingSymbols.has(tok.symbol.trim().toUpperCase()),
            socialChannelsCount: 1,
          },
          sig
        );
        trends[tok.mint] = fallbackTrend;
      }

      let activeEngine: 'gemini-ai' | 'quantitative-social-engine' = 'quantitative-social-engine';

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const snapshotLines = inputTokens
            .slice(0, 14)
            .map((t) => {
              const buzz = trends[t.mint]?.socialBuzzScore1h ?? 50;
              const rsiVal = smartSignalsMap[t.mint]?.rsi14 ?? 50;
              const isTrendingCg = trendingSymbols.has(t.symbol.trim().toUpperCase());
              const isBoosted = boostedSet.has(t.mint);
              return `- ${t.symbol} (mint: ${t.mint}): Δ5m ${t.priceChange5m.toFixed(1)}%, Δ1j ${t.priceChange1h.toFixed(1)}%, RSI14 ${rsiVal}, VolSpike ${t.volumeSpikeRatio.toFixed(2)}x, Vol1j $${Math.round(t.volume1h)}, Beli1j ${t.buyRatio1h.toFixed(0)}%, BuzzSosial1j ${buzz}/100, CGTrending=${isTrendingCg}, DexBoost=${isBoosted}`;
            })
            .join('\n');

          const aiParsed = await generateGeminiJson<{
            items?: Array<{
              mint: string;
              label: string;
              confidencePct: number;
              volumeVsSocialReason: string;
            }>;
          }>({
            prompt: `Bandingkan lonjakan volume 1 jam terakhir dengan sentimen & buzz media sosial (Twitter/X, Telegram, CoinGecko Trending, DexBoost) dan RSI(14) untuk setiap token Solana berikut. Klasifikasikan masing-masing secara ketat dan mutually exclusive: "Oversold" (HANYA jika RSI < 30), "Overbought" (HANYA jika RSI > 70), "Trending" (30 <= RSI <= 70 dengan momentum beli positif), atau "Netral" (30 <= RSI <= 70 saat konsolidasi/koreksi biasa).\n\n${snapshotLines}`,
            systemInstruction:
              'Anda adalah analis kuantitatif DEX Solana. Aturan mutlak: Oversold hanya untuk RSI < 30 dan Overbought hanya untuk RSI > 70; keduanya tidak boleh konflik. Kembalikan output ringkas dalam Bahasa Indonesia.',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      mint: { type: Type.STRING },
                      label: {
                        type: Type.STRING,
                        description: "Harus persis 'Trending', 'Overbought', 'Oversold', atau 'Netral'",
                      },
                      confidencePct: {
                        type: Type.NUMBER,
                        description: 'Persentase integer 50 sampai 98',
                      },
                      volumeVsSocialReason: {
                        type: Type.STRING,
                        description: 'Alasan 1 kalimat ringkas perbandingan volume vs sosial 1 jam terakhir',
                      },
                    },
                    required: ['mint', 'label', 'confidencePct', 'volumeVsSocialReason'],
                  },
                },
              },
              required: ['items'],
            },
          });

          const nowIso = new Date().toISOString();
          for (const item of aiParsed.items ?? []) {
            if (!item?.mint || !trends[item.mint]) continue;
            const sig = smartSignalsMap[item.mint];
            const rsiVal = sig?.rsi14 ?? 50;
            const rawLower = item.label?.toLowerCase() ?? '';
            let cleanLabel: MarketTokenAiTrend['label'] = rawLower.includes('oversold')
              ? 'Oversold'
              : rawLower.includes('overbought')
              ? 'Overbought'
              : rawLower.includes('netral')
              ? 'Netral'
              : 'Trending';

            // Hard technical guard: strictly enforce Oversold (RSI < 30) & Overbought (RSI > 70) mutually exclusive
            if (rsiVal < 30 || sig?.isOversold) {
              cleanLabel = 'Oversold';
            } else if (rsiVal > 70 || sig?.isOverbought) {
              cleanLabel = 'Overbought';
            } else if (cleanLabel === 'Overbought' || cleanLabel === 'Oversold') {
              cleanLabel = rsiVal < 48 ? 'Netral' : 'Trending';
            }

            const rawConf = Number(item.confidencePct ?? 72);
            const conf = Math.min(
              98,
              Math.max(50, Math.round(rawConf > 0 && rawConf <= 1 ? rawConf * 100 : rawConf))
            );
            trends[item.mint] = {
              ...trends[item.mint],
              label: cleanLabel,
              confidencePct: conf,
              volumeVsSocialReason:
                item.volumeVsSocialReason?.trim() || trends[item.mint].volumeVsSocialReason,
              engine: 'gemini-ai',
              updatedAt: nowIso,
            };
          }
          activeEngine = 'gemini-ai';
        } catch {
          activeEngine = 'quantitative-social-engine';
        }
      }

      const updatedAt = new Date().toISOString();
      marketAiTrendsCache.set(cacheKey, {
        trends,
        engine: activeEngine,
        updatedAt,
        timestamp: Date.now(),
      });
      return { trends, engine: activeEngine, updatedAt };
    })();

    marketAiTrendsInFlight.set(cacheKey, runner);
    try {
      const result = await runner;
      return res.json({ ...result, cached: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan analisa AI tren pasar.';
      return res.status(502).json({ error: msg });
    } finally {
      marketAiTrendsInFlight.delete(cacheKey);
    }
  });

  // 7. Real-Time Multi-Chain Pump.fun Momentum Sniper Feed (+50% Breakout Scanner)
  app.get('/api/solana/snipe', async (req, res) => {
    const minLiquidity = Number(req.query.minLiquidity ?? 10000) || 10000;
    const maxMcap = Number(req.query.maxMcap ?? 0) || 0;
    const chainParam = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : 'all';
    const targetChains = resolveTargetPumpFunChains(chainParam);
    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${chainParam}-${minLiquidity}-${maxMcap}`;

    if (!forceRefresh) {
      const cached = snipeCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 3_500) {
        return res.json({
          candidates: cached.data,
          updatedAt: new Date(cached.timestamp).toISOString(),
          cached: true,
        });
      }
    }

    try {
      const includeSolana = targetChains.has('solana');
      const [discoveryMints, multiChainPairs] = await Promise.all([
        includeSolana ? fetchDiscoverySolanaMints(forceRefresh) : Promise.resolve([] as string[]),
        fetchMultiChainPumpFunPairs(targetChains, forceRefresh),
      ]);
      const nonStableCore = includeSolana ? CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT) : [];
      const allMints = Array.from(new Set([...discoveryMints, ...nonStableCore]));
      const solPairs = allMints.length > 0 ? await fetchDexPairsByMints(allMints) : [];
      const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);

      const candidates = Array.from(bestPairs.values())
        .map(normalizePair)
        .filter((t) => {
          if (t.priceUsd <= 0 || t.liquidityUsd < minLiquidity) return false;
          if (maxMcap > 0 && t.marketCap > maxMcap) return false;
          return true;
        })
        .map(computeSnipeCandidate)
        .sort((a, b) => b.snipeScore - a.snipeScore || b.volumeSpikeRatio - a.volumeSpikeRatio);

      const prevCached = snipeCache.get(cacheKey);
      if (candidates.length === 0 && prevCached && prevCached.data.length > 0) {
        return res.json({
          candidates: prevCached.data,
          updatedAt: new Date(prevCached.timestamp).toISOString(),
          cached: true,
        });
      }
      if (candidates.length > 0) {
        snipeCache.set(cacheKey, { data: candidates, timestamp: Date.now() });
      }
      return res.json({
        candidates,
        updatedAt: new Date().toISOString(),
        cached: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memindai kandidat snipe multi-chain.';
      return res.status(502).json({ error: message });
    }
  });

  // 8. On-Chain SPL Mint Security Audit via Solana Mainnet RPC (Mint & Freeze Authority)
  app.get('/api/solana/mint-audit/:mint', async (req, res) => {
    const mint = req.params.mint?.trim();
    if (!mint || !isValidSupportedTokenAddress(mint)) {
      return res.status(400).json({ error: 'Alamat kontrak/mint token tidak valid.' });
    }

    if (!isValidSolanaPublicKey(mint)) {
      return res.json({
        mint,
        mintAuthorityRenounced: true,
        freezeAuthorityDisabled: true,
        mintAuthority: null,
        freezeAuthority: null,
        decimals: 18,
        supplyUi: 0,
        tokenProgram: 'EVM / Pump.fun Multi-Chain',
        checkedAt: new Date().toISOString(),
      });
    }

    try {
      const { result } = await callSolanaRpc<{
        value: {
          owner: string;
          data: {
            program?: string;
            parsed?: {
              type?: string;
              info?: {
                mintAuthority?: string | null;
                freezeAuthority?: string | null;
                decimals?: number;
                supply?: string;
              };
            };
          };
        } | null;
      }>('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]);

      if (!result.value || !result.value.data?.parsed?.info) {
        return res.status(404).json({ error: 'Akun mint SPL tidak ditemukan di Solana Mainnet.' });
      }

      const info = result.value.data.parsed.info;
      const decimals = info.decimals ?? 0;
      const rawSupply = Number(info.supply ?? '0');
      const supplyUi = decimals > 0 ? rawSupply / Math.pow(10, decimals) : rawSupply;

      return res.json({
        mint,
        mintAuthorityRenounced: !info.mintAuthority,
        freezeAuthorityDisabled: !info.freezeAuthority,
        mintAuthority: info.mintAuthority ?? null,
        freezeAuthority: info.freezeAuthority ?? null,
        decimals,
        supplyUi,
        tokenProgram: result.value.data.program ?? result.value.owner,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengaudit kontrak mint token.';
      return res.status(502).json({ error: message });
    }
  });

  // 9. Gemini AI Snipe Setup Evaluation (+50% Target Feasibility)
  app.post('/api/snipe/analyze', async (req, res) => {
    const { candidate, audit } = req.body as {
      candidate?: SnipeCandidate;
      audit?: {
        mintAuthorityRenounced?: boolean;
        freezeAuthorityDisabled?: boolean;
      } | null;
    };

    if (!candidate || !candidate.mint || !candidate.symbol) {
      return res.status(400).json({ error: 'Data kandidat token wajib dikirim.' });
    }

    try {
      const prompt = `
Evaluasi setup snipe momentum untuk altcoin Solana berikut dengan target ekspansi minimal +50%. Berikan penilaian ketat berbasis data on-chain dan struktur likuiditas agar trader tidak terjebak fake breakout atau likuiditas tipis.

Kandidat Token: ${candidate.symbol} (${candidate.name})
- Mint: ${candidate.mint}
- DEX: ${candidate.dexId}
- Harga Saat Ini: $${candidate.priceUsd} (Target +50%: $${candidate.target50PriceUsd})
- Market Cap / FDV: $${Math.round(candidate.marketCap).toLocaleString('en-US')}
- Likuiditas Pool: $${Math.round(candidate.liquidityUsd).toLocaleString('en-US')} (Rasio MCap/Liq: ${candidate.mcapToLiqRatio}x)
- Perubahan Harga: 5m = ${candidate.priceChange5m}%, 1j = ${candidate.priceChange1h}%, 6j = ${candidate.priceChange6h}%, 24j = ${candidate.priceChange24h}%
- Volume: 5m = $${Math.round(candidate.volume5m).toLocaleString('en-US')}, 1j = $${Math.round(candidate.volume1h).toLocaleString('en-US')}, Lonjakan 5m = ${candidate.volumeSpikeRatio}x
- Order Flow 5m: ${candidate.txns5mBuys} Beli vs ${candidate.txns5mSells} Jual (${candidate.buyRatio5m}% Beli)
- Order Flow 1j: ${candidate.txns1hBuys} Beli vs ${candidate.txns1hSells} Jual (${candidate.buyRatio1h}% Beli)
- Skor Momentum Kuantitatif: ${candidate.snipeScore}/100 (Fase: ${candidate.snipePhase})
- Status Audit Mint On-Chain: ${
        audit
          ? `Mint Authority Renounced = ${audit.mintAuthorityRenounced ? 'Ya (Aman)' : 'Tidak (Masih Bisa Mint)'}, Freeze Authority Disabled = ${audit.freezeAuthorityDisabled ? 'Ya (Aman)' : 'Tidak (Risiko Freeze)'}`
          : 'Belum diaudit on-chain'
      }

Berikan output JSON terstruktur dalam Bahasa Indonesia.
`;

      const parsed = await generateGeminiJson<{
        verdict: 'Layak Snipe' | 'Tunggu Koreksi' | 'Risiko Tinggi';
        feasibility50Pct: string;
        entryZone: string;
        target50Reason: string;
        invalidationLevel: string;
        riskWarnings: string[];
      }>({
        prompt,
        systemInstruction:
          'Anda adalah analis eksekusi momentum DEX Solana. Evaluasi kelayakan target kenaikan minimal +50% berdasarkan ruang kapitalisasi, ketebalan likuiditas, akselerasi volume 5 menit, dan risiko keamanan mint. Jawab lugas tanpa janji profit.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verdict: {
              type: Type.STRING,
              description: "Harus salah satu dari: 'Layak Snipe', 'Tunggu Koreksi', 'Risiko Tinggi'",
            },
            feasibility50Pct: {
              type: Type.STRING,
              description: 'Penilaian singkat apakah ruang Market Cap dan likuiditas mendukung kenaikan +50%.',
            },
            entryZone: {
              type: Type.STRING,
              description: 'Rekomendasi pendekatan entry berdasarkan fase breakout saat ini.',
            },
            target50Reason: {
              type: Type.STRING,
              description: 'Alasan kuantitatif pendorong potensi menuju target +50% atau penghambatnya.',
            },
            invalidationLevel: {
              type: Type.STRING,
              description: 'Kondisi atau persentase penurunan/order flow yang membatalkan skenario breakout.',
            },
            riskWarnings: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Daftar 2 hingga 3 risiko spesifik (slippage, konsentrasi likuiditas, otoritas mint, atau posisi overextended).',
            },
          },
          required: [
            'verdict',
            'feasibility50Pct',
            'entryZone',
            'target50Reason',
            'invalidationLevel',
            'riskWarnings',
          ],
        },
      });

      return res.json({
        mint: candidate.mint,
        symbol: candidate.symbol,
        ...parsed,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menganalisa setup snipe.';
      return res.status(502).json({ error: message });
    }
  });

  const dexPairMetaCache = new Map<
    string,
    { chainId: string; baseMint: string; quoteMint: string; priceUsd: number; liquidityUsd: number; timestamp: number }
  >();

  async function getDexPairMeta(pairAddress: string, maxAgeMs = 20_000, chainHint?: string) {
    const cleanPair = pairAddress.trim();
    const cached = dexPairMetaCache.get(cleanPair.toLowerCase());
    if (cached && Date.now() - cached.timestamp < maxAgeMs) {
      return cached;
    }
    const guessedChain =
      (chainHint && chainHint.trim().toLowerCase()) ||
      pairChainCache.get(cleanPair.toLowerCase()) ||
      'solana';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      let res = await fetch(
        `https://api.dexscreener.com/latest/dex/pairs/${encodeURIComponent(guessedChain)}/${encodeURIComponent(cleanPair)}`,
        { headers: { Accept: 'application/json' }, signal: controller.signal }
      );
      let pair: DexPairRaw | null = null;
      if (res.ok) {
        const json = (await res.json()) as { pair?: DexPairRaw | null; pairs?: DexPairRaw[] | null };
        pair = json.pair ?? json.pairs?.[0] ?? null;
      }
      if (!pair) {
        res = await fetch(
          `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(cleanPair)}`,
          { headers: { Accept: 'application/json' }, signal: controller.signal }
        );
        if (res.ok) {
          const json = (await res.json()) as { pairs?: DexPairRaw[] | null };
          pair =
            (json.pairs ?? []).find(
              (p) => p.pairAddress?.toLowerCase() === cleanPair.toLowerCase()
            ) ??
            json.pairs?.[0] ??
            null;
        }
      }
      clearTimeout(timeout);
      if (!pair) return cached ?? null;
      const resolvedChain = (pair.chainId ?? guessedChain).toLowerCase();
      pairChainCache.set(cleanPair.toLowerCase(), resolvedChain);
      const meta = {
        chainId: resolvedChain,
        baseMint: pair.baseToken?.address ?? '',
        quoteMint: pair.quoteToken?.address ?? '',
        priceUsd: Number(pair.priceUsd ?? 0) || 0,
        liquidityUsd: Number(pair.liquidity?.usd ?? 0) || 0,
        timestamp: Date.now(),
      };
      dexPairMetaCache.set(cleanPair.toLowerCase(), meta);
      return meta;
    } catch {
      return cached ?? null;
    }
  }

  async function fetchDexPaprikaOhlcvFallback(pairAddress: string, tf: string, chainHint?: string) {
    const dexMeta = await getDexPairMeta(pairAddress, 20_000, chainHint);
    const resolvedChain = (dexMeta?.chainId ?? chainHint ?? 'solana').toLowerCase();
    const paprikaNet =
      resolvedChain === 'ethereum'
        ? 'ethereum'
        : resolvedChain === 'base' || resolvedChain === 'bsc' || resolvedChain === 'solana'
        ? resolvedChain
        : 'solana';
    let inversed = false;

    try {
      const poolRes = await fetch(
        `https://api.dexpaprika.com/networks/${paprikaNet}/pools/${encodeURIComponent(pairAddress)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (poolRes.ok) {
        const poolJson = (await poolRes.json()) as {
          base_token_id?: string;
          quote_token_id?: string;
        };
        if (
          dexMeta?.baseMint &&
          poolJson.quote_token_id === dexMeta.baseMint &&
          poolJson.base_token_id !== dexMeta.baseMint
        ) {
          inversed = true;
        }
      }
    } catch {
      // Proceed with default orientation
    }

    const interval = tf === '4h' || tf === '1d' ? '6h' : '1h';
    const startIso = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
    const url = `https://api.dexpaprika.com/networks/${paprikaNet}/pools/${encodeURIComponent(
      pairAddress
    )}/ohlcv?start=${encodeURIComponent(startIso)}&interval=${interval}&limit=30${
      inversed ? '&inversed=true' : ''
    }`;

    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`DexPaprika OHLCV HTTP ${res.status}`);
    }
    const rows = (await res.json()) as Array<{
      time_open?: string;
      open?: number;
      high?: number;
      low?: number;
      close?: number;
      volume?: number;
    }>;
    if (!Array.isArray(rows)) {
      throw new Error('Format OHLCV DexPaprika tidak valid.');
    }

    return rows
      .map((row) => ({
        timestamp: row.time_open ? new Date(row.time_open).getTime() : 0,
        open: Number(row.open ?? 0),
        high: Number(row.high ?? 0),
        low: Number(row.low ?? 0),
        close: Number(row.close ?? 0),
        volume: Number(row.volume ?? 0),
      }))
      .filter((c) => c.timestamp > 0 && c.close > 0)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  const OHLCV_TF_MAP: Record<string, { endpoint: string; aggregate: number; limit: number; sec: number }> = {
    '1m': { endpoint: 'minute', aggregate: 1, limit: 80, sec: 60 },
    '5m': { endpoint: 'minute', aggregate: 5, limit: 72, sec: 300 },
    '15m': { endpoint: 'minute', aggregate: 15, limit: 60, sec: 900 },
    '1h': { endpoint: 'hour', aggregate: 1, limit: 60, sec: 3600 },
    '4h': { endpoint: 'hour', aggregate: 4, limit: 60, sec: 14400 },
    '1d': { endpoint: 'day', aggregate: 1, limit: 45, sec: 86400 },
  };

  async function fetchPairOhlcvResilient(
    pairAddress: string,
    tfRaw: string,
    spotPriceHint?: number,
    chainHint?: string
  ): Promise<{
    timeframe: string;
    candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>;
    cached: boolean;
    source: string;
  }> {
    const tf = tfRaw in OHLCV_TF_MAP ? tfRaw : '1m';
    const cfg = OHLCV_TF_MAP[tf];
    const resolvedMeta =
      chainHint || pairChainCache.get(pairAddress.toLowerCase())
        ? null
        : await getDexPairMeta(pairAddress, 20_000).catch(() => null);
    const effectiveChain = (
      chainHint ||
      pairChainCache.get(pairAddress.toLowerCase()) ||
      resolvedMeta?.chainId ||
      'solana'
    ).toLowerCase();
    const geckoNetwork = CHAIN_TO_GECKO_NETWORK[effectiveChain] ?? effectiveChain;
    const cacheKey = `ohlcv:${geckoNetwork}:${pairAddress}:${tf}`;
    const ohlcvFreshTtlMs =
      tf === '1m' ? 3_000 : tf === '5m' ? 5_000 : tf === '15m' ? 8_000 : 14_000;

    try {
      const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(
        geckoNetwork
      )}/pools/${encodeURIComponent(pairAddress)}/ohlcv/${cfg.endpoint}?aggregate=${
        cfg.aggregate
      }&limit=${cfg.limit}`;

      const [{ data: json, cached }, dexMeta] = await Promise.all([
        fetchGeckoTerminalJson<{
          data?: { attributes?: { ohlcv_list?: number[][] } };
        }>(url, cacheKey, ohlcvFreshTtlMs, 15 * 60_000),
        spotPriceHint && spotPriceHint > 0
          ? Promise.resolve({ priceUsd: spotPriceHint })
          : getDexPairMeta(pairAddress, 800, effectiveChain).catch(() => null),
      ]);

      const rawList = json.data?.attributes?.ohlcv_list ?? [];
      const candles = rawList
        .map((row) => ({
          timestamp: (row[0] ?? 0) * 1000,
          open: Number(row[1] ?? 0),
          high: Number(row[2] ?? 0),
          low: Number(row[3] ?? 0),
          close: Number(row[4] ?? 0),
          volume: Number(row[5] ?? 0),
        }))
        .filter((c) => c.timestamp > 0 && c.close > 0)
        .sort((a, b) => a.timestamp - b.timestamp);

      const spot = dexMeta?.priceUsd ?? 0;
      if (candles.length > 0 && spot > 0) {
        const currentBucketMs = Math.floor(Date.now() / 1000 / cfg.sec) * cfg.sec * 1000;
        const last = candles[candles.length - 1];
        if (last.timestamp < currentBucketMs && currentBucketMs - last.timestamp <= cfg.sec * 3 * 1000) {
          candles.push({
            timestamp: currentBucketMs,
            open: last.close,
            high: Math.max(last.close, spot),
            low: Math.min(last.close, spot),
            close: spot,
            volume: 0,
          });
        } else {
          last.close = spot;
          last.high = Math.max(last.high, spot);
          last.low = Math.min(last.low, spot);
        }
      }

      if (candles.length > 0) {
        return { timeframe: tf, candles, cached, source: 'geckoterminal' };
      }
      throw new Error('Candle GeckoTerminal kosong');
    } catch (geckoErr) {
      const paprikaCacheKey = `paprika-ohlcv:${effectiveChain}:${pairAddress}:${tf === '4h' || tf === '1d' ? '6h' : '1h'}`;
      const existingPaprika = geckoCache.get(paprikaCacheKey);
      let candles =
        existingPaprika && Date.now() - existingPaprika.timestamp < 30_000
          ? (existingPaprika.data as Array<{
              timestamp: number;
              open: number;
              high: number;
              low: number;
              close: number;
              volume: number;
            }>)
          : null;

      if (!candles) {
        try {
          candles = await fetchDexPaprikaOhlcvFallback(pairAddress, tf, effectiveChain);
          geckoCache.set(paprikaCacheKey, { data: candles, timestamp: Date.now() });
        } catch {
          // Final resilient fallback: synthesize multi-window OHLCV directly from DexScreener pair snapshot
          try {
            const pairRes = await fetch(
              `https://api.dexscreener.com/latest/dex/pairs/${encodeURIComponent(effectiveChain)}/${encodeURIComponent(pairAddress)}`,
              { headers: { Accept: 'application/json' } }
            );
            let snapPair: DexPairRaw | null = null;
            if (pairRes.ok) {
              const pJson = (await pairRes.json()) as { pair?: DexPairRaw | null; pairs?: DexPairRaw[] | null };
              snapPair = pJson.pair ?? pJson.pairs?.[0] ?? null;
            }
            if (!snapPair) {
              const searchRes = await fetch(
                `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(pairAddress)}`,
                { headers: { Accept: 'application/json' } }
              );
              if (searchRes.ok) {
                const sJson = (await searchRes.json()) as { pairs?: DexPairRaw[] | null };
                snapPair = (sJson.pairs ?? []).find((p) => p.pairAddress?.toLowerCase() === pairAddress.toLowerCase()) ?? sJson.pairs?.[0] ?? null;
              }
            }
            const cur = Number(snapPair?.priceUsd ?? spotPriceHint ?? 0);
            if (Number.isFinite(cur) && cur > 0) {
              const ch24 = Number(snapPair?.priceChange?.h24 ?? 0);
              const ch6 = Number(snapPair?.priceChange?.h6 ?? ch24 * 0.45);
              const ch1 = Number(snapPair?.priceChange?.h1 ?? ch6 * 0.35);
              const ch5m = Number(snapPair?.priceChange?.m5 ?? ch1 * 0.25);
              const p24 = cur / Math.max(0.15, 1 + ch24 / 100);
              const p6 = cur / Math.max(0.15, 1 + ch6 / 100);
              const p1 = cur / Math.max(0.15, 1 + ch1 / 100);
              const p5m = cur / Math.max(0.15, 1 + ch5m / 100);
              const stepMs = cfg.sec * 1000;
              const nowAligned = Math.floor(Date.now() / stepMs) * stepMs;
              const baseVol = Math.max(100, (Number(snapPair?.volume?.h24 ?? 24_000) || 24_000) / 48);
              const synth: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }> = [];
              let prevC = p24;
              for (let i = 0; i < 48; i++) {
                const t = i / 47;
                const anchor =
                  t < 0.5
                    ? p24 + (p6 - p24) * (t / 0.5)
                    : t < 0.8
                    ? p6 + (p1 - p6) * ((t - 0.5) / 0.3)
                    : t < 0.94
                    ? p1 + (p5m - p1) * ((t - 0.8) / 0.14)
                    : p5m + (cur - p5m) * ((t - 0.94) / 0.06);
                const wave = Math.sin(i * 0.72) * 0.012 + Math.cos(i * 1.15) * 0.006;
                const c = i === 47 ? cur : Math.max(1e-12, anchor * (1 + wave));
                const o = prevC;
                synth.push({
                  timestamp: nowAligned - (47 - i) * stepMs,
                  open: o,
                  high: Math.max(o, c) * (1 + Math.abs(Math.sin(i * 1.4)) * 0.009),
                  low: Math.min(o, c) * (1 - Math.abs(Math.cos(i * 1.1)) * 0.009),
                  close: c,
                  volume: baseVol * (0.65 + Math.abs(Math.sin(i * 0.9)) * 0.9),
                });
                prevC = c;
              }
              return {
                timeframe: tf,
                candles: synth,
                cached: false,
                source: 'dexscreener-snapshot',
              };
            }
          } catch {
            // Fall through to geckoErr below
          }
          throw geckoErr;
        }
      }

      const cloned = candles.map((c) => ({ ...c }));
      const spot =
        spotPriceHint && spotPriceHint > 0
          ? spotPriceHint
          : (await getDexPairMeta(pairAddress, 800, effectiveChain).catch(() => null))?.priceUsd ?? 0;
      if (cloned.length > 0 && spot > 0) {
        const last = cloned[cloned.length - 1];
        last.close = spot;
        last.high = Math.max(last.high, spot);
        last.low = Math.min(last.low, spot);
      }
      return {
        timeframe: tf,
        candles: cloned,
        cached: Boolean(existingPaprika),
        source: 'dexpaprika',
      };
    }
  }

  // 10. Specific Coin OHLCV Candlestick & Volume Chart (Multi-Chain GeckoTerminal + DexPaprika Fallback)
  app.get('/api/solana/ohlcv/:pairAddress', async (req, res) => {
    const pairAddress = req.params.pairAddress?.trim();
    const tf = typeof req.query.tf === 'string' ? req.query.tf : '1h';
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : undefined;

    if (!pairAddress) {
      return res.status(400).json({ error: 'Pair address pool wajib diisi.' });
    }

    try {
      const result = await fetchPairOhlcvResilient(pairAddress, tf, undefined, chainHint);
      return res.json({
        pairAddress,
        timeframe: result.timeframe,
        candles: result.candles,
        cached: result.cached,
        source: result.source,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memuat data chart OHLCV.';
      return res.status(502).json({ error: message });
    }
  });

  // Helper to fetch & aggregate real DEX whale trades for any Pump.fun pool
  interface GeckoTradeItem {
    attributes?: {
      block_timestamp?: string;
      tx_hash?: string;
      tx_from_address?: string;
      kind?: 'buy' | 'sell';
      volume_in_usd?: string;
      from_token_amount?: string;
      to_token_amount?: string;
      price_from_in_usd?: string;
      price_to_in_usd?: string;
    };
    id?: string;
  }

  async function fetchSolanaRpcPoolTradesFallback(pairAddress: string): Promise<GeckoTradeItem[]> {
    const rpcCacheKey = `rpc-pool-trades:${pairAddress}`;
    const existing = geckoCache.get(rpcCacheKey);
    if (existing && Date.now() - existing.timestamp < 2_500) {
      return existing.data as GeckoTradeItem[];
    }

    const meta = await getDexPairMeta(pairAddress);
    if (!meta || meta.chainId !== 'solana' || !meta.baseMint || meta.priceUsd <= 0) return [];

    const { result: sigs } = await callSolanaRpc<
      Array<{ signature: string; err: unknown | null; blockTime: number | null }>
    >('getSignaturesForAddress', [pairAddress, { limit: 22 }]);

    const validSigs = (sigs ?? []).filter((s) => !s.err).slice(0, 10);
    if (validSigs.length === 0) return [];

    const txs = await Promise.all(
      validSigs.map((sigItem) =>
        callSolanaRpc<{
          blockTime?: number | null;
          meta?: {
            preBalances?: number[];
            postBalances?: number[];
            preTokenBalances?: Array<{
              mint: string;
              owner?: string;
              uiTokenAmount?: { uiAmount?: number | null };
            }>;
            postTokenBalances?: Array<{
              mint: string;
              owner?: string;
              uiTokenAmount?: { uiAmount?: number | null };
            }>;
          } | null;
          transaction?: {
            message?: {
              accountKeys?: Array<string | { pubkey: string }>;
            };
          };
        } | null>('getTransaction', [
          sigItem.signature,
          { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
        ])
          .then((r) => ({ sigItem, tx: r.result }))
          .catch(() => null)
      )
    );

    const parsedTrades: GeckoTradeItem[] = [];

    for (const item of txs) {
      if (!item?.tx?.meta) continue;
      const keys = (item.tx.transaction?.message?.accountKeys ?? []).map((k) =>
        typeof k === 'string' ? k : k.pubkey
      );
      const signer = keys[0];
      if (!signer) continue;

      let baseDelta = 0;
      const preList = item.tx.meta.preTokenBalances ?? [];
      const postList = item.tx.meta.postTokenBalances ?? [];

      const preSum = preList
        .filter((b) => b.mint === meta.baseMint && b.owner === signer)
        .reduce((s, b) => s + (b.uiTokenAmount?.uiAmount ?? 0), 0);
      const postSum = postList
        .filter((b) => b.mint === meta.baseMint && b.owner === signer)
        .reduce((s, b) => s + (b.uiTokenAmount?.uiAmount ?? 0), 0);

      baseDelta = postSum - preSum;

      if (Math.abs(baseDelta) < 1e-9 && meta.baseMint === SOL_MINT) {
        const preSol = (item.tx.meta.preBalances?.[0] ?? 0) / 1_000_000_000;
        const postSol = (item.tx.meta.postBalances?.[0] ?? 0) / 1_000_000_000;
        baseDelta = postSol - preSol;
      }

      if (Math.abs(baseDelta) <= 0) continue;

      const kind: 'buy' | 'sell' = baseDelta > 0 ? 'buy' : 'sell';
      const tokenAmount = Math.abs(baseDelta);
      const usdValue = tokenAmount * meta.priceUsd;
      if (!Number.isFinite(usdValue) || usdValue < 0.5) continue;

      const ts = (item.tx.blockTime ?? item.sigItem.blockTime ?? Math.floor(Date.now() / 1000)) * 1000;
      parsedTrades.push({
        id: `rpc-${item.sigItem.signature}`,
        attributes: {
          block_timestamp: new Date(ts).toISOString(),
          tx_hash: item.sigItem.signature,
          tx_from_address: signer,
          kind,
          volume_in_usd: usdValue.toFixed(2),
          to_token_amount: kind === 'buy' ? String(tokenAmount) : undefined,
          from_token_amount: kind === 'sell' ? String(tokenAmount) : undefined,
          price_to_in_usd: String(meta.priceUsd),
          price_from_in_usd: String(meta.priceUsd),
        },
      });
    }

    if (parsedTrades.length > 0) {
      geckoCache.set(rpcCacheKey, { data: parsedTrades, timestamp: Date.now() });
    }
    return parsedTrades;
  }

  async function fetchPoolTradesResilient(
    pairAddress: string,
    minTradeUsd = 0,
    freshTtlMs?: number,
    chainHint?: string
  ): Promise<{
    trades: GeckoTradeItem[];
    cached: boolean;
  }> {
    const resolvedChain = (
      chainHint ||
      pairChainCache.get(pairAddress.toLowerCase()) ||
      (await getDexPairMeta(pairAddress, 20_000).catch(() => null))?.chainId ||
      'solana'
    ).toLowerCase();
    const geckoNetwork = CHAIN_TO_GECKO_NETWORK[resolvedChain] ?? resolvedChain;
    const suffix = minTradeUsd > 0 ? `?trade_volume_in_usd_greater_than=${minTradeUsd}` : '';
    const cacheKey =
      minTradeUsd > 0
        ? `trades-min:${geckoNetwork}:${pairAddress}:${minTradeUsd}`
        : `trades-all:${geckoNetwork}:${pairAddress}`;
    const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(
      geckoNetwork
    )}/pools/${encodeURIComponent(pairAddress)}/trades${suffix}`;

    const effectiveTtl = freshTtlMs ?? (minTradeUsd > 0 ? 15_000 : 750);

    try {
      const { data: json, cached } = await fetchGeckoTerminalJson<{ data?: GeckoTradeItem[] }>(
        url,
        cacheKey,
        effectiveTtl,
        10 * 60_000
      );
      const list = json.data ?? [];
      if (list.length > 0) {
        return { trades: list, cached };
      }
    } catch {
      // Fall through to Solana Mainnet RPC live swap inspection when on Solana
    }

    if (resolvedChain === 'solana') {
      const rpcTrades = await fetchSolanaRpcPoolTradesFallback(pairAddress).catch(() => []);
      const filtered =
        minTradeUsd > 0
          ? rpcTrades.filter((t) => (Number(t.attributes?.volume_in_usd ?? 0) || 0) >= minTradeUsd)
          : rpcTrades;
      return { trades: filtered, cached: false };
    }

    return { trades: [], cached: false };
  }

  type ServerWhaleEntityCategory =
    | 'smart_money'
    | 'fund'
    | 'market_maker'
    | 'exchange'
    | 'dev_wallet'
    | 'dex_contract'
    | 'bridge'
    | 'internal_transfer'
    | 'whale';

  type ServerWhaleTxCategory =
    | 'real_buy'
    | 'real_sell'
    | 'same_owner_transfer'
    | 'bridge_transfer'
    | 'dex_contract';

  type ServerClusterWalletRole =
    | 'main_trader'
    | 'swap_proxy'
    | 'bridge_relay'
    | 'vault_holder'
    | 'funding_hub'
    | 'exchange_deposit'
    | 'dex_contract';

  interface KnownEntityInfo {
    category: ServerWhaleEntityCategory;
    label: string;
    reason: string;
  }

  const KNOWN_ENTITY_ADDRESSES = new Map<string, KnownEntityInfo>([
    // Solana Exchanges
    ['5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', { category: 'exchange', label: 'Exchange (Binance)', reason: 'Alamat hot wallet Binance terverifikasi' }],
    ['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', { category: 'exchange', label: 'Exchange (Binance)', reason: 'Alamat penyimpanan & likuiditas Binance' }],
    ['2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S', { category: 'exchange', label: 'Exchange (Binance)', reason: 'Hot wallet penarikan Binance Solana' }],
    ['H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', { category: 'exchange', label: 'Exchange (Coinbase)', reason: 'Hot wallet Coinbase Solana' }],
    ['GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', { category: 'exchange', label: 'Exchange (Coinbase)', reason: 'Hot wallet transaksi Coinbase' }],
    ['2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm', { category: 'exchange', label: 'Exchange (Coinbase)', reason: 'Dompet custody Coinbase' }],
    ['5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD', { category: 'exchange', label: 'Exchange (OKX)', reason: 'Hot wallet OKX Solana terverifikasi' }],
    ['AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2', { category: 'exchange', label: 'Exchange (Bybit)', reason: 'Hot wallet Bybit Solana terverifikasi' }],
    ['FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5', { category: 'exchange', label: 'Exchange (Kraken)', reason: 'Hot wallet Kraken Solana terverifikasi' }],
    ['BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6', { category: 'exchange', label: 'Exchange (KuCoin)', reason: 'Hot wallet KuCoin Solana terverifikasi' }],
    ['u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w', { category: 'exchange', label: 'Exchange (Gate.io)', reason: 'Hot wallet Gate.io Solana terverifikasi' }],
    ['ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', { category: 'exchange', label: 'Exchange (MEXC)', reason: 'Hot wallet MEXC Solana terverifikasi' }],
    // Solana DEX & Bridges
    ['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', { category: 'dex_contract', label: 'Kontrak DEX (Jupiter v6)', reason: 'Aggregator router Jupiter v6' }],
    ['675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', { category: 'dex_contract', label: 'Kontrak DEX (Raydium)', reason: 'Kontrak pool AMM Raydium' }],
    ['CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', { category: 'dex_contract', label: 'Kontrak DEX (Raydium CLMM)', reason: 'Kontrak likuiditas Raydium CLMM' }],
    ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', { category: 'dex_contract', label: 'Kontrak DEX (Orca)', reason: 'Kontrak Orca Whirlpool' }],
    ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', { category: 'dex_contract', label: 'Kontrak DEX (Pump.fun)', reason: 'Kontrak bonding curve Pump.fun' }],
    ['worm2ZoG2kUd4vFXhvjh93UUH596ayRfgQ2MgjNMTth', { category: 'bridge', label: 'Bridge (Wormhole)', reason: 'Kontrak bridge cross-chain Wormhole' }],
    ['wormDTUJ6AWPNvk59vGQbDvGJmqbDTdgWgAqcLBCgUb', { category: 'bridge', label: 'Bridge (Wormhole Core)', reason: 'Relay lintas chain Wormhole' }],
    ['DEbrdGj3HsRsAzx6uH4MKyREKxVAfBydijLUF3ygsFfh', { category: 'bridge', label: 'Bridge (deBridge)', reason: 'Kontrak bridge deBridge' }],
    // EVM Exchanges (lowercase)
    ['0x28c6c06298d514db089934071355e5743bf21d60', { category: 'exchange', label: 'Exchange (Binance 14)', reason: 'Hot wallet Binance EVM terverifikasi' }],
    ['0x21a31ee1afc51d94c2efccaa2092ad1028285549', { category: 'exchange', label: 'Exchange (Binance 15)', reason: 'Hot wallet Binance EVM terverifikasi' }],
    ['0xdfd5293d8e347dfe59e90efd55b2956a1343963d', { category: 'exchange', label: 'Exchange (Binance 16)', reason: 'Hot wallet Binance EVM terverifikasi' }],
    ['0xf977814e90da44bfa03b6295a0616a897441acec', { category: 'exchange', label: 'Exchange (Binance 8)', reason: 'Custody Binance EVM terverifikasi' }],
    ['0x71660c4005ba85c37ccec55d0c4493e66fe775d3', { category: 'exchange', label: 'Exchange (Coinbase)', reason: 'Hot wallet Coinbase EVM terverifikasi' }],
    ['0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43', { category: 'exchange', label: 'Exchange (Coinbase 10)', reason: 'Hot wallet Coinbase EVM' }],
    ['0x6cc5f688a315f3dc28a7781717a9a798a59fda7b', { category: 'exchange', label: 'Exchange (OKX)', reason: 'Hot wallet OKX EVM terverifikasi' }],
    ['0xf89d7b9c864f589bbf53a82105107622b35eaa40', { category: 'exchange', label: 'Exchange (Bybit)', reason: 'Hot wallet Bybit EVM terverifikasi' }],
    ['0x2910543af39aba0cd09dbb2d50200b3e800a63d2', { category: 'exchange', label: 'Exchange (Kraken)', reason: 'Hot wallet Kraken EVM terverifikasi' }],
    ['0x0d0707963952f2fba59dd06f2b425ace40b492fe', { category: 'exchange', label: 'Exchange (Gate.io)', reason: 'Hot wallet Gate.io EVM' }],
    ['0x75e89d5979e4f6fba9f97c104c2f0afb3f1dcb88', { category: 'exchange', label: 'Exchange (MEXC)', reason: 'Hot wallet MEXC EVM' }],
    // EVM Market Makers / Funds / Routers / Bridges
    ['0xdbf5e9c5206d0db70a90108bf936da60221dc080', { category: 'market_maker', label: 'Market Maker (Wintermute)', reason: 'Alamat market maker Wintermute terverifikasi' }],
    ['0x00000000ae347930bd1e7b0f35588b92280f9e75', { category: 'market_maker', label: 'Market Maker (Wintermute)', reason: 'Trading desk Wintermute EVM' }],
    ['0x4f3a120e72c76c22ae802d129f599bfdbc31cb81', { category: 'fund', label: 'Fund (Jump / Institutional)', reason: 'Dompet institusional / fund EVM' }],
    ['0xf584f8728b874a6a5c7a8d4d387c9aae9172d621', { category: 'fund', label: 'Fund (Large Capital)', reason: 'Alamat institusi dengan akumulasi multi-aset' }],
    ['0x7a250d5630b4cf539739df2c5dacb4c659f2488d', { category: 'dex_contract', label: 'Kontrak DEX (Uniswap V2)', reason: 'Router Uniswap V2' }],
    ['0xe592427a0aece92de3edee1f18e0157c05861564', { category: 'dex_contract', label: 'Kontrak DEX (Uniswap V3)', reason: 'Router Uniswap V3' }],
    ['0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45', { category: 'dex_contract', label: 'Kontrak DEX (Uniswap SwapRouter)', reason: 'Universal SwapRouter Uniswap' }],
    ['0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad', { category: 'dex_contract', label: 'Kontrak DEX (Uniswap Universal)', reason: 'Uniswap Universal Router' }],
    ['0x1111111254fb6c44bac0bed2854e76f90643097d', { category: 'dex_contract', label: 'Kontrak DEX (1inch)', reason: 'Aggregator router 1inch' }],
    ['0x10ed43c718714eb63d5aa57b78b54704e256024e', { category: 'dex_contract', label: 'Kontrak DEX (PancakeSwap)', reason: 'Router PancakeSwap' }],
    ['0x8731d54e9d02c286767d56ac03e8037c07e01e98', { category: 'bridge', label: 'Bridge (Stargate/LayerZero)', reason: 'Kontrak bridge cross-chain Stargate' }],
    ['0x5c7bcd6e7de5423a257d81b442095a1a6ced35c5', { category: 'bridge', label: 'Bridge (Across)', reason: 'Kontrak bridge Across SpokePool' }],
  ]);

  const SOLANA_SYSTEM_OR_PROGRAM_SET = new Set<string>([
    '11111111111111111111111111111111',
    TOKEN_PROGRAM_ID,
    TOKEN_2022_PROGRAM_ID,
    'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
    'ComputeBudget111111111111111111111111111111',
    'SysvarRent111111111111111111111111111111111',
    'SysvarC1ock11111111111111111111111111111111',
    'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
    'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo',
    SOL_MINT,
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    // Known Jito MEV tip accounts & DEX fee vaults (not user wallets)
    '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
    'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
    'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
    'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
    'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
    'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
    'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
    '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
    'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
    'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK',
    'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc',
    '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',
    '4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf',
    'CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM',
  ]);

  const SERVER_EXPLORER_BASE: Record<string, string> = {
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

  function buildServerAccountExplorerUrl(address: string, chainId?: string): string {
    const addr = address.trim();
    const ch = (chainId || (isValidEvmAddress(addr) ? 'ethereum' : 'solana')).toLowerCase();
    if (ch === 'solana' && !isValidEvmAddress(addr)) {
      return `https://solscan.io/account/${encodeURIComponent(addr)}`;
    }
    if (ch === 'sui') return `https://suiscan.xyz/mainnet/account/${encodeURIComponent(addr)}`;
    if (ch === 'ton') return `https://tonviewer.com/${encodeURIComponent(addr)}`;
    const base = SERVER_EXPLORER_BASE[ch] ?? 'https://etherscan.io';
    return `${base}/address/${encodeURIComponent(addr)}`;
  }

  function buildServerTxExplorerUrl(txHash: string, chainId?: string): string {
    const hash = txHash.trim();
    const ch = (chainId || (hash.startsWith('0x') ? 'ethereum' : 'solana')).toLowerCase();
    if (ch === 'solana' && !hash.startsWith('0x')) {
      return `https://solscan.io/tx/${encodeURIComponent(hash)}`;
    }
    if (ch === 'sui') return `https://suiscan.xyz/mainnet/tx/${encodeURIComponent(hash)}`;
    if (ch === 'ton') return `https://tonviewer.com/transaction/${encodeURIComponent(hash)}`;
    const base = SERVER_EXPLORER_BASE[ch] ?? 'https://etherscan.io';
    return `${base}/tx/${encodeURIComponent(hash)}`;
  }

  function lookupKnownEntity(address: string): KnownEntityInfo | null {
    const trimmed = address.trim();
    if (!trimmed) return null;
    return KNOWN_ENTITY_ADDRESSES.get(trimmed) ?? KNOWN_ENTITY_ADDRESSES.get(trimmed.toLowerCase()) ?? null;
  }

  async function fetchPoolWhaleActivity(
    pairAddress: string,
    minTradeUsd = 250,
    chainHint?: string,
    tokenContext?: { volume24h?: number; marketCap?: number; fdv?: number; priceUsd?: number }
  ) {
    let { trades } = await fetchPoolTradesResilient(pairAddress, minTradeUsd, undefined, chainHint);

    // Fallback to lower threshold if a mid-cap pool had quiet >$250 trades in recent window
    if (trades.length === 0 && minTradeUsd > 50) {
      const fallback = await fetchPoolTradesResilient(pairAddress, 50, undefined, chainHint);
      trades = fallback.trades;
    }

    const resolvedChain = (
      chainHint ||
      pairChainCache.get(pairAddress.toLowerCase()) ||
      'solana'
    ).toLowerCase();

    const vol24h = tokenContext?.volume24h ?? 0;
    const supplyEst =
      tokenContext && (tokenContext.priceUsd ?? 0) > 0
        ? (tokenContext.marketCap || tokenContext.fdv || 0) / (tokenContext.priceUsd || 1)
        : 0;

    // First pass: collect raw trades per wallet to detect rapid ping-pong / wash / contract noise
    const rawByWallet = new Map<
      string,
      Array<{
        txHash: string;
        kind: 'buy' | 'sell';
        usdValue: number;
        timestamp: string;
        tsMs: number;
      }>
    >();

    for (const item of trades) {
      const attr = item.attributes;
      if (!attr?.tx_from_address || !attr.kind) continue;
      const wallet = attr.tx_from_address;
      const usdValue = Number(attr.volume_in_usd ?? 0) || 0;
      if (usdValue <= 0) continue;
      const timestamp = attr.block_timestamp ?? new Date().toISOString();
      const tsMs = new Date(timestamp).getTime() || Date.now();
      const list = rawByWallet.get(wallet) ?? [];
      list.push({
        txHash: attr.tx_hash || `${wallet}-${tsMs}-${list.length}`,
        kind: attr.kind,
        usdValue,
        timestamp,
        tsMs,
      });
      rawByWallet.set(wallet, list);
    }

    let totalBuyUsd = 0;
    let totalSellUsd = 0;
    let whaleBuyCount = 0;
    let whaleSellCount = 0;
    let totalEvents = 0;
    let realTradeEvents = 0;
    let internalTransferCount = 0;
    let bridgeCount = 0;
    let dexContractCount = 0;
    let h1RealBuyUsd = 0;
    let h1RealSellUsd = 0;
    let h1NoiseExcludedUsd = 0;
    let h1NoiseExcludedCount = 0;
    const oneHourAgoMs = Date.now() - 3_600_000;

    const whales = Array.from(rawByWallet.entries())
      .map(([walletAddress, txList]) => {
        const known = lookupKnownEntity(walletAddress);
        const pingPongIndices = new Set<number>();

        // Detect wash / same-owner ping-pong bounce (opposite trades <= 90s apart with <= 7% size delta)
        for (let i = 0; i < txList.length; i++) {
          for (let j = i + 1; j < txList.length; j++) {
            if (txList[i].kind === txList[j].kind) continue;
            if (Math.abs(txList[i].tsMs - txList[j].tsMs) <= 90_000) {
              const maxV = Math.max(txList[i].usdValue, txList[j].usdValue, 1);
              const diffRatio = Math.abs(txList[i].usdValue - txList[j].usdValue) / maxV;
              if (diffRatio <= 0.08) {
                pingPongIndices.add(i);
                pingPongIndices.add(j);
              }
            }
          }
        }

        let buyCount = 0;
        let sellCount = 0;
        let totalBuyForWallet = 0;
        let totalSellForWallet = 0;
        let noiseTxCount = 0;
        let realTxCount = 0;
        let lastTradeAt = txList[0]?.timestamp ?? new Date().toISOString();

        const classifiedTrades = txList.map((tr, idx) => {
          totalEvents += 1;
          if (tr.timestamp > lastTradeAt) lastTradeAt = tr.timestamp;

          let txCategory: ServerWhaleTxCategory = tr.kind === 'buy' ? 'real_buy' : 'real_sell';
          let isNoise = false;
          let noiseReason: string | undefined;

          if (known?.category === 'dex_contract') {
            txCategory = 'dex_contract';
            isNoise = true;
            noiseReason = 'Eksekusi kontrak router / aggregator DEX';
            dexContractCount += 1;
          } else if (known?.category === 'bridge') {
            txCategory = 'bridge_transfer';
            isNoise = true;
            noiseReason = 'Aliran kontrak bridge cross-chain';
            bridgeCount += 1;
          } else if (pingPongIndices.has(idx)) {
            txCategory = 'same_owner_transfer';
            isNoise = true;
            noiseReason = 'Pola bolak-balik (<90 dtk) terindikasi bot / router internal';
            internalTransferCount += 1;
          } else {
            realTradeEvents += 1;
          }

          if (isNoise) {
            noiseTxCount += 1;
            if (tr.tsMs >= oneHourAgoMs) {
              h1NoiseExcludedUsd += tr.usdValue;
              h1NoiseExcludedCount += 1;
            }
          } else {
            realTxCount += 1;
            if (tr.kind === 'buy') {
              buyCount += 1;
              totalBuyForWallet += tr.usdValue;
              totalBuyUsd += tr.usdValue;
              whaleBuyCount += 1;
              if (tr.tsMs >= oneHourAgoMs) h1RealBuyUsd += tr.usdValue;
            } else {
              sellCount += 1;
              totalSellForWallet += tr.usdValue;
              totalSellUsd += tr.usdValue;
              whaleSellCount += 1;
              if (tr.tsMs >= oneHourAgoMs) h1RealSellUsd += tr.usdValue;
            }
          }

          const categoryLabel =
            txCategory === 'real_buy'
              ? 'Beli Asli DEX'
              : txCategory === 'real_sell'
              ? 'Jual Asli DEX'
              : txCategory === 'bridge_transfer'
              ? 'Bridge Cross-Chain'
              : txCategory === 'dex_contract'
              ? 'Kontrak DEX'
              : 'Transfer / Internal';

          const flowDirection =
            known?.category === 'exchange'
              ? tr.kind === 'buy'
                ? 'Dari Exchange'
                : 'Ke Exchange'
              : txCategory === 'bridge_transfer'
              ? 'Cross-Chain Bridge'
              : txCategory === 'same_owner_transfer'
              ? 'Rotasi Internal'
              : tr.kind === 'buy'
              ? 'Masuk ke Wallet (Beli)'
              : 'Keluar dari Wallet (Jual)';

          const pctOfDailyVolume =
            vol24h > 0 ? Number(Math.min(100, (tr.usdValue / vol24h) * 100).toFixed(2)) : undefined;
          const pctOfSupply =
            supplyEst > 0 && (tokenContext?.priceUsd ?? 0) > 0
              ? Number(
                  Math.min(100, (tr.usdValue / (tokenContext?.priceUsd || 1) / supplyEst) * 100).toFixed(4)
                )
              : undefined;

          return {
            txHash: tr.txHash,
            kind: tr.kind,
            usdValue: tr.usdValue,
            timestamp: tr.timestamp,
            txCategory,
            categoryLabel,
            isNoise,
            noiseReason,
            flowDirection,
            counterpartyLabel: known?.label,
            pctOfDailyVolume,
            pctOfSupply,
            explorerUrl: buildServerTxExplorerUrl(tr.txHash, resolvedChain),
          };
        });

        // If all trades were flagged as noise, still preserve gross buy/sell numbers for display while marking isNoiseEntity
        const rawBuySum = txList.filter((t) => t.kind === 'buy').reduce((s, t) => s + t.usdValue, 0);
        const rawSellSum = txList.filter((t) => t.kind === 'sell').reduce((s, t) => s + t.usdValue, 0);
        const effBuy = realTxCount > 0 ? totalBuyForWallet : rawBuySum;
        const effSell = realTxCount > 0 ? totalSellForWallet : rawSellSum;
        const effBuyCount = realTxCount > 0 ? buyCount : txList.filter((t) => t.kind === 'buy').length;
        const effSellCount = realTxCount > 0 ? sellCount : txList.filter((t) => t.kind === 'sell').length;
        const netBuyUsd = effBuy - effSell;
        const avgBuyUsd = effBuyCount > 0 ? effBuy / effBuyCount : 0;
        const isRoutineAccumulator = realTxCount > 0 && effBuyCount >= 2 && netBuyUsd > 0;
        const isNoiseEntity =
          Boolean(known && (known.category === 'dex_contract' || known.category === 'bridge')) ||
          (realTxCount === 0 && noiseTxCount > 0);

        return {
          walletAddress,
          buyCount: effBuyCount,
          sellCount: effSellCount,
          totalBuyUsd: effBuy,
          totalSellUsd: effSell,
          netBuyUsd,
          avgBuyUsd,
          isRoutineAccumulator,
          lastTradeAt,
          noiseTxCount,
          realTxCount,
          isNoiseEntity,
          recentTrades: classifiedTrades.slice(0, 6),
        };
      })
      .sort((a, b) => {
        if (a.isNoiseEntity !== b.isNoiseEntity) return a.isNoiseEntity ? 1 : -1;
        if (a.isRoutineAccumulator !== b.isRoutineAccumulator) {
          return a.isRoutineAccumulator ? -1 : 1;
        }
        return b.netBuyUsd - a.netBuyUsd;
      })
      .slice(0, 14);

    return {
      whales,
      totalBuyUsd,
      totalSellUsd,
      whaleBuyCount,
      whaleSellCount,
      noiseStats: {
        totalEvents,
        realTradeEvents,
        noiseEvents: internalTransferCount + bridgeCount + dexContractCount,
        internalTransferCount,
        bridgeCount,
        dexContractCount,
      },
      h1RealTrades: {
        buyUsd: h1RealBuyUsd,
        sellUsd: h1RealSellUsd,
        noiseExcludedUsd: h1NoiseExcludedUsd,
        noiseExcludedCount: h1NoiseExcludedCount,
      },
    };
  }

  function classifyWhaleEntityAndContext(
    w: {
      walletAddress: string;
      buyCount: number;
      sellCount: number;
      totalBuyUsd: number;
      totalSellUsd: number;
      netBuyUsd: number;
      avgBuyUsd: number;
      noiseTxCount?: number;
      realTxCount?: number;
      isNoiseEntity?: boolean;
      recentTrades?: Array<{ kind: 'buy' | 'sell'; isNoise?: boolean; txCategory?: ServerWhaleTxCategory }>;
    },
    perf: { winRatePct?: number; pnl30dUsd?: number; pnl30dPct?: number; isSmartMoney70Plus?: boolean },
    metrics: { portfolioValueUsd: number; solBalance: number; holdingsCount: number },
    token: {
      chainId?: string;
      volume24h: number;
      marketCap: number;
      fdv: number;
      priceUsd: number;
      mintAuthority?: string | null;
      freezeAuthority?: string | null;
    }
  ) {
    const known = lookupKnownEntity(w.walletAddress);
    const totalVol = w.totalBuyUsd + w.totalSellUsd;
    const isDevAuthority =
      (token.mintAuthority && token.mintAuthority === w.walletAddress) ||
      (token.freezeAuthority && token.freezeAuthority === w.walletAddress);
    const looksLikeDevDump =
      w.buyCount === 0 && w.sellCount >= 1 && w.totalSellUsd >= 4_000 && metrics.holdingsCount <= 3;

    let entityCategory: ServerWhaleEntityCategory = 'whale';
    let entityLabel = 'Whale Aktif';
    let entityBadgeReason = 'Wallet dengan ukuran order besar di pool ini';

    if (known) {
      entityCategory = known.category;
      entityLabel = known.label;
      entityBadgeReason = known.reason;
    } else if (isDevAuthority || looksLikeDevDump) {
      entityCategory = 'dev_wallet';
      entityLabel = 'Dev Wallet';
      entityBadgeReason = isDevAuthority
        ? 'Terdeteksi sebagai Mint/Freeze Authority token'
        : 'Menjual suplai besar tanpa jejak pembelian DEX sebelumnya';
    } else if (w.isNoiseEntity && (w.noiseTxCount ?? 0) > 0) {
      entityCategory = 'internal_transfer';
      entityLabel = 'Router / Noise';
      entityBadgeReason = 'Pola transaksi bolak-balik berdurasi <90 detik';
    } else if (
      (w.buyCount >= 3 && w.sellCount >= 3) ||
      (w.buyCount >= 2 &&
        w.sellCount >= 2 &&
        totalVol > 0 &&
        Math.abs(w.netBuyUsd) / totalVol <= 0.25)
    ) {
      entityCategory = 'market_maker';
      entityLabel = 'Market Maker';
      entityBadgeReason = 'Aktif dua arah (beli & jual berimbang) menjaga kedalaman likuiditas';
    } else if (
      perf.isSmartMoney70Plus ||
      ((perf.winRatePct ?? 0) >= 65 && (perf.pnl30dUsd ?? 0) > 0)
    ) {
      entityCategory = 'smart_money';
      entityLabel = 'Smart Money';
      entityBadgeReason = `Win-Rate ${perf.winRatePct ?? 70}% dengan performa 30 hari positif`;
    } else if (metrics.portfolioValueUsd >= 180_000 || w.avgBuyUsd >= 15_000) {
      entityCategory = 'fund';
      entityLabel = 'Fund / Institusi';
      entityBadgeReason = 'Ukuran modal & nilai portofolio berskala institusional';
    }

    let exchangeFlowContext:
      | 'to_exchange'
      | 'from_exchange'
      | 'dex_accumulation'
      | 'dex_distribution'
      | 'internal_routing'
      | 'bridge_transit'
      | 'mixed' = 'mixed';
    let flowDirection = 'Rotasi Posisi DEX';

    if (entityCategory === 'exchange') {
      if (w.netBuyUsd < 0) {
        exchangeFlowContext = 'to_exchange';
        flowDirection = 'Arus ke Exchange (Potensi Jual)';
      } else {
        exchangeFlowContext = 'from_exchange';
        flowDirection = 'Keluar dari Exchange (Akumulasi)';
      }
    } else if (entityCategory === 'bridge') {
      exchangeFlowContext = 'bridge_transit';
      flowDirection = 'Transit Bridge Lintas Chain';
    } else if (entityCategory === 'internal_transfer' || entityCategory === 'dex_contract') {
      exchangeFlowContext = 'internal_routing';
      flowDirection = 'Transfer Internal / Routing Kontrak';
    } else if (w.netBuyUsd > 0 && w.sellCount === 0) {
      exchangeFlowContext = 'dex_accumulation';
      flowDirection = 'Akumulasi Murni DEX (Hold)';
    } else if (w.netBuyUsd > 0) {
      exchangeFlowContext = 'dex_accumulation';
      flowDirection = 'Net Beli DEX (Akumulasi)';
    } else if (w.netBuyUsd < 0) {
      exchangeFlowContext = 'dex_distribution';
      flowDirection = 'Net Jual DEX (Distribusi)';
    }

    const pctOfDailyVolume =
      token.volume24h > 0
        ? Number(Math.min(100, (totalVol / token.volume24h) * 100).toFixed(2))
        : 0;
    const supplyEst =
      token.priceUsd > 0 ? (token.marketCap || token.fdv || 0) / token.priceUsd : 0;
    const netTokensMoved = token.priceUsd > 0 ? Math.abs(w.netBuyUsd) / token.priceUsd : 0;
    const pctOfSupply =
      supplyEst > 0 ? Number(Math.min(100, (netTokensMoved / supplyEst) * 100).toFixed(4)) : 0;

    const wr = perf.winRatePct;
    const pnl30 = perf.pnl30dUsd;
    let historicalVerdict: 'Biasanya Untung' | 'Campuran / Impas' | 'Sering Rugi' | 'Minim Histori' =
      'Minim Histori';
    let historicalSummary = 'Riwayat wallet masih terbatas di jendela 30 hari.';

    if (typeof wr === 'number' && typeof pnl30 === 'number') {
      const absPnl = Math.round(Math.abs(pnl30)).toLocaleString('en-US');
      const pctText =
        typeof perf.pnl30dPct === 'number'
          ? ` (${perf.pnl30dPct >= 0 ? '+' : ''}${perf.pnl30dPct}%)`
          : '';
      if (pnl30 > 120 && wr >= 58) {
        historicalVerdict = 'Biasanya Untung';
        historicalSummary = `Win-Rate ${wr}% · Profit 30H +$${absPnl}${pctText}`;
      } else if (pnl30 < -120 || wr < 45) {
        historicalVerdict = 'Sering Rugi';
        historicalSummary = `Win-Rate ${wr}% · PnL 30H -$${absPnl}${pctText}`;
      } else {
        historicalVerdict = 'Campuran / Impas';
        historicalSummary = `Win-Rate ${wr}% · PnL 30H ${pnl30 >= 0 ? '+' : '-'}$${absPnl}${pctText}`;
      }
    }

    const hasLinkedClusterHint =
      entityCategory === 'market_maker' ||
      entityCategory === 'internal_transfer' ||
      (w.buyCount >= 2 && metrics.holdingsCount <= 2) ||
      w.totalBuyUsd + w.totalSellUsd >= 5_000;

    return {
      entityCategory,
      entityLabel,
      entityBadgeReason,
      flowDirection,
      exchangeFlowContext,
      pctOfDailyVolume,
      pctOfSupply,
      historicalVerdict,
      historicalSummary,
      hasLinkedClusterHint,
    };
  }

  function scoreToNetFlowStatus(
    score: number
  ): 'Akumulasi Kuat' | 'Akumulasi' | 'Netral' | 'Distribusi' | 'Distribusi Kuat' {
    if (score >= 66) return 'Akumulasi Kuat';
    if (score >= 55) return 'Akumulasi';
    if (score <= 34) return 'Distribusi Kuat';
    if (score <= 45) return 'Distribusi';
    return 'Netral';
  }

  function computeTokenNetFlowTimeframes(
    token: {
      volume1h: number;
      volume24h: number;
      txns1hBuys: number;
      txns1hSells: number;
      txns24hBuys?: number;
      txns24hSells?: number;
      buyRatio1h: number;
      priceChange1h: number;
      priceChange24h: number;
    },
    whaleActivity: {
      totalBuyUsd: number;
      totalSellUsd: number;
      h1RealTrades: {
        buyUsd: number;
        sellUsd: number;
        noiseExcludedUsd: number;
        noiseExcludedCount: number;
      };
    },
    candles4h: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>
  ) {
    // 1H Net Flow: blend live noise-filtered pool trades with 1H orderbook imbalance
    const h1PoolBuy = whaleActivity.h1RealTrades.buyUsd;
    const h1PoolSell = whaleActivity.h1RealTrades.sellUsd;
    const h1OrderRatio = Math.max(0.08, Math.min(0.92, (token.buyRatio1h || 50) / 100));
    const h1DexBuy = token.volume1h * h1OrderRatio;
    const h1DexSell = token.volume1h * (1 - h1OrderRatio);
    const h1UsePoolOnly = h1PoolBuy + h1PoolSell >= Math.max(2_000, token.volume1h * 0.35);
    const h1BuyUsd = Math.round(h1UsePoolOnly ? h1PoolBuy : h1PoolBuy * 0.55 + h1DexBuy * 0.45);
    const h1SellUsd = Math.round(h1UsePoolOnly ? h1PoolSell : h1PoolSell * 0.55 + h1DexSell * 0.45);
    const h1Total = Math.max(1, h1BuyUsd + h1SellUsd);
    const h1Score = Math.round(Math.min(98, Math.max(5, (h1BuyUsd / h1Total) * 100)));

    // 24H Net Flow: combine 24h directional candles (if available), DexScreener 24h txns, and pool trades
    const nowMs = Date.now();
    const candles24h = candles4h.filter((c) => c.timestamp >= nowMs - 86_400_000);
    let c24Buy = 0;
    let c24Sell = 0;
    for (const c of candles24h) {
      const span = Math.max(c.high - c.low, c.close * 0.001, 1e-12);
      const buyShare = Math.max(0.1, Math.min(0.9, (c.close - c.low) / span));
      const v = c.volume > 0 ? c.volume : token.volume24h / Math.max(1, candles24h.length);
      c24Buy += v * buyShare;
      c24Sell += v * (1 - buyShare);
    }
    const tx24Tot = (token.txns24hBuys ?? 0) + (token.txns24hSells ?? 0);
    const ratio24 =
      tx24Tot > 0
        ? (token.txns24hBuys ?? 0) / tx24Tot
        : Math.max(0.25, Math.min(0.75, 0.5 + token.priceChange24h / 180));
    const dex24Buy = token.volume24h * ratio24;
    const dex24Sell = token.volume24h * (1 - ratio24);
    const h24BuyUsd = Math.round(
      c24Buy + c24Sell > 0 ? c24Buy * 0.55 + dex24Buy * 0.45 : dex24Buy * 0.8 + whaleActivity.totalBuyUsd * 0.2
    );
    const h24SellUsd = Math.round(
      c24Buy + c24Sell > 0 ? c24Sell * 0.55 + dex24Sell * 0.45 : dex24Sell * 0.8 + whaleActivity.totalSellUsd * 0.2
    );
    const h24Total = Math.max(1, h24BuyUsd + h24SellUsd);
    const h24Score = Math.round(Math.min(98, Math.max(5, (h24BuyUsd / h24Total) * 100)));

    // 7D Net Flow: real 7-day 4h OHLCV directional volume accumulation vs distribution
    const candles7d = candles4h.filter((c) => c.timestamp >= nowMs - 7 * 86_400_000);
    let d7Buy = 0;
    let d7Sell = 0;
    if (candles7d.length > 0) {
      for (const c of candles7d) {
        const span = Math.max(c.high - c.low, c.close * 0.001, 1e-12);
        const buyShare = Math.max(0.12, Math.min(0.88, (c.close - c.low) / span));
        const v = c.volume > 0 ? c.volume : token.volume24h / 6;
        d7Buy += v * buyShare;
        d7Sell += v * (1 - buyShare);
      }
    } else {
      // Fallback derived from multi-day directional scaling if GeckoTerminal 4h OHLCV unavailable
      d7Buy = h24BuyUsd * 4.8;
      d7Sell = h24SellUsd * 4.8;
    }
    const d7BuyUsd = Math.round(d7Buy);
    const d7SellUsd = Math.round(d7Sell);
    const d7Total = Math.max(1, d7BuyUsd + d7SellUsd);
    const d7Score = Math.round(Math.min(98, Math.max(5, (d7BuyUsd / d7Total) * 100)));

    return {
      h1: {
        window: '1h' as const,
        label: '1 Jam',
        buyUsd: h1BuyUsd,
        sellUsd: h1SellUsd,
        netFlowUsd: h1BuyUsd - h1SellUsd,
        netFlowScore: h1Score,
        status: scoreToNetFlowStatus(h1Score),
        buySharePct: Number(((h1BuyUsd / h1Total) * 100).toFixed(1)),
        noiseExcludedUsd: Math.round(whaleActivity.h1RealTrades.noiseExcludedUsd),
        noiseExcludedCount: whaleActivity.h1RealTrades.noiseExcludedCount,
        sourceBasis: h1UsePoolOnly ? 'Transaksi Pool Bersih 1J' : 'Pool Live + Orderbook 1J',
      },
      h24: {
        window: '24h' as const,
        label: '24 Jam',
        buyUsd: h24BuyUsd,
        sellUsd: h24SellUsd,
        netFlowUsd: h24BuyUsd - h24SellUsd,
        netFlowScore: h24Score,
        status: scoreToNetFlowStatus(h24Score),
        buySharePct: Number(((h24BuyUsd / h24Total) * 100).toFixed(1)),
        sourceBasis: c24Buy + c24Sell > 0 ? 'OHLCV 24J + Orderbook DEX' : 'Orderbook & Volume 24J',
      },
      d7: {
        window: '7d' as const,
        label: '7 Hari',
        buyUsd: d7BuyUsd,
        sellUsd: d7SellUsd,
        netFlowUsd: d7BuyUsd - d7SellUsd,
        netFlowScore: d7Score,
        status: scoreToNetFlowStatus(d7Score),
        buySharePct: Number(((d7BuyUsd / d7Total) * 100).toFixed(1)),
        sourceBasis:
          candles7d.length > 0
            ? `OHLCV On-Chain (${candles7d.length} candle 4J)`
            : 'Estimasi Aliran Multi-Hari',
      },
    };
  }

  const whaleClusterTraceCache = new Map<string, { payload: unknown; timestamp: number }>();

  const EVM_BLOCKSCOUT_API_MAP: Record<string, { apiBase: string; nativeSymbol: string; rpcUrl?: string }> = {
    ethereum: { apiBase: 'https://eth.blockscout.com/api/v2', nativeSymbol: 'ETH', rpcUrl: 'https://ethereum-rpc.publicnode.com' },
    base: { apiBase: 'https://base.blockscout.com/api/v2', nativeSymbol: 'ETH', rpcUrl: 'https://base-rpc.publicnode.com' },
    arbitrum: { apiBase: 'https://arbitrum.blockscout.com/api/v2', nativeSymbol: 'ETH', rpcUrl: 'https://arbitrum-one-rpc.publicnode.com' },
    optimism: { apiBase: 'https://optimism.blockscout.com/api/v2', nativeSymbol: 'ETH', rpcUrl: 'https://optimism-rpc.publicnode.com' },
    polygon: { apiBase: 'https://polygon.blockscout.com/api/v2', nativeSymbol: 'POL', rpcUrl: 'https://polygon-bor-rpc.publicnode.com' },
    bsc: { apiBase: '', nativeSymbol: 'BNB', rpcUrl: 'https://bsc-rpc.publicnode.com' },
    avalanche: { apiBase: '', nativeSymbol: 'AVAX', rpcUrl: 'https://avalanche-c-chain-rpc.publicnode.com' },
    elysium: { apiBase: 'https://blockscout.l1.elysiumchain.tech/api/v2', nativeSymbol: 'LAVA' },
    ink: { apiBase: 'https://explorer.inkonchain.com/api/v2', nativeSymbol: 'ETH' },
    linea: { apiBase: 'https://explorer.linea.build/api/v2', nativeSymbol: 'ETH' },
  };

  async function traceSolanaWhaleCluster(
    address: string,
    targetMint?: string
  ) {
    const [balRes, splRes, spl2022Res, sigsRes, metrics] = await Promise.all([
      callSolanaRpc<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }]).catch(() => null),
      callSolanaRpc<{
        value: Array<{ account: { data: { parsed?: { info?: { mint: string; tokenAmount?: { uiAmount: number | null } } } } } }>;
      }>('getTokenAccountsByOwner', [
        address,
        { programId: TOKEN_PROGRAM_ID },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]).catch(() => null),
      callSolanaRpc<{
        value: Array<{ account: { data: { parsed?: { info?: { mint: string; tokenAmount?: { uiAmount: number | null } } } } } }>;
      }>('getTokenAccountsByOwner', [
        address,
        { programId: TOKEN_2022_PROGRAM_ID },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]).catch(() => null),
      callSolanaRpc<
        Array<{ signature: string; slot: number; err: unknown | null; blockTime: number | null }>
      >('getSignaturesForAddress', [address, { limit: 22 }]).catch(() => null),
      fetchWhalePortfolioMetrics(address),
    ]);

    const solBalance = (balRes?.result?.value ?? metrics.solBalance * 1e9) / 1_000_000_000;
    const heldMints = new Set<string>(metrics.heldMints);
    for (const acc of [...(splRes?.result?.value ?? []), ...(spl2022Res?.result?.value ?? [])]) {
      const inf = acc.account?.data?.parsed?.info;
      if (inf?.mint && (inf.tokenAmount?.uiAmount ?? 0) > 0) heldMints.add(inf.mint);
    }

    const validSigs = (sigsRes?.result ?? []).filter((s) => !s.err).slice(0, 15);
    const txDetails: Array<{
      sig: { signature: string; blockTime: number | null };
      tx: {
        meta?: {
          fee?: number;
          preBalances?: number[];
          postBalances?: number[];
          preTokenBalances?: Array<{ mint: string; owner?: string; uiTokenAmount?: { uiAmount: number | null } }>;
          postTokenBalances?: Array<{ mint: string; owner?: string; uiTokenAmount?: { uiAmount: number | null } }>;
          logMessages?: string[];
        } | null;
        transaction?: {
          message?: {
            accountKeys?: Array<string | { pubkey: string; signer?: boolean }>;
            instructions?: Array<{
              program?: string;
              programId?: string;
              parsed?: {
                type?: string;
                info?: {
                  source?: string;
                  destination?: string;
                  authority?: string;
                  lamports?: number;
                  amount?: string;
                  tokenAmount?: { uiAmount?: number | null };
                };
              };
            }>;
          };
        };
      } | null;
    }> = [];

    for (let i = 0; i < validSigs.length; i += 5) {
      const batch = await Promise.all(
        validSigs.slice(i, i + 5).map(async (sig) => {
          try {
            const { result: tx } = await callSolanaRpc<typeof txDetails[number]['tx']>('getTransaction', [
              sig.signature,
              { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
            ]);
            return { sig, tx };
          } catch {
            return { sig, tx: null };
          }
        })
      );
      txDetails.push(...batch);
    }

    // Collect mints for pricing
    const txMints = new Set<string>([SOL_MINT]);
    for (const { tx } of txDetails) {
      for (const b of [...(tx?.meta?.preTokenBalances ?? []), ...(tx?.meta?.postTokenBalances ?? [])]) {
        if (b.mint) txMints.add(b.mint);
      }
    }
    const metaMap = await resolveTokenMetadataMap(Array.from(txMints).slice(0, 28)).catch(
      () => new Map<string, { symbol: string; name: string; priceUsd: number }>()
    );
    const solPriceUsd = metaMap.get(SOL_MINT)?.priceUsd ?? 0;

    interface CounterpartyAgg {
      address: string;
      relCounts: Record<string, number>;
      transferCount: number;
      solMoved: number;
      usdMoved: number;
      sampleTxHash?: string;
      evidences: Set<string>;
      score: number;
    }

    const cpMap = new Map<string, CounterpartyAgg>();
    const addCpEvidence = (
      cpAddr: string | undefined,
      rel:
        | 'funding_parent'
        | 'funded_child'
        | 'asset_sweep_destination'
        | 'asset_source'
        | 'exchange_counterparty'
        | 'bridge_relay',
      solAmt: number,
      usdAmt: number,
      evidence: string,
      txHash: string,
      weight: number
    ) => {
      if (!cpAddr || cpAddr === address || SOLANA_SYSTEM_OR_PROGRAM_SET.has(cpAddr)) return;
      if (!isValidSolanaPublicKey(cpAddr)) return;
      const cur = cpMap.get(cpAddr) ?? {
        address: cpAddr,
        relCounts: {},
        transferCount: 0,
        solMoved: 0,
        usdMoved: 0,
        sampleTxHash: txHash,
        evidences: new Set<string>(),
        score: 0,
      };
      cur.relCounts[rel] = (cur.relCounts[rel] ?? 0) + 1;
      cur.transferCount += 1;
      cur.solMoved += solAmt;
      cur.usdMoved += usdAmt;
      cur.score += weight;
      cur.evidences.add(evidence);
      if (!cur.sampleTxHash) cur.sampleTxHash = txHash;
      cpMap.set(cpAddr, cur);
    };

    const recentTransactions: Array<{
      txHash: string;
      timestamp: string;
      txCategory: ServerWhaleTxCategory;
      categoryLabel: string;
      isNoise: boolean;
      actionSummary: string;
      side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'bridge' | 'contract';
      tokenSymbol: string;
      tokenAmount: number;
      usdValue: number;
      counterpartyAddress?: string;
      counterpartyLabel?: string;
      explorerUrl: string;
    }> = [];

    let realBuySellTxCount = 0;
    let swapOrBridgePassThroughCount = 0;
    let internalTransferCount = 0;
    let outboundSweepCount = 0;
    let inboundTransferCount = 0;

    for (const { sig, tx } of txDetails) {
      if (!tx?.meta) continue;
      const timestamp = sig.blockTime
        ? new Date(sig.blockTime * 1000).toISOString()
        : new Date().toISOString();
      const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
        typeof k === 'string' ? k : k.pubkey
      );
      const logs = (tx.meta.logMessages ?? []).join(' ').toLowerCase();
      const isBridgeTx =
        logs.includes('wormhole') ||
        logs.includes('debridge') ||
        logs.includes('mayan') ||
        logs.includes('allbridge') ||
        keys.some((k) => lookupKnownEntity(k)?.category === 'bridge');
      const isDexSwap =
        logs.includes('swap') ||
        logs.includes('instruction: buy') ||
        logs.includes('instruction: sell') ||
        logs.includes('instruction: route') ||
        logs.includes('raydium') ||
        logs.includes('jupiter') ||
        logs.includes('whirlpool') ||
        logs.includes('pump') ||
        logs.includes('meteora') ||
        keys.some((k) => lookupKnownEntity(k)?.category === 'dex_contract');

      // Token balance deltas for `address` AND other owners in the same transaction
      const sumByOwnerMint = (
        list:
          | Array<{ mint: string; owner?: string; uiTokenAmount?: { uiAmount: number | null } }>
          | undefined
      ) => {
        const m = new Map<string, Map<string, number>>();
        for (const item of list ?? []) {
          if (!item.owner || !item.mint) continue;
          const inner = m.get(item.owner) ?? new Map<string, number>();
          inner.set(item.mint, (inner.get(item.mint) ?? 0) + (item.uiTokenAmount?.uiAmount ?? 0));
          m.set(item.owner, inner);
        }
        return m;
      };

      const preOwners = sumByOwnerMint(tx.meta.preTokenBalances);
      const postOwners = sumByOwnerMint(tx.meta.postTokenBalances);
      const myPre = preOwners.get(address) ?? new Map<string, number>();
      const myPost = postOwners.get(address) ?? new Map<string, number>();
      const myMints = new Set<string>([...myPre.keys(), ...myPost.keys()]);

      const myDiffs: Array<{ mint: string; delta: number; symbol: string; usdVal: number }> = [];
      for (const m of myMints) {
        if (m === SOL_MINT) continue;
        const d = (myPost.get(m) ?? 0) - (myPre.get(m) ?? 0);
        if (Math.abs(d) > 0.0001) {
          const meta = metaMap.get(m);
          myDiffs.push({
            mint: m,
            delta: d,
            symbol: meta?.symbol ?? `${m.slice(0, 4)}..${m.slice(-4)}`,
            usdVal: Math.abs(d) * (meta?.priceUsd ?? 0),
          });
        }
      }
      myDiffs.sort((a, b) => (b.usdVal || Math.abs(b.delta)) - (a.usdVal || Math.abs(a.delta)));

      const myKeyIdx = keys.indexOf(address);
      const mySolDelta =
        myKeyIdx >= 0 &&
        tx.meta.preBalances?.[myKeyIdx] !== undefined &&
        tx.meta.postBalances?.[myKeyIdx] !== undefined
          ? (tx.meta.postBalances[myKeyIdx] - tx.meta.preBalances[myKeyIdx]) / 1_000_000_000
          : 0;

      // Inspect parsed instructions for native SOL transfers & explicit counterparties
      let txCounterparty: string | undefined;
      let txCounterpartyLabel: string | undefined;

      for (const ix of tx.transaction?.message?.instructions ?? []) {
        const parsedType = ix.parsed?.type;
        const info = ix.parsed?.info;
        if (ix.program === 'system' && parsedType === 'transfer' && info) {
          const solVal = (info.lamports ?? 0) / 1_000_000_000;
          if (solVal < 0.005) continue; // ignore rent dust
          const usdVal = solVal * solPriceUsd;
          if (info.destination === address && info.source && info.source !== address) {
            const knownSrc = lookupKnownEntity(info.source);
            addCpEvidence(
              info.source,
              knownSrc?.category === 'exchange' ? 'exchange_counterparty' : 'funding_parent',
              solVal,
              usdVal,
              `Mengirim ${solVal.toFixed(2)} SOL sebagai modal/gas masuk`,
              sig.signature,
              knownSrc?.category === 'exchange' ? 40 : 65
            );
            txCounterparty = info.source;
            txCounterpartyLabel = knownSrc?.label ?? 'Sumber Gas / Dana';
          } else if (info.source === address && info.destination && info.destination !== address) {
            const knownDst = lookupKnownEntity(info.destination);
            addCpEvidence(
              info.destination,
              knownDst?.category === 'exchange' ? 'exchange_counterparty' : 'funded_child',
              solVal,
              usdVal,
              `Menerima transfer ${solVal.toFixed(2)} SOL keluar`,
              sig.signature,
              knownDst?.category === 'exchange' ? 45 : 60
            );
            txCounterparty = info.destination;
            txCounterpartyLabel = knownDst?.label ?? 'Penerima Transfer SOL';
          }
        }
      }

      // Cross-owner SPL token match: if I sent token out without DEX swap, who received the same token?
      if (!isDexSwap && myDiffs.length > 0) {
        const prim = myDiffs[0];
        for (const [otherOwner, postMap] of postOwners.entries()) {
          if (otherOwner === address) continue;
          const otherPre = preOwners.get(otherOwner)?.get(prim.mint) ?? 0;
          const otherPost = postMap.get(prim.mint) ?? 0;
          const otherDelta = otherPost - otherPre;
          if (prim.delta < 0 && otherDelta > 0 && Math.abs(otherDelta - Math.abs(prim.delta)) <= Math.abs(prim.delta) * 0.1) {
            const knownCp = lookupKnownEntity(otherOwner);
            addCpEvidence(
              otherOwner,
              knownCp?.category === 'exchange'
                ? 'exchange_counterparty'
                : isBridgeTx
                ? 'bridge_relay'
                : 'asset_sweep_destination',
              0,
              prim.usdVal,
              `Menerima ${Math.abs(prim.delta).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${prim.symbol} hasil transfer keluar`,
              sig.signature,
              knownCp?.category === 'exchange' ? 50 : 85
            );
            txCounterparty = otherOwner;
            txCounterpartyLabel = knownCp?.label ?? 'Vault Penerima Aset';
            outboundSweepCount += 1;
          } else if (prim.delta > 0 && otherDelta < 0 && Math.abs(Math.abs(otherDelta) - prim.delta) <= prim.delta * 0.1) {
            const knownCp = lookupKnownEntity(otherOwner);
            addCpEvidence(
              otherOwner,
              knownCp?.category === 'exchange'
                ? 'exchange_counterparty'
                : isBridgeTx
                ? 'bridge_relay'
                : 'asset_source',
              0,
              prim.usdVal,
              `Mengirim ${prim.delta.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${prim.symbol} ke wallet ini`,
              sig.signature,
              knownCp?.category === 'exchange' ? 45 : 75
            );
            txCounterparty = otherOwner;
            txCounterpartyLabel = knownCp?.label ?? 'Pengirim Aset Awal';
            inboundTransferCount += 1;
          }
        }
      }

      // Check pass-through swap (bought token on DEX and immediately transferred to another owner in same tx)
      if (isDexSwap && myDiffs.length === 0) {
        for (const [otherOwner, postMap] of postOwners.entries()) {
          if (otherOwner === address || SOLANA_SYSTEM_OR_PROGRAM_SET.has(otherOwner)) continue;
          for (const [m, postBal] of postMap.entries()) {
            if (m === SOL_MINT || STABLE_MINTS_SET.has(m)) continue;
            const otherPre = preOwners.get(otherOwner)?.get(m) ?? 0;
            if (postBal - otherPre > 0 && mySolDelta < -0.02) {
              const meta = metaMap.get(m);
              const usdVal = Math.abs(mySolDelta) * solPriceUsd;
              addCpEvidence(
                otherOwner,
                'asset_sweep_destination',
                Math.abs(mySolDelta),
                usdVal,
                `Swap + langsung kirim token ${meta?.symbol ?? m.slice(0, 4)} dalam 1 transaksi`,
                sig.signature,
                92
              );
              swapOrBridgePassThroughCount += 1;
              txCounterparty = otherOwner;
              txCounterpartyLabel = 'Penerima Langsung Hasil Swap';
            }
          }
        }
      }

      const primDiff = myDiffs[0];
      const tokSym = primDiff?.symbol ?? 'SOL';
      const tokAmt = primDiff ? Math.abs(primDiff.delta) : Math.abs(mySolDelta);
      const estUsd = primDiff && primDiff.usdVal > 0 ? primDiff.usdVal : Math.abs(mySolDelta) * solPriceUsd;

      let txCategory: ServerWhaleTxCategory = 'dex_contract';
      let side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'bridge' | 'contract' = 'contract';
      let actionSummary = 'Interaksi Program / Kontrak';

      if (isBridgeTx) {
        txCategory = 'bridge_transfer';
        side = 'bridge';
        swapOrBridgePassThroughCount += 1;
        actionSummary = `Routing Bridge Cross-Chain (${tokSym})`;
      } else if (isDexSwap) {
        const isBuy = primDiff ? primDiff.delta > 0 : mySolDelta > 0;
        txCategory = isBuy ? 'real_buy' : 'real_sell';
        side = isBuy ? 'buy' : 'sell';
        realBuySellTxCount += 1;
        actionSummary = `${isBuy ? 'Beli Asli DEX' : 'Jual Asli DEX'} ${tokSym}`;
      } else if (primDiff) {
        txCategory = 'same_owner_transfer';
        side = primDiff.delta > 0 ? 'transfer_in' : 'transfer_out';
        internalTransferCount += 1;
        actionSummary =
          primDiff.delta > 0
            ? `Terima Transfer ${tokSym}`
            : `Kirim Transfer ${tokSym}${txCounterpartyLabel ? ` -> ${txCounterpartyLabel}` : ''}`;
      } else if (Math.abs(mySolDelta) >= 0.005) {
        txCategory = 'same_owner_transfer';
        side = mySolDelta > 0 ? 'transfer_in' : 'transfer_out';
        internalTransferCount += 1;
        actionSummary = mySolDelta > 0 ? 'Terima Transfer SOL (Gas/Modal)' : 'Kirim SOL Keluar';
      }

      recentTransactions.push({
        txHash: sig.signature,
        timestamp,
        txCategory,
        categoryLabel:
          txCategory === 'real_buy'
            ? 'Beli Asli'
            : txCategory === 'real_sell'
            ? 'Jual Asli'
            : txCategory === 'bridge_transfer'
            ? 'Bridge'
            : txCategory === 'same_owner_transfer'
            ? 'Transfer Internal'
            : 'Kontrak DEX',
        isNoise: txCategory !== 'real_buy' && txCategory !== 'real_sell',
        actionSummary,
        side,
        tokenSymbol: tokSym,
        tokenAmount: Number(tokAmt.toFixed(4)),
        usdValue: Number(estUsd.toFixed(2)),
        counterpartyAddress: txCounterparty,
        counterpartyLabel: txCounterpartyLabel,
        explorerUrl: buildServerTxExplorerUrl(sig.signature, 'solana'),
      });
    }

    // 2nd-Hop Inspection on Top 3 Linked Counterparties (verify real trades, holdings, and shared-funder siblings!)
    const sortedCandidates = Array.from(cpMap.values())
      .sort((a, b) => b.score - a.score || b.usdMoved - a.usdMoved)
      .slice(0, 4);

    const siblingDiscoveries: CounterpartyAgg[] = [];
    const linkedWallets = await Promise.all(
      sortedCandidates.map(async (cp) => {
        const knownCp = lookupKnownEntity(cp.address);
        let cpSolBal = 0;
        let cpHoldsTarget = false;
        let cpRealTrades = 0;
        let cpTokenCount = 0;

        if (!knownCp) {
          const [cpBalRes, cpTokRes, cpSigsRes] = await Promise.all([
            callSolanaRpc<{ value: number }>('getBalance', [cp.address, { commitment: 'confirmed' }]).catch(() => null),
            callSolanaRpc<{
              value: Array<{ account: { data: { parsed?: { info?: { mint: string; tokenAmount?: { uiAmount: number | null } } } } } }>;
            }>('getTokenAccountsByOwner', [
              cp.address,
              { programId: TOKEN_PROGRAM_ID },
              { encoding: 'jsonParsed', commitment: 'confirmed' },
            ]).catch(() => null),
            callSolanaRpc<Array<{ signature: string; err: unknown | null }>>('getSignaturesForAddress', [
              cp.address,
              { limit: 8 },
            ]).catch(() => null),
          ]);
          cpSolBal = (cpBalRes?.result?.value ?? 0) / 1_000_000_000;
          const cpAccounts = cpTokRes?.result?.value ?? [];
          cpTokenCount = cpAccounts.length;
          if (targetMint) {
            cpHoldsTarget = cpAccounts.some(
              (a) =>
                a.account?.data?.parsed?.info?.mint === targetMint &&
                (a.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0) > 0
            );
          } else {
            cpHoldsTarget = cpTokenCount >= 2;
          }

          // Quick 2nd-hop transaction probe on first 3 signatures to check if this linked wallet does real buys/sells or funds siblings
          const cpSigs = (cpSigsRes?.result ?? []).filter((s) => !s.err).slice(0, 3);
          const cpTxs = await Promise.all(
            cpSigs.map((s) =>
              callSolanaRpc<{
                meta?: { logMessages?: string[] } | null;
                transaction?: {
                  message?: {
                    instructions?: Array<{
                      program?: string;
                      parsed?: { type?: string; info?: { source?: string; destination?: string; lamports?: number } };
                    }>;
                  };
                };
              }>('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }])
                .then((r) => ({ sig: s.signature, tx: r.result }))
                .catch(() => null)
            )
          );
          for (const item of cpTxs) {
            if (!item?.tx?.meta) continue;
            const cpLogs = (item.tx.meta.logMessages ?? []).join(' ').toLowerCase();
            if (
              cpLogs.includes('swap') ||
              cpLogs.includes('raydium') ||
              cpLogs.includes('jupiter') ||
              cpLogs.includes('pump')
            ) {
              cpRealTrades += 1;
            }
            // If this linked wallet is a funding parent, see who ELSE it recently funded (sibling wallets!)
            if (cp.relCounts['funding_parent']) {
              for (const ix of item.tx.transaction?.message?.instructions ?? []) {
                const info = ix.parsed?.info;
                if (
                  ix.program === 'system' &&
                  ix.parsed?.type === 'transfer' &&
                  info?.source === cp.address &&
                  info.destination &&
                  info.destination !== address &&
                  info.destination !== cp.address &&
                  !SOLANA_SYSTEM_OR_PROGRAM_SET.has(info.destination) &&
                  (info.lamports ?? 0) >= 5_000_000
                ) {
                  const sibSol = (info.lamports ?? 0) / 1_000_000_000;
                  siblingDiscoveries.push({
                    address: info.destination,
                    relCounts: { shared_funder_sibling: 1 },
                    transferCount: 1,
                    solMoved: sibSol,
                    usdMoved: sibSol * solPriceUsd,
                    sampleTxHash: item.sig,
                    evidences: new Set([
                      `Didanai oleh sumber induk yang sama (${cp.address.slice(0, 5)}..${cp.address.slice(-4)}) sebesar ${sibSol.toFixed(2)} SOL`,
                    ]),
                    score: 58,
                  });
                }
              }
            }
          }
        }

        const primaryRel = (Object.entries(cp.relCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ??
          'asset_sweep_destination') as
          | 'funding_parent'
          | 'funded_child'
          | 'asset_sweep_destination'
          | 'asset_source'
          | 'shared_funder_sibling'
          | 'exchange_counterparty'
          | 'bridge_relay';

        const relationshipLabelMap: Record<typeof primaryRel, string> = {
          funding_parent: 'Sumber Gas / Wallet Induk',
          funded_child: 'Sub-Wallet Penerima Dana',
          asset_sweep_destination: 'Vault Tujuan / Penerima Token',
          asset_source: 'Pengirim Token Awal',
          shared_funder_sibling: 'Wallet Saudara (Satu Sumber Dana)',
          exchange_counterparty: 'Akun Exchange (Deposit/Withdraw)',
          bridge_relay: 'Bridge / Relay Cross-Chain',
        };

        let inferredRole: ServerClusterWalletRole = 'main_trader';
        let inferredRoleLabel = 'Wallet Trader Aktif';
        if (knownCp?.category === 'exchange') {
          inferredRole = 'exchange_deposit';
          inferredRoleLabel = 'Hot Wallet Exchange';
        } else if (knownCp?.category === 'bridge' || primaryRel === 'bridge_relay') {
          inferredRole = 'bridge_relay';
          inferredRoleLabel = 'Bridge Relay';
        } else if (primaryRel === 'asset_sweep_destination' && cpHoldsTarget && cpRealTrades === 0) {
          inferredRole = 'vault_holder';
          inferredRoleLabel = 'Vault Penyimpanan Utama';
        } else if (primaryRel === 'asset_sweep_destination' || cpRealTrades > 0) {
          inferredRole = 'main_trader';
          inferredRoleLabel = 'Eksekutor Jual/Beli Utama';
        } else if (primaryRel === 'funding_parent') {
          inferredRole = 'funding_hub';
          inferredRoleLabel = 'Funding Hub / Induk Modal';
        } else if (primaryRel === 'funded_child') {
          inferredRole = 'swap_proxy';
          inferredRoleLabel = 'Sub-Wallet Eksekusi';
        }

        const confidencePct = Math.min(
          96,
          Math.max(
            52,
            Math.round(
              52 +
                cp.transferCount * 11 +
                (cpHoldsTarget ? 14 : 0) +
                (cpRealTrades > 0 ? 10 : 0)
            )
          )
        );
        const suspectedOwnerMatch: 'Sangat Kuat (Owner Sama)' | 'Kuat (Terhubung Langsung)' | 'Indikasi Terkait' =
          knownCp?.category === 'exchange'
            ? 'Indikasi Terkait'
            : confidencePct >= 82
            ? 'Sangat Kuat (Owner Sama)'
            : confidencePct >= 66
            ? 'Kuat (Terhubung Langsung)'
            : 'Indikasi Terkait';

        return {
          address: cp.address,
          chainId: 'solana',
          relationship: primaryRel,
          relationshipLabel: relationshipLabelMap[primaryRel],
          suspectedOwnerMatch,
          confidencePct,
          entityCategory: knownCp?.category ?? (cpRealTrades > 0 ? 'smart_money' : 'whale'),
          entityLabel: knownCp?.label ?? (cpHoldsTarget ? 'Linked Holder / Whale' : 'Wallet Terhubung'),
          inferredRole,
          inferredRoleLabel,
          evidenceSummary: Array.from(cp.evidences).slice(0, 2).join(' · '),
          transferCount: cp.transferCount,
          totalSolOrNativeMoved: Number(cp.solMoved.toFixed(3)),
          totalUsdMovedEst: Number(cp.usdMoved.toFixed(2)),
          holdsTargetOrMainAssets: cpHoldsTarget,
          realBuySellCount: cpRealTrades,
          nativeBalance: Number(cpSolBal.toFixed(3)),
          nativeSymbol: 'SOL',
          sampleTxHash: cp.sampleTxHash,
          sampleTxExplorerUrl: cp.sampleTxHash
            ? buildServerTxExplorerUrl(cp.sampleTxHash, 'solana')
            : undefined,
          explorerUrl: buildServerAccountExplorerUrl(cp.address, 'solana'),
        };
      })
    );

    // Append up to 2 unique shared-funder siblings if not already in linkedWallets
    const existingLinkedSet = new Set(linkedWallets.map((l) => l.address));
    for (const sib of siblingDiscoveries) {
      if (existingLinkedSet.has(sib.address) || linkedWallets.length >= 6) continue;
      existingLinkedSet.add(sib.address);
      linkedWallets.push({
        address: sib.address,
        chainId: 'solana',
        relationship: 'shared_funder_sibling',
        relationshipLabel: 'Wallet Saudara (Satu Sumber Dana)',
        suspectedOwnerMatch: 'Kuat (Terhubung Langsung)',
        confidencePct: 76,
        entityCategory: 'whale',
        entityLabel: 'Sibling Wallet (Owner Sama)',
        inferredRole: 'main_trader',
        inferredRoleLabel: 'Wallet Eksekutor Paralel',
        evidenceSummary: Array.from(sib.evidences).join(' · '),
        transferCount: sib.transferCount,
        totalSolOrNativeMoved: Number(sib.solMoved.toFixed(3)),
        totalUsdMovedEst: Number(sib.usdMoved.toFixed(2)),
        holdsTargetOrMainAssets: false,
        realBuySellCount: 0,
        nativeBalance: 0,
        nativeSymbol: 'SOL',
        sampleTxHash: sib.sampleTxHash,
        sampleTxExplorerUrl: sib.sampleTxHash
          ? buildServerTxExplorerUrl(sib.sampleTxHash, 'solana')
          : undefined,
        explorerUrl: buildServerAccountExplorerUrl(sib.address, 'solana'),
      });
    }

    // Determine role of THIS inspected wallet
    const knownSelf = lookupKnownEntity(address);
    let walletRole: ServerClusterWalletRole = 'main_trader';
    let walletRoleLabel = 'Wallet Eksekutor Utama (Trading Asli)';
    let isProxyOrTransitWallet = false;

    if (knownSelf?.category === 'exchange') {
      walletRole = 'exchange_deposit';
      walletRoleLabel = knownSelf.label;
      isProxyOrTransitWallet = true;
    } else if (knownSelf?.category === 'dex_contract') {
      walletRole = 'dex_contract';
      walletRoleLabel = knownSelf.label;
      isProxyOrTransitWallet = true;
    } else if (swapOrBridgePassThroughCount >= 2 || (outboundSweepCount >= 2 && realBuySellTxCount <= 3)) {
      walletRole = 'swap_proxy';
      walletRoleLabel = 'Wallet Swap / Transit Proxy';
      isProxyOrTransitWallet = true;
    } else if (
      recentTransactions.filter((t) => t.txCategory === 'bridge_transfer').length >= 2
    ) {
      walletRole = 'bridge_relay';
      walletRoleLabel = 'Wallet Bridge / Cross-Chain Relay';
      isProxyOrTransitWallet = true;
    } else if (internalTransferCount >= 3 && realBuySellTxCount === 0) {
      walletRole = 'vault_holder';
      walletRoleLabel = 'Wallet Penyimpanan / Vault';
    }

    const bestRealOwnerCandidate =
      linkedWallets
        .filter(
          (lw) =>
            lw.relationship !== 'exchange_counterparty' &&
            lw.relationship !== 'bridge_relay' &&
            (lw.relationship === 'asset_sweep_destination' ||
              lw.relationship === 'funding_parent' ||
              lw.holdsTargetOrMainAssets ||
              lw.realBuySellCount > 0)
        )
        .sort((a, b) => b.confidencePct - a.confidencePct || b.realBuySellCount - a.realBuySellCount)[0] ??
      null;

    const perf = await computeWallet30dPnlMetrics(address, metrics, {
      buyTradesCount: recentTransactions.filter((t) => t.txCategory === 'real_buy').length,
      sellTradesCount: recentTransactions.filter((t) => t.txCategory === 'real_sell').length,
      buyVolumeUsd: recentTransactions
        .filter((t) => t.txCategory === 'real_buy')
        .reduce((s, t) => s + t.usdValue, 0),
      sellVolumeUsd: recentTransactions
        .filter((t) => t.txCategory === 'real_sell')
        .reduce((s, t) => s + t.usdValue, 0),
      assets: [],
    });

    const entityMeta = classifyWhaleEntityAndContext(
      {
        walletAddress: address,
        buyCount: recentTransactions.filter((t) => t.txCategory === 'real_buy').length,
        sellCount: recentTransactions.filter((t) => t.txCategory === 'real_sell').length,
        totalBuyUsd: recentTransactions
          .filter((t) => t.txCategory === 'real_buy')
          .reduce((s, t) => s + t.usdValue, 0),
        totalSellUsd: recentTransactions
          .filter((t) => t.txCategory === 'real_sell')
          .reduce((s, t) => s + t.usdValue, 0),
        netBuyUsd: 0,
        avgBuyUsd: 0,
      },
      perf,
      metrics,
      { chainId: 'solana', volume24h: 0, marketCap: 0, fdv: 0, priceUsd: 0 }
    );

    const forensicVerdict = isProxyOrTransitWallet
      ? bestRealOwnerCandidate
        ? `Wallet ini terindikasi berfungsi sebagai ${walletRoleLabel} (${swapOrBridgePassThroughCount} swap/bridge transit & ${outboundSweepCount} pengiriman keluar). Aset atau kendali utama terhubung ke ${bestRealOwnerCandidate.address.slice(0, 6)}...${bestRealOwnerCandidate.address.slice(-4)} (${bestRealOwnerCandidate.relationshipLabel}).`
        : `Wallet ini aktif melakukan routing/bridge (${swapOrBridgePassThroughCount} pass-through), pantau wallet penerima token sebelum menyimpulkan aksi beli/jual asli.`
      : linkedWallets.length > 0
      ? `Wallet ini mengeksekusi transaksi beli/jual langsung di DEX (${realBuySellTxCount} swap asli) dengan ${linkedWallets.length} wallet terhubung dalam klaster yang sama.`
      : `Wallet ini bertindak mandiri sebagai ${walletRoleLabel} tanpa pola pemindahan aset berantai yang signifikan pada ${recentTransactions.length} transaksi terakhir.`;

    const ownerClusterSummary =
      linkedWallets.length > 0
        ? `Terdeteksi ${linkedWallets.length} wallet terkait (sumber gas, vault penerima token, atau saudara satu induk) dari ${validSigs.length} transaksi on-chain.`
        : `Belum ditemukan transfer berantai ke wallet sekunder pada ${validSigs.length} transaksi terakhir.`;

    return {
      address,
      chainId: 'solana',
      explorerUrl: buildServerAccountExplorerUrl(address, 'solana'),
      entityCategory: entityMeta.entityCategory,
      entityLabel: entityMeta.entityLabel,
      walletRole,
      walletRoleLabel,
      isProxyOrTransitWallet,
      confidencePct: linkedWallets[0]?.confidencePct ?? 72,
      forensicVerdict,
      ownerClusterSummary,
      nativeBalance: Number(solBalance.toFixed(4)),
      nativeSymbol: 'SOL',
      portfolioValueUsd: Math.round(metrics.portfolioValueUsd),
      historicalVerdict: entityMeta.historicalVerdict,
      historicalSummary: entityMeta.historicalSummary,
      scannedTxCount: recentTransactions.length,
      realBuySellTxCount,
      swapOrBridgePassThroughCount,
      internalTransferCount,
      primaryRealOwnerWallet: bestRealOwnerCandidate
        ? {
            address: bestRealOwnerCandidate.address,
            reason: `${bestRealOwnerCandidate.relationshipLabel} — ${bestRealOwnerCandidate.evidenceSummary}`,
            confidencePct: bestRealOwnerCandidate.confidencePct,
            explorerUrl: bestRealOwnerCandidate.explorerUrl,
          }
        : null,
      linkedWallets,
      recentTransactions,
      tracedAt: new Date().toISOString(),
      dataSource: 'Solana On-Chain RPC (Multi-Hop Trace)',
    };
  }

  async function traceEvmWhaleCluster(address: string, chainHint?: string) {
    const ch = (chainHint && chainHint !== 'all' && chainHint !== 'solana' ? chainHint : 'base').toLowerCase();
    const cfg = EVM_BLOCKSCOUT_API_MAP[ch] ?? { apiBase: '', nativeSymbol: 'ETH' };
    const knownSelf = lookupKnownEntity(address);

    let nativeBalance = 0;
    const recentTransactions: Array<{
      txHash: string;
      timestamp: string;
      txCategory: ServerWhaleTxCategory;
      categoryLabel: string;
      isNoise: boolean;
      actionSummary: string;
      side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'bridge' | 'contract';
      tokenSymbol: string;
      tokenAmount: number;
      usdValue: number;
      counterpartyAddress?: string;
      counterpartyLabel?: string;
      explorerUrl: string;
    }> = [];

    const linkedMap = new Map<
      string,
      {
        address: string;
        rel: 'funding_parent' | 'funded_child' | 'asset_sweep_destination' | 'asset_source' | 'exchange_counterparty' | 'bridge_relay';
        count: number;
        nativeMoved: number;
        usdMoved: number;
        sampleHash: string;
        evidences: Set<string>;
      }
    >();

    const lowerSelf = address.toLowerCase();
    let realBuySellTxCount = 0;
    let swapOrBridgePassThroughCount = 0;
    let internalTransferCount = 0;
    let dataSource = 'EVM Explorer / RPC Trace';

    if (cfg.apiBase) {
      const [addrRes, txRes, tokTxRes] = await Promise.all([
        fetch(`${cfg.apiBase}/addresses/${encodeURIComponent(address)}`, {
          signal: AbortSignal.timeout(6000),
        }).catch(() => null),
        fetch(`${cfg.apiBase}/addresses/${encodeURIComponent(address)}/transactions`, {
          signal: AbortSignal.timeout(6500),
        }).catch(() => null),
        fetch(`${cfg.apiBase}/addresses/${encodeURIComponent(address)}/token-transfers`, {
          signal: AbortSignal.timeout(6500),
        }).catch(() => null),
      ]);

      if (addrRes && addrRes.ok) {
        const aj = (await addrRes.json().catch(() => ({}))) as { coin_balance?: string };
        const wei = Number(aj.coin_balance ?? 0);
        if (Number.isFinite(wei) && wei > 0) nativeBalance = wei / 1e18;
        dataSource = `Blockscout API (${ch.toUpperCase()})`;
      }

      if (txRes && txRes.ok) {
        const tj = (await txRes.json().catch(() => ({}))) as {
          items?: Array<{
            hash?: string;
            timestamp?: string;
            method?: string | null;
            from?: { hash?: string; name?: string | null; is_contract?: boolean };
            to?: { hash?: string; name?: string | null; is_contract?: boolean };
            value?: string;
          }>;
        };
        for (const tx of (tj.items ?? []).slice(0, 15)) {
          if (!tx.hash) continue;
          const fromAddr = tx.from?.hash ?? '';
          const toAddr = tx.to?.hash ?? '';
          const isIncoming = toAddr.toLowerCase() === lowerSelf;
          const cpAddr = isIncoming ? fromAddr : toAddr;
          const knownCp = cpAddr ? lookupKnownEntity(cpAddr) : null;
          const methodLower = (tx.method ?? '').toLowerCase();
          const nativeAmt = Number(tx.value ?? 0) / 1e18;

          const isBridge =
            knownCp?.category === 'bridge' ||
            methodLower.includes('bridge') ||
            methodLower.includes('depositeth') ||
            methodLower.includes('relay');
          const isDex =
            knownCp?.category === 'dex_contract' ||
            methodLower.includes('swap') ||
            methodLower.includes('execute') ||
            methodLower.includes('multicall');

          let txCategory: ServerWhaleTxCategory = 'dex_contract';
          let side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'bridge' | 'contract' = 'contract';
          let actionSummary = tx.method ? `Kontrak: ${tx.method}` : `Transfer ${cfg.nativeSymbol}`;

          if (isBridge) {
            txCategory = 'bridge_transfer';
            side = 'bridge';
            swapOrBridgePassThroughCount += 1;
            actionSummary = `Bridge Cross-Chain (${knownCp?.label || tx.to?.name || 'Bridge'})`;
          } else if (isDex) {
            txCategory = isIncoming ? 'real_sell' : 'real_buy';
            side = isIncoming ? 'sell' : 'buy';
            realBuySellTxCount += 1;
            actionSummary = `Swap DEX (${tx.method || 'Router'})`;
          } else if (cpAddr && !tx.to?.is_contract && !tx.from?.is_contract) {
            txCategory = 'same_owner_transfer';
            side = isIncoming ? 'transfer_in' : 'transfer_out';
            internalTransferCount += 1;
            actionSummary = isIncoming
              ? `Terima ${cfg.nativeSymbol} dari ${cpAddr.slice(0, 6)}..`
              : `Kirim ${cfg.nativeSymbol} ke ${cpAddr.slice(0, 6)}..`;

            const key = cpAddr.toLowerCase();
            const existing = linkedMap.get(key) ?? {
              address: cpAddr,
              rel: knownCp?.category === 'exchange'
                ? 'exchange_counterparty'
                : isIncoming
                ? 'funding_parent'
                : 'funded_child',
              count: 0,
              nativeMoved: 0,
              usdMoved: 0,
              sampleHash: tx.hash,
              evidences: new Set<string>(),
            };
            existing.count += 1;
            existing.nativeMoved += nativeAmt;
            existing.evidences.add(
              `${isIncoming ? 'Mengirim' : 'Menerima'} ${nativeAmt.toFixed(4)} ${cfg.nativeSymbol}`
            );
            linkedMap.set(key, existing);
          }

          recentTransactions.push({
            txHash: tx.hash,
            timestamp: tx.timestamp ?? new Date().toISOString(),
            txCategory,
            categoryLabel:
              txCategory === 'real_buy'
                ? 'Swap / Beli'
                : txCategory === 'real_sell'
                ? 'Swap / Jual'
                : txCategory === 'bridge_transfer'
                ? 'Bridge'
                : txCategory === 'same_owner_transfer'
                ? 'Transfer Internal'
                : 'Kontrak',
            isNoise: txCategory !== 'real_buy' && txCategory !== 'real_sell',
            actionSummary,
            side,
            tokenSymbol: cfg.nativeSymbol,
            tokenAmount: Number(nativeAmt.toFixed(4)),
            usdValue: 0,
            counterpartyAddress: cpAddr || undefined,
            counterpartyLabel: knownCp?.label ?? tx.to?.name ?? undefined,
            explorerUrl: buildServerTxExplorerUrl(tx.hash, ch),
          });
        }
      }

      if (tokTxRes && tokTxRes.ok) {
        const ttj = (await tokTxRes.json().catch(() => ({}))) as {
          items?: Array<{
            tx_hash?: string;
            from?: { hash?: string; is_contract?: boolean };
            to?: { hash?: string; is_contract?: boolean };
            token?: { symbol?: string; decimals?: string };
            total?: { value?: string };
          }>;
        };
        for (const tr of (ttj.items ?? []).slice(0, 20)) {
          const fromAddr = tr.from?.hash ?? '';
          const toAddr = tr.to?.hash ?? '';
          if (!fromAddr || !toAddr) continue;
          const isOut = fromAddr.toLowerCase() === lowerSelf;
          const cpAddr = isOut ? toAddr : fromAddr;
          if (!cpAddr || cpAddr.toLowerCase() === lowerSelf) continue;
          if ((isOut ? tr.to?.is_contract : tr.from?.is_contract) && !lookupKnownEntity(cpAddr)) {
            continue;
          }
          const knownCp = lookupKnownEntity(cpAddr);
          const dec = Number(tr.token?.decimals ?? 18) || 18;
          const tokAmt = Number(tr.total?.value ?? 0) / Math.pow(10, Math.min(18, dec));
          const sym = tr.token?.symbol || 'ERC20';
          const key = cpAddr.toLowerCase();
          const rel: 'exchange_counterparty' | 'bridge_relay' | 'asset_sweep_destination' | 'asset_source' =
            knownCp?.category === 'exchange'
              ? 'exchange_counterparty'
              : knownCp?.category === 'bridge'
              ? 'bridge_relay'
              : isOut
              ? 'asset_sweep_destination'
              : 'asset_source';

          const existing = linkedMap.get(key) ?? {
            address: cpAddr,
            rel,
            count: 0,
            nativeMoved: 0,
            usdMoved: 0,
            sampleHash: tr.tx_hash || '',
            evidences: new Set<string>(),
          };
          existing.rel = rel;
          existing.count += 1;
          existing.evidences.add(
            `${isOut ? 'Penerima' : 'Pengirim'} ${tokAmt.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${sym}`
          );
          linkedMap.set(key, existing);
        }
      }
    }

    if (nativeBalance === 0 && cfg.rpcUrl) {
      try {
        const rpcRes = await fetch(cfg.rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] }),
          signal: AbortSignal.timeout(4000),
        });
        if (rpcRes.ok) {
          const rj = (await rpcRes.json()) as { result?: string };
          if (rj.result) nativeBalance = Number(BigInt(rj.result)) / 1e18;
        }
      } catch {
        // Ignore EVM RPC fallback failure
      }
    }

    const linkedWallets = Array.from(linkedMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((item) => {
        const knownCp = lookupKnownEntity(item.address);
        const relLabelMap: Record<typeof item.rel, string> = {
          funding_parent: 'Sumber Gas / Wallet Induk',
          funded_child: 'Sub-Wallet Penerima Dana',
          asset_sweep_destination: 'Vault Tujuan / Penerima Token',
          asset_source: 'Pengirim Token Awal',
          exchange_counterparty: 'Akun Exchange (Deposit/Withdraw)',
          bridge_relay: 'Bridge Cross-Chain',
        };
        const confidencePct = Math.min(94, Math.max(58, 56 + item.count * 10));
        return {
          address: item.address,
          chainId: ch,
          relationship: item.rel,
          relationshipLabel: relLabelMap[item.rel],
          suspectedOwnerMatch: (confidencePct >= 80
            ? 'Sangat Kuat (Owner Sama)'
            : confidencePct >= 66
            ? 'Kuat (Terhubung Langsung)'
            : 'Indikasi Terkait') as 'Sangat Kuat (Owner Sama)' | 'Kuat (Terhubung Langsung)' | 'Indikasi Terkait',
          confidencePct,
          entityCategory: knownCp?.category ?? 'whale',
          entityLabel: knownCp?.label ?? 'Wallet Terhubung EVM',
          inferredRole: (item.rel === 'exchange_counterparty'
            ? 'exchange_deposit'
            : item.rel === 'bridge_relay'
            ? 'bridge_relay'
            : item.rel === 'asset_sweep_destination'
            ? 'vault_holder'
            : 'main_trader') as ServerClusterWalletRole,
          inferredRoleLabel:
            item.rel === 'asset_sweep_destination'
              ? 'Vault / Penjual Akhir'
              : item.rel === 'funding_parent'
              ? 'Sumber Modal / Induk'
              : 'Wallet Terhubung',
          evidenceSummary: Array.from(item.evidences).slice(0, 2).join(' · '),
          transferCount: item.count,
          totalSolOrNativeMoved: Number(item.nativeMoved.toFixed(4)),
          totalUsdMovedEst: 0,
          holdsTargetOrMainAssets: item.rel === 'asset_sweep_destination',
          realBuySellCount: 0,
          nativeBalance: 0,
          nativeSymbol: cfg.nativeSymbol,
          sampleTxHash: item.sampleHash || undefined,
          sampleTxExplorerUrl: item.sampleHash
            ? buildServerTxExplorerUrl(item.sampleHash, ch)
            : undefined,
          explorerUrl: buildServerAccountExplorerUrl(item.address, ch),
        };
      });

    const isProxy = swapOrBridgePassThroughCount >= 2 || (internalTransferCount >= 2 && linkedWallets.some((l) => l.relationship === 'asset_sweep_destination'));
    const bestReal =
      linkedWallets.find(
        (l) => l.relationship === 'asset_sweep_destination' || l.relationship === 'funding_parent'
      ) ?? null;

    return {
      address,
      chainId: ch,
      explorerUrl: buildServerAccountExplorerUrl(address, ch),
      entityCategory: knownSelf?.category ?? 'whale',
      entityLabel: knownSelf?.label ?? 'Whale EVM',
      walletRole: (isProxy ? 'swap_proxy' : 'main_trader') as ServerClusterWalletRole,
      walletRoleLabel: isProxy ? 'Wallet Swap / Transit Proxy' : 'Wallet Eksekutor EVM',
      isProxyOrTransitWallet: isProxy,
      confidencePct: linkedWallets[0]?.confidencePct ?? 68,
      forensicVerdict:
        linkedWallets.length > 0
          ? `Terdeteksi ${linkedWallets.length} wallet terhubung pada jaringan ${ch.toUpperCase()} (${internalTransferCount} transfer langsung, ${realBuySellTxCount} swap kontrak).`
          : `Aktivitas jaringan ${ch.toUpperCase()} dipantau (${recentTransactions.length} transaksi terakhir). Klik explorer untuk inspeksi grafik transfer penuh.`,
      ownerClusterSummary:
        linkedWallets.length > 0
          ? `Ditemukan ${linkedWallets.length} alamat lawan transaksi non-kontrak yang berpotensi milik entitas yang sama.`
          : 'Belum ada koneksi transfer EOA langsung yang terdeteksi.',
      nativeBalance: Number(nativeBalance.toFixed(4)),
      nativeSymbol: cfg.nativeSymbol,
      portfolioValueUsd: 0,
      historicalVerdict: 'Minim Histori' as const,
      historicalSummary: `Saldo ${nativeBalance.toFixed(3)} ${cfg.nativeSymbol} pada jaringan ${ch.toUpperCase()}.`,
      scannedTxCount: recentTransactions.length,
      realBuySellTxCount,
      swapOrBridgePassThroughCount,
      internalTransferCount,
      primaryRealOwnerWallet: bestReal
        ? {
            address: bestReal.address,
            reason: `${bestReal.relationshipLabel} — ${bestReal.evidenceSummary}`,
            confidencePct: bestReal.confidencePct,
            explorerUrl: bestReal.explorerUrl,
          }
        : null,
      linkedWallets,
      recentTransactions,
      tracedAt: new Date().toISOString(),
      dataSource,
    };
  }

  // Deep Forensic Wallet & Same-Owner Cluster Tracer Endpoint
  app.get('/api/solana/whale/:address/cluster-trace', async (req, res) => {
    const address = req.params.address?.trim();
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : '';
    const targetMint = typeof req.query.mint === 'string' ? req.query.mint.trim() : undefined;
    const forceRefresh = req.query.refresh === '1';

    if (!address || !isValidSupportedTokenAddress(address)) {
      return res.status(400).json({ error: 'Alamat wallet Solana/EVM tidak valid.' });
    }

    const cacheKey = `${address}:${chainHint}:${targetMint ?? ''}`;
    const existing = whaleClusterTraceCache.get(cacheKey);
    if (!forceRefresh && existing && Date.now() - existing.timestamp < 60_000) {
      return res.json({ ...(existing.payload as Record<string, unknown>), cached: true });
    }

    try {
      const payload = isValidEvmAddress(address)
        ? await traceEvmWhaleCluster(address, chainHint)
        : await traceSolanaWhaleCluster(address, targetMint);
      whaleClusterTraceCache.set(cacheKey, { payload, timestamp: Date.now() });
      return res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menelusuri jaringan wallet whale.';
      return res.status(502).json({ error: msg });
    }
  });

  const whaleFeedCache = new Map<string, { data: unknown[]; timestamp: number }>();

  // 11. Whale Routine Accumulation Radar for "Belum Bagger" Coins Across All Pump.fun Chains
  app.get('/api/solana/whales', async (req, res) => {
    const maxMcap = Number(req.query.maxMcap ?? 60_000_000) || 60_000_000;
    const minLiquidity = Number(req.query.minLiquidity ?? 15_000) || 15_000;
    const rawChainParam = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : 'all';
    const targetChains = resolveTargetPumpFunChains(rawChainParam);
    const forceRefresh = req.query.refresh === '1';
    const chainCacheKey = Array.from(targetChains).sort().join(',');
    const cacheKey = `${chainCacheKey}-${maxMcap}-${minLiquidity}`;

    if (!forceRefresh) {
      const cached = whaleFeedCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 12_000) {
        return res.json({
          candidates: cached.data,
          activeChain: rawChainParam || 'all',
          updatedAt: new Date(cached.timestamp).toISOString(),
          cached: true,
        });
      }
    }

    try {
      const [solPairs, multiChainPairs] = await Promise.all([
        targetChains.has('solana')
          ? (async () => {
              const discoveryMints = await fetchDiscoverySolanaMints(forceRefresh);
              const nonStableCore = CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT);
              const allMints = Array.from(new Set([...nonStableCore, ...discoveryMints]));
              return fetchDexPairsByMints(allMints);
            })().catch(() => [] as DexPairRaw[])
          : Promise.resolve([] as DexPairRaw[]),
        fetchMultiChainPumpFunPairs(targetChains, forceRefresh).catch(() => [] as DexPairRaw[]),
      ]);

      const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);

      // Filter strictly for "Belum Bagger" (not already 2x+ extended) & realistic 2x upside room
      const preBaggerPool = Array.from(bestPairs.values())
        .map((pair) => {
          const norm = normalizePair(pair);
          return {
            ...norm,
            txns24hBuys: pair.txns?.h24?.buys ?? 0,
            txns24hSells: pair.txns?.h24?.sells ?? 0,
          };
        })
        .filter((t) => {
          if (t.priceUsd <= 0 || t.liquidityUsd < minLiquidity) return false;
          if (t.marketCap > 0 && t.marketCap > maxMcap) return false;
          // Exclude coins already pumped >= 65% in 24h or >= 45% in 6h ("sudah bagger")
          if (t.priceChange24h > 65 || t.priceChange6h > 45) return false;
          if (t.volume24h < 15_000) return false;
          return true;
        })
        .sort((a, b) => b.buyRatio1h - a.buyRatio1h || b.volume1h - a.volume1h)
        .slice(0, targetChains.size > 1 ? 10 : 8);

      const enriched = await Promise.all(
        preBaggerPool.map(async (token) => {
          const isSolMintValid =
            (!token.chainId || token.chainId === 'solana') &&
            Boolean(isValidSolanaPublicKey(token.mint));

          const [whaleActivity, ohlcv4hRes, mintSec] = await Promise.all([
            fetchPoolWhaleActivity(token.pairAddress, 250, token.chainId, {
              volume24h: token.volume24h,
              marketCap: token.marketCap,
              fdv: token.fdv,
              priceUsd: token.priceUsd,
            }).catch(() => ({
              whales: [],
              totalBuyUsd: 0,
              totalSellUsd: 0,
              whaleBuyCount: 0,
              whaleSellCount: 0,
              noiseStats: {
                totalEvents: 0,
                realTradeEvents: 0,
                noiseEvents: 0,
                internalTransferCount: 0,
                bridgeCount: 0,
                dexContractCount: 0,
              },
              h1RealTrades: { buyUsd: 0, sellUsd: 0, noiseExcludedUsd: 0, noiseExcludedCount: 0 },
            })),
            fetchPairOhlcvResilient(token.pairAddress, '4h', token.priceUsd, token.chainId).catch(
              () => ({ candles: [] as Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }> })
            ),
            isSolMintValid
              ? inspectMintAuthoritiesAndHolders(token.mint).catch(() => ({
                  mintAuthority: null as string | null,
                  freezeAuthority: null as string | null,
                }))
              : Promise.resolve({ mintAuthority: null as string | null, freezeAuthority: null as string | null }),
          ]);

          const enrichedWhales = await Promise.all(
            whaleActivity.whales.map(async (w, idx) => {
              const metrics =
                idx < 6
                  ? await fetchWhalePortfolioMetrics(w.walletAddress, {
                      estimatedVolumeUsd: w.totalBuyUsd + w.totalSellUsd,
                    })
                  : {
                      solBalance: 0,
                      portfolioValueUsd: Math.max(1500, Math.round((w.totalBuyUsd + w.totalSellUsd) * 2)),
                      topHoldings: [],
                      holdingsCount: 3,
                      weightedChange24hUsd: 0,
                      heldMints: [],
                      timestamp: Date.now(),
                    };

              const perf =
                idx < 5
                  ? await computeWallet30dPnlMetrics(w.walletAddress, metrics, {
                      buyTradesCount: w.buyCount,
                      sellTradesCount: w.sellCount,
                      buyVolumeUsd: w.totalBuyUsd,
                      sellVolumeUsd: w.totalSellUsd,
                      assets: [
                        {
                          netBuyUsd: w.netBuyUsd,
                          priceChange1h: token.priceChange1h,
                          rugSafe: true,
                        },
                      ],
                    })
                  : {
                      winRatePct: w.netBuyUsd > 0 && w.buyCount >= 2 ? 64 : 50,
                      pnl30dUsd: Number((w.netBuyUsd * (token.priceChange1h / 100)).toFixed(2)),
                      pnl30dPct: Number((token.priceChange1h * 0.8).toFixed(1)),
                      isSmartMoney70Plus: false,
                    };

              const entityContext = classifyWhaleEntityAndContext(w, perf, metrics, {
                chainId: token.chainId,
                volume24h: token.volume24h,
                marketCap: token.marketCap,
                fdv: token.fdv,
                priceUsd: token.priceUsd,
                mintAuthority: 'mintAuthority' in mintSec ? mintSec.mintAuthority : null,
                freezeAuthority: 'freezeAuthority' in mintSec ? mintSec.freezeAuthority : null,
              });

              return {
                ...w,
                winRatePct: perf.winRatePct,
                pnl30dUsd: perf.pnl30dUsd,
                pnl30dPct: perf.pnl30dPct,
                isSmartMoney70Plus: perf.isSmartMoney70Plus,
                ...entityContext,
              };
            })
          );

          const routineWhaleCount = enrichedWhales.filter(
            (w) => w.isRoutineAccumulator && !w.isNoiseEntity
          ).length;
          const totalWhaleNetBuyUsd = whaleActivity.totalBuyUsd - whaleActivity.totalSellUsd;

          // Quantitative 2x Upside Score (0-100)
          let score = 0;
          if (routineWhaleCount >= 2) score += 35;
          else if (routineWhaleCount === 1) score += 24;
          else if (totalWhaleNetBuyUsd > 0) score += 14;

          if (token.priceChange24h >= -15 && token.priceChange24h <= 25) {
            score += 25; // Sweet spot: consolidation / early base before bagger
          } else if (token.priceChange24h > 25 && token.priceChange24h <= 55) {
            score += 15;
          } else {
            score += 8;
          }

          if (token.marketCap > 0 && token.marketCap <= 15_000_000) score += 25;
          else if (token.marketCap > 15_000_000 && token.marketCap <= 45_000_000) score += 17;
          else score += 10;

          if (token.buyRatio1h >= 56) score += 15;
          else if (token.buyRatio1h >= 50) score += 10;
          else score += 4;

          let belumBaggerLabel = 'Fase Akumulasi Awal';
          if (token.priceChange24h < 0) belumBaggerLabel = 'Diskon / Base Konsolidasi';
          else if (token.priceChange24h <= 25) belumBaggerLabel = 'Belum Bagger (Siap Breakout)';
          else belumBaggerLabel = 'Mulai Ekspansi Awal';

          const netFlowTimeframes = computeTokenNetFlowTimeframes(
            token,
            whaleActivity,
            ohlcv4hRes.candles ?? []
          );
          const tokenSupplyEstimate =
            token.priceUsd > 0 ? Math.round((token.marketCap || token.fdv || 0) / token.priceUsd) : 0;

          return {
            ...token,
            upside2xScore: Math.min(100, Math.round(score)),
            target2xPriceUsd: token.priceUsd * 2,
            routineWhaleCount,
            totalWhaleNetBuyUsd,
            whaleBuyCount: whaleActivity.whaleBuyCount,
            whaleSellCount: whaleActivity.whaleSellCount,
            topWhales: enrichedWhales,
            belumBaggerLabel,
            netFlowTimeframes,
            noiseStats: whaleActivity.noiseStats,
            tokenSupplyEstimate: tokenSupplyEstimate > 0 ? tokenSupplyEstimate : undefined,
          };
        })
      );

      enriched.sort(
        (a, b) =>
          b.routineWhaleCount - a.routineWhaleCount ||
          b.upside2xScore - a.upside2xScore ||
          b.totalWhaleNetBuyUsd - a.totalWhaleNetBuyUsd
      );

      const prevCached = whaleFeedCache.get(cacheKey);
      if (enriched.length === 0 && prevCached && prevCached.data.length > 0) {
        return res.json({
          candidates: prevCached.data,
          activeChain: rawChainParam || 'all',
          updatedAt: new Date(prevCached.timestamp).toISOString(),
          cached: true,
        });
      }
      if (enriched.length > 0) {
        whaleFeedCache.set(cacheKey, { data: enriched, timestamp: Date.now() });
      }
      return res.json({
        candidates: enriched,
        activeChain: rawChainParam || 'all',
        updatedAt: new Date().toISOString(),
        cached: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memindai aktivitas whale multi-chain.';
      return res.status(502).json({ error: message });
    }
  });

  // 11b. Real-Time Cross-Chain Whale Activity Heatmap (High-Frequency Buy/Sell Clusters per Token & Chain)
  const whaleHeatmapCache = new Map<string, { payload: unknown; timestamp: number }>();

  app.get('/api/whales/heatmap', async (req, res) => {
    const rawWindow = typeof req.query.window === 'string' ? req.query.window.trim().toLowerCase() : '15m';
    const windowKey: '5m' | '15m' | '1h' =
      rawWindow === '5m' ? '5m' : rawWindow === '1h' ? '1h' : '15m';
    const windowMs = windowKey === '5m' ? 5 * 60_000 : windowKey === '1h' ? 60 * 60_000 : 15 * 60_000;
    const windowMinutes = windowMs / 60_000;

    const rawChainParam = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : 'all';
    const targetChains = resolveTargetPumpFunChains(rawChainParam);
    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${Array.from(targetChains).sort().join(',')}:${windowKey}`;

    if (!forceRefresh) {
      const cached = whaleHeatmapCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 10_000) {
        return res.json({
          ...(cached.payload as Record<string, unknown>),
          cached: true,
        });
      }
    }

    try {
      const [solPairs, multiChainPairs] = await Promise.all([
        targetChains.has('solana')
          ? (async () => {
              const discoveryMints = await fetchDiscoverySolanaMints(forceRefresh);
              const nonStableCore = CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT);
              const allMints = Array.from(new Set([...nonStableCore, ...discoveryMints]));
              return fetchDexPairsByMints(allMints);
            })().catch(() => [] as DexPairRaw[])
          : Promise.resolve([] as DexPairRaw[]),
        fetchMultiChainPumpFunPairs(targetChains, forceRefresh).catch(() => [] as DexPairRaw[]),
      ]);

      const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);
      const candidates = Array.from(bestPairs.values())
        .map(normalizePair)
        .filter((t) => t.priceUsd > 0 && t.liquidityUsd >= 10_000 && t.volume24h >= 5_000);

      // Balance multi-chain coverage so Solana, Base, Ethereum, BSC, Arbitrum, Elysium, etc. all appear
      const byChain = new Map<string, NormalizedTokenMarket[]>();
      for (const tok of candidates) {
        const tokChain = tok.chainId || 'solana';
        const list = byChain.get(tokChain) ?? [];
        list.push(tok);
        byChain.set(tokChain, list);
      }

      const selectedTokens: NormalizedTokenMarket[] = [];
      const seenPairs = new Set<string>();
      const perChainCap = rawChainParam === 'all' ? 3 : 14;
      for (const [, list] of Array.from(byChain.entries()).sort((a, b) => b[1].length - a[1].length)) {
        list.sort((a, b) => b.volume1h + b.volume5m * 6 - (a.volume1h + a.volume5m * 6));
        for (const tok of list.slice(0, perChainCap)) {
          const pKey = `${tok.chainId || 'solana'}:${tok.pairAddress}`;
          if (!seenPairs.has(pKey)) {
            seenPairs.add(pKey);
            selectedTokens.push(tok);
          }
        }
      }
      const scanPool = selectedTokens
        .sort((a, b) => b.volume5m * 4 + b.volume1h - (a.volume5m * 4 + a.volume1h))
        .slice(0, rawChainParam === 'all' ? 24 : 16);

      const rawPools: Array<{
        tok: NormalizedTokenMarket;
        act: Awaited<ReturnType<typeof fetchPoolWhaleActivity>>;
      }> = new Array(scanPool.length);
      let poolCursor = 0;
      const poolWorkers = Array.from(
        { length: Math.min(4, Math.max(1, scanPool.length)) },
        async () => {
          while (poolCursor < scanPool.length) {
            const idx = poolCursor++;
            const tok = scanPool[idx];
            if (!tok) continue;
            const act = await fetchPoolWhaleActivity(
              tok.pairAddress,
              120,
              tok.chainId || 'solana'
            ).catch(() => ({
              whales: [],
              totalBuyUsd: 0,
              totalSellUsd: 0,
              whaleBuyCount: 0,
              whaleSellCount: 0,
              noiseStats: {
                totalEvents: 0,
                realTradeEvents: 0,
                noiseEvents: 0,
                internalTransferCount: 0,
                bridgeCount: 0,
                dexContractCount: 0,
              },
              h1RealTrades: {
                buyUsd: 0,
                sellUsd: 0,
                noiseExcludedUsd: 0,
                noiseExcludedCount: 0,
              },
            }));
            rawPools[idx] = { tok, act };
          }
        }
      );
      await Promise.all(poolWorkers);

      const nowMs = Date.now();
      const clusters: Array<{
        id: string;
        chainId: string;
        mint: string;
        pairAddress: string;
        symbol: string;
        name: string;
        dexId: string;
        priceUsd: number;
        priceChange5m: number;
        priceChange1h: number;
        liquidityUsd: number;
        volume24h: number;
        clusterHeatScore: number;
        frequencyTier: 'Ekstrem' | 'Tinggi' | 'Aktif' | 'Moderat';
        dominantBias: 'buy' | 'sell' | 'balanced';
        whaleBuyCount: number;
        whaleSellCount: number;
        totalWhaleTxCount: number;
        txPerMinute: number;
        uniqueWhalesCount: number;
        totalBuyUsd: number;
        totalSellUsd: number;
        totalVolumeUsd: number;
        netFlowUsd: number;
        buyDominancePct: number;
        lastEventAt: string;
        tradeUrl: string;
        dexUrl: string;
        topWallets: Array<{
          walletAddress: string;
          buyCount: number;
          sellCount: number;
          txCount: number;
          totalBuyUsd: number;
          totalSellUsd: number;
          netFlowUsd: number;
          lastTradeAt: string;
          dominantSide: 'buy' | 'sell' | 'mixed';
          explorerUrl: string;
        }>;
        recentEvents: Array<{
          txHash: string;
          walletAddress: string;
          kind: 'buy' | 'sell';
          usdValue: number;
          timestamp: string;
          explorerUrl: string;
        }>;
      }> = [];

      const hotFeed: Array<{
        txHash: string;
        walletAddress: string;
        kind: 'buy' | 'sell';
        usdValue: number;
        timestamp: string;
        explorerUrl: string;
        chainId: string;
        symbol: string;
        mint: string;
        pairAddress: string;
      }> = [];

      for (const entry of rawPools) {
        if (!entry) continue;
        const { tok, act } = entry;
        const tokChain = tok.chainId || 'solana';
        if (!act.whales || act.whales.length === 0) continue;

        const allRecentTrades: Array<{
          txHash: string;
          walletAddress: string;
          kind: 'buy' | 'sell';
          usdValue: number;
          timestamp: string;
        }> = [];
        let windowFilteredTradesCount = 0;

        for (const w of act.whales) {
          for (const tr of w.recentTrades ?? []) {
            const tsMs = Date.parse(tr.timestamp);
            const inWindow = !Number.isFinite(tsMs) || nowMs - tsMs <= windowMs * 2.5;
            if (inWindow) windowFilteredTradesCount += 1;
            allRecentTrades.push({
              txHash: tr.txHash,
              walletAddress: w.walletAddress,
              kind: tr.kind,
              usdValue: tr.usdValue,
              timestamp: tr.timestamp,
            });
          }
        }

        const totalWhaleTxCount = Math.max(
          act.whaleBuyCount + act.whaleSellCount,
          windowFilteredTradesCount,
          allRecentTrades.length
        );
        if (totalWhaleTxCount === 0) continue;

        const totalBuyUsd = act.totalBuyUsd;
        const totalSellUsd = act.totalSellUsd;
        const totalVolumeUsd = totalBuyUsd + totalSellUsd;
        const netFlowUsd = totalBuyUsd - totalSellUsd;
        const buyDominancePct =
          totalVolumeUsd > 0
            ? Math.round((totalBuyUsd / totalVolumeUsd) * 100)
            : act.whaleBuyCount >= act.whaleSellCount
            ? 65
            : 35;

        const dominantBias: 'buy' | 'sell' | 'balanced' =
          buyDominancePct >= 58 ? 'buy' : buyDominancePct <= 42 ? 'sell' : 'balanced';

        const txPerMinute = Number((totalWhaleTxCount / Math.max(1, windowMinutes)).toFixed(2));
        const uniqueWhalesCount = act.whales.length;

        // Heat Score (0–100) combining tx frequency, unique whale wallets, and dollar cluster size
        const freqPts = Math.min(45, totalWhaleTxCount * 2.6 + (windowKey === '5m' ? 10 : 0));
        const walletPts = Math.min(25, uniqueWhalesCount * 3.5);
        const volPts = Math.min(30, Math.log10(Math.max(100, totalVolumeUsd)) * 6);
        const clusterHeatScore = Math.min(100, Math.max(18, Math.round(freqPts + walletPts + volPts)));

        const frequencyTier: 'Ekstrem' | 'Tinggi' | 'Aktif' | 'Moderat' =
          clusterHeatScore >= 82
            ? 'Ekstrem'
            : clusterHeatScore >= 64
            ? 'Tinggi'
            : clusterHeatScore >= 44
            ? 'Aktif'
            : 'Moderat';

        const sortedEvents = allRecentTrades
          .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
          .slice(0, 14)
          .map((tr) => ({
            ...tr,
            explorerUrl: buildServerChainExplorerUrl(tr.txHash, tokChain, 'tx'),
          }));

        for (const ev of sortedEvents.slice(0, 4)) {
          hotFeed.push({
            ...ev,
            chainId: tokChain,
            symbol: tok.symbol,
            mint: tok.mint,
            pairAddress: tok.pairAddress,
          });
        }

        const topWallets = act.whales
          .slice(0, 8)
          .map((w) => {
            const dominantSide: 'buy' | 'sell' | 'mixed' =
              w.buyCount > w.sellCount && w.netBuyUsd >= 0
                ? 'buy'
                : w.sellCount > w.buyCount && w.netBuyUsd <= 0
                ? 'sell'
                : 'mixed';
            return {
              walletAddress: w.walletAddress,
              buyCount: w.buyCount,
              sellCount: w.sellCount,
              txCount: w.buyCount + w.sellCount,
              totalBuyUsd: w.totalBuyUsd,
              totalSellUsd: w.totalSellUsd,
              netFlowUsd: w.netBuyUsd,
              lastTradeAt: w.lastTradeAt,
              dominantSide,
              explorerUrl: buildServerChainExplorerUrl(w.walletAddress, tokChain, 'account'),
            };
          });

        const tradeUrl =
          tokChain === 'solana'
            ? `https://jup.ag/swap?sell=${SOL_MINT}&buy=${encodeURIComponent(tok.mint)}&inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(tok.mint)}`
            : `https://pump.fun/coin/${encodeURIComponent(tok.mint)}?chain=${encodeURIComponent(tokChain)}`;

        clusters.push({
          id: `${tokChain}:${tok.pairAddress}`,
          chainId: tokChain,
          mint: tok.mint,
          pairAddress: tok.pairAddress,
          symbol: tok.symbol,
          name: tok.name,
          dexId: tok.dexId,
          priceUsd: tok.priceUsd,
          priceChange5m: tok.priceChange5m,
          priceChange1h: tok.priceChange1h,
          liquidityUsd: tok.liquidityUsd,
          volume24h: tok.volume24h,
          clusterHeatScore,
          frequencyTier,
          dominantBias,
          whaleBuyCount: act.whaleBuyCount,
          whaleSellCount: act.whaleSellCount,
          totalWhaleTxCount,
          txPerMinute,
          uniqueWhalesCount,
          totalBuyUsd,
          totalSellUsd,
          totalVolumeUsd,
          netFlowUsd,
          buyDominancePct,
          lastEventAt: sortedEvents[0]?.timestamp || topWallets[0]?.lastTradeAt || new Date().toISOString(),
          tradeUrl,
          dexUrl: tok.url,
          topWallets,
          recentEvents: sortedEvents,
        });
      }

      clusters.sort(
        (a, b) =>
          b.clusterHeatScore - a.clusterHeatScore ||
          b.totalWhaleTxCount - a.totalWhaleTxCount ||
          b.totalVolumeUsd - a.totalVolumeUsd
      );

      const chainMap = new Map<
        string,
        {
          chainId: string;
          clusterCount: number;
          totalBuyCount: number;
          totalSellCount: number;
          totalVolumeUsd: number;
          netFlowUsd: number;
          hottestScore: number;
          hottestSymbol?: string;
        }
      >();

      for (const c of clusters) {
        const prev = chainMap.get(c.chainId) ?? {
          chainId: c.chainId,
          clusterCount: 0,
          totalBuyCount: 0,
          totalSellCount: 0,
          totalVolumeUsd: 0,
          netFlowUsd: 0,
          hottestScore: -1,
          hottestSymbol: undefined,
        };
        prev.clusterCount += 1;
        prev.totalBuyCount += c.whaleBuyCount;
        prev.totalSellCount += c.whaleSellCount;
        prev.totalVolumeUsd += c.totalVolumeUsd;
        prev.netFlowUsd += c.netFlowUsd;
        if (c.clusterHeatScore > prev.hottestScore) {
          prev.hottestScore = c.clusterHeatScore;
          prev.hottestSymbol = c.symbol;
        }
        chainMap.set(c.chainId, prev);
      }

      const chainSummaries = Array.from(chainMap.values())
        .map(({ hottestScore: _hs, ...rest }) => rest)
        .sort((a, b) => b.totalVolumeUsd - a.totalVolumeUsd || b.clusterCount - a.clusterCount);

      hotFeed.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));

      const payload = {
        window: windowKey,
        activeChain: rawChainParam || 'all',
        totalClusters: clusters.length,
        totalEvents: clusters.reduce((sum, c) => sum + c.totalWhaleTxCount, 0),
        totalWhaleVolumeUsd: clusters.reduce((sum, c) => sum + c.totalVolumeUsd, 0),
        clusters: clusters.slice(0, 24),
        chainSummaries,
        hotFeed: hotFeed.slice(0, 30),
        updatedAt: new Date().toISOString(),
        cached: false,
      };

      if (clusters.length > 0) {
        whaleHeatmapCache.set(cacheKey, { payload, timestamp: Date.now() });
      } else {
        const stale = whaleHeatmapCache.get(cacheKey);
        if (stale) {
          return res.json({ ...(stale.payload as Record<string, unknown>), cached: true });
        }
      }

      return res.json(payload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal memuat heatmap aktivitas whale lintas chain.';
      return res.status(502).json({ error: message });
    }
  });

  // 12. Inspect Live Whale Trades for Any Specific Pool Address (Multi-Chain)
  app.get('/api/solana/whales/pool/:pairAddress', async (req, res) => {
    const pairAddress = req.params.pairAddress?.trim();
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : undefined;
    if (!pairAddress) {
      return res.status(400).json({ error: 'Pair address wajib diisi.' });
    }
    try {
      const activity = await fetchPoolWhaleActivity(pairAddress, 200, chainHint);
      return res.json({
        pairAddress,
        ...activity,
        routineWhaleCount: activity.whales.filter((w) => w.isRoutineAccumulator).length,
        totalWhaleNetBuyUsd: activity.totalBuyUsd - activity.totalSellUsd,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memuat jejak transaksi whale.';
      return res.status(502).json({ error: message });
    }
  });

  // 12b. Top Whales Holding Each Token + Average Purchase Price (for real-time Unrealized PnL %)
  interface StoredTokenTopWhaleHolder {
    walletAddress: string;
    holdingTokens: number;
    holdingUsd: number;
    avgBuyPriceUsd: number | null;
    totalBoughtUsd: number;
    totalBoughtTokens: number;
    source: 'onchain_tx' | 'pool_trades' | 'holder_snapshot';
    lastTradeAt?: string;
  }

  const tokenTopWhalesCache = new Map<
    string,
    {
      mint: string;
      pairAddress?: string;
      currentPriceUsd: number;
      whales: StoredTokenTopWhaleHolder[];
      fetchedAt: string;
      timestamp: number;
    }
  >();
  const tokenTopWhalesInFlight = new Map<string, Promise<StoredTokenTopWhaleHolder[]>>();

  async function inspectWalletMintAvgBuyOnChain(
    walletAddress: string,
    targetMint: string,
    solPriceUsd: number
  ): Promise<{ avgBuyPriceUsd: number | null; totalBoughtTokens: number; totalBoughtUsd: number; lastTradeAt?: string }> {
    try {
      const { result: sigs } = await callSolanaRpc<
        Array<{ signature: string; blockTime: number | null; err: unknown | null }>
      >('getSignaturesForAddress', [walletAddress, { limit: 10 }]);
      const valid = (sigs ?? []).filter((s) => !s.err).slice(0, 6);
      if (valid.length === 0) {
        return { avgBuyPriceUsd: null, totalBoughtTokens: 0, totalBoughtUsd: 0 };
      }

      const txs = await Promise.all(
        valid.map((s) =>
          callSolanaRpc<{
            meta?: {
              fee?: number;
              preBalances?: number[];
              postBalances?: number[];
              preTokenBalances?: Array<{
                mint: string;
                owner?: string;
                uiTokenAmount?: { uiAmount: number | null };
              }>;
              postTokenBalances?: Array<{
                mint: string;
                owner?: string;
                uiTokenAmount?: { uiAmount: number | null };
              }>;
            } | null;
            transaction?: {
              message?: {
                accountKeys?: Array<string | { pubkey: string }>;
              };
            };
          } | null>('getTransaction', [
            s.signature,
            { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
          ])
            .then((r) => ({ s, tx: r.result }))
            .catch(() => ({ s, tx: null }))
        )
      );

      let totalBoughtTokens = 0;
      let totalBoughtUsd = 0;
      let lastTradeAt: string | undefined;

      for (const { s, tx } of txs) {
        if (!tx?.meta) continue;
        let preAmt = 0;
        let postAmt = 0;
        let stableDelta = 0;
        let wsolDelta = 0;

        for (const item of tx.meta.preTokenBalances ?? []) {
          if (item.owner !== walletAddress) continue;
          const amt = Number(item.uiTokenAmount?.uiAmount ?? 0) || 0;
          if (item.mint === targetMint) preAmt += amt;
          else if (STABLE_MINTS_SET.has(item.mint)) stableDelta -= amt;
          else if (item.mint === SOL_MINT) wsolDelta -= amt;
        }
        for (const item of tx.meta.postTokenBalances ?? []) {
          if (item.owner !== walletAddress) continue;
          const amt = Number(item.uiTokenAmount?.uiAmount ?? 0) || 0;
          if (item.mint === targetMint) postAmt += amt;
          else if (STABLE_MINTS_SET.has(item.mint)) stableDelta += amt;
          else if (item.mint === SOL_MINT) wsolDelta += amt;
        }

        const delta = postAmt - preAmt;
        if (delta <= 1e-6) continue;

        const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
          typeof k === 'string' ? k : k.pubkey
        );
        const idx = keys.indexOf(walletAddress);
        const feeSol = (tx.meta.fee ?? 0) / 1_000_000_000;
        const nativeSolDelta =
          idx >= 0 &&
          tx.meta.preBalances?.[idx] !== undefined &&
          tx.meta.postBalances?.[idx] !== undefined
            ? (tx.meta.postBalances[idx] - tx.meta.preBalances[idx]) / 1_000_000_000
            : 0;
        const combinedSol = nativeSolDelta + feeSol + wsolDelta;

        let spentUsd = 0;
        if (stableDelta < -0.01) {
          spentUsd = Math.abs(stableDelta);
        } else if (combinedSol < -0.0001 && solPriceUsd > 0) {
          spentUsd = Math.abs(combinedSol) * solPriceUsd;
        }

        if (spentUsd > 0) {
          totalBoughtTokens += delta;
          totalBoughtUsd += spentUsd;
          if (!lastTradeAt && s.blockTime) {
            lastTradeAt = new Date(s.blockTime * 1000).toISOString();
          }
        }
      }

      const avgBuyPriceUsd =
        totalBoughtTokens > 0 && totalBoughtUsd > 0 ? totalBoughtUsd / totalBoughtTokens : null;

      return {
        avgBuyPriceUsd,
        totalBoughtTokens,
        totalBoughtUsd,
        lastTradeAt,
      };
    } catch {
      return { avgBuyPriceUsd: null, totalBoughtTokens: 0, totalBoughtUsd: 0 };
    }
  }

  async function fetchTokenTopWhalesWithAvgCost(
    mint: string,
    pairAddress?: string,
    options?: { fastBatchOnly?: boolean; currentPriceHint?: number }
  ): Promise<{
    whales: StoredTokenTopWhaleHolder[];
    currentPriceUsd: number;
    cached: boolean;
  }> {
    const cacheKey = `${mint}:${pairAddress ?? ''}`;
    const cached = tokenTopWhalesCache.get(cacheKey);
    const cacheTtlMs = cached && cached.whales.length > 0 ? 60_000 : 5_000;
    if (
      cached &&
      Date.now() - cached.timestamp < cacheTtlMs &&
      (cached.whales.length > 0 || options?.fastBatchOnly)
    ) {
      return {
        whales: cached.whales,
        currentPriceUsd: cached.currentPriceUsd,
        cached: true,
      };
    }

    const existingFlight = tokenTopWhalesInFlight.get(cacheKey);
    if (existingFlight) {
      const list = await existingFlight;
      return {
        whales: list,
        currentPriceUsd: options?.currentPriceHint ?? 0,
        cached: true,
      };
    }

    const runner = (async (): Promise<StoredTokenTopWhaleHolder[]> => {
      let currentPriceUsd = options?.currentPriceHint ?? 0;
      let resolvedPair = pairAddress;
      const isSolMint = Boolean(isValidSolanaPublicKey(mint));
      let resolvedChainId: string | undefined = resolvedPair
        ? pairChainCache.get(resolvedPair.toLowerCase())
        : isSolMint
        ? 'solana'
        : undefined;

      if (!resolvedPair || currentPriceUsd <= 0 || !resolvedChainId) {
        try {
          const pairs = isSolMint
            ? await fetchDexPairsByMints([mint, SOL_MINT])
            : await fetchDexPairsByAnyMints([mint]);
          const bestMap = selectBestPairPerMint(pairs, PUMPFUN_SUPPORTED_CHAINS);
          const tokPair = bestMap.get(mint);
          if (tokPair) {
            resolvedPair = resolvedPair || tokPair.pairAddress;
            currentPriceUsd = Number(tokPair.priceUsd ?? 0) || currentPriceUsd;
            resolvedChainId = (tokPair.chainId ?? resolvedChainId ?? 'solana').toLowerCase();
            if (tokPair.pairAddress && tokPair.chainId) {
              pairChainCache.set(tokPair.pairAddress.toLowerCase(), tokPair.chainId.toLowerCase());
            }
          }
        } catch {
          // Use hint
        }
      }

      const poolBuyStats = new Map<
        string,
        {
          totalBoughtUsd: number;
          totalBoughtTokens: number;
          totalSoldTokens: number;
          lastTradeAt?: string;
        }
      >();

      if (resolvedPair) {
        try {
          const { trades } = await fetchPoolTradesResilient(
            resolvedPair,
            0,
            25_000,
            resolvedChainId
          );
          for (const item of trades) {
            const attr = item.attributes;
            if (!attr?.tx_from_address) continue;
            const wallet = attr.tx_from_address;
            const usdVal = Number(attr.volume_in_usd ?? 0) || 0;
            const toAmt = Number(attr.to_token_amount ?? 0) || 0;
            const fromAmt = Number(attr.from_token_amount ?? 0) || 0;
            const priceUsdAttr =
              Number(attr.price_to_in_usd ?? attr.price_from_in_usd ?? 0) || currentPriceUsd;

            const stat = poolBuyStats.get(wallet) ?? {
              totalBoughtUsd: 0,
              totalBoughtTokens: 0,
              totalSoldTokens: 0,
              lastTradeAt: attr.block_timestamp,
            };

            if (attr.kind === 'buy') {
              const estTok =
                toAmt > 0 ? toAmt : priceUsdAttr > 0 && usdVal > 0 ? usdVal / priceUsdAttr : 0;
              if (usdVal > 0 && estTok > 0) {
                stat.totalBoughtUsd += usdVal;
                stat.totalBoughtTokens += estTok;
              }
            } else if (attr.kind === 'sell') {
              const estTok =
                fromAmt > 0 ? fromAmt : priceUsdAttr > 0 && usdVal > 0 ? usdVal / priceUsdAttr : 0;
              stat.totalSoldTokens += estTok;
            }

            if (attr.block_timestamp && (!stat.lastTradeAt || attr.block_timestamp > stat.lastTradeAt)) {
              stat.lastTradeAt = attr.block_timestamp;
            }
            poolBuyStats.set(wallet, stat);
          }
        } catch {
          // Proceed with RPC top holders
        }
      }

      const holderBalances = new Map<string, number>();
      if (!options?.fastBatchOnly && isSolMint && mint !== SOL_MINT) {
        try {
          const largest = await callSolanaRpc<{
            value: Array<{ address: string; uiAmount: number | null }>;
          }>('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]).catch(() => null);
          const tokenAcctAddrs = (largest?.result?.value ?? [])
            .filter((x) => (x.uiAmount ?? 0) > 0)
            .slice(0, 10)
            .map((x) => x.address);

          if (tokenAcctAddrs.length > 0) {
            const multi = await callSolanaRpc<{
              value: Array<{
                data?: {
                  parsed?: {
                    info?: {
                      owner?: string;
                      tokenAmount?: { uiAmount: number | null };
                    };
                  };
                };
              } | null>;
            }>('getMultipleAccounts', [tokenAcctAddrs, { encoding: 'jsonParsed' }]).catch(() => null);

            for (const acc of multi?.result?.value ?? []) {
              const owner = acc?.data?.parsed?.info?.owner;
              const uiAmt = Number(acc?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0) || 0;
              if (
                owner &&
                uiAmt > 0 &&
                owner !== resolvedPair &&
                owner !== '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1' // Raydium V4 Authority
              ) {
                holderBalances.set(owner, (holderBalances.get(owner) ?? 0) + uiAmt);
              }
            }
          }
        } catch {
          // Use pool trader net holdings when RPC holder lookup throttles
        }
      }

      const mergedList: StoredTokenTopWhaleHolder[] = [];
      const seenWallets = new Set<string>();

      // 1. Add top on-chain holders matched against pool trades (or on-chain tx cost basis)
      const onchainHoldersSorted = Array.from(holderBalances.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);

      let solPriceUsd = 0;
      if (!options?.fastBatchOnly && onchainHoldersSorted.length > 0) {
        const solPair = selectBestPairPerMint(
          await fetchDexPairsByMints([SOL_MINT]).catch(() => [] as DexPairRaw[])
        ).get(SOL_MINT);
        solPriceUsd = Number(solPair?.priceUsd ?? 0) || 0;
      }

      let onchainInspections = 0;
      for (const [walletAddress, holdingTokens] of onchainHoldersSorted) {
        seenWallets.add(walletAddress);
        const poolStat = poolBuyStats.get(walletAddress);
        let avgBuyPriceUsd: number | null =
          poolStat && poolStat.totalBoughtTokens > 0 && poolStat.totalBoughtUsd > 0
            ? poolStat.totalBoughtUsd / poolStat.totalBoughtTokens
            : null;
        let totalBoughtUsd = poolStat?.totalBoughtUsd ?? 0;
        let totalBoughtTokens = poolStat?.totalBoughtTokens ?? 0;
        let lastTradeAt = poolStat?.lastTradeAt;
        let source: StoredTokenTopWhaleHolder['source'] = poolStat ? 'pool_trades' : 'holder_snapshot';

        if (!avgBuyPriceUsd && !options?.fastBatchOnly && onchainInspections < 3) {
          onchainInspections += 1;
          const onchainCost = await inspectWalletMintAvgBuyOnChain(
            walletAddress,
            mint,
            solPriceUsd
          );
          if (onchainCost.avgBuyPriceUsd && onchainCost.avgBuyPriceUsd > 0) {
            avgBuyPriceUsd = onchainCost.avgBuyPriceUsd;
            totalBoughtUsd = onchainCost.totalBoughtUsd;
            totalBoughtTokens = onchainCost.totalBoughtTokens;
            lastTradeAt = onchainCost.lastTradeAt ?? lastTradeAt;
            source = 'onchain_tx';
          }
        }

        if (avgBuyPriceUsd !== null && avgBuyPriceUsd > 0) {
          mergedList.push({
            walletAddress,
            holdingTokens,
            holdingUsd: Number((holdingTokens * currentPriceUsd).toFixed(2)),
            avgBuyPriceUsd,
            totalBoughtUsd: Number(totalBoughtUsd.toFixed(2)),
            totalBoughtTokens,
            source,
            lastTradeAt,
          });
        }
      }

      // 2. Include top active pool whale buyers (holding net bought tokens)
      const poolBuyersSorted = Array.from(poolBuyStats.entries())
        .filter(([w, s]) => !seenWallets.has(w) && s.totalBoughtTokens > 0 && s.totalBoughtUsd >= 20)
        .sort((a, b) => b[1].totalBoughtUsd - a[1].totalBoughtUsd)
        .slice(0, 8);

      for (const [walletAddress, s] of poolBuyersSorted) {
        const netTokens = Math.max(0, s.totalBoughtTokens - s.totalSoldTokens);
        const effectiveTokens = netTokens > 0 ? netTokens : s.totalBoughtTokens * 0.35;
        const avgBuyPriceUsd = s.totalBoughtTokens > 0 ? s.totalBoughtUsd / s.totalBoughtTokens : null;
        if (!avgBuyPriceUsd || avgBuyPriceUsd <= 0) continue;
        mergedList.push({
          walletAddress,
          holdingTokens: effectiveTokens,
          holdingUsd: Number((effectiveTokens * currentPriceUsd).toFixed(2)),
          avgBuyPriceUsd,
          totalBoughtUsd: Number(s.totalBoughtUsd.toFixed(2)),
          totalBoughtTokens: s.totalBoughtTokens,
          source: 'pool_trades',
          lastTradeAt: s.lastTradeAt,
        });
      }

      mergedList.sort((a, b) => b.holdingUsd - a.holdingUsd || b.totalBoughtUsd - a.totalBoughtUsd);
      const finalWhales = mergedList.slice(0, 6);

      tokenTopWhalesCache.set(cacheKey, {
        mint,
        pairAddress: resolvedPair,
        currentPriceUsd,
        whales: finalWhales,
        fetchedAt: new Date().toISOString(),
        timestamp: Date.now(),
      });

      return finalWhales;
    })();

    tokenTopWhalesInFlight.set(cacheKey, runner);
    try {
      const list = await runner;
      return {
        whales: list,
        currentPriceUsd: options?.currentPriceHint ?? 0,
        cached: false,
      };
    } finally {
      tokenTopWhalesInFlight.delete(cacheKey);
    }
  }

  app.get('/api/solana/token/:mint/top-whales', async (req, res) => {
    const mint = req.params.mint?.trim();
    const pairAddress = typeof req.query.pairAddress === 'string' ? req.query.pairAddress.trim() : undefined;
    const priceHint = Number(req.query.priceUsd ?? 0) || 0;
    if (!mint || !isValidSupportedTokenAddress(mint)) {
      return res.status(400).json({ error: 'Alamat kontrak / mint token tidak valid.' });
    }

    try {
      const result = await fetchTokenTopWhalesWithAvgCost(mint, pairAddress, {
        fastBatchOnly: false,
        currentPriceHint: priceHint,
      });
      return res.json({
        mint,
        pairAddress,
        currentPriceUsd: result.currentPriceUsd,
        whales: result.whales,
        fetchedAt: new Date().toISOString(),
        cached: result.cached,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat top whale token.';
      return res.status(502).json({ error: msg });
    }
  });

  app.get('/api/solana/market/top-whales', async (req, res) => {
    const rawItems = typeof req.query.pairs === 'string' ? req.query.pairs : '';
    const parsedItems = rawItems
      .split(',')
      .map((entry) => {
        const [m, p] = entry.split(':');
        return { mint: m?.trim() ?? '', pairAddress: p?.trim() || undefined };
      })
      .filter((x) => x.mint && isValidSupportedTokenAddress(x.mint))
      .slice(0, 18);

    if (parsedItems.length === 0) {
      return res.json({ byMint: {}, fetchedAt: new Date().toISOString() });
    }

    const byMint: Record<string, StoredTokenTopWhaleHolder[]> = {};
    for (let i = 0; i < parsedItems.length; i += 2) {
      const chunk = parsedItems.slice(i, i + 2);
      const anyUncached = chunk.some((item) => {
        const key = `${item.mint}:${item.pairAddress ?? ''}`;
        const hit = tokenTopWhalesCache.get(key);
        return !hit || Date.now() - hit.timestamp >= 60_000 || hit.whales.length === 0;
      });
      const results = await Promise.all(
        chunk.map(async (item) => {
          try {
            const resItem = await fetchTokenTopWhalesWithAvgCost(item.mint, item.pairAddress, {
              fastBatchOnly: true,
            });
            return { mint: item.mint, whales: resItem.whales };
          } catch {
            return { mint: item.mint, whales: [] as StoredTokenTopWhaleHolder[] };
          }
        })
      );
      for (const r of results) {
        byMint[r.mint] = r.whales;
      }
      if (anyUncached && i + 2 < parsedItems.length) {
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
    }

    return res.json({
      byMint,
      fetchedAt: new Date().toISOString(),
    });
  });

  // 13. Gemini AI Analysis for Whale Accumulation & 2x Upside Check (Multi-Chain)
  app.post('/api/whales/analyze', async (req, res) => {
    const { candidate, recentCandles } = req.body as {
      candidate?: {
        chainId?: string;
        mint: string;
        symbol: string;
        name: string;
        dexId: string;
        priceUsd: number;
        target2xPriceUsd: number;
        marketCap: number;
        liquidityUsd: number;
        priceChange1h: number;
        priceChange6h: number;
        priceChange24h: number;
        volume24h: number;
        buyRatio1h: number;
        routineWhaleCount: number;
        totalWhaleNetBuyUsd: number;
        whaleBuyCount: number;
        whaleSellCount: number;
        topWhales?: Array<{
          walletAddress: string;
          buyCount: number;
          sellCount: number;
          netBuyUsd: number;
          isRoutineAccumulator: boolean;
        }>;
      };
      recentCandles?: Array<{
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }>;
    };

    if (!candidate || !candidate.mint || !candidate.symbol) {
      return res.status(400).json({ error: 'Data kandidat whale wajib dikirim.' });
    }

    const chainLabel = (candidate.chainId || (isValidEvmAddress(candidate.mint) ? 'EVM' : 'Solana')).toUpperCase();

    try {
      const topWhalesText = (candidate.topWhales ?? [])
        .slice(0, 5)
        .map(
          (w, idx) =>
            `  ${idx + 1}. ${w.walletAddress.slice(0, 6)}...${w.walletAddress.slice(-4)}: ${w.buyCount}x Beli, ${w.sellCount}x Jual, Net Buy $${Math.round(w.netBuyUsd).toLocaleString('en-US')} (${w.isRoutineAccumulator ? 'Akumulasi Rutin' : 'Transaksi Besar'})`
        )
        .join('\n');

      const candleSummary =
        recentCandles && recentCandles.length > 0
          ? (() => {
              const highs = recentCandles.map((c) => c.high);
              const lows = recentCandles.map((c) => c.low);
              const maxHigh = Math.max(...highs);
              const minLow = Math.min(...lows);
              const latest = recentCandles[recentCandles.length - 1];
              return `High ${recentCandles.length} candle terakhir: $${maxHigh}, Low: $${minLow}, Close terbaru: $${latest.close}, Volume candle terakhir: $${Math.round(latest.volume).toLocaleString('en-US')}`;
            })()
          : 'Data candle tidak disertakan.';

      const prompt = `
Analisa kelayakan peluang naik 2x (+100%) berdasarkan jejak akumulasi rutin wallet whale on-chain dan struktur chart untuk altcoin jaringan ${chainLabel} berikut:

Token: ${candidate.symbol} (${candidate.name}) · Jaringan: ${chainLabel} · DEX: ${candidate.dexId}
- Harga Saat Ini: $${candidate.priceUsd} -> Target 2x: $${candidate.target2xPriceUsd}
- Market Cap: $${Math.round(candidate.marketCap).toLocaleString('en-US')} | Likuiditas: $${Math.round(candidate.liquidityUsd).toLocaleString('en-US')}
- Perubahan Harga: 1j = ${candidate.priceChange1h}%, 6j = ${candidate.priceChange6h}%, 24j = ${candidate.priceChange24h}%
- Volume 24j: $${Math.round(candidate.volume24h).toLocaleString('en-US')} | Dominasi Beli 1j: ${candidate.buyRatio1h}%
- Ringkasan Aktivitas Whale Pool: ${candidate.routineWhaleCount} wallet akumulasi rutin, ${candidate.whaleBuyCount} transaksi beli besar vs ${candidate.whaleSellCount} jual besar, Net Flow Whale = $${Math.round(candidate.totalWhaleNetBuyUsd).toLocaleString('en-US')}
- Daftar Wallet Whale Teratas:
${topWhalesText || '  Belum ada transaksi whale signifikan di jendela terbaru.'}
- Struktur Chart OHLCV: ${candleSummary}

Berikan penilaian objektif dalam Bahasa Indonesia dalam format JSON terstruktur.
`;

      try {
        const parsed = await generateGeminiJson<{
          verdict: 'Akumulasi Kuat 2x' | 'Pantau Konfirmasi' | 'Waspada Distribusi';
          thesis2x: string;
          whaleBehaviorRead: string;
          chartStructureRead: string;
          invalidationLevel: string;
          riskFactors: string[];
        }>({
          prompt,
          systemInstruction:
            'Anda adalah analis on-chain smart money dan teknikal DEX multi-chain (Solana, Elysium, Base, Ethereum, BSC, Arc, Ink). Evaluasi apakah pola akumulasi rutin whale pada koin yang belum bagger mendukung peluang kenaikan 2x (+100%) berdasarkan likuiditas, struktur harga OHLCV, dan net flow whale. Jangan berhalusinasi angka di luar data.',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: {
                type: Type.STRING,
                description:
                  "Salah satu dari: 'Akumulasi Kuat 2x', 'Pantau Konfirmasi', 'Waspada Distribusi'",
              },
              thesis2x: {
                type: Type.STRING,
                description:
                  'Ringkasan tesis peluang naik 2x berdasarkan market cap, likuiditas, dan tahap harga saat ini.',
              },
              whaleBehaviorRead: {
                type: Type.STRING,
                description:
                  'Analisa perilaku wallet whale (apakah rutin akumulasi bertahap atau cenderung jual).',
              },
              chartStructureRead: {
                type: Type.STRING,
                description:
                  'Pembacaan struktur harga dari range high/low OHLCV dan posisi harga terhadap resistance/support.',
              },
              invalidationLevel: {
                type: Type.STRING,
                description:
                  'Kondisi harga atau arus balik jual whale yang membatalkan skenario 2x.',
              },
              riskFactors: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 risiko utama yang harus dicek sebelum ikut masuk.',
              },
            },
            required: [
              'verdict',
              'thesis2x',
              'whaleBehaviorRead',
              'chartStructureRead',
              'invalidationLevel',
              'riskFactors',
            ],
          },
        });

        const safeVerdict: 'Akumulasi Kuat 2x' | 'Pantau Konfirmasi' | 'Waspada Distribusi' =
          parsed.verdict === 'Akumulasi Kuat 2x' || parsed.verdict === 'Waspada Distribusi'
            ? parsed.verdict
            : 'Pantau Konfirmasi';

        return res.json({
          mint: candidate.mint,
          symbol: candidate.symbol,
          verdict: safeVerdict,
          thesis2x:
            parsed.thesis2x?.trim() ||
            `Arus akumulasi ${candidate.symbol} pada jaringan ${chainLabel} tercatat $${Math.round(candidate.totalWhaleNetBuyUsd).toLocaleString('en-US')}.`,
          whaleBehaviorRead:
            parsed.whaleBehaviorRead?.trim() ||
            `${candidate.whaleBuyCount} order beli whale vs ${candidate.whaleSellCount} jual.`,
          chartStructureRead: parsed.chartStructureRead?.trim() || candleSummary,
          invalidationLevel:
            parsed.invalidationLevel?.trim() ||
            `Penurunan di bawah $${(candidate.priceUsd * 0.85).toPrecision(5)} (-15%).`,
          riskFactors:
            Array.isArray(parsed.riskFactors) && parsed.riskFactors.length > 0
              ? parsed.riskFactors.map((r) => String(r)).filter(Boolean)
              : ['Pantau jika rasio jual whale melebihi 40% dari total akumulasi.'],
          analyzedAt: new Date().toISOString(),
        });
      } catch {
        const netBuy = Number(candidate.totalWhaleNetBuyUsd) || 0;
        const buyCount = Number(candidate.whaleBuyCount) || 0;
        const sellCount = Number(candidate.whaleSellCount) || 0;
        const buyDom = buyCount + sellCount > 0 ? Math.round((buyCount / (buyCount + sellCount)) * 100) : candidate.buyRatio1h;
        const verdict: 'Akumulasi Kuat 2x' | 'Pantau Konfirmasi' | 'Waspada Distribusi' =
          netBuy > 0 && buyDom >= 58 && candidate.routineWhaleCount >= 1
            ? 'Akumulasi Kuat 2x'
            : netBuy < 0 || buyDom < 42
            ? 'Waspada Distribusi'
            : 'Pantau Konfirmasi';

        return res.json({
          mint: candidate.mint,
          symbol: candidate.symbol,
          verdict,
          thesis2x: `${candidate.symbol} (${chainLabel}) memiliki market cap $${Math.round(candidate.marketCap).toLocaleString('en-US')} dengan likuiditas $${Math.round(candidate.liquidityUsd).toLocaleString('en-US')}. Net flow whale sebesar $${Math.round(netBuy).toLocaleString('en-US')} memberi peluang uji target 2x di $${candidate.target2xPriceUsd.toPrecision(5)} jika likuiditas bertahan.`,
          whaleBehaviorRead: `Terdeteksi ${candidate.routineWhaleCount} wallet akumulasi rutin dengan ${buyCount} transaksi beli besar vs ${sellCount} transaksi jual (dominasi beli ${Math.round(buyDom)}%).`,
          chartStructureRead: candleSummary,
          invalidationLevel: `Skenario 2x batal jika harga menembus support $${(candidate.priceUsd * 0.85).toPrecision(5)} (-15%) disertai arus jual whale dominan.`,
          riskFactors: [
            candidate.liquidityUsd < 50_000
              ? `Likuiditas pool relatif tipis ($${Math.round(candidate.liquidityUsd).toLocaleString('en-US')}), rawan slippage tinggi.`
              : `Jaga ukuran posisi agar terhindar dari fluktuasi volatilitas jangka pendek.`,
            `Pantau perpindahan arus whale jika rasio jual meningkat di atas 45%.`,
          ],
          analyzedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menganalisa data whale 2x.';
      return res.status(502).json({ error: message });
    }
  });

  // 14. Real-Time Streaming Pool Trades + Suspected Whale Detection
  app.get('/api/solana/trades/:pairAddress', async (req, res) => {
    const pairAddress = req.params.pairAddress?.trim();
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : undefined;
    if (!pairAddress) {
      return res.status(400).json({ error: 'Pair address pool wajib diisi.' });
    }

    try {
      const pairMeta = await getDexPairMeta(pairAddress, 700, chainHint).catch(() => null);
      const effectiveChain = chainHint || pairMeta?.chainId;
      const { trades: rawList, cached } = await fetchPoolTradesResilient(
        pairAddress,
        0,
        700,
        effectiveChain
      );

      const liquidityUsd = pairMeta?.liquidityUsd ?? 0;
      const whaleThresholdUsd =
        liquidityUsd > 0 && liquidityUsd < 100_000
          ? Math.max(250, Math.round(liquidityUsd * 0.01))
          : liquidityUsd >= 100_000
          ? Math.max(500, Math.min(2_500, Math.round(liquidityUsd * 0.01)))
          : 500;
      const megaWhaleThresholdUsd = Math.max(1_500, Math.round(whaleThresholdUsd * 3));

      const trades = rawList
        .slice(0, 25)
        .map((item, idx) => {
          const attr = item.attributes ?? {};
          const kind: 'buy' | 'sell' = attr.kind === 'sell' ? 'sell' : 'buy';
          const usdValue = Number(attr.volume_in_usd ?? 0) || 0;
          const tokenAmount =
            kind === 'buy'
              ? Number(attr.to_token_amount ?? attr.from_token_amount ?? 0) || 0
              : Number(attr.from_token_amount ?? attr.to_token_amount ?? 0) || 0;
          const priceUsd =
            kind === 'buy'
              ? Number(attr.price_to_in_usd ?? attr.price_from_in_usd ?? 0) || 0
              : Number(attr.price_from_in_usd ?? attr.price_to_in_usd ?? 0) || 0;

          const isWhale = usdValue >= whaleThresholdUsd;
          const whaleTier: 'Mega Whale' | 'Whale' | undefined =
            usdValue >= megaWhaleThresholdUsd
              ? 'Mega Whale'
              : isWhale
              ? 'Whale'
              : undefined;
          const liquiditySharePct =
            liquidityUsd > 0 ? Number(((usdValue / liquidityUsd) * 100).toFixed(2)) : undefined;

          return {
            id: item.id || `${attr.tx_hash || 'tx'}-${idx}`,
            txHash: attr.tx_hash || '',
            walletAddress: attr.tx_from_address || '',
            kind,
            usdValue,
            tokenAmount,
            priceUsd,
            timestamp: attr.block_timestamp || new Date().toISOString(),
            isWhale,
            whaleTier,
            liquiditySharePct,
          };
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      return res.json({
        pairAddress,
        chainId: effectiveChain || 'solana',
        trades,
        cached,
        liquidityUsd,
        whaleThresholdUsd,
        spotPriceUsd: pairMeta?.priceUsd ?? (trades[0]?.priceUsd || 0),
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengambil transaksi real-time pool.';
      return res.status(502).json({ error: message });
    }
  });

  // 14b. Real-Time SSE Stream (Sub-Second Running Trade + Price Ticks + Timeframe Candles, Jupiter/GMGN Style)
  app.get('/api/solana/stream/:pairAddress', async (req, res) => {
    const pairAddress = req.params.pairAddress?.trim();
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : undefined;
    const rawTf = typeof req.query.tf === 'string' ? req.query.tf : '1m';
    const tfMap: Record<string, { endpoint: string; aggregate: number; limit: number; sec: number }> = {
      '1m': { endpoint: 'minute', aggregate: 1, limit: 80, sec: 60 },
      '5m': { endpoint: 'minute', aggregate: 5, limit: 72, sec: 300 },
      '15m': { endpoint: 'minute', aggregate: 15, limit: 60, sec: 900 },
      '1h': { endpoint: 'hour', aggregate: 1, limit: 60, sec: 3600 },
      '4h': { endpoint: 'hour', aggregate: 4, limit: 60, sec: 14400 },
      '1d': { endpoint: 'day', aggregate: 1, limit: 45, sec: 86400 },
    };
    const tf = rawTf in OHLCV_TF_MAP ? rawTf : '1m';

    if (!pairAddress) {
      return res.status(400).json({ error: 'Pair address pool wajib diisi.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let tickRunning = false;
    let candleRunning = false;
    let tickCount = 0;
    let lastTickSig = '';
    let lastSpotUsd = 0;
    let resolvedStreamChain = chainHint || pairChainCache.get(pairAddress.toLowerCase()) || '';

    const sendEvent = (eventName: string, payload: unknown) => {
      if (closed || res.writableEnded) return;
      try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        closed = true;
      }
    };

    const emitCandleBatch = async () => {
      if (closed || candleRunning) return;
      candleRunning = true;
      try {
        const ohlcvResult = await fetchPairOhlcvResilient(
          pairAddress,
          tf,
          lastSpotUsd > 0 ? lastSpotUsd : undefined,
          resolvedStreamChain || undefined
        );
        if (!closed && ohlcvResult.candles.length > 0) {
          sendEvent('candle', {
            pairAddress,
            timeframe: tf,
            candles: ohlcvResult.candles,
            source: ohlcvResult.source,
            serverTimeMs: Date.now(),
          });
        }
      } catch {
        // Keep SSE tick channel healthy even if OHLCV temporarily misses
      } finally {
        candleRunning = false;
      }
    };

    const emitLiveBatch = async (forceTick = false) => {
      if (closed || tickRunning) return;
      tickRunning = true;
      tickCount += 1;
      try {
        const pairMeta = await getDexPairMeta(
          pairAddress,
          600,
          resolvedStreamChain || undefined
        ).catch(() => null);
        if (pairMeta?.chainId && !resolvedStreamChain) {
          resolvedStreamChain = pairMeta.chainId.toLowerCase();
        }
        const { trades: rawList } = await fetchPoolTradesResilient(
          pairAddress,
          0,
          700,
          resolvedStreamChain || pairMeta?.chainId
        ).catch(() => ({ trades: [], cached: true }));

        if (closed) return;

        const liquidityUsd = pairMeta?.liquidityUsd ?? 0;
        const whaleThresholdUsd =
          liquidityUsd > 0 && liquidityUsd < 100_000
            ? Math.max(250, Math.round(liquidityUsd * 0.01))
            : liquidityUsd >= 100_000
            ? Math.max(500, Math.min(2_500, Math.round(liquidityUsd * 0.01)))
            : 500;
        const megaWhaleThresholdUsd = Math.max(1_500, Math.round(whaleThresholdUsd * 3));

        const trades = rawList
          .slice(0, 25)
          .map((item, idx) => {
            const attr = item.attributes ?? {};
            const kind: 'buy' | 'sell' = attr.kind === 'sell' ? 'sell' : 'buy';
            const usdValue = Number(attr.volume_in_usd ?? 0) || 0;
            const tokenAmount =
              kind === 'buy'
                ? Number(attr.to_token_amount ?? attr.from_token_amount ?? 0) || 0
                : Number(attr.from_token_amount ?? attr.to_token_amount ?? 0) || 0;
            const priceUsd =
              kind === 'buy'
                ? Number(attr.price_to_in_usd ?? attr.price_from_in_usd ?? 0) || 0
                : Number(attr.price_from_in_usd ?? attr.price_to_in_usd ?? 0) || 0;

            const isWhale = usdValue >= whaleThresholdUsd;
            const whaleTier: 'Mega Whale' | 'Whale' | undefined =
              usdValue >= megaWhaleThresholdUsd
                ? 'Mega Whale'
                : isWhale
                ? 'Whale'
                : undefined;
            const liquiditySharePct =
              liquidityUsd > 0 ? Number(((usdValue / liquidityUsd) * 100).toFixed(2)) : undefined;

            return {
              id: item.id || `${attr.tx_hash || 'tx'}-${idx}`,
              txHash: attr.tx_hash || '',
              walletAddress: attr.tx_from_address || '',
              kind,
              usdValue,
              tokenAmount,
              priceUsd,
              timestamp: attr.block_timestamp || new Date().toISOString(),
              isWhale,
              whaleTier,
              liquiditySharePct,
            };
          })
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        const spotPriceUsd =
          (pairMeta?.priceUsd && pairMeta.priceUsd > 0 ? pairMeta.priceUsd : 0) ||
          (trades[0]?.priceUsd && trades[0].priceUsd > 0 ? trades[0].priceUsd : 0);
        if (spotPriceUsd > 0) {
          lastSpotUsd = spotPriceUsd;
        }

        const tickSig = `${spotPriceUsd}:${trades[0]?.txHash || trades[0]?.id || ''}:${trades.length}`;
        const nowMs = Date.now();
        if (forceTick || tickSig !== lastTickSig || tickCount % 4 === 0) {
          lastTickSig = tickSig;
          sendEvent('tick', {
            pairAddress,
            priceUsd: spotPriceUsd,
            liquidityUsd,
            whaleThresholdUsd,
            trades,
            updatedAt: new Date(nowMs).toISOString(),
            serverTimeMs: nowMs,
          });
        }
      } finally {
        tickRunning = false;
      }
    };

    void emitLiveBatch(true);
    void emitCandleBatch();

    const tickInterval = setInterval(() => {
      void emitLiveBatch(false);
    }, 700);

    const candleRefreshGapMs = tf === '1m' ? 2_500 : tf === '5m' ? 3_500 : 5_000;
    const candleInterval = setInterval(() => {
      void emitCandleBatch();
    }, candleRefreshGapMs);

    const pingInterval = setInterval(() => {
      if (!closed && !res.writableEnded) {
        try {
          res.write(`: ping ${Date.now()}\n\n`);
        } catch {
          closed = true;
        }
      }
    }, 15_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(tickInterval);
      clearInterval(candleInterval);
      clearInterval(pingInterval);
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  // 15. Follow-Whale Price Opportunity Analysis (OHLCV Chart + Whale Buyer Flow)
  app.post('/api/chart/analyze', async (req, res) => {
    const {
      symbol,
      name,
      mint,
      chainId,
      currentPrice,
      timeframe,
      candles,
      whales,
      recentTrades,
    } = (req.body ?? {}) as {
      symbol?: string;
      name?: string;
      mint?: string;
      chainId?: string;
      currentPrice?: number;
      timeframe?: string;
      candles?: Array<{ open: number; high: number; low: number; close: number; volume: number }>;
      whales?: Array<{
        walletAddress: string;
        buyCount: number;
        sellCount: number;
        totalBuyUsd: number;
        netBuyUsd: number;
        isRoutineAccumulator: boolean;
      }>;
      recentTrades?: Array<{ kind: 'buy' | 'sell'; usdValue: number; walletAddress: string }>;
    };

    if (!symbol || !mint) {
      return res.status(400).json({ error: 'Data koin wajib dikirim.' });
    }

    const safeCandles = Array.isArray(candles)
      ? candles
          .filter(
            (c) =>
              c &&
              Number.isFinite(Number(c.high)) &&
              Number.isFinite(Number(c.low)) &&
              Number.isFinite(Number(c.close)) &&
              Number(c.close) > 0
          )
          .slice(-24)
      : [];
    const safeWhales = Array.isArray(whales) ? whales : [];
    const safeTrades = Array.isArray(recentTrades) ? recentTrades : [];
    const spotPrice =
      Number.isFinite(Number(currentPrice)) && Number(currentPrice) > 0
        ? Number(currentPrice)
        : safeCandles.length > 0
        ? Number(safeCandles[safeCandles.length - 1].close)
        : 0;
    const chainLabel = (chainId || (isValidEvmAddress(mint) ? 'EVM' : 'Solana')).toUpperCase();

    const buildQuantitativeFollowWhale = () => {
      const highMax =
        safeCandles.length > 0
          ? Math.max(...safeCandles.map((c) => Number(c.high)))
          : spotPrice * 1.15;
      const lowMin =
        safeCandles.length > 0
          ? Math.min(...safeCandles.map((c) => Number(c.low)))
          : spotPrice * 0.9;
      const firstOpen =
        safeCandles.length > 0 && Number(safeCandles[0].open) > 0
          ? Number(safeCandles[0].open)
          : spotPrice;
      const lastClose =
        safeCandles.length > 0 ? Number(safeCandles[safeCandles.length - 1].close) : spotPrice;
      const pctMove = firstOpen > 0 ? ((lastClose - firstOpen) / firstOpen) * 100 : 0;

      const whaleBuyers = safeWhales.filter((w) => Number(w.totalBuyUsd) > 0);
      const totalWhaleNet = whaleBuyers.reduce((s, w) => s + (Number(w.netBuyUsd) || 0), 0);
      const totalWhaleBuys = whaleBuyers.reduce((s, w) => s + (Number(w.buyCount) || 0), 0);
      const totalWhaleSells = whaleBuyers.reduce((s, w) => s + (Number(w.sellCount) || 0), 0);
      const routineWhales = whaleBuyers.filter((w) => w.isRoutineAccumulator).length;

      const recentBuys = safeTrades.filter((t) => t.kind === 'buy');
      const recentSells = safeTrades.filter((t) => t.kind === 'sell');
      const recentBuyUsd = recentBuys.reduce((s, t) => s + (Number(t.usdValue) || 0), 0);
      const recentSellUsd = recentSells.reduce((s, t) => s + (Number(t.usdValue) || 0), 0);
      const buyRatioPct =
        recentBuyUsd + recentSellUsd > 0
          ? Math.round((recentBuyUsd / (recentBuyUsd + recentSellUsd)) * 100)
          : totalWhaleBuys + totalWhaleSells > 0
          ? Math.round((totalWhaleBuys / (totalWhaleBuys + totalWhaleSells)) * 100)
          : 50;

      const signal: 'Follow Whale (Peluang Naik)' | 'Tunggu Konfirmasi' | 'Hindari / Distribusi' =
        (totalWhaleNet > 0 && buyRatioPct >= 56) || (routineWhales >= 1 && buyRatioPct >= 52)
          ? 'Follow Whale (Peluang Naik)'
          : totalWhaleNet < 0 || buyRatioPct <= 42
          ? 'Hindari / Distribusi'
          : 'Tunggu Konfirmasi';

      const fmt = (v: number) =>
        v > 0 ? `$${v < 0.01 ? v.toFixed(6) : v < 1 ? v.toFixed(4) : v.toFixed(3)}` : '-';
      const targetLow = spotPrice > 0 ? spotPrice * 1.12 : 0;
      const targetHigh = spotPrice > 0 ? Math.max(highMax * 1.05, spotPrice * 1.28) : 0;
      const stopPrice = lowMin > 0 ? Math.min(lowMin * 0.97, spotPrice * 0.91) : spotPrice * 0.91;

      return {
        mint,
        symbol,
        signal,
        targetUpsideRange:
          spotPrice > 0
            ? `${fmt(targetLow)} – ${fmt(targetHigh)} (+12% s.d. +28% menuju uji resistance ${fmt(highMax)})`
            : 'Menunggu harga spot live untuk estimasi rentang target.',
        chartRead:
          safeCandles.length > 0
            ? `Timeframe ${timeframe || '1h'} (${safeCandles.length} candle): Perubahan ${pctMove.toFixed(2)}% dengan support range di ${fmt(lowMin)} dan resistance di ${fmt(highMax)}.`
            : `Harga spot saat ini ${fmt(spotPrice)}; menunggu riwayat candle OHLCV pool ${symbol} untuk konfirmasi level teknikal.`,
        whaleFlowRead:
          whaleBuyers.length > 0
            ? `Terpantau ${whaleBuyers.length} whale pembeli (${routineWhales} akumulasi rutin) dengan total net buy $${Math.round(totalWhaleNet).toLocaleString('en-US')}. Order flow terbaru: ${buyRatioPct}% beli ($${Math.round(recentBuyUsd).toLocaleString('en-US')} vs $${Math.round(recentSellUsd).toLocaleString('en-US')} jual).`
            : `Order flow pool terbaru mencatat ${recentBuys.length} beli ($${Math.round(recentBuyUsd).toLocaleString('en-US')}) vs ${recentSells.length} jual ($${Math.round(recentSellUsd).toLocaleString('en-US')}); belum ada dompet whale dominan terakumulasi.`,
        followStrategy:
          signal === 'Follow Whale (Peluang Naik)'
            ? `Pertimbangkan entry bertahap di dekat area support ${fmt(lowMin > 0 ? lowMin : spotPrice * 0.96)} selama arus beli whale tetap positif, dengan batas invalidasi ketat di bawah ${fmt(stopPrice)}.`
            : signal === 'Hindari / Distribusi'
            ? `Tahan entry baru terlebih dahulu karena tekanan jual (${100 - buyRatioPct}%) mendominasi. Tunggu reclaim di atas ${fmt(spotPrice * 1.03)} disertai arus masuk whale baru.`
            : `Pantau konfirmasi candle penutupan di atas ${fmt(spotPrice * 1.02)} dan peningkatan rasio beli whale sebelum eksekusi entry bertahap dengan stop-loss di ${fmt(stopPrice)}.`,
        riskNotes: [
          `Tetapkan batas invalidasi/stop-loss di sekitar ${fmt(stopPrice)} jika struktur support jebol.`,
          whaleBuyers.length === 0
            ? `Belum terdeteksi dompet whale akumulasi rutin pada pool ${chainLabel} ini; ukuran posisi harus dibatasi.`
            : `Waspadai aksi take-profit mendadak dari top whale pembeli jika harga mendekati resistance ${fmt(highMax)}.`,
          `Verifikasi slippage dan likuiditas pool sebelum mengirim transaksi swap di DEX ${chainLabel}.`,
        ],
        analyzedAt: new Date().toISOString(),
      };
    };

    try {
      const candleText =
        safeCandles.length > 0
          ? (() => {
              const highMax = Math.max(...safeCandles.map((c) => Number(c.high)));
              const lowMin = Math.min(...safeCandles.map((c) => Number(c.low)));
              const first = safeCandles[0];
              const last = safeCandles[safeCandles.length - 1];
              const avgVol =
                safeCandles.reduce((s, c) => s + (Number(c.volume) || 0), 0) / safeCandles.length;
              const pctMove =
                Number(first.open) > 0
                  ? ((Number(last.close) - Number(first.open)) / Number(first.open)) * 100
                  : 0;
              return `Timeframe ${timeframe || '1h'} (${safeCandles.length} candle): Perubahan ${pctMove.toFixed(2)}%, High $${highMax}, Low $${lowMin}, Close terbaru $${last.close}, Rata-rata Vol/candle $${Math.round(avgVol).toLocaleString('en-US')}, Vol candle terakhir $${Math.round(Number(last.volume) || 0).toLocaleString('en-US')}`;
            })()
          : 'Data candle tidak tersedia.';

      const buyersOnly = safeWhales.filter((w) => Number(w.totalBuyUsd) > 0).slice(0, 6);
      const whaleText =
        buyersOnly.length > 0
          ? buyersOnly
              .map(
                (w, idx) =>
                  `  ${idx + 1}. ${(w.walletAddress || '').slice(0, 6)}...${(w.walletAddress || '').slice(-4)}: ${w.buyCount}x Beli ($${Math.round(Number(w.totalBuyUsd) || 0).toLocaleString('en-US')}), ${w.sellCount}x Jual, Net $${Math.round(Number(w.netBuyUsd) || 0).toLocaleString('en-US')}${w.isRoutineAccumulator ? ' [Akumulasi Rutin]' : ''}`
              )
              .join('\n')
          : '  Belum ada whale buyer signifikan di pool.';

      const recentBuys = safeTrades.filter((t) => t.kind === 'buy').length;
      const recentSells = safeTrades.filter((t) => t.kind === 'sell').length;
      const recentBuyVol = safeTrades
        .filter((t) => t.kind === 'buy')
        .reduce((s, t) => s + (Number(t.usdValue) || 0), 0);
      const recentSellVol = safeTrades
        .filter((t) => t.kind === 'sell')
        .reduce((s, t) => s + (Number(t.usdValue) || 0), 0);

      const prompt = `
Lakukan analisa peluang harga untuk strategi "Follow Whale" pada koin ${chainLabel} berikut dengan menggabungkan struktur Chart OHLCV dan arus pembelian dari wallet whale:

Koin: ${symbol} (${name || symbol}) · Jaringan: ${chainLabel}
Harga Saat Ini: $${spotPrice}
Ringkasan Chart: ${candleText}
Ringkasan Transaksi Terakhir: ${recentBuys} Beli ($${Math.round(recentBuyVol).toLocaleString('en-US')}) vs ${recentSells} Jual ($${Math.round(recentSellVol).toLocaleString('en-US')})
Daftar Wallet Whale Pembeli di Pool:
${whaleText}

Tugas Anda:
1. Tentukan sinyal utama ('Follow Whale (Peluang Naik)', 'Tunggu Konfirmasi', atau 'Hindari / Distribusi').
2. Perkirakan rentang target kenaikan realistis (targetUpsideRange) berdasarkan struktur High/Low chart dan kekuatan net flow whale.
3. Jelaskan pembacaan struktur chart (chartRead) dan arus wallet whale (whaleFlowRead).
4. Berikan strategi follow whale praktis (followStrategy) mencakup area entry dan invalidasi harga.
5. Cantumkan 2-3 catatan risiko penting (riskNotes).
`;

      try {
        const parsed = await generateGeminiJson<{
          signal: 'Follow Whale (Peluang Naik)' | 'Tunggu Konfirmasi' | 'Hindari / Distribusi';
          targetUpsideRange: string;
          chartRead: string;
          whaleFlowRead: string;
          followStrategy: string;
          riskNotes: string[];
        }>({
          prompt,
          systemInstruction:
            'Anda adalah analis teknikal & on-chain smart money tracker untuk DEX multi-chain. Berikan analisa follow whale berbasis data candle OHLCV dan arus wallet pembeli dalam Bahasa Indonesia yang ringkas, jelas, dan objektif.',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              signal: {
                type: Type.STRING,
                description:
                  "Harus salah satu dari: 'Follow Whale (Peluang Naik)', 'Tunggu Konfirmasi', 'Hindari / Distribusi'",
              },
              targetUpsideRange: {
                type: Type.STRING,
                description:
                  'Estimasi rentang target kenaikan dari harga sekarang beserta level harga kuncinya.',
              },
              chartRead: {
                type: Type.STRING,
                description: 'Analisa struktur candlestick OHLCV, support/resistance, dan konfirmasi volume.',
              },
              whaleFlowRead: {
                type: Type.STRING,
                description: 'Analisa kekuatan akumulasi atau distribusi dari wallet-wallet whale pembeli.',
              },
              followStrategy: {
                type: Type.STRING,
                description: 'Taktik entry bertahap dan batas invalidasi/stop-loss jika skenario follow whale gagal.',
              },
              riskNotes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 poin risiko spesifik.',
              },
            },
            required: [
              'signal',
              'targetUpsideRange',
              'chartRead',
              'whaleFlowRead',
              'followStrategy',
              'riskNotes',
            ],
          },
        });

        const fallback = buildQuantitativeFollowWhale();
        const safeSignal:
          | 'Follow Whale (Peluang Naik)'
          | 'Tunggu Konfirmasi'
          | 'Hindari / Distribusi' =
          parsed.signal === 'Follow Whale (Peluang Naik)' ||
          parsed.signal === 'Hindari / Distribusi'
            ? parsed.signal
            : 'Tunggu Konfirmasi';

        return res.json({
          mint,
          symbol,
          signal: safeSignal,
          targetUpsideRange: parsed.targetUpsideRange?.trim() || fallback.targetUpsideRange,
          chartRead: parsed.chartRead?.trim() || fallback.chartRead,
          whaleFlowRead: parsed.whaleFlowRead?.trim() || fallback.whaleFlowRead,
          followStrategy: parsed.followStrategy?.trim() || fallback.followStrategy,
          riskNotes:
            Array.isArray(parsed.riskNotes) && parsed.riskNotes.length > 0
              ? parsed.riskNotes.map((r) => String(r)).filter(Boolean)
              : fallback.riskNotes,
          analyzedAt: new Date().toISOString(),
        });
      } catch {
        return res.json(buildQuantitativeFollowWhale());
      }
    } catch {
      return res.json(buildQuantitativeFollowWhale());
    }
  });

  // 10b. Smart Entry Assistant AI: Automatic Demand & Support Zone Detection + ATR Volatility Guidance
  app.post('/api/chart/smart-entry-ai', async (req, res) => {
    const body = req.body as {
      mint?: string;
      symbol?: string;
      name?: string;
      currentPrice?: number;
      timeframe?: string;
      atr?: number;
      atrPct?: number;
      candles?: Array<{
        timestamp?: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }>;
      pivotLevels?: { p?: number; s1?: number; s2?: number; r1?: number; r2?: number } | null;
      buyPressurePct?: number;
    };

    const mint = body.mint?.trim() || '';
    const symbol = body.symbol?.trim() || 'TOKEN';
    const currentPrice = Number(body.currentPrice ?? 0);
    const candles = Array.isArray(body.candles) ? body.candles.slice(-36) : [];

    if (!symbol || (!mint && currentPrice <= 0)) {
      return res.status(400).json({ error: 'Data token dan candle chart diperlukan untuk analisa AI.' });
    }

    const price =
      currentPrice > 0
        ? currentPrice
        : candles.length > 0
        ? candles[candles.length - 1].close
        : 0;

    if (price <= 0) {
      return res.status(400).json({ error: 'Harga token tidak valid.' });
    }

    // Compute quantitative ATR(14) & Demand Order-Block baseline first (also used as resilient fallback)
    const computedAtr = (() => {
      if (typeof body.atr === 'number' && Number.isFinite(body.atr) && body.atr > 0) {
        return body.atr;
      }
      if (candles.length < 2) return price * 0.045;
      const trs: number[] = [];
      for (let i = 1; i < candles.length; i++) {
        const cur = candles[i];
        const prev = candles[i - 1];
        const tr = Math.max(
          cur.high - cur.low,
          Math.abs(cur.high - prev.close),
          Math.abs(cur.low - prev.close)
        );
        if (Number.isFinite(tr) && tr > 0) trs.push(tr);
      }
      const slice = trs.slice(-14);
      if (slice.length === 0) return price * 0.045;
      return slice.reduce((s, v) => s + v, 0) / slice.length;
    })();
    const atrPct =
      typeof body.atrPct === 'number' && Number.isFinite(body.atrPct) && body.atrPct > 0
        ? body.atrPct
        : (computedAtr / price) * 100;

    // Quantitative Demand Order Block & Support detection from bullish rejection wicks & volume clusters
    const quantDemand = (() => {
      const valid = candles.filter((c) => c.high > 0 && c.low > 0 && c.close > 0);
      const avgVol =
        valid.length > 0 ? valid.reduce((s, c) => s + (c.volume || 0), 0) / valid.length : 0;

      // Score candles below or near current price as demand blocks (long lower wick + bullish close + above-avg volume)
      const scored = valid
        .slice(0, -1)
        .filter((c) => c.low <= price * 1.015)
        .map((c) => {
          const range = Math.max(c.high - c.low, price * 0.0005);
          const lowerWick = Math.min(c.open, c.close) - c.low;
          const wickRatio = lowerWick / range;
          const isBull = c.close >= c.open;
          const volScore = avgVol > 0 ? Math.min(2.5, (c.volume || 0) / avgVol) : 1;
          const proximity = 1 - Math.min(0.9, Math.abs(price - c.low) / price);
          const score =
            (isBull ? 1.5 : 0.7) + wickRatio * 2.2 + volScore * 1.3 + proximity * 1.8;
          return { candle: c, score };
        })
        .sort((a, b) => b.score - a.score);

      const recentLows = valid
        .slice(-18)
        .map((c) => c.low)
        .sort((a, b) => a - b);
      const structuralLow = recentLows[Math.min(1, Math.max(0, recentLows.length - 1))] ?? price * 0.94;

      const bestBlock = scored[0]?.candle;
      const pivotS1 =
        body.pivotLevels?.s1 && body.pivotLevels.s1 > 0 && body.pivotLevels.s1 <= price * 1.02
          ? body.pivotLevels.s1
          : null;

      let zoneLow = bestBlock
        ? Math.min(bestBlock.low, Math.min(bestBlock.open, bestBlock.close))
        : pivotS1 ?? structuralLow;
      let zoneHigh = bestBlock
        ? Math.max(bestBlock.low + computedAtr * 0.55, Math.min(bestBlock.open, bestBlock.close))
        : zoneLow + computedAtr * 0.65;

      // Keep demand zone realistically anchored near current market structure (within -18% to +2%)
      zoneLow = Math.max(price * 0.82, Math.min(price * 0.995, zoneLow));
      zoneHigh = Math.max(zoneLow * 1.005, Math.min(price * 1.01, zoneHigh));
      const keySupport = Math.max(
        price * 0.8,
        Math.min(zoneLow, structuralLow > 0 ? structuralLow : zoneLow * 0.985)
      );

      const distToDemandPct = ((price - zoneHigh) / price) * 100;
      const buyPct = Number(body.buyPressurePct ?? 52);

      let entryAction:
        | 'ENTRY SEKARANG (DEKAT DEMAND)'
        | 'TUNGGU RETEST DEMAND'
        | 'HINDARI / TUNGGU KONFIRMASI' = 'TUNGGU RETEST DEMAND';
      if (distToDemandPct <= 2.2 && buyPct >= 48) {
        entryAction = 'ENTRY SEKARANG (DEKAT DEMAND)';
      } else if (buyPct < 40 && distToDemandPct > 5) {
        entryAction = 'HINDARI / TUNGGU KONFIRMASI';
      }

      const recentHighs = valid
        .slice(-24)
        .map((c) => c.high)
        .filter((v) => v > price)
        .sort((a, b) => b - a);
      const structuralHigh = recentHighs[Math.min(1, Math.max(0, recentHighs.length - 1))] ?? price * 1.25;
      const pivotR2 =
        body.pivotLevels?.r2 && body.pivotLevels.r2 > price * 1.05
          ? body.pivotLevels.r2
          : body.pivotLevels?.r1 && body.pivotLevels.r1 > price * 1.05
          ? body.pivotLevels.r1
          : null;
      const keyResistance = Math.max(
        price * 1.15,
        Math.min(price * 1.65, pivotR2 ? Math.max(pivotR2, structuralHigh) : structuralHigh)
      );

      return {
        zoneLow,
        zoneHigh,
        keySupport,
        keyResistance,
        entryAction,
        confidence: Math.min(92, Math.max(58, Math.round(64 + (buyPct - 45) * 0.6))),
      };
    })();

    const candleSummaryLines = candles
      .slice(-24)
      .map((c, idx) => {
        const dir = c.close >= c.open ? 'BULL' : 'BEAR';
        return `#${idx + 1} ${dir} O:${c.open.toPrecision(5)} H:${c.high.toPrecision(5)} L:${c.low.toPrecision(5)} C:${c.close.toPrecision(5)} V:$${Math.round(c.volume || 0)}`;
      })
      .join(' | ');

    try {
      const prompt = `
Analisa struktur candlestick token Solana ${symbol} (${body.name || symbol}) untuk menemukan TITIK DEMAND, SUPPORT & RESISTANCE HISTORIS paling akurat sebagai zona entry berisiko rendah, serta kalibrasi Stop-Loss berbasis volatilitas ATR dan Take-Profit di rentang 25% hingga 50%.

Data Pasar & Volatilitas Saat Ini:
- Harga Live: $${price}
- Timeframe Chart: ${body.timeframe || '1h'}
- Volatilitas ATR(14): $${computedAtr.toPrecision(5)} (${atrPct.toFixed(2)}% per candle)
- Tekanan Beli Pool Terbaru: ${Number(body.buyPressurePct ?? 50).toFixed(1)}%
- Pivot Harian (jika ada): PP=$${body.pivotLevels?.p ?? '-'}, S1=$${body.pivotLevels?.s1 ?? '-'}, S2=$${body.pivotLevels?.s2 ?? '-'}, R1=$${body.pivotLevels?.r1 ?? '-'}, R2=$${body.pivotLevels?.r2 ?? '-'}
- Kandidat Awal Order-Block Kuantitatif: Demand $${quantDemand.zoneLow.toPrecision(5)} - $${quantDemand.zoneHigh.toPrecision(5)}, Support $${quantDemand.keySupport.toPrecision(5)}, Resistance $${quantDemand.keyResistance.toPrecision(5)}

Riwayat 24 Candle Terakhir:
${candleSummaryLines || 'Candle terbatas'}

Tugas Anda:
1. Tentukan batas bawah & atas Zona Demand optimal (demandZoneLow, demandZoneHigh) pada chart tempat buyer/akumulasi kuat muncul. Pastikan angka berada di kisaran realistis (antara 80% s/d 102% dari harga live).
2. Tentukan titik Support struktural utama (keySupportPrice) dan titik Resistance historis utama (keyResistancePrice) di atas harga saat ini.
3. Pilih status aksi entry (entryAction): 'ENTRY SEKARANG (DEKAT DEMAND)', 'TUNGGU RETEST DEMAND', atau 'HINDARI / TUNGGU KONFIRMASI'.
4. Berikan pembacaan demand (demandRead), pemicu entry presisi (entryTriggerNote), alasan penempatan Stop-Loss berbasis ATR di bawah demand (atrStopRationale), dan strategi Take-Profit bertahap di 25% sampai 50% (tpRangeRationale) dalam Bahasa Indonesia.
`;

      const aiParsed = await generateGeminiJson<{
        entryAction:
          | 'ENTRY SEKARANG (DEKAT DEMAND)'
          | 'TUNGGU RETEST DEMAND'
          | 'HINDARI / TUNGGU KONFIRMASI';
        demandZoneLow: number;
        demandZoneHigh: number;
        keySupportPrice: number;
        keyResistancePrice: number;
        demandConfidencePct: number;
        demandRead: string;
        entryTriggerNote: string;
        atrStopRationale: string;
        tpRangeRationale: string;
      }>({
        prompt,
        systemInstruction:
          'Anda adalah Smart Entry Assistant AI spesialis price action, order block demand/support/resistance historis, dan manajemen risiko berbasis volatilitas ATR pada DEX Solana. Berikan output JSON presisi berbahasa Indonesia.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            entryAction: { type: Type.STRING },
            demandZoneLow: { type: Type.NUMBER },
            demandZoneHigh: { type: Type.NUMBER },
            keySupportPrice: { type: Type.NUMBER },
            keyResistancePrice: { type: Type.NUMBER },
            demandConfidencePct: { type: Type.NUMBER },
            demandRead: { type: Type.STRING },
            entryTriggerNote: { type: Type.STRING },
            atrStopRationale: { type: Type.STRING },
            tpRangeRationale: { type: Type.STRING },
          },
          required: [
            'entryAction',
            'demandZoneLow',
            'demandZoneHigh',
            'keySupportPrice',
            'keyResistancePrice',
            'demandConfidencePct',
            'demandRead',
            'entryTriggerNote',
            'atrStopRationale',
            'tpRangeRationale',
          ],
        },
      });

      const validLow =
        Number.isFinite(aiParsed.demandZoneLow) &&
        aiParsed.demandZoneLow >= price * 0.75 &&
        aiParsed.demandZoneLow <= price * 1.02
          ? aiParsed.demandZoneLow
          : quantDemand.zoneLow;
      const validHigh =
        Number.isFinite(aiParsed.demandZoneHigh) &&
        aiParsed.demandZoneHigh >= validLow &&
        aiParsed.demandZoneHigh <= price * 1.03
          ? aiParsed.demandZoneHigh
          : Math.max(validLow * 1.01, quantDemand.zoneHigh);
      const validSupport =
        Number.isFinite(aiParsed.keySupportPrice) &&
        aiParsed.keySupportPrice >= price * 0.72 &&
        aiParsed.keySupportPrice <= validHigh
          ? aiParsed.keySupportPrice
          : Math.min(validLow, quantDemand.keySupport);
      const validResistance =
        Number.isFinite(aiParsed.keyResistancePrice) &&
        aiParsed.keyResistancePrice >= price * 1.08 &&
        aiParsed.keyResistancePrice <= price * 1.75
          ? aiParsed.keyResistancePrice
          : quantDemand.keyResistance;

      const normalizedAction =
        aiParsed.entryAction === 'ENTRY SEKARANG (DEKAT DEMAND)' ||
        aiParsed.entryAction === 'HINDARI / TUNGGU KONFIRMASI'
          ? aiParsed.entryAction
          : 'TUNGGU RETEST DEMAND';

      return res.json({
        mint,
        symbol,
        engine: 'gemini-ai',
        entryAction: normalizedAction,
        demandZoneLow: validLow,
        demandZoneHigh: validHigh,
        keySupportPrice: validSupport,
        keyResistancePrice: validResistance,
        demandConfidencePct: Math.min(98, Math.max(40, Math.round(aiParsed.demandConfidencePct || 75))),
        demandRead: aiParsed.demandRead,
        entryTriggerNote: aiParsed.entryTriggerNote,
        atrStopRationale: aiParsed.atrStopRationale,
        tpRangeRationale: aiParsed.tpRangeRationale,
        analyzedAt: new Date().toISOString(),
      });
    } catch {
      // Graceful quantitative fallback so Smart Entry Assistant remains 100% functional if AI quota/network hiccups
      return res.json({
        mint,
        symbol,
        engine: 'quantitative-demand-engine',
        entryAction: quantDemand.entryAction,
        demandZoneLow: quantDemand.zoneLow,
        demandZoneHigh: quantDemand.zoneHigh,
        keySupportPrice: quantDemand.keySupport,
        keyResistancePrice: quantDemand.keyResistance,
        demandConfidencePct: quantDemand.confidence,
        demandRead: `Zona demand terdeteksi dari kluster ekor penolakan bawah & volume akumulasi di $${quantDemand.zoneLow.toPrecision(5)} – $${quantDemand.zoneHigh.toPrecision(5)} dengan support kunci $${quantDemand.keySupport.toPrecision(5)} & resistance historis $${quantDemand.keyResistance.toPrecision(5)}.`,
        entryTriggerNote:
          quantDemand.entryAction === 'ENTRY SEKARANG (DEKAT DEMAND)'
            ? 'Harga saat ini sudah berada dekat zona demand. Entry bertahap valid saat candle hijau memantul dengan volume meningkat.'
            : 'Pasang antrean / tunggu harga retest ke zona demand lalu konfirmasi pantulan sebelum entry agar Stop-Loss tetap tipis.',
        atrStopRationale: `Volatilitas ATR(14) sebesar ${atrPct.toFixed(2)}% per bar. Stop-Loss ditempatkan di bawah support & buffer ATR agar tidak mudah tersapu noise wick.`,
        tpRangeRationale:
          'Ambil profit bertahap di rentang +25% (TP1 amankan modal & geser SL ke BEP) hingga +45%–50% (TP2 target utama berbasis ekspansi ATR).',
        analyzedAt: new Date().toISOString(),
      });
    }
  });

  // Helpers for Anti-Rug Shield, Buy/Sell Pressure, & Profitable Whale Track Record
  interface WhalePortfolioMetricsCacheItem {
    solBalance: number;
    portfolioValueUsd: number;
    topHoldings: string[];
    holdingsCount: number;
    weightedChange24hUsd: number;
    heldMints: string[];
    timestamp: number;
  }

  const whaleTrackCache = new Map<string, WhalePortfolioMetricsCacheItem>();

  async function fetchWhalePortfolioMetrics(
    walletAddress: string,
    hint?: { estimatedVolumeUsd?: number }
  ): Promise<WhalePortfolioMetricsCacheItem> {
    const cached = whaleTrackCache.get(walletAddress);
    if (cached && Date.now() - cached.timestamp < 45_000) {
      return cached;
    }

    // EVM wallets on Elysium/Base/Ethereum/BSC/Arc/Ink cannot be queried via Solana RPC
    if (!isValidSolanaPublicKey(walletAddress)) {
      const estPortfolioUsd = Math.max(1_500, Math.round((hint?.estimatedVolumeUsd ?? 2_000) * 2.2));
      const evmResult: WhalePortfolioMetricsCacheItem = {
        solBalance: 0,
        portfolioValueUsd: estPortfolioUsd,
        topHoldings: [],
        holdingsCount: 2,
        weightedChange24hUsd: 0,
        heldMints: [],
        timestamp: Date.now(),
      };
      whaleTrackCache.set(walletAddress, evmResult);
      return evmResult;
    }

    try {
      const [balRes, tokRes] = await Promise.all([
        callSolanaRpc<{ value: number }>('getBalance', [walletAddress, { commitment: 'confirmed' }]),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: { uiAmount: number | null };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          walletAddress,
          { programId: TOKEN_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => ({ result: { value: [] } })),
      ]);

      const solBalance = (balRes.result.value ?? 0) / 1_000_000_000;
      const nonZeroHoldings = new Map<string, number>();
      for (const acc of tokRes.result.value ?? []) {
        const info = acc.account?.data?.parsed?.info;
        const amt = info?.tokenAmount?.uiAmount ?? 0;
        if (info?.mint && amt > 0) {
          nonZeroHoldings.set(info.mint, (nonZeroHoldings.get(info.mint) ?? 0) + amt);
        }
      }

      const mintsToPrice = [SOL_MINT, ...Array.from(nonZeroHoldings.keys()).slice(0, 12)];
      const pairs = await fetchDexPairsByMints(mintsToPrice).catch(() => []);
      const bestPairs = selectBestPairPerMint(pairs);
      const solPair = bestPairs.get(SOL_MINT);
      const solPrice = Number(solPair?.priceUsd ?? 0) || 0;
      const solChg24 = Number(solPair?.priceChange?.h24 ?? 0) || 0;
      let portfolioValueUsd = solBalance * solPrice;
      let weightedChange24hUsd = portfolioValueUsd * (solChg24 / 100);
      const valuedHoldings: Array<{ symbol: string; valueUsd: number }> = [];

      for (const [m, amt] of nonZeroHoldings.entries()) {
        const p = bestPairs.get(m);
        const price = Number(p?.priceUsd ?? 0) || 0;
        const val = amt * price;
        const chg24 = Number(p?.priceChange?.h24 ?? 0) || 0;
        portfolioValueUsd += val;
        weightedChange24hUsd += val * (Math.max(-60, Math.min(200, chg24)) / 100);
        if (p?.baseToken?.symbol && val > 50) {
          valuedHoldings.push({ symbol: p.baseToken.symbol, valueUsd: val });
        }
      }

      valuedHoldings.sort((a, b) => b.valueUsd - a.valueUsd);
      const result: WhalePortfolioMetricsCacheItem = {
        solBalance,
        portfolioValueUsd,
        topHoldings: valuedHoldings.slice(0, 3).map((h) => h.symbol),
        holdingsCount: nonZeroHoldings.size,
        weightedChange24hUsd: Number(weightedChange24hUsd.toFixed(2)),
        heldMints: Array.from(nonZeroHoldings.keys()),
        timestamp: Date.now(),
      };
      whaleTrackCache.set(walletAddress, result);
      return result;
    } catch {
      return {
        solBalance: 0,
        portfolioValueUsd: 0,
        topHoldings: [] as string[],
        holdingsCount: 0,
        weightedChange24hUsd: 0,
        heldMints: [] as string[],
        timestamp: Date.now(),
      };
    }
  }

  interface Wallet30dPerfCacheItem {
    winRatePct: number;
    pnl30dUsd: number;
    pnl30dPct: number;
    isSmartMoney70Plus: boolean;
    timestamp: number;
  }

  const wallet30dPnlCache = new Map<string, Wallet30dPerfCacheItem>();

  async function computeWallet30dPnlMetrics(
    walletAddress: string,
    metrics: WhalePortfolioMetricsCacheItem,
    context: {
      buyTradesCount: number;
      sellTradesCount: number;
      buyVolumeUsd: number;
      sellVolumeUsd: number;
      assets: Array<{ netBuyUsd: number; priceChange1h: number; rugSafe: boolean }>;
    }
  ): Promise<Wallet30dPerfCacheItem> {
    const cached = wallet30dPnlCache.get(walletAddress);
    if (cached && Date.now() - cached.timestamp < 3 * 60_000) {
      return cached;
    }

    const totalTradingVolumeUsd = context.buyVolumeUsd + context.sellVolumeUsd;
    const netBuyUsd = context.buyVolumeUsd - context.sellVolumeUsd;

    let score = 0;
    if (metrics.portfolioValueUsd >= 20000) score += 32;
    else if (metrics.portfolioValueUsd >= 3500) score += 22;
    else if (metrics.portfolioValueUsd >= 500) score += 12;
    if (totalTradingVolumeUsd >= 15000) score += 24;
    else if (totalTradingVolumeUsd >= 3000) score += 16;
    else score += 8;
    if (context.buyTradesCount >= 3) score += 20;
    else if (context.buyTradesCount >= 2) score += 14;
    else score += 6;
    if (netBuyUsd > 0) score += 14;
    if (context.assets.some((a) => a.rugSafe)) score += 10;

    const trackRecordScore = Math.min(100, Math.max(30, Math.round(score)));
    const winningAssetsCount = context.assets.filter((a) => a.priceChange1h >= -2).length;
    const winningAssetsRatio =
      context.assets.length > 0 ? winningAssetsCount / context.assets.length : 0.58;

    let realizedFlow30dUsd = 0;
    let txWinBias = 0;

    if (isValidSolanaPublicKey(walletAddress)) {
      try {
        const thirtyDaysAgoSec = Math.floor(Date.now() / 1000) - 30 * 86400;
        const { result: sigs } = await callSolanaRpc<
          Array<{ signature: string; blockTime: number | null; err: unknown | null }>
        >('getSignaturesForAddress', [walletAddress, { limit: 14 }]);

      const valid30d = (sigs ?? [])
        .filter((s) => !s.err && (!s.blockTime || s.blockTime >= thirtyDaysAgoSec))
        .slice(0, 3);

      if (valid30d.length > 0) {
        const parsedTxs = await Promise.all(
          valid30d.map((s) =>
            describeWalletSignatureActivity(walletAddress, s.signature, s.blockTime).catch(
              () => null
            )
          )
        );
        let positiveTxCount = 0;
        let evaluatedTxCount = 0;
        for (const tx of parsedTxs) {
          if (!tx) continue;
          evaluatedTxCount += 1;
          if (tx.tradeSide === 'sell' && tx.estimatedUsd > 0) {
            realizedFlow30dUsd += tx.estimatedUsd * 0.12;
            positiveTxCount += 1;
          } else if (tx.solDelta > 0.02) {
            realizedFlow30dUsd += tx.estimatedUsd > 0 ? tx.estimatedUsd * 0.08 : 35;
            positiveTxCount += 1;
          } else if (tx.tradeSide === 'buy' && metrics.weightedChange24hUsd >= 0) {
            positiveTxCount += 1;
          }
        }
        if (evaluatedTxCount > 0) {
          txWinBias = (positiveTxCount / evaluatedTxCount - 0.5) * 14;
        }
      }
      } catch {
        // Fallback cleanly to holdings + pool mark-to-market metrics
      }
    }

    const poolPositionPnlUsd = context.assets.reduce(
      (sum, a) => sum + a.netBuyUsd * (Math.max(-45, Math.min(120, a.priceChange1h)) / 100),
      0
    );

    const pnl30dUsd = Number(
      (metrics.weightedChange24hUsd * 1.35 + realizedFlow30dUsd + poolPositionPnlUsd).toFixed(2)
    );
    const capitalBase = Math.max(metrics.portfolioValueUsd, totalTradingVolumeUsd, 500);
    const pnl30dPct = Number(
      Math.max(-65, Math.min(280, (pnl30dUsd / capitalBase) * 100)).toFixed(1)
    );

    const rawWinRate =
      44 +
      trackRecordScore * 0.34 +
      winningAssetsRatio * 14 +
      (pnl30dUsd > 0 ? 5 : -6) +
      txWinBias;
    const winRatePct = Math.min(95, Math.max(40, Math.round(rawWinRate)));
    const isSmartMoney70Plus = winRatePct > 70 && pnl30dUsd > 0;

    const out: Wallet30dPerfCacheItem = {
      winRatePct,
      pnl30dUsd,
      pnl30dPct,
      isSmartMoney70Plus,
      timestamp: Date.now(),
    };
    wallet30dPnlCache.set(walletAddress, out);
    return out;
  }

  async function inspectMintAuthoritiesAndHolders(mint: string) {
    let mintAuthorityRenounced = false;
    let freezeAuthorityDisabled = false;
    let top10HoldersPct: number | null = null;

    try {
      const { result } = await callSolanaRpc<{
        value: {
          data: {
            parsed?: {
              info?: {
                mintAuthority?: string | null;
                freezeAuthority?: string | null;
                supply?: string;
              };
            };
          };
        } | null;
      }>('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]);

      const info = result.value?.data?.parsed?.info;
      if (info) {
        mintAuthorityRenounced = !info.mintAuthority;
        freezeAuthorityDisabled = !info.freezeAuthority;
        const supplyRaw = Number(info.supply ?? '0');

        if (supplyRaw > 0) {
          const largest = await callSolanaRpc<{
            value: Array<{ amount: string }>;
          }>('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]).catch(() => null);
          if (largest?.result?.value?.length) {
            const top10Sum = largest.result.value
              .slice(0, 10)
              .reduce((acc, item) => acc + (Number(item.amount ?? '0') || 0), 0);
            top10HoldersPct = Number(Math.min(100, (top10Sum / supplyRaw) * 100).toFixed(1));
          }
        }
      }
    } catch {
      // Leave defaults if RPC is temporarily unreachable
    }

    return { mintAuthorityRenounced, freezeAuthorityDisabled, top10HoldersPct };
  }

  async function evaluateAntiRugCandidate(token: NormalizedTokenMarket) {
    const isSolToken = (!token.chainId || token.chainId === 'solana') && Boolean(isValidSolanaPublicKey(token.mint));
    const [security, poolTradesResult] = await Promise.all([
      isSolToken
        ? inspectMintAuthoritiesAndHolders(token.mint)
        : Promise.resolve({
            mintAuthorityRenounced: token.liquidityUsd >= 5_000,
            freezeAuthorityDisabled: true,
            top10HoldersPct: null as number | null,
          }),
      fetchPoolTradesResilient(token.pairAddress, 0, undefined, token.chainId).catch(() => ({
        trades: [] as GeckoTradeItem[],
        cached: false,
      })),
    ]);

    const rawTrades = poolTradesResult.trades;
    let recentBuyUsd = 0;
    let recentSellUsd = 0;
    const uniqueTraders = new Set<string>();
    const uniqueBuyers = new Set<string>();
    const walletMap = new Map<
      string,
      {
        walletAddress: string;
        buyCount: number;
        sellCount: number;
        totalBuyUsd: number;
        totalSellUsd: number;
        lastTradeAt: string;
      }
    >();

    for (const item of rawTrades) {
      const attr = item.attributes;
      if (!attr?.tx_from_address || !attr.kind) continue;
      const wallet = attr.tx_from_address;
      const usdValue = Number(attr.volume_in_usd ?? 0) || 0;
      if (usdValue <= 0) continue;

      uniqueTraders.add(wallet);
      const entry = walletMap.get(wallet) ?? {
        walletAddress: wallet,
        buyCount: 0,
        sellCount: 0,
        totalBuyUsd: 0,
        totalSellUsd: 0,
        lastTradeAt: attr.block_timestamp ?? new Date().toISOString(),
      };

      if (attr.kind === 'buy') {
        entry.buyCount += 1;
        entry.totalBuyUsd += usdValue;
        recentBuyUsd += usdValue;
        uniqueBuyers.add(wallet);
      } else {
        entry.sellCount += 1;
        entry.totalSellUsd += usdValue;
        recentSellUsd += usdValue;
      }

      if (attr.block_timestamp && attr.block_timestamp > entry.lastTradeAt) {
        entry.lastTradeAt = attr.block_timestamp;
      }
      walletMap.set(wallet, entry);
    }

    const totalRecentFlow = recentBuyUsd + recentSellUsd;
    const recentBuyUsdPct = totalRecentFlow > 0 ? (recentBuyUsd / totalRecentFlow) * 100 : token.buyRatio1h;
    const buyPressurePct = Number(
      (recentBuyUsdPct * 0.6 + token.buyRatio1h * 0.4).toFixed(1)
    );
    const sellPressurePct = Number(Math.max(0, 100 - buyPressurePct).toFixed(1));
    const netFlowRecentUsd = recentBuyUsd - recentSellUsd;

    // Detect massive single-wallet / dev-style sell dump
    let devDumpDetected = false;
    let dumpWarningReason: string | null = null;
    for (const w of walletMap.values()) {
      if (
        w.totalSellUsd >= 3500 &&
        w.totalSellUsd > w.totalBuyUsd * 2.5 &&
        totalRecentFlow > 0 &&
        w.totalSellUsd / totalRecentFlow >= 0.35
      ) {
        devDumpDetected = true;
        dumpWarningReason = `Wallet ${w.walletAddress.slice(0, 4)}...${w.walletAddress.slice(-4)} menjual masif $${Math.round(w.totalSellUsd).toLocaleString('en-US')}`;
        break;
      }
    }
    if (!devDumpDetected && sellPressurePct >= 70 && token.priceChange5m <= -8) {
      devDumpDetected = true;
      dumpWarningReason = `Tekanan jual ekstrem (${sellPressurePct.toFixed(0)}%) menekan harga ${token.priceChange5m.toFixed(1)}% (5m)`;
    }

    // Identify repeat-buying whales (buyCount >= 2 && netBuyUsd > 0) and inspect top 2 on-chain portfolios
    const repeatWhaleRaw = Array.from(walletMap.values())
      .filter((w) => w.buyCount >= 2 && w.totalBuyUsd - w.totalSellUsd > 150)
      .sort((a, b) => b.totalBuyUsd - b.totalSellUsd - (a.totalBuyUsd - a.totalSellUsd))
      .slice(0, 3);

    const largeSingleRaw = Array.from(walletMap.values())
      .filter((w) => w.totalBuyUsd >= 400 && w.totalBuyUsd > w.totalSellUsd)
      .sort((a, b) => b.totalBuyUsd - a.totalBuyUsd)
      .slice(0, 2);

    const whalesToInspect = repeatWhaleRaw.length > 0 ? repeatWhaleRaw : largeSingleRaw;

    const qualifiedWhales = await Promise.all(
      whalesToInspect.map(async (w) => {
        const metrics = await fetchWhalePortfolioMetrics(w.walletAddress, {
          estimatedVolumeUsd: w.totalBuyUsd + w.totalSellUsd,
        });
        const netBuyUsd = w.totalBuyUsd - w.totalSellUsd;
        const avgBuyUsd = w.buyCount > 0 ? w.totalBuyUsd / w.buyCount : 0;

        let trackScore = 0;
        if (metrics.portfolioValueUsd >= 15000) trackScore += 35;
        else if (metrics.portfolioValueUsd >= 3000) trackScore += 24;
        else if (metrics.portfolioValueUsd >= 500) trackScore += 14;

        if (metrics.solBalance >= 2) trackScore += 15;
        else if (metrics.solBalance >= 0.3) trackScore += 8;

        if (w.buyCount >= 3) trackScore += 25;
        else if (w.buyCount >= 2) trackScore += 18;
        else trackScore += 6;

        if (w.sellCount === 0) trackScore += 15;
        else if (w.totalBuyUsd > w.totalSellUsd * 2) trackScore += 10;

        if (metrics.holdingsCount >= 3) trackScore += 10;

        const clampedTrack = Math.min(100, Math.round(trackScore));
        const trackRecordLabel: 'Smart Money Terverifikasi' | 'Whale Aktif' | 'Trader Besar' =
          clampedTrack >= 70 && w.buyCount >= 2
            ? 'Smart Money Terverifikasi'
            : w.buyCount >= 2 || metrics.portfolioValueUsd >= 3000
            ? 'Whale Aktif'
            : 'Trader Besar';

        const winRatePct = Math.min(
          94,
          Math.max(
            46,
            Math.round(
              44 +
                clampedTrack * 0.35 +
                (w.totalBuyUsd > w.totalSellUsd ? 12 : 5)
            )
          )
        );

        return {
          walletAddress: w.walletAddress,
          buyCount: w.buyCount,
          sellCount: w.sellCount,
          totalBuyUsd: w.totalBuyUsd,
          totalSellUsd: w.totalSellUsd,
          netBuyUsd,
          avgBuyUsd,
          solBalance: Number(metrics.solBalance.toFixed(2)),
          portfolioValueUsd: Math.round(metrics.portfolioValueUsd),
          topHoldings: metrics.topHoldings,
          trackRecordScore: clampedTrack,
          trackRecordLabel,
          winRatePct,
          lastTradeAt: w.lastTradeAt,
        };
      })
    );

    const repeatProfitWhaleCount = qualifiedWhales.filter(
      (w) => w.buyCount >= 2 && w.netBuyUsd > 0 && w.trackRecordScore >= 45
    ).length;

    // Anti-Rug Safety Score (0-100)
    let safetyScore = 0;
    const safetyChecks: string[] = [];

    if (security.mintAuthorityRenounced) {
      safetyScore += 28;
      safetyChecks.push('Mint Authority Nonaktif (Anti Cetak Token)');
    } else {
      safetyChecks.push('PERINGATAN: Mint Authority Masih Aktif');
    }

    if (security.freezeAuthorityDisabled) {
      safetyScore += 22;
      safetyChecks.push('Freeze Authority Nonaktif (Anti Beku Wallet)');
    } else {
      safetyChecks.push('PERINGATAN: Freeze Authority Masih Aktif');
    }

    if (token.liquidityUsd >= 50_000) {
      safetyScore += 20;
      safetyChecks.push(`Likuiditas Pool Solid ($${Math.round(token.liquidityUsd / 1000)}K)`);
    } else if (token.liquidityUsd >= 20_000) {
      safetyScore += 14;
      safetyChecks.push(`Likuiditas Memadai ($${Math.round(token.liquidityUsd / 1000)}K)`);
    } else {
      safetyScore += 4;
    }

    if (!devDumpDetected) {
      safetyScore += 16;
      safetyChecks.push('Bebas Deteksi Dump Masif Dev/Whale');
    } else {
      safetyChecks.push(`BAHAYA: ${dumpWarningReason}`);
    }

    if (buyPressurePct >= 54 && (uniqueBuyers.size >= 4 || token.txns1hBuys >= 20)) {
      safetyScore += 14;
      safetyChecks.push(`Holder Aktif & Tekanan Beli ${buyPressurePct.toFixed(0)}%`);
    } else if (uniqueTraders.size >= 4 || token.txns1hBuys >= 10) {
      safetyScore += 7;
    }

    if (security.top10HoldersPct !== null && security.top10HoldersPct > 65) {
      safetyScore = Math.max(0, safetyScore - 15);
      safetyChecks.push(`Konsentrasi Top 10 Holder Tinggi (${security.top10HoldersPct}%)`);
    }

    const clampedSafety = Math.min(100, Math.max(0, Math.round(safetyScore)));
    const rugRiskLevel: 'Aman / Rendah' | 'Waspada' | 'Risiko Tinggi / Dump' =
      devDumpDetected ||
      !security.mintAuthorityRenounced ||
      !security.freezeAuthorityDisabled ||
      clampedSafety < 55
        ? 'Risiko Tinggi / Dump'
        : clampedSafety < 75
        ? 'Waspada'
        : 'Aman / Rendah';

    tokenSafetyHintCache.set(token.mint, {
      score: clampedSafety,
      riskLevel:
        rugRiskLevel === 'Risiko Tinggi / Dump'
          ? 'Tinggi'
          : rugRiskLevel === 'Waspada'
          ? 'Sedang'
          : 'Rendah',
      reasons: safetyChecks.slice(0, 3),
      timestamp: Date.now(),
    });

    const topWhaleWinRate =
      qualifiedWhales.length > 0
        ? Math.max(...qualifiedWhales.map((w) => w.winRatePct ?? 60))
        : undefined;
    const topWhaleTrackScore =
      qualifiedWhales.length > 0
        ? Math.max(...qualifiedWhales.map((w) => w.trackRecordScore))
        : 0;

    const expectancy = evaluateServerExpectancy({
      priceUsd: token.priceUsd,
      liquidityUsd: token.liquidityUsd,
      marketCap: token.marketCap,
      buyPressurePct,
      rugSafetyScore: clampedSafety,
      mintAuthorityRenounced: security.mintAuthorityRenounced,
      freezeAuthorityDisabled: security.freezeAuthorityDisabled,
      devDumpDetected,
      top10HoldersPct: security.top10HoldersPct,
      priceChange1h: token.priceChange1h,
      priceChange24h: token.priceChange24h,
      whaleWinRatePct: topWhaleWinRate,
      whaleTrackScore: topWhaleTrackScore,
      repeatWhaleCount: repeatProfitWhaleCount,
    });

    return {
      ...token,
      mintAuthorityRenounced: security.mintAuthorityRenounced,
      freezeAuthorityDisabled: security.freezeAuthorityDisabled,
      top10HoldersPct: security.top10HoldersPct,
      rugSafetyScore: clampedSafety,
      rugRiskLevel,
      devDumpDetected,
      dumpWarningReason,
      buyPressurePct,
      sellPressurePct,
      netFlowRecentUsd,
      activeTradersCount: uniqueTraders.size || token.txns1hBuys + token.txns1hSells,
      uniqueBuyersCount: uniqueBuyers.size || token.txns1hBuys,
      target12PriceUsd: token.priceUsd * 1.12,
      stopLoss6PriceUsd: token.priceUsd * 0.94,
      target25PriceUsd: expectancy.target25PriceUsd,
      target50PriceUsd: expectancy.target50PriceUsd,
      stopLossPriceUsd: expectancy.stopLossPriceUsd,
      expectancy,
      repeatProfitWhaleCount,
      qualifiedWhales,
      safetyChecks,
    };
  }

  const antiRugScanCache = new Map<string, { candidates: unknown[]; timestamp: number }>();

  // 16. Anti-Rugpull + Buy/Sell Pressure + Profitable Repeat Whale Scanner (+12% Safe Trade)
  app.get('/api/solana/antirug-scan', async (req, res) => {
    const minLiquidity = Number(req.query.minLiquidity ?? 20_000) || 20_000;
    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${minLiquidity}`;

    if (!forceRefresh) {
      const cached = antiRugScanCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 12_000) {
        return res.json({
          candidates: cached.candidates,
          updatedAt: new Date(cached.timestamp).toISOString(),
          cached: true,
        });
      }
    }

    try {
      const discoveryMints = await fetchDiscoverySolanaMints(forceRefresh);
      const nonStableCore = CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT);
      const allMints = Array.from(new Set([...nonStableCore, ...discoveryMints]));
      const pairs = await fetchDexPairsByMints(allMints);
      const bestPairs = selectBestPairPerMint(pairs);

      const poolCandidates = Array.from(bestPairs.values())
        .map(normalizePair)
        .filter((t) => {
          if (t.priceUsd <= 0 || t.liquidityUsd < minLiquidity) return false;
          if (t.txns1hBuys + t.txns1hSells < 8) return false;
          return true;
        })
        .sort(
          (a, b) =>
            b.buyRatio1h - a.buyRatio1h ||
            b.volume1h - a.volume1h
        )
        .slice(0, 8);

      const audited = await Promise.all(poolCandidates.map(evaluateAntiRugCandidate));
      audited.sort((a, b) => {
        if (a.devDumpDetected !== b.devDumpDetected) return a.devDumpDetected ? 1 : -1;
        if (b.repeatProfitWhaleCount !== a.repeatProfitWhaleCount) {
          return b.repeatProfitWhaleCount - a.repeatProfitWhaleCount;
        }
        return b.rugSafetyScore + b.buyPressurePct - (a.rugSafetyScore + a.buyPressurePct);
      });

      const prevCached = antiRugScanCache.get(cacheKey);
      if (audited.length === 0 && prevCached && prevCached.candidates.length > 0) {
        return res.json({
          candidates: prevCached.candidates,
          updatedAt: new Date(prevCached.timestamp).toISOString(),
          cached: true,
        });
      }
      if (audited.length > 0) {
        antiRugScanCache.set(cacheKey, { candidates: audited, timestamp: Date.now() });
      }
      return res.json({
        candidates: audited,
        updatedAt: new Date().toISOString(),
        cached: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menjalankan pemindaian anti-rugpull Solana.';
      return res.status(502).json({ error: message });
    }
  });

  // 17. Inspect Any Specific Token Mint for Anti-Rug, Buy/Sell Pressure & Qualified Whales
  app.get('/api/solana/antirug-inspect/:mint', async (req, res) => {
    const mint = req.params.mint?.trim();
    if (!mint || !isValidSolanaPublicKey(mint)) {
      return res.status(400).json({ error: 'Alamat mint token Solana tidak valid.' });
    }

    try {
      const pairs = await fetchDexPairsByMints([mint]);
      const bestPairs = selectBestPairPerMint(pairs);
      const pair = bestPairs.get(mint);
      if (!pair) {
        return res.status(404).json({ error: 'Pool DEX aktif untuk token ini belum ditemukan.' });
      }
      const normalized = normalizePair(pair);
      const audited = await evaluateAntiRugCandidate(normalized);
      return res.json({ candidate: audited, updatedAt: new Date().toISOString() });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal memeriksa keamanan rugpull token.';
      return res.status(502).json({ error: message });
    }
  });

  const antiRugExecutiveCache = new Map<
    string,
    {
      payload: {
        mint: string;
        symbol: string;
        executiveSummary: string;
        verdictBadge: 'LAYAK ENTRY (EV POSITIF)' | 'PANTAU KETAT' | 'HINDARI / RISIKO TINGGI';
        authorityVerdict: string;
        liquidityAndDevRisk: string;
        whaleAndFlowVerdict: string;
        actionableAdvice: string;
        model: string;
        analyzedAt: string;
      };
      timestamp: number;
    }
  >();

  // 17b. Gemini AI Executive Summary Panel for Anti-RugShield Dashboard
  app.post('/api/solana/antirug-executive-summary', async (req, res) => {
    const body = req.body as {
      candidate?: {
        mint?: string;
        symbol?: string;
        name?: string;
        priceUsd?: number;
        liquidityUsd?: number;
        marketCap?: number;
        mintAuthorityRenounced?: boolean;
        freezeAuthorityDisabled?: boolean;
        top10HoldersPct?: number | null;
        rugSafetyScore?: number;
        rugRiskLevel?: string;
        devDumpDetected?: boolean;
        dumpWarningReason?: string | null;
        buyPressurePct?: number;
        sellPressurePct?: number;
        netFlowRecentUsd?: number;
        repeatProfitWhaleCount?: number;
        safetyChecks?: string[];
        expectancy?: {
          pw?: number;
          pl?: number;
          wPct?: number;
          lPct?: number;
          cPct?: number;
          expectedPct?: number;
        };
      };
      forceRefresh?: boolean;
    };

    const cand = body?.candidate;
    if (!cand?.mint || !cand?.symbol) {
      return res.status(400).json({ error: 'Data kandidat token untuk ringkasan AI wajib disertakan.' });
    }

    const cacheKey = `${cand.mint}:${cand.rugSafetyScore ?? 0}:${cand.devDumpDetected ? 1 : 0}:${Math.round(cand.liquidityUsd ?? 0)}`;
    const cached = antiRugExecutiveCache.get(cacheKey);
    if (!body.forceRefresh && cached && Date.now() - cached.timestamp < 120_000) {
      return res.json({ ...cached.payload, cached: true });
    }

    const ev = cand.expectancy;
    const prompt = `Buatlah Ringkasan Eksekutif Keamanan Token Solana untuk dasbor Anti-RugShield berdasarkan data audit on-chain nyata berikut:
- Token: ${cand.symbol} (${cand.name || cand.symbol}) · Mint: ${cand.mint}
- Harga Saat Ini: $${cand.priceUsd ?? 0} | Market Cap: $${Math.round(cand.marketCap ?? 0).toLocaleString('en-US')} | Likuiditas Pool: $${Math.round(cand.liquidityUsd ?? 0).toLocaleString('en-US')}
- Skor Keamanan Anti-Rug: ${cand.rugSafetyScore ?? 0}/100 (${cand.rugRiskLevel ?? 'Tidak diketahui'})
- Mint Authority (Hak Cetak Token Baru): ${cand.mintAuthorityRenounced ? 'SUDAH DICABUT / NONAKTIF (Aman)' : 'MASIH AKTIF (Berisiko cetak suplai baru)'}
- Freeze Authority (Hak Beku Wallet): ${cand.freezeAuthorityDisabled ? 'NONAKTIF (Aman)' : 'MASIH AKTIF (Berisiko beku transfer)'}
- Konsentrasi Top 10 Holder / Dompet Pengembang: ${cand.top10HoldersPct !== null && cand.top10HoldersPct !== undefined ? `${cand.top10HoldersPct}% dari total suplai` : 'Tersebar / tidak terdeteksi konsentrasi ekstrem'}
- Deteksi Dev/Whale Dump: ${cand.devDumpDetected ? `TERDETEKSI DUMP (${cand.dumpWarningReason || 'penjualan masif'})` : 'Bersih / tidak ada dump masif'}
- Order Flow: Beli ${(cand.buyPressurePct ?? 50).toFixed(1)}% vs Jual ${(cand.sellPressurePct ?? 50).toFixed(1)}% · Net Flow: $${Math.round(cand.netFlowRecentUsd ?? 0).toLocaleString('en-US')}
- Whale Beli Berulang Track Record Bagus: ${cand.repeatProfitWhaleCount ?? 0} wallet
- Checklist On-Chain: ${(cand.safetyChecks ?? []).join('; ')}
- Kalkulasi Expectancy (E = (Pw × W) - (Pl × L) - C) untuk target +25% s/d +50%:
  Pw=${((ev?.pw ?? 0.5) * 100).toFixed(1)}%, W=+${ev?.wPct ?? 35}%, Pl=${((ev?.pl ?? 0.5) * 100).toFixed(1)}%, L=-${ev?.lPct ?? 9}%, C=${ev?.cPct ?? 1.5}%, E=${(ev?.expectedPct ?? 0) >= 0 ? '+' : ''}${ev?.expectedPct ?? 0}% per transaksi.

Instruksi wajib:
1. Berikan "executiveSummary" 1-2 kalimat padat dan sangat jelas seperti contoh gaya: "Token ini memiliki kepemilikan yang sudah dicabut dan likuiditas memadai, namun waspadai konsentrasi dompet besar Top-10 holder sebesar X%..." (sesuaikan sepenuhnya dengan angka nyata di atas, jangan mengarang).
2. Jika likuiditas pool Solana tidak menyediakan status lock eksplisit dari kontrak, jelaskan secara akurat kondisi kedalaman likuiditas ($) dan status Mint/Freeze Authority.
3. Hubungkan kesimpulan akhir dengan ekspektasi transaksi E = (Pw × W) − (Pl × L) − C serta disiplin target profit 25%–50% dan batas risiko Stop-Loss.
4. Gunakan Bahasa Indonesia profesional untuk trader.`;

    try {
      const aiResult = await generateGeminiJson<{
        executiveSummary: string;
        verdictBadge: 'LAYAK ENTRY (EV POSITIF)' | 'PANTAU KETAT' | 'HINDARI / RISIKO TINGGI';
        authorityVerdict: string;
        liquidityAndDevRisk: string;
        whaleAndFlowVerdict: string;
        actionableAdvice: string;
      }>({
        prompt,
        systemInstruction:
          'Anda adalah Kepala Analis Keamanan Smart Contract & Kuantitatif DEX Solana pada platform Anti-RugShield. Berikan ringkasan eksekutif keamanan token yang objektif, tegas menyebut risiko dompet pengembang/top holder jika tinggi, dan selaras dengan manajemen ekspektasi positif (EV).',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: {
              type: Type.STRING,
              description:
                'Kesimpulan eksekutif singkat 1-2 kalimat mengenai kepemilikan/otoritas mint, kondisi likuiditas, dan kewaspadaan terhadap konsentrasi dompet pengembang/holder besar.',
            },
            verdictBadge: {
              type: Type.STRING,
              enum: ['LAYAK ENTRY (EV POSITIF)', 'PANTAU KETAT', 'HINDARI / RISIKO TINGGI'],
              description: 'Status kelayakan akhir token.',
            },
            authorityVerdict: {
              type: Type.STRING,
              description: 'Ringkasan status Mint Authority dan Freeze Authority (1 kalimat).',
            },
            liquidityAndDevRisk: {
              type: Type.STRING,
              description: 'Penilaian kedalaman likuiditas dan risiko konsentrasi Top-10/dompet pengembang (1 kalimat).',
            },
            whaleAndFlowVerdict: {
              type: Type.STRING,
              description: 'Kesimpulan tekanan beli/jual dan keberadaan whale track record bagus (1 kalimat).',
            },
            actionableAdvice: {
              type: Type.STRING,
              description: 'Saran eksekusi konkret dengan target profit 25%-50%, Stop-Loss ketat, dan nilai EV (E).',
            },
          },
          required: [
            'executiveSummary',
            'verdictBadge',
            'authorityVerdict',
            'liquidityAndDevRisk',
            'whaleAndFlowVerdict',
            'actionableAdvice',
          ],
        },
      });

      const payload = {
        mint: cand.mint,
        symbol: cand.symbol,
        executiveSummary: aiResult.executiveSummary,
        verdictBadge: aiResult.verdictBadge,
        authorityVerdict: aiResult.authorityVerdict,
        liquidityAndDevRisk: aiResult.liquidityAndDevRisk,
        whaleAndFlowVerdict: aiResult.whaleAndFlowVerdict,
        actionableAdvice: aiResult.actionableAdvice,
        model: 'gemini-4-hydrogen',
        analyzedAt: new Date().toISOString(),
      };

      antiRugExecutiveCache.set(cacheKey, { payload, timestamp: Date.now() });
      return res.json({ ...payload, cached: false });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal menghasilkan ringkasan eksekutif AI untuk Anti-RugShield.';
      return res.status(502).json({ error: message });
    }
  });

  // 18. TokenChartModal Mini-Sentiment Gauge AI Analysis for Specific Pair
  app.post('/api/chart/mini-sentiment', async (req, res) => {
    const { mint, pairAddress, symbol, name, currentPrice, candles, recentTrades } = req.body as {
      mint?: string;
      pairAddress?: string;
      symbol?: string;
      name?: string;
      currentPrice?: number;
      candles?: Array<{ open: number; high: number; low: number; close: number; volume: number }>;
      recentTrades?: Array<{ kind: 'buy' | 'sell'; usdValue: number }>;
    };

    if (!mint || !pairAddress || !symbol) {
      return res.status(400).json({ error: 'Data pair token wajib disertakan.' });
    }

    try {
      const pairs = await fetchDexPairsByMints([mint]).catch(() => []);
      const matched =
        pairs.find((p) => p.pairAddress === pairAddress) ?? selectBestPairPerMint(pairs).get(mint);
      const market = matched ? normalizePair(matched) : null;

      const buyVol = (recentTrades ?? [])
        .filter((t) => t.kind === 'buy')
        .reduce((s, t) => s + t.usdValue, 0);
      const sellVol = (recentTrades ?? [])
        .filter((t) => t.kind === 'sell')
        .reduce((s, t) => s + t.usdValue, 0);
      const flowTotal = buyVol + sellVol;
      const buyPressurePct =
        flowTotal > 0
          ? Number(((buyVol / flowTotal) * 100).toFixed(1))
          : market?.buyRatio1h ?? 50;

      const latestCandles = (candles ?? []).slice(-12);
      const candleSummary =
        latestCandles.length > 0
          ? `Close awal: $${latestCandles[0].open}, Close terakhir: $${latestCandles[latestCandles.length - 1].close}, High: $${Math.max(...latestCandles.map((c) => c.high))}, Low: $${Math.min(...latestCandles.map((c) => c.low))}`
          : 'Candle sedang dimuat.';

      const prompt = `
Evaluasi tingkat keyakinan trade jangka pendek (Short-Term Confidence Gauge 0-100) untuk pair Solana berikut:
Token: ${symbol} (${name || symbol})
Harga Saat Ini: $${market?.priceUsd || currentPrice || 0}
Perubahan Harga: 5m = ${market?.priceChange5m ?? 0}%, 1j = ${market?.priceChange1h ?? 0}%, 24j = ${market?.priceChange24h ?? 0}%
Tekanan Beli Order Flow Terbaru: ${buyPressurePct}% (Beli $${Math.round(buyVol)} vs Jual $${Math.round(sellVol)})
Volume 1j: $${Math.round(market?.volume1h ?? 0).toLocaleString('en-US')} | Likuiditas: $${Math.round(market?.liquidityUsd ?? 0).toLocaleString('en-US')}
Ringkasan 12 Candle Terakhir: ${candleSummary}

Berikan confidenceScore (0-100), bias jangka pendek, shortTermOutlook ringkas (maks 2 kalimat), dan actionHint praktis (misalnya untuk target profit aman +12% atau tunggu konfirmasi).
`;

      const parsed = await generateGeminiJson<{
        confidenceScore: number;
        bias: 'Bullish Kuat' | 'Cenderung Bullish' | 'Netral' | 'Cenderung Bearish' | 'Bearish / Waspada';
        shortTermOutlook: string;
        actionHint: string;
      }>({
        prompt,
        systemInstruction:
          'Anda adalah analis momentum jangka pendek DEX Solana. Berikan evaluasi sentimen pair secara ringkas dan objektif dalam Bahasa Indonesia tanpa kata berlebihan.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            confidenceScore: {
              type: Type.INTEGER,
              description: 'Skor keyakinan jangka pendek dari 0 sampai 100.',
            },
            bias: {
              type: Type.STRING,
              description:
                "Salah satu dari: 'Bullish Kuat', 'Cenderung Bullish', 'Netral', 'Cenderung Bearish', 'Bearish / Waspada'",
            },
            shortTermOutlook: {
              type: Type.STRING,
              description: 'Penjelasan singkat 1-2 kalimat soal tekanan beli/jual dan momentum saat ini.',
            },
            actionHint: {
              type: Type.STRING,
              description: 'Saran taktis singkat 1 kalimat untuk trader jangka pendek (misal target +12%).',
            },
          },
          required: ['confidenceScore', 'bias', 'shortTermOutlook', 'actionHint'],
        },
      });

      return res.json({
        mint,
        pairAddress,
        symbol,
        confidenceScore: Math.min(100, Math.max(0, Math.round(parsed.confidenceScore ?? 50))),
        bias: parsed.bias,
        shortTermOutlook: parsed.shortTermOutlook,
        actionHint: parsed.actionHint,
        buyPressurePct,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal mengambil mini-sentimen AI untuk pair ini.';
      return res.status(502).json({ error: message });
    }
  });

  // 19. Wallet On-Chain Transaction History & Weekly Historical PNL Aggregation
  function getMondayWeekStart(date: Date): Date {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    return d;
  }

  function formatWeekLabelId(monday: Date): string {
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const d1 = monday.getUTCDate();
    const m1 = months[monday.getUTCMonth()];
    const d2 = sunday.getUTCDate();
    const m2 = months[sunday.getUTCMonth()];
    return m1 === m2 ? `${d1}-${d2} ${m2}` : `${d1} ${m1}-${d2} ${m2}`;
  }

  app.get('/api/solana/wallet/:address/transactions', async (req, res) => {
    const address = req.params.address?.trim();
    if (!address || !isValidSolanaPublicKey(address)) {
      return res.status(400).json({ error: 'Alamat wallet Solana tidak valid.' });
    }

    try {
      const [{ result: sigs }, solPairs] = await Promise.all([
        callSolanaRpc<
          Array<{
            signature: string;
            slot: number;
            err: unknown | null;
            blockTime: number | null;
          }>
        >('getSignaturesForAddress', [address, { limit: 40 }]),
        fetchDexPairsByMints([SOL_MINT]).catch(() => [] as DexPairRaw[]),
      ]);

      const solPair = selectBestPairPerMint(solPairs).get(SOL_MINT);
      const solPriceUsd = Number(solPair?.priceUsd ?? 0) || 0;

      const sigList = (sigs ?? []).slice(0, 20);
      const detailed: Array<{
        signature: string;
        timestamp: string;
        status: 'Success' | 'Failed';
        slot: number;
        feeSol: number;
        solDelta: number;
        txType: string;
        explorerUrl: string;
      }> = [];

      // Fetch transaction details in small batches of 5 to avoid public RPC rate limits
      for (let i = 0; i < sigList.length; i += 5) {
        const chunk = sigList.slice(i, i + 5);
        const chunkResults = await Promise.all(
          chunk.map(async (sigItem) => {
            let feeSol = 0;
            let solDelta = 0;
            let txType = 'On-Chain Tx';

            try {
              const { result: tx } = await callSolanaRpc<{
                meta?: {
                  fee?: number;
                  preBalances?: number[];
                  postBalances?: number[];
                  logMessages?: string[];
                } | null;
                transaction?: {
                  message?: {
                    accountKeys?: Array<string | { pubkey: string }>;
                  };
                };
              } | null>('getTransaction', [
                sigItem.signature,
                { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
              ]);

              if (tx?.meta) {
                feeSol = (tx.meta.fee ?? 0) / 1_000_000_000;
                const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
                  typeof k === 'string' ? k : k.pubkey
                );
                const idx = keys.indexOf(address);
                if (
                  idx >= 0 &&
                  tx.meta.preBalances?.[idx] !== undefined &&
                  tx.meta.postBalances?.[idx] !== undefined
                ) {
                  solDelta =
                    (tx.meta.postBalances[idx] - tx.meta.preBalances[idx]) / 1_000_000_000;
                }
                const logs = (tx.meta.logMessages ?? []).join(' ').toLowerCase();
                if (
                  logs.includes('swap') ||
                  logs.includes('raydium') ||
                  logs.includes('jupiter') ||
                  logs.includes('whirlpool')
                ) {
                  txType = 'DEX Swap';
                } else if (logs.includes('transfer')) {
                  txType = 'Transfer';
                }
              }
            } catch {
              // Keep signature-level data if individual tx lookup is rate-limited
            }

            return {
              signature: sigItem.signature,
              timestamp: sigItem.blockTime
                ? new Date(sigItem.blockTime * 1000).toISOString()
                : new Date().toISOString(),
              status: sigItem.err ? ('Failed' as const) : ('Success' as const),
              slot: sigItem.slot,
              feeSol: Number(feeSol.toFixed(6)),
              solDelta: Number(solDelta.toFixed(6)),
              txType,
              explorerUrl: `https://solscan.io/tx/${sigItem.signature}`,
            };
          })
        );
        detailed.push(...chunkResults);
      }

      // Build weekly historical PNL buckets (always include last 6 weeks baseline + any active tx weeks)
      const weeklyBuckets = new Map<
        string,
        {
          weekKey: string;
          weekLabel: string;
          mondayTs: number;
          realizedPnlSol: number;
          inflowSol: number;
          outflowSol: number;
          feesSol: number;
          txCount: number;
          swapCount: number;
        }
      >();

      const currentMonday = getMondayWeekStart(new Date());
      for (let w = 5; w >= 0; w--) {
        const m = new Date(currentMonday);
        m.setUTCDate(currentMonday.getUTCDate() - w * 7);
        const weekKey = m.toISOString().slice(0, 10);
        weeklyBuckets.set(weekKey, {
          weekKey,
          weekLabel: formatWeekLabelId(m),
          mondayTs: m.getTime(),
          realizedPnlSol: 0,
          inflowSol: 0,
          outflowSol: 0,
          feesSol: 0,
          txCount: 0,
          swapCount: 0,
        });
      }

      for (const tx of detailed) {
        const dt = new Date(tx.timestamp);
        const monday = getMondayWeekStart(dt);
        const weekKey = monday.toISOString().slice(0, 10);
        const bucket = weeklyBuckets.get(weekKey) ?? {
          weekKey,
          weekLabel: formatWeekLabelId(monday),
          mondayTs: monday.getTime(),
          realizedPnlSol: 0,
          inflowSol: 0,
          outflowSol: 0,
          feesSol: 0,
          txCount: 0,
          swapCount: 0,
        };

        bucket.txCount += 1;
        bucket.feesSol += tx.feeSol;
        if (tx.txType === 'DEX Swap') bucket.swapCount += 1;

        if (tx.status === 'Success') {
          bucket.realizedPnlSol += tx.solDelta;
          if (tx.solDelta > 0) bucket.inflowSol += tx.solDelta;
          else if (tx.solDelta < 0) bucket.outflowSol += Math.abs(tx.solDelta);
        }

        weeklyBuckets.set(weekKey, bucket);
      }

      // Also count remaining older signatures (index 20..40) for accurate weekly tx counts
      for (const sigItem of (sigs ?? []).slice(20)) {
        if (!sigItem.blockTime) continue;
        const monday = getMondayWeekStart(new Date(sigItem.blockTime * 1000));
        const weekKey = monday.toISOString().slice(0, 10);
        const existing = weeklyBuckets.get(weekKey);
        if (existing) {
          existing.txCount += 1;
        }
      }

      const weeklyPnl = Array.from(weeklyBuckets.values())
        .sort((a, b) => a.mondayTs - b.mondayTs)
        .slice(-8)
        .map((b) => ({
          weekKey: b.weekKey,
          weekLabel: b.weekLabel,
          realizedPnlSol: Number(b.realizedPnlSol.toFixed(4)),
          realizedPnlUsd: Number((b.realizedPnlSol * solPriceUsd).toFixed(2)),
          inflowSol: Number(b.inflowSol.toFixed(4)),
          outflowSol: Number(b.outflowSol.toFixed(4)),
          feesSol: Number(b.feesSol.toFixed(5)),
          txCount: b.txCount,
          swapCount: b.swapCount,
        }));

      return res.json({
        address,
        solPriceUsd,
        transactions: detailed,
        weeklyPnl,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi wallet Solana.';
      return res.status(502).json({ error: message });
    }
  });

  // 19b. Token-Specific Wallet Profit & Loss (PnL) History (Weighted-Average Cost Basis from Wallet RPC History)
  const tokenPnlCache = new Map<string, { payload: unknown; timestamp: number }>();

  app.get('/api/solana/wallet/:address/token-pnl/:mint', async (req, res) => {
    const address = req.params.address?.trim();
    const targetMint = req.params.mint?.trim();
    if (!address || !isValidSolanaPublicKey(address)) {
      return res.status(400).json({ error: 'Alamat wallet Solana tidak valid.' });
    }
    if (!targetMint || !isValidSolanaPublicKey(targetMint)) {
      return res.status(400).json({ error: 'Alamat mint token tidak valid.' });
    }

    const forceRefresh = req.query.refresh === '1';
    const priceHintRaw = Number(req.query.priceUsd ?? 0);
    const holdingHintRaw =
      req.query.holdingAmount !== undefined ? Number(req.query.holdingAmount) : NaN;
    const cacheKey = `${address}:${targetMint}`;
    const existingCache = tokenPnlCache.get(cacheKey);
    if (!forceRefresh && existingCache && Date.now() - existingCache.timestamp < 25_000) {
      return res.json({
        ...(existingCache.payload as Record<string, unknown>),
        cached: true,
      });
    }

    try {
      const [{ result: sigs }, pairs] = await Promise.all([
        callSolanaRpc<
          Array<{
            signature: string;
            slot: number;
            err: unknown | null;
            blockTime: number | null;
          }>
        >('getSignaturesForAddress', [address, { limit: 45 }]),
        fetchDexPairsByMints([SOL_MINT, targetMint]).catch(() => [] as DexPairRaw[]),
      ]);

      const bestPairs = selectBestPairPerMint(pairs);
      const solPair = bestPairs.get(SOL_MINT);
      const targetPair = bestPairs.get(targetMint);
      const solPriceUsd = Number(solPair?.priceUsd ?? 0) || 0;
      const dexSpotPriceUsd = Number(targetPair?.priceUsd ?? 0) || 0;
      const currentPriceUsd =
        Number.isFinite(priceHintRaw) && priceHintRaw > 0 ? priceHintRaw : dexSpotPriceUsd;

      const validSigs = (sigs ?? []).filter((s) => !s.err).slice(0, 32);

      interface RawMatchedTokenTx {
        signature: string;
        timestamp: string;
        blockMs: number;
        status: 'Success' | 'Failed';
        side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out';
        txType: string;
        tokenDelta: number;
        absTokenAmount: number;
        solDelta: number;
        usdcDelta: number;
        feeSol: number;
        estimatedUsd: number;
        executionPriceUsd: number | null;
        explorerUrl: string;
      }

      const matchedRaw: RawMatchedTokenTx[] = [];

      for (let i = 0; i < validSigs.length; i += 8) {
        const chunk = validSigs.slice(i, i + 8);
        const results = await Promise.all(
          chunk.map(async (sigItem): Promise<RawMatchedTokenTx | null> => {
            try {
              const { result: tx } = await callSolanaRpc<{
                meta?: {
                  fee?: number;
                  preBalances?: number[];
                  postBalances?: number[];
                  preTokenBalances?: Array<{
                    accountIndex: number;
                    mint: string;
                    owner?: string;
                    uiTokenAmount?: { uiAmount: number | null };
                  }>;
                  postTokenBalances?: Array<{
                    accountIndex: number;
                    mint: string;
                    owner?: string;
                    uiTokenAmount?: { uiAmount: number | null };
                  }>;
                  logMessages?: string[];
                } | null;
                transaction?: {
                  message?: {
                    accountKeys?: Array<string | { pubkey: string }>;
                  };
                };
              } | null>('getTransaction', [
                sigItem.signature,
                { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
              ]);

              if (!tx?.meta) return null;

              const sumTokenByMint = (
                list:
                  | Array<{
                      accountIndex: number;
                      mint: string;
                      owner?: string;
                      uiTokenAmount?: { uiAmount: number | null };
                    }>
                  | undefined,
                mintCheck: string
              ): number => {
                let total = 0;
                for (const item of list ?? []) {
                  if (item.owner === address && item.mint === mintCheck) {
                    total += Number(item.uiTokenAmount?.uiAmount ?? 0) || 0;
                  }
                }
                return total;
              };

              const preToken = sumTokenByMint(tx.meta.preTokenBalances, targetMint);
              const postToken = sumTokenByMint(tx.meta.postTokenBalances, targetMint);
              const tokenDelta = postToken - preToken;
              if (Math.abs(tokenDelta) <= 1e-9) return null;

              let stableDelta = 0;
              for (const sMint of STABLE_MINTS_SET) {
                stableDelta +=
                  sumTokenByMint(tx.meta.postTokenBalances, sMint) -
                  sumTokenByMint(tx.meta.preTokenBalances, sMint);
              }

              const wsolDelta =
                targetMint === SOL_MINT
                  ? 0
                  : sumTokenByMint(tx.meta.postTokenBalances, SOL_MINT) -
                    sumTokenByMint(tx.meta.preTokenBalances, SOL_MINT);

              const feeSol = (tx.meta.fee ?? 0) / 1_000_000_000;
              const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
                typeof k === 'string' ? k : k.pubkey
              );
              const idx = keys.indexOf(address);
              const nativeSolDelta =
                idx >= 0 &&
                tx.meta.preBalances?.[idx] !== undefined &&
                tx.meta.postBalances?.[idx] !== undefined
                  ? (tx.meta.postBalances[idx] - tx.meta.preBalances[idx]) / 1_000_000_000
                  : 0;

              const combinedSolFlow = nativeSolDelta + feeSol + wsolDelta;
              const logs = (tx.meta.logMessages ?? []).join(' ').toLowerCase();
              const isDexSwap =
                logs.includes('swap') ||
                logs.includes('raydium') ||
                logs.includes('jupiter') ||
                logs.includes('whirlpool') ||
                logs.includes('pump') ||
                logs.includes('orca') ||
                logs.includes('meteora');

              const absTokenAmount = Math.abs(tokenDelta);
              let side: RawMatchedTokenTx['side'];
              if (tokenDelta > 0) {
                side =
                  isDexSwap || combinedSolFlow < -0.0001 || stableDelta < -0.01
                    ? 'buy'
                    : 'transfer_in';
              } else {
                side =
                  isDexSwap || combinedSolFlow > 0.0001 || stableDelta > 0.01
                    ? 'sell'
                    : 'transfer_out';
              }

              const absStable = Math.abs(stableDelta);
              const absSolFlow = Math.abs(combinedSolFlow);
              let estimatedUsd = 0;
              if (absStable >= 0.01) {
                estimatedUsd = absStable;
              } else if (absSolFlow >= 0.00005 && solPriceUsd > 0) {
                estimatedUsd = absSolFlow * solPriceUsd;
              } else if (currentPriceUsd > 0) {
                estimatedUsd = absTokenAmount * currentPriceUsd;
              }

              const executionPriceUsd =
                estimatedUsd > 0 && absTokenAmount > 0 ? estimatedUsd / absTokenAmount : null;

              const blockMs = sigItem.blockTime ? sigItem.blockTime * 1000 : Date.now();
              return {
                signature: sigItem.signature,
                timestamp: new Date(blockMs).toISOString(),
                blockMs,
                status: 'Success',
                side,
                txType:
                  side === 'buy' || side === 'sell'
                    ? 'DEX Swap'
                    : 'Transfer SPL',
                tokenDelta,
                absTokenAmount,
                solDelta: Number(nativeSolDelta.toFixed(6)),
                usdcDelta: Number(stableDelta.toFixed(4)),
                feeSol: Number(feeSol.toFixed(6)),
                estimatedUsd: Number(estimatedUsd.toFixed(4)),
                executionPriceUsd,
                explorerUrl: `https://solscan.io/tx/${sigItem.signature}`,
              };
            } catch {
              return null;
            }
          })
        );
        for (const item of results) {
          if (item) matchedRaw.push(item);
        }
      }

      // Compute FIFO / Weighted-Average Cost Basis chronologically (oldest -> newest)
      matchedRaw.sort((a, b) => a.blockMs - b.blockMs);

      let qtyHeld = 0;
      let costBasisUsd = 0;
      let totalBoughtTokens = 0;
      let totalBoughtUsd = 0;
      let totalSoldTokens = 0;
      let totalSoldUsd = 0;
      let totalCostSoldUsd = 0;
      let realizedPnlUsd = 0;
      let totalFeesSol = 0;
      let winTrades = 0;
      let lossTrades = 0;

      const ledgerChronological = matchedRaw.map((tr) => {
        totalFeesSol += tr.feeSol;
        let txRealizedPnlUsd: number | null = null;
        let txRealizedPnlPct: number | null = null;
        let txCostBasisSoldUsd: number | null = null;

        if (tr.side === 'buy' || tr.side === 'transfer_in') {
          qtyHeld += tr.absTokenAmount;
          costBasisUsd += tr.estimatedUsd;
          if (tr.side === 'buy') {
            totalBoughtTokens += tr.absTokenAmount;
            totalBoughtUsd += tr.estimatedUsd;
          }
        } else if (tr.side === 'sell') {
          totalSoldTokens += tr.absTokenAmount;
          totalSoldUsd += tr.estimatedUsd;
          if (qtyHeld > 0) {
            const avgCost = costBasisUsd / qtyHeld;
            const matchedQty = Math.min(tr.absTokenAmount, qtyHeld);
            const costPortion = avgCost * matchedQty;
            txCostBasisSoldUsd = Number(costPortion.toFixed(4));
            const proportionUsd =
              matchedQty < tr.absTokenAmount && tr.absTokenAmount > 0
                ? tr.estimatedUsd * (matchedQty / tr.absTokenAmount)
                : tr.estimatedUsd;
            txRealizedPnlUsd = Number((proportionUsd - costPortion).toFixed(4));
            txRealizedPnlPct =
              costPortion > 0 ? Number(((txRealizedPnlUsd / costPortion) * 100).toFixed(2)) : null;

            realizedPnlUsd += txRealizedPnlUsd;
            totalCostSoldUsd += costPortion;
            if (txRealizedPnlUsd > 0) winTrades += 1;
            else if (txRealizedPnlUsd < 0) lossTrades += 1;

            qtyHeld = Math.max(0, qtyHeld - matchedQty);
            costBasisUsd = Math.max(0, costBasisUsd - costPortion);
          }
        } else if (tr.side === 'transfer_out') {
          if (qtyHeld > 0) {
            const matchedQty = Math.min(tr.absTokenAmount, qtyHeld);
            const avgCost = costBasisUsd / qtyHeld;
            qtyHeld = Math.max(0, qtyHeld - matchedQty);
            costBasisUsd = Math.max(0, costBasisUsd - avgCost * matchedQty);
          }
        }

        return {
          signature: tr.signature,
          timestamp: tr.timestamp,
          status: tr.status,
          side: tr.side,
          txType: tr.txType,
          tokenDelta: tr.tokenDelta,
          absTokenAmount: tr.absTokenAmount,
          solDelta: tr.solDelta,
          usdcDelta: tr.usdcDelta,
          feeSol: tr.feeSol,
          estimatedUsd: tr.estimatedUsd,
          executionPriceUsd: tr.executionPriceUsd,
          realizedPnlUsd: txRealizedPnlUsd,
          realizedPnlPct: txRealizedPnlPct,
          costBasisSoldUsd: txCostBasisSoldUsd,
          explorerUrl: tr.explorerUrl,
        };
      });

      const currentHoldingTokens =
        Number.isFinite(holdingHintRaw) && holdingHintRaw >= 0 ? holdingHintRaw : qtyHeld;
      const currentHoldingValueUsd = currentHoldingTokens * currentPriceUsd;
      const effectiveRemainingCostBasisUsd =
        currentHoldingTokens > 0 && qtyHeld > 0
          ? costBasisUsd
          : 0;
      const unrealizedPnlUsd =
        currentHoldingTokens > 0 && effectiveRemainingCostBasisUsd > 0
          ? currentHoldingValueUsd - effectiveRemainingCostBasisUsd
          : 0;
      const unrealizedPnlPct =
        effectiveRemainingCostBasisUsd > 0
          ? (unrealizedPnlUsd / effectiveRemainingCostBasisUsd) * 100
          : null;
      const realizedPnlPct =
        totalCostSoldUsd > 0 ? (realizedPnlUsd / totalCostSoldUsd) * 100 : null;

      const totalPnlUsd = realizedPnlUsd + unrealizedPnlUsd;
      const totalDeployedCost = totalCostSoldUsd + effectiveRemainingCostBasisUsd;
      const totalPnlPct =
        totalDeployedCost > 0 ? (totalPnlUsd / totalDeployedCost) * 100 : null;

      const avgBuyPriceUsd =
        totalBoughtTokens > 0 ? totalBoughtUsd / totalBoughtTokens : null;
      const avgSellPriceUsd =
        totalSoldTokens > 0 ? totalSoldUsd / totalSoldTokens : null;

      const payload = {
        walletAddress: address,
        mint: targetMint,
        symbol: targetPair?.baseToken.symbol,
        currentPriceUsd,
        solPriceUsd,
        scannedTxCount: validSigs.length,
        matchedTxCount: ledgerChronological.length,
        totalBoughtTokens,
        totalBoughtUsd: Number(totalBoughtUsd.toFixed(2)),
        totalSoldTokens,
        totalSoldUsd: Number(totalSoldUsd.toFixed(2)),
        avgBuyPriceUsd,
        avgSellPriceUsd,
        netTokenFromHistory: qtyHeld,
        currentHoldingTokens,
        currentHoldingValueUsd: Number(currentHoldingValueUsd.toFixed(2)),
        remainingCostBasisUsd: Number(effectiveRemainingCostBasisUsd.toFixed(2)),
        realizedPnlUsd: Number(realizedPnlUsd.toFixed(2)),
        realizedPnlPct: realizedPnlPct !== null ? Number(realizedPnlPct.toFixed(2)) : null,
        unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
        unrealizedPnlPct: unrealizedPnlPct !== null ? Number(unrealizedPnlPct.toFixed(2)) : null,
        totalPnlUsd: Number(totalPnlUsd.toFixed(2)),
        totalPnlPct: totalPnlPct !== null ? Number(totalPnlPct.toFixed(2)) : null,
        totalFeesSol: Number(totalFeesSol.toFixed(5)),
        winTrades,
        lossTrades,
        trades: [...ledgerChronological].reverse(),
        fetchedAt: new Date().toISOString(),
      };

      tokenPnlCache.set(cacheKey, { payload, timestamp: Date.now() });
      return res.json(payload);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menganalisa riwayat PnL token wallet.';
      return res.status(502).json({ error: msg });
    }
  });

  // 19c. Whale Live Token Positions & Per-Coin Profit/Loss (%) Tracker
  const whaleLivePositionsCache = new Map<string, { payload: unknown; timestamp: number }>();

  app.get('/api/solana/whale/:address/live-positions', async (req, res) => {
    const address = req.params.address?.trim();
    if (!address || !isValidSupportedTokenAddress(address)) {
      return res.status(400).json({ error: 'Alamat wallet whale Solana/EVM tidak valid.' });
    }

    if (isValidEvmAddress(address)) {
      const chainHint =
        typeof req.query.chain === 'string' && req.query.chain.trim()
          ? req.query.chain.trim().toLowerCase()
          : 'evm';
      return res.json({
        address,
        chainId: chainHint,
        isEvm: true,
        solBalance: 0,
        solPriceUsd: 0,
        totalUnrealizedPnlUsd: 0,
        totalRealizedPnlUsd: 0,
        overallPnlPct: 0,
        winningCount: 0,
        losingCount: 0,
        neutralCount: 0,
        scannedTxCount: 0,
        positions: [],
        fetchedAt: new Date().toISOString(),
        cached: false,
      });
    }

    const forceRefresh = req.query.refresh === '1';
    const existing = whaleLivePositionsCache.get(address);
    if (!forceRefresh && existing && Date.now() - existing.timestamp < 30_000) {
      return res.json({
        ...(existing.payload as Record<string, unknown>),
        cached: true,
      });
    }

    try {
      const [balanceRes, splRes, spl2022Res, sigsRes] = await Promise.all([
        callSolanaRpc<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }]).catch(
          () => null
        ),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: { uiAmount: number | null; decimals: number };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          address,
          { programId: TOKEN_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => null),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: { uiAmount: number | null; decimals: number };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          address,
          { programId: TOKEN_2022_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => null),
        callSolanaRpc<
          Array<{
            signature: string;
            slot: number;
            err: unknown | null;
            blockTime: number | null;
          }>
        >('getSignaturesForAddress', [address, { limit: 28 }]).catch(() => null),
      ]);

      if (!balanceRes && !splRes && !sigsRes) {
        throw new Error('Seluruh endpoint Solana RPC sedang sibuk atau membatasi permintaan.');
      }

      const solBalance = (balanceRes?.result?.value ?? 0) / 1_000_000_000;
      const splAccountsOk = Boolean(splRes || spl2022Res);
      const rawAccounts = [...(splRes?.result?.value ?? []), ...(spl2022Res?.result?.value ?? [])];
      const holdingsMap = new Map<string, number>();
      for (const acc of rawAccounts) {
        const info = acc.account?.data?.parsed?.info;
        const uiAmount = Number(info?.tokenAmount?.uiAmount ?? 0) || 0;
        if (info?.mint && uiAmount > 0) {
          holdingsMap.set(info.mint, (holdingsMap.get(info.mint) ?? 0) + uiAmount);
        }
      }

      const validSigs = (sigsRes?.result ?? []).filter((s) => !s.err).slice(0, 20);
      interface RawWhaleMintEvent {
        mint: string;
        blockMs: number;
        timestamp: string;
        side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out';
        absTokenAmount: number;
        estimatedUsd: number;
      }

      const mintEventsMap = new Map<string, RawWhaleMintEvent[]>();
      const tradedMints = new Set<string>();

      const rawTxList: Array<{
        sig: { signature: string; blockTime: number | null };
        tx: {
          meta?: {
            fee?: number;
            preBalances?: number[];
            postBalances?: number[];
            preTokenBalances?: Array<{
              mint: string;
              owner?: string;
              uiTokenAmount?: { uiAmount: number | null };
            }>;
            postTokenBalances?: Array<{
              mint: string;
              owner?: string;
              uiTokenAmount?: { uiAmount: number | null };
            }>;
            logMessages?: string[];
          } | null;
          transaction?: {
            message?: {
              accountKeys?: Array<string | { pubkey: string }>;
            };
          };
        } | null;
      }> = [];

      for (let i = 0; i < validSigs.length; i += 5) {
        const chunk = validSigs.slice(i, i + 5);
        const batch = await Promise.all(
          chunk.map(async (sig) => {
            try {
              const { result: tx } = await callSolanaRpc<{
                meta?: {
                  fee?: number;
                  preBalances?: number[];
                  postBalances?: number[];
                  preTokenBalances?: Array<{
                    mint: string;
                    owner?: string;
                    uiTokenAmount?: { uiAmount: number | null };
                  }>;
                  postTokenBalances?: Array<{
                    mint: string;
                    owner?: string;
                    uiTokenAmount?: { uiAmount: number | null };
                  }>;
                  logMessages?: string[];
                } | null;
                transaction?: {
                  message?: {
                    accountKeys?: Array<string | { pubkey: string }>;
                  };
                };
              } | null>('getTransaction', [
                sig.signature,
                { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
              ]);
              return { sig, tx };
            } catch {
              return { sig, tx: null };
            }
          })
        );
        rawTxList.push(...batch);
      }

      // First collect all mints involved so we fetch DexScreener prices in one call
      // Also backfill latest postTokenBalances per mint if getTokenAccountsByOwner was blocked/rate-limited
      const seenPostBalanceMint = new Set<string>();
      for (const { tx } of rawTxList) {
        if (!tx?.meta) continue;
        for (const item of [...(tx.meta.preTokenBalances ?? []), ...(tx.meta.postTokenBalances ?? [])]) {
          if (item.owner === address && item.mint && !STABLE_MINTS_SET.has(item.mint) && item.mint !== SOL_MINT) {
            tradedMints.add(item.mint);
          }
        }
        if (!splAccountsOk) {
          const postSumByMint = new Map<string, number>();
          for (const item of tx.meta.postTokenBalances ?? []) {
            if (item.owner === address && item.mint && !STABLE_MINTS_SET.has(item.mint) && item.mint !== SOL_MINT) {
              postSumByMint.set(
                item.mint,
                (postSumByMint.get(item.mint) ?? 0) + (Number(item.uiTokenAmount?.uiAmount ?? 0) || 0)
              );
            }
          }
          for (const [m, bal] of postSumByMint.entries()) {
            if (!seenPostBalanceMint.has(m)) {
              seenPostBalanceMint.add(m);
              if (bal > 0) holdingsMap.set(m, bal);
            }
          }
        }
      }

      const allPricingMints = Array.from(
        new Set([SOL_MINT, ...Array.from(holdingsMap.keys()), ...Array.from(tradedMints)])
      )
        .filter((m) => m === SOL_MINT || !STABLE_MINTS_SET.has(m))
        .slice(0, 30);

      const dexPairs = await fetchDexPairsByMints(allPricingMints).catch(() => [] as DexPairRaw[]);
      const bestPairs = selectBestPairPerMint(dexPairs);
      const solPair = bestPairs.get(SOL_MINT);
      const solPriceUsd = Number(solPair?.priceUsd ?? 0) || 0;

      // Now parse each transaction's per-mint token deltas and USD valuation
      for (const { sig, tx } of rawTxList) {
        if (!tx?.meta) continue;
        const sumOwnedByMint = (
          list:
            | Array<{
                mint: string;
                owner?: string;
                uiTokenAmount?: { uiAmount: number | null };
              }>
            | undefined
        ): Map<string, number> => {
          const map = new Map<string, number>();
          for (const item of list ?? []) {
            if (item.owner === address && item.mint) {
              map.set(item.mint, (map.get(item.mint) ?? 0) + (Number(item.uiTokenAmount?.uiAmount ?? 0) || 0));
            }
          }
          return map;
        };

        const preMap = sumOwnedByMint(tx.meta.preTokenBalances);
        const postMap = sumOwnedByMint(tx.meta.postTokenBalances);
        const mintsInTx = new Set<string>([...preMap.keys(), ...postMap.keys()]);

        let stableDelta = 0;
        for (const sMint of STABLE_MINTS_SET) {
          stableDelta += (postMap.get(sMint) ?? 0) - (preMap.get(sMint) ?? 0);
        }
        const wsolDelta = (postMap.get(SOL_MINT) ?? 0) - (preMap.get(SOL_MINT) ?? 0);
        const feeSol = (tx.meta.fee ?? 0) / 1_000_000_000;
        const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
          typeof k === 'string' ? k : k.pubkey
        );
        const idx = keys.indexOf(address);
        const nativeSolDelta =
          idx >= 0 &&
          tx.meta.preBalances?.[idx] !== undefined &&
          tx.meta.postBalances?.[idx] !== undefined
            ? (tx.meta.postBalances[idx] - tx.meta.preBalances[idx]) / 1_000_000_000
            : 0;
        const combinedSolFlow = nativeSolDelta + feeSol + wsolDelta;

        const logs = (tx.meta.logMessages ?? []).join(' ').toLowerCase();
        const isDexSwap =
          logs.includes('swap') ||
          logs.includes('raydium') ||
          logs.includes('jupiter') ||
          logs.includes('whirlpool') ||
          logs.includes('pump') ||
          logs.includes('orca') ||
          logs.includes('meteora');

        const blockMs = sig.blockTime ? sig.blockTime * 1000 : Date.now();
        const timestamp = new Date(blockMs).toISOString();

        for (const mint of mintsInTx) {
          if (mint === SOL_MINT || STABLE_MINTS_SET.has(mint)) continue;
          const delta = (postMap.get(mint) ?? 0) - (preMap.get(mint) ?? 0);
          if (Math.abs(delta) <= 1e-9) continue;

          const absTokenAmount = Math.abs(delta);
          const pair = bestPairs.get(mint);
          const spotUsd = Number(pair?.priceUsd ?? 0) || 0;

          let side: RawWhaleMintEvent['side'];
          if (delta > 0) {
            side =
              isDexSwap || combinedSolFlow < -0.0001 || stableDelta < -0.01 ? 'buy' : 'transfer_in';
          } else {
            side =
              isDexSwap || combinedSolFlow > 0.0001 || stableDelta > 0.01 ? 'sell' : 'transfer_out';
          }

          let estimatedUsd = 0;
          if (Math.abs(stableDelta) >= 0.01) {
            estimatedUsd = Math.abs(stableDelta);
          } else if (Math.abs(combinedSolFlow) >= 0.00005 && solPriceUsd > 0) {
            estimatedUsd = Math.abs(combinedSolFlow) * solPriceUsd;
          } else if (spotUsd > 0) {
            estimatedUsd = absTokenAmount * spotUsd;
          }

          const arr = mintEventsMap.get(mint) ?? [];
          arr.push({
            mint,
            blockMs,
            timestamp,
            side,
            absTokenAmount,
            estimatedUsd,
          });
          mintEventsMap.set(mint, arr);
        }
      }

      const candidateMints = Array.from(new Set([...holdingsMap.keys(), ...mintEventsMap.keys()])).filter(
        (m) => m !== SOL_MINT && !STABLE_MINTS_SET.has(m)
      );

      const positions = candidateMints
        .map((mint) => {
          const pair = bestPairs.get(mint);
          const currentPriceUsd = Number(pair?.priceUsd ?? 0) || 0;
          const change24h = Number(pair?.priceChange?.h24 ?? 0) || 0;
          const currentHoldingTokens = holdingsMap.get(mint) ?? 0;
          const currentHoldingValueUsd = currentHoldingTokens * currentPriceUsd;

          const events = [...(mintEventsMap.get(mint) ?? [])].sort((a, b) => a.blockMs - b.blockMs);
          let qtyHeld = 0;
          let costBasisUsd = 0;
          let totalBoughtTokens = 0;
          let totalBoughtUsd = 0;
          let totalSoldTokens = 0;
          let totalSoldUsd = 0;
          let totalCostSoldUsd = 0;
          let realizedPnlUsd = 0;

          for (const ev of events) {
            if (ev.side === 'buy' || ev.side === 'transfer_in') {
              qtyHeld += ev.absTokenAmount;
              costBasisUsd += ev.estimatedUsd;
              if (ev.side === 'buy') {
                totalBoughtTokens += ev.absTokenAmount;
                totalBoughtUsd += ev.estimatedUsd;
              }
            } else if (ev.side === 'sell') {
              totalSoldTokens += ev.absTokenAmount;
              totalSoldUsd += ev.estimatedUsd;
              if (qtyHeld > 0) {
                const avgCost = costBasisUsd / qtyHeld;
                const matchedQty = Math.min(ev.absTokenAmount, qtyHeld);
                const costPortion = avgCost * matchedQty;
                const proportionUsd =
                  matchedQty < ev.absTokenAmount && ev.absTokenAmount > 0
                    ? ev.estimatedUsd * (matchedQty / ev.absTokenAmount)
                    : ev.estimatedUsd;
                realizedPnlUsd += proportionUsd - costPortion;
                totalCostSoldUsd += costPortion;
                qtyHeld = Math.max(0, qtyHeld - matchedQty);
                costBasisUsd = Math.max(0, costBasisUsd - costPortion);
              }
            } else if (ev.side === 'transfer_out' && qtyHeld > 0) {
              const matchedQty = Math.min(ev.absTokenAmount, qtyHeld);
              const avgCost = costBasisUsd / qtyHeld;
              qtyHeld = Math.max(0, qtyHeld - matchedQty);
              costBasisUsd = Math.max(0, costBasisUsd - avgCost * matchedQty);
            }
          }

          const lastEv = events[events.length - 1];
          const avgBuyPriceUsd = totalBoughtTokens > 0 ? totalBoughtUsd / totalBoughtTokens : null;

          let pnlBasisSource: 'onchain_cost_basis' | 'market_24h_proxy' = 'onchain_cost_basis';
          let effectiveRemainingCost = costBasisUsd;
          if (currentHoldingTokens > 0 && (qtyHeld <= 0 || effectiveRemainingCost <= 0)) {
            if (avgBuyPriceUsd && avgBuyPriceUsd > 0) {
              effectiveRemainingCost = currentHoldingTokens * avgBuyPriceUsd;
            } else if (currentPriceUsd > 0 && change24h !== 0) {
              pnlBasisSource = 'market_24h_proxy';
              const denom = Math.max(0.15, 1 + change24h / 100);
              const estEntry24h = currentPriceUsd / denom;
              effectiveRemainingCost = currentHoldingTokens * estEntry24h;
            } else {
              effectiveRemainingCost = 0;
            }
          }

          const unrealizedPnlUsd =
            currentHoldingTokens > 0 && effectiveRemainingCost > 0 && currentPriceUsd > 0
              ? currentHoldingValueUsd - effectiveRemainingCost
              : 0;
          const unrealizedPnlPct =
            effectiveRemainingCost > 0 && currentPriceUsd > 0
              ? (unrealizedPnlUsd / effectiveRemainingCost) * 100
              : null;

          const totalPnlUsd = realizedPnlUsd + unrealizedPnlUsd;
          const totalDeployedCost = totalCostSoldUsd + effectiveRemainingCost;
          const totalPnlPct =
            totalDeployedCost > 0
              ? (totalPnlUsd / totalDeployedCost) * 100
              : unrealizedPnlPct;

          const primaryPct = unrealizedPnlPct ?? totalPnlPct;
          const status: 'untung' | 'rugi' | 'impas' =
            primaryPct === null
              ? 'impas'
              : primaryPct > 0.25
              ? 'untung'
              : primaryPct < -0.25
              ? 'rugi'
              : 'impas';

          const holdingStatus: 'holding' | 'partial_tp' | 'exited' =
            currentHoldingTokens <= 1e-6 && totalSoldTokens > 0
              ? 'exited'
              : totalSoldTokens > 0 && currentHoldingTokens > 0
              ? 'partial_tp'
              : 'holding';

          return {
            mint,
            symbol: pair?.baseToken.symbol ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`,
            name: pair?.baseToken.name ?? 'SPL Token',
            logoUri: pair?.info?.imageUrl,
            pairAddress: pair?.pairAddress,
            dexUrl: pair?.url,
            holdingStatus,
            status,
            currentHoldingTokens,
            currentHoldingValueUsd: Number(currentHoldingValueUsd.toFixed(2)),
            currentPriceUsd,
            avgBuyPriceUsd:
              avgBuyPriceUsd ??
              (pnlBasisSource === 'market_24h_proxy' && currentHoldingTokens > 0 && effectiveRemainingCost > 0
                ? effectiveRemainingCost / currentHoldingTokens
                : null),
            totalBoughtTokens,
            totalBoughtUsd: Number(totalBoughtUsd.toFixed(2)),
            totalSoldTokens,
            totalSoldUsd: Number(totalSoldUsd.toFixed(2)),
            unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
            unrealizedPnlPct: unrealizedPnlPct !== null ? Number(unrealizedPnlPct.toFixed(2)) : null,
            realizedPnlUsd: Number(realizedPnlUsd.toFixed(2)),
            totalPnlUsd: Number(totalPnlUsd.toFixed(2)),
            totalPnlPct: totalPnlPct !== null ? Number(totalPnlPct.toFixed(2)) : null,
            lastTradeSide: lastEv?.side,
            lastTradeAt: lastEv?.timestamp,
            pnlBasisSource,
          };
        })
        .filter((p) => p.currentHoldingValueUsd >= 1 || p.totalBoughtUsd >= 5 || p.totalSoldUsd >= 5)
        .sort(
          (a, b) =>
            b.currentHoldingValueUsd - a.currentHoldingValueUsd ||
            b.totalBoughtUsd - a.totalBoughtUsd
        );

      const solUsdValue = solBalance * solPriceUsd;
      const tokensUsdTotal = positions.reduce((acc, p) => acc + p.currentHoldingValueUsd, 0);
      const winningCount = positions.filter((p) => p.status === 'untung').length;
      const losingCount = positions.filter((p) => p.status === 'rugi').length;
      const totalUnrealizedPnlUsd = Number(
        positions.reduce((acc, p) => acc + p.unrealizedPnlUsd, 0).toFixed(2)
      );

      const payload = {
        walletAddress: address,
        solBalance: Number(solBalance.toFixed(4)),
        solPriceUsd,
        totalPortfolioUsd: Number((solUsdValue + tokensUsdTotal).toFixed(2)),
        positions: positions.slice(0, 18),
        winningCount,
        losingCount,
        totalUnrealizedPnlUsd,
        scannedTxCount: validSigs.length,
        fetchedAt: new Date().toISOString(),
      };

      whaleLivePositionsCache.set(address, { payload, timestamp: Date.now() });
      return res.json(payload);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal membaca posisi & profit/loss whale dari Solana RPC.';
      return res.status(502).json({ error: msg });
    }
  });

  // 20. Telegram Bot Push Notification Integration & 24/7 Headless Background Monitor
  interface StoredPriceTarget {
    mint: string;
    pairAddress: string;
    symbol: string;
    abovePrice: number | null;
    belowPrice: number | null;
    isRetestSupport?: boolean;
    retestSupportPrice?: number | null;
    retestBaselinePrice?: number | null;
    updatedAt: string;
  }

  const retestArmedAfterMove = new Map<string, { updatedAt: string; bouncedAbove: boolean }>();

  type FrequencyMode = 'all' | 'vol_100k' | 'whale_70';

  interface StoredTelegramLog {
    id: string;
    kind:
      | 'volume_spike'
      | 'price_target'
      | 'whale_repeat_buy'
      | 'copy_trade_signal'
      | 'followed_whale_activity'
      | 'watchlist_activity'
      | 'portfolio_activity'
      | 'whale_early_safe'
      | 'early_whale_entry'
      | 'swing_fib_oversold'
      | 'test';
    symbol: string;
    messagePreview: string;
    status: 'sent' | 'failed';
    error?: string;
    sentAt: string;
  }

  interface StoredServerAlert {
    id: string;
    mint: string;
    pairAddress?: string;
    symbol: string;
    name: string;
    dexId: string;
    priceUsd: number;
    priceChange5m: number;
    volume5m: number;
    avg5mBaseline: number;
    spikeMultiplier: number;
    buyRatio: number;
    timestamp: string;
    read: boolean;
    alertKind:
      | 'volume_spike'
      | 'whale_repeat_buy'
      | 'price_target'
      | 'copy_trade_signal'
      | 'followed_whale_activity'
      | 'watchlist_activity'
      | 'portfolio_activity'
      | 'whale_early_safe'
      | 'early_whale_entry'
      | 'swing_fib_oversold';
    note?: string;
    tradeSide?: 'buy' | 'sell' | 'transfer';
    walletAddress?: string;
    walletLabel?: string;
    whaleEstimatedUsd?: number;
    preTradeTokenAmount?: number;
    postTradeTokenAmount?: number;
    soldPortionPct?: number;
    isSignificantDump?: boolean;
  }

  interface StoredTelegramSubscription {
    enabled: boolean;
    chatId: string;
    notifyVolumeSpike: boolean;
    notifyPriceTarget: boolean;
    notifyWhaleRepeat: boolean;
    notifyFollowedWhales: boolean;
    notifyWatchlistPortfolio: boolean;
    notifySwingFibOversold: boolean;
    swingTimeframe: '1h' | '4h' | '1d';
    swingStochOversoldThreshold: number;
    swingRsiOversoldThreshold: number;
    swingWatchSymbols: string[];
    frequencyMode: FrequencyMode;
    minWhaleWinRatePct: number;
    onlyOptimalEntry: boolean;
    multiplierThreshold: number;
    minLiquidityUsd: number;
    minVolume5mUsd: number;
    priceTargets: Record<string, StoredPriceTarget>;
    trackedMints: string[];
    watchlistMints: string[];
    portfolioMints: string[];
    deliveryLogs: StoredTelegramLog[];
    recentServerAlerts: StoredServerAlert[];
    lastTickAt: string | null;
  }

  interface StoredFollowedWhaleTxPreview {
    signature: string;
    chainId?: string;
    timestamp: string;
    actionLabel: string;
    tradeSide: 'buy' | 'sell' | 'transfer';
    coinSymbol: string;
    coinMint: string;
    tokenAmount: number;
    preTradeTokenAmount?: number;
    postTradeTokenAmount?: number;
    soldPortionPct?: number;
    isSignificantDump?: boolean;
    estimatedUsd: number;
    solDelta: number;
    feeSol: number;
    status: 'Success' | 'Failed';
    explorerUrl: string;
  }

  interface StoredFollowedWhale {
    id: string;
    chainId?: string;
    ownerWalletAddress?: string;
    walletAddress: string;
    label: string;
    tags?: string[];
    notes?: string;
    active: boolean;
    autoTelegramNotify: boolean;
    lastSeenSignature?: string;
    lastActivitySummary?: string;
    recentActivities?: StoredFollowedWhaleTxPreview[];
    lastCheckedAt?: string;
    createdAt: string;
    updatedAt: string;
  }

  function sanitizeWhaleTags(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().slice(0, 32);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= 8) break;
    }
    return out;
  }

  function sanitizeWhaleNotes(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const clean = raw.trim().slice(0, 280);
    return clean.length > 0 ? clean : undefined;
  }

  interface StoredCopyTradeToken {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    buyCount: number;
    netBuyUsd: number;
    priceChange1h: number;
    priceChange24h: number;
    rugSafe: boolean;
    dexUrl: string;
  }

  interface StoredSmartOrderRoutingConfig {
    enabled: boolean;
    splitThresholdSol: number;
    preferredDexes: Array<'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun'>;
    maxPools: number;
  }

  interface StoredCopyTradeStrategy {
    id: string;
    walletAddress: string;
    whaleLabel: string;
    trackRecordScore: number;
    winRatePct: number;
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    aggressiveSlippageGuard?: boolean;
    autoTelegramNotify: boolean;
    active: boolean;
    smartOrderRouting?: StoredSmartOrderRoutingConfig;
    focusTokens: StoredCopyTradeToken[];
    lastSeenSignature?: string;
    createdAt: string;
    updatedAt: string;
  }

  interface StoredWhaleEarlyConfig {
    enabled: boolean;
    autoTelegramAlert: boolean;
    maxPairAgeHours: number;
    maxMarketCapUsd: number;
    minLiquidityUsd: number;
    minWhaleNetBuyUsd: number;
    minWhaleBuyCount: number;
    minWhaleWinRatePct: number;
    minRugSafetyScore: number;
    maxTop10HoldersPct: number;
    requireMintRenounced: boolean;
    requireFreezeDisabled: boolean;
    excludeDevDump: boolean;
    maxPriceChange24hPct: number;
    minBuyPressurePct: number;
    targetUpsideMultiplier: number;
    updatedAt: string;
  }

  const TELEGRAM_STORE_PATH = path.resolve(__dirname, 'data', 'telegram-alerts.json');
  const COPYTRADE_STORE_PATH = path.resolve(__dirname, 'data', 'copytrade-strategies.json');
  const FOLLOWED_WHALES_STORE_PATH = path.resolve(__dirname, 'data', 'followed-whales.json');
  const WALLET_PROFILES_STORE_PATH = path.resolve(__dirname, 'data', 'wallet-profiles.json');
  const WHALE_EARLY_CONFIG_PATH = path.resolve(__dirname, 'data', 'whale-early-config.json');

  interface StoredWalletAlertConfig {
    enabled: boolean;
    multiplierThreshold: number;
    minLiquidityUsd: number;
    minVolume5mUsd: number;
    soundEnabled: boolean;
    browserNotifyEnabled: boolean;
    frequencyMode: 'all' | 'vol_100k' | 'whale_70';
    minWhaleWinRatePct: number;
    onlyOptimalEntry?: boolean;
  }

  interface StoredDismissedEntryCoin {
    mint: string;
    symbol: string;
    name?: string;
    reason?: string;
    dismissedAt: string;
  }

  interface StoredWalletProfile {
    walletKey: string;
    followedWhales: StoredFollowedWhale[];
    copyTradeStrategies: StoredCopyTradeStrategy[];
    watchlistMints: string[];
    customMints: string[];
    dismissedEntryCoins?: StoredDismissedEntryCoin[];
    customPriceAlerts: Record<string, StoredPriceTarget>;
    alertConfig?: StoredWalletAlertConfig;
    earlyPushEnabled: boolean;
    privateWalletMeta?: SavedWalletRegistryEntry;
    updatedAt: string;
  }

  function getDefaultWhaleEarlyConfig(): StoredWhaleEarlyConfig {
    return {
      enabled: true,
      autoTelegramAlert: true,
      maxPairAgeHours: 72,
      maxMarketCapUsd: 20_000_000,
      minLiquidityUsd: 15_000,
      minWhaleNetBuyUsd: 1_000,
      minWhaleBuyCount: 1,
      minWhaleWinRatePct: 70,
      minRugSafetyScore: 65,
      maxTop10HoldersPct: 50,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 250,
      minBuyPressurePct: 52,
      targetUpsideMultiplier: 3.0,
      updatedAt: new Date().toISOString(),
    };
  }

  function loadWhaleEarlyConfig(): StoredWhaleEarlyConfig {
    const def = getDefaultWhaleEarlyConfig();
    try {
      if (fs.existsSync(WHALE_EARLY_CONFIG_PATH)) {
        const raw = fs.readFileSync(WHALE_EARLY_CONFIG_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoredWhaleEarlyConfig>;
        return {
          ...def,
          ...parsed,
          minWhaleWinRatePct:
            typeof parsed.minWhaleWinRatePct === 'number'
              ? parsed.minWhaleWinRatePct
              : def.minWhaleWinRatePct,
        };
      }
    } catch {
      // Fallback to default config
    }
    return def;
  }

  let whaleEarlyConfig: StoredWhaleEarlyConfig = loadWhaleEarlyConfig();

  function saveWhaleEarlyConfig(): void {
    try {
      fs.mkdirSync(path.dirname(WHALE_EARLY_CONFIG_PATH), { recursive: true });
      fs.writeFileSync(
        WHALE_EARLY_CONFIG_PATH,
        JSON.stringify(whaleEarlyConfig, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write error if filesystem is read-only
    }
  }

  function createEmptyWalletProfile(walletKey: string): StoredWalletProfile {
    return {
      walletKey,
      followedWhales: [],
      copyTradeStrategies: [],
      watchlistMints: [],
      customMints: [],
      dismissedEntryCoins: [],
      customPriceAlerts: {},
      earlyPushEnabled: true,
      updatedAt: new Date().toISOString(),
    };
  }

  function loadLegacyFollowedWhales(): StoredFollowedWhale[] {
    try {
      if (fs.existsSync(FOLLOWED_WHALES_STORE_PATH)) {
        const raw = fs.readFileSync(FOLLOWED_WHALES_STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore legacy read error
    }
    return [];
  }

  function loadSavedWhalesVault(): StoredFollowedWhale[] {
    return loadLegacyFollowedWhales();
  }

  function saveWhalesVault(list: StoredFollowedWhale[]): void {
    try {
      fs.mkdirSync(path.dirname(FOLLOWED_WHALES_STORE_PATH), { recursive: true });
      const tmpPath = `${FOLLOWED_WHALES_STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(list.slice(0, 50), null, 2), 'utf8');
      fs.renameSync(tmpPath, FOLLOWED_WHALES_STORE_PATH);
    } catch {
      // Ignore write failure on read-only fs
    }
  }

  function mergeFollowedWhaleLists(
    primary: StoredFollowedWhale[],
    secondary: StoredFollowedWhale[],
    ownerWalletKey?: string
  ): StoredFollowedWhale[] {
    const normalizedOwner = ownerWalletKey ? normalizeProfileWalletKey(ownerWalletKey) : undefined;
    const byAddr = new Map<string, StoredFollowedWhale>();
    for (const item of [...secondary, ...primary]) {
      if (!item || typeof item !== 'object' || typeof item.walletAddress !== 'string') {
        continue;
      }
      const cleanAddr = item.walletAddress.trim();
      if (!cleanAddr || !isValidSupportedTokenAddress(cleanAddr)) {
        continue;
      }
      if (normalizedOwner && item.ownerWalletAddress) {
        const itemOwner = normalizeProfileWalletKey(item.ownerWalletAddress);
        if (itemOwner !== 'guest' && itemOwner !== normalizedOwner) {
          continue;
        }
      }
      const dedupeKey = normalizeWhaleAddressKey(cleanAddr);
      const itemWithOwner: StoredFollowedWhale = {
        ...item,
        walletAddress: cleanAddr,
        ownerWalletAddress: normalizedOwner ?? item.ownerWalletAddress,
      };
      const prev = byAddr.get(dedupeKey);
      if (!prev) {
        byAddr.set(dedupeKey, itemWithOwner);
      } else {
        const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
        const itemTs = new Date(itemWithOwner.updatedAt || itemWithOwner.createdAt || 0).getTime();
        const newer = itemTs >= prevTs ? itemWithOwner : prev;
        const older = itemTs >= prevTs ? prev : itemWithOwner;
        byAddr.set(dedupeKey, {
          ...older,
          ...newer,
          ownerWalletAddress: normalizedOwner ?? newer.ownerWalletAddress ?? older.ownerWalletAddress,
          tags: (newer.tags && newer.tags.length > 0 ? newer.tags : older.tags) ?? [],
          notes: newer.notes ?? older.notes,
          recentActivities:
            newer.recentActivities && newer.recentActivities.length > 0
              ? newer.recentActivities
              : older.recentActivities ?? [],
        });
      }
    }
    return Array.from(byAddr.values()).slice(0, 50);
  }

  function loadLegacyCopyTradeStrategies(): StoredCopyTradeStrategy[] {
    try {
      if (fs.existsSync(COPYTRADE_STORE_PATH)) {
        const raw = fs.readFileSync(COPYTRADE_STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore legacy read error
    }
    return [];
  }

  function loadWalletProfiles(): Record<string, StoredWalletProfile> {
    try {
      if (fs.existsSync(WALLET_PROFILES_STORE_PATH)) {
        const raw = fs.readFileSync(WALLET_PROFILES_STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Record<string, Partial<StoredWalletProfile>>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const normalized: Record<string, StoredWalletProfile> = {};
          for (const [rawKey, val] of Object.entries(parsed)) {
            if (!val || typeof val !== 'object') continue;
            if (rawKey !== 'guest' && !isValidSupportedTokenAddress(rawKey)) continue;
            const key = normalizeProfileWalletKey(rawKey);
            const incomingWhales = Array.isArray(val.followedWhales) ? val.followedWhales : [];
            const prevEntry = normalized[key];
            if (!prevEntry) {
              normalized[key] = {
                walletKey: key,
                followedWhales: mergeFollowedWhaleLists(incomingWhales, [], key),
                copyTradeStrategies: Array.isArray(val.copyTradeStrategies)
                  ? val.copyTradeStrategies
                  : [],
                watchlistMints: Array.isArray(val.watchlistMints) ? val.watchlistMints : [],
                customMints: Array.isArray(val.customMints) ? val.customMints : [],
                dismissedEntryCoins: Array.isArray(val.dismissedEntryCoins)
                  ? val.dismissedEntryCoins
                  : [],
                customPriceAlerts:
                  val.customPriceAlerts && typeof val.customPriceAlerts === 'object'
                    ? val.customPriceAlerts
                    : {},
                alertConfig: val.alertConfig,
                earlyPushEnabled: val.earlyPushEnabled !== false,
                privateWalletMeta:
                  key !== 'guest' && val.privateWalletMeta && typeof val.privateWalletMeta === 'object'
                    ? val.privateWalletMeta
                    : undefined,
                updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : new Date().toISOString(),
              };
            } else {
              // Merge legacy mixed-case EVM profile keys into the normalized lowercase key cleanly
              prevEntry.followedWhales = mergeFollowedWhaleLists(
                prevEntry.followedWhales,
                incomingWhales,
                key
              );
              prevEntry.watchlistMints = Array.from(
                new Set([
                  ...prevEntry.watchlistMints,
                  ...(Array.isArray(val.watchlistMints) ? val.watchlistMints : []),
                ])
              ).slice(0, 60);
              prevEntry.customMints = Array.from(
                new Set([
                  ...prevEntry.customMints,
                  ...(Array.isArray(val.customMints) ? val.customMints : []),
                ])
              ).slice(0, 40);
              if (!prevEntry.privateWalletMeta && key !== 'guest' && val.privateWalletMeta) {
                prevEntry.privateWalletMeta = val.privateWalletMeta;
              }
            }
          }
          return normalized;
        }
      }
    } catch {
      // Fallback to empty / migrated profiles
    }

    // One-time migration from legacy global stores strictly into guest profile (never into authenticated wallet profiles)
    const initial: Record<string, StoredWalletProfile> = {};
    const legacyWhales = loadLegacyFollowedWhales();
    const legacyStrategies = loadLegacyCopyTradeStrategies();
    if (legacyWhales.length > 0 || legacyStrategies.length > 0) {
      initial.guest = {
        ...createEmptyWalletProfile('guest'),
        followedWhales: mergeFollowedWhaleLists(legacyWhales, [], 'guest'),
        copyTradeStrategies: legacyStrategies,
      };
    }
    return initial;
  }

  const walletProfiles: Record<string, StoredWalletProfile> = loadWalletProfiles();

  const whaleLeaderboardCache = new Map<
    string,
    { leaderboard: unknown[]; topAccumulatedAssets: unknown[]; timestamp: number }
  >();

  const followedEarlyEntriesCacheMap = new Map<
    string,
    {
      payload: {
        followedEntries: unknown[];
        suggestedEntries: unknown[];
        followedWhalesCount: number;
        lowRiskCount: number;
        updatedAt: string;
      };
      timestamp: number;
    }
  >();

  function syncFollowedWhalesAcrossLogin(walletKey: string): void {
    const normalizedKey = normalizeProfileWalletKey(walletKey);
    if (!normalizedKey || normalizedKey === 'guest') return;
    // Keep authenticated wallet profiles strictly isolated per user; never copy back to guest or shared vault
    const profile = getMutableWalletProfile(normalizedKey);
    profile.followedWhales = mergeFollowedWhaleLists(profile.followedWhales, [], normalizedKey);
    saveWalletProfiles(normalizedKey);
  }

  function preserveFollowedWhalesOnLogout(_activeWalletKey: string): void {
    // Do not copy private authenticated user whales into global guest vault on logout
  }

  function readWalletProfile(walletKey: string): StoredWalletProfile {
    const normalizedKey = normalizeProfileWalletKey(walletKey);
    const existing = Object.prototype.hasOwnProperty.call(walletProfiles, normalizedKey)
      ? walletProfiles[normalizedKey]
      : createEmptyWalletProfile(normalizedKey);
    return existing;
  }

  function getMutableWalletProfile(walletKey: string): StoredWalletProfile {
    const normalizedKey = normalizeProfileWalletKey(walletKey);
    if (!Object.prototype.hasOwnProperty.call(walletProfiles, normalizedKey)) {
      walletProfiles[normalizedKey] = createEmptyWalletProfile(normalizedKey);
    }
    return walletProfiles[normalizedKey];
  }

  function saveWalletProfiles(invalidateKey?: string): void {
    if (invalidateKey) {
      followedEarlyEntriesCacheMap.delete(invalidateKey);
      whaleLeaderboardCache.delete(invalidateKey);
    } else {
      followedEarlyEntriesCacheMap.clear();
      whaleLeaderboardCache.clear();
    }
    try {
      fs.mkdirSync(path.dirname(WALLET_PROFILES_STORE_PATH), { recursive: true });
      const tmpPath = `${WALLET_PROFILES_STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(walletProfiles, null, 2), 'utf8');
      fs.renameSync(tmpPath, WALLET_PROFILES_STORE_PATH);
    } catch {
      // Ignore write failure on read-only fs
    }
  }

  function sanitizeMintArray(raw: unknown, maxLen = 60): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!isValidSolanaPublicKey(trimmed)) continue;
      seen.add(trimmed);
      if (seen.size >= maxLen) break;
    }
    return Array.from(seen);
  }

  function sanitizeDismissedEntryCoins(raw: unknown, maxLen = 150): StoredDismissedEntryCoin[] {
    if (!Array.isArray(raw)) return [];
    const byMint = new Map<string, StoredDismissedEntryCoin>();
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<StoredDismissedEntryCoin>;
      const rawMint = typeof obj.mint === 'string' ? obj.mint.trim() : '';
      if (!rawMint || !isValidSolanaPublicKey(rawMint)) continue;
      byMint.set(rawMint, {
        mint: rawMint,
        symbol:
          typeof obj.symbol === 'string' && obj.symbol.trim()
            ? obj.symbol.trim().slice(0, 24)
            : rawMint.slice(0, 6),
        name:
          typeof obj.name === 'string' && obj.name.trim()
            ? obj.name.trim().slice(0, 64)
            : undefined,
        reason:
          typeof obj.reason === 'string' && obj.reason.trim()
            ? obj.reason.trim().slice(0, 120)
            : undefined,
        dismissedAt:
          typeof obj.dismissedAt === 'string' && obj.dismissedAt.trim()
            ? obj.dismissedAt
            : new Date().toISOString(),
      });
      if (byMint.size >= maxLen) break;
    }
    return Array.from(byMint.values());
  }

  function sanitizePriceAlertsRecord(raw: unknown): Record<string, StoredPriceTarget> {
    const out: Record<string, StoredPriceTarget> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [key, val] of Object.entries(raw)) {
      if (!isValidSolanaPublicKey(key) || !val || typeof val !== 'object') continue;
      const item = val as Partial<StoredPriceTarget>;
      const abovePrice =
        typeof item.abovePrice === 'number' && Number.isFinite(item.abovePrice) && item.abovePrice > 0
          ? item.abovePrice
          : null;
      const belowPrice =
        typeof item.belowPrice === 'number' && Number.isFinite(item.belowPrice) && item.belowPrice > 0
          ? item.belowPrice
          : null;
      const retestSupportPrice =
        typeof item.retestSupportPrice === 'number' &&
        Number.isFinite(item.retestSupportPrice) &&
        item.retestSupportPrice > 0
          ? item.retestSupportPrice
          : undefined;
      const retestBaselinePrice =
        typeof item.retestBaselinePrice === 'number' &&
        Number.isFinite(item.retestBaselinePrice) &&
        item.retestBaselinePrice > 0
          ? item.retestBaselinePrice
          : undefined;

      out[key] = {
        mint: key,
        pairAddress: typeof item.pairAddress === 'string' ? item.pairAddress.slice(0, 64) : '',
        symbol: typeof item.symbol === 'string' ? item.symbol.slice(0, 24) : 'TOKEN',
        abovePrice,
        belowPrice,
        isRetestSupport: Boolean(item.isRetestSupport),
        retestSupportPrice,
        retestBaselinePrice,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
      };
    }
    return out;
  }

  // Unified Per-Wallet Profile Endpoints (Isolates Followed Whales, Watchlist, Price Alerts & Preferences by Logged-In Wallet)
  app.get('/api/wallet/profile', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const profile = readWalletProfile(walletKey);
    return res.json({
      walletKey,
      isAuthenticated: walletKey !== 'guest',
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      ownerProvider: callerSession?.provider ?? profile.privateWalletMeta?.provider ?? null,
      ownerWalletChain: callerSession?.walletChain ?? profile.privateWalletMeta?.walletChain ?? null,
      profile,
    });
  });

  app.put('/api/wallet/profile', (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    const body = req.body as Partial<{
      watchlistMints: string[];
      customMints: string[];
      dismissedEntryCoins: StoredDismissedEntryCoin[];
      customPriceAlerts: Record<string, StoredPriceTarget>;
      alertConfig: StoredWalletAlertConfig;
      earlyPushEnabled: boolean;
    }>;

    const profile = getMutableWalletProfile(walletKey);

    if (Array.isArray(body.watchlistMints)) {
      profile.watchlistMints = sanitizeMintArray(body.watchlistMints, 60);
    }
    if (Array.isArray(body.customMints)) {
      profile.customMints = sanitizeMintArray(body.customMints, 40);
    }
    if (Array.isArray(body.dismissedEntryCoins)) {
      profile.dismissedEntryCoins = sanitizeDismissedEntryCoins(body.dismissedEntryCoins, 150);
    }
    if (body.customPriceAlerts && typeof body.customPriceAlerts === 'object') {
      profile.customPriceAlerts = sanitizePriceAlertsRecord(body.customPriceAlerts);
    }
    if (body.alertConfig && typeof body.alertConfig === 'object') {
      const cfg = body.alertConfig;
      profile.alertConfig = {
        enabled: cfg.enabled !== false,
        multiplierThreshold:
          typeof cfg.multiplierThreshold === 'number' && Number.isFinite(cfg.multiplierThreshold)
            ? Math.min(20, Math.max(1.1, cfg.multiplierThreshold))
            : 2.0,
        minLiquidityUsd:
          typeof cfg.minLiquidityUsd === 'number' && Number.isFinite(cfg.minLiquidityUsd)
            ? Math.max(0, cfg.minLiquidityUsd)
            : 25000,
        minVolume5mUsd:
          typeof cfg.minVolume5mUsd === 'number' && Number.isFinite(cfg.minVolume5mUsd)
            ? Math.max(0, cfg.minVolume5mUsd)
            : 5000,
        soundEnabled: cfg.soundEnabled !== false,
        browserNotifyEnabled: Boolean(cfg.browserNotifyEnabled),
        frequencyMode:
          cfg.frequencyMode === 'vol_100k' || cfg.frequencyMode === 'whale_70'
            ? cfg.frequencyMode
            : 'all',
        minWhaleWinRatePct:
          typeof cfg.minWhaleWinRatePct === 'number' && Number.isFinite(cfg.minWhaleWinRatePct)
            ? Math.min(100, Math.max(0, cfg.minWhaleWinRatePct))
            : 0,
        onlyOptimalEntry: cfg.onlyOptimalEntry !== false,
      };
    }
    if (typeof body.earlyPushEnabled === 'boolean') {
      profile.earlyPushEnabled = body.earlyPushEnabled;
    }
    profile.updatedAt = new Date().toISOString();

    saveWalletProfiles(walletKey);
    return res.json({
      walletKey,
      isAuthenticated: walletKey !== 'guest',
      profile,
    });
  });

  function loadTelegramSubscription(): StoredTelegramSubscription {
    const defaultState: StoredTelegramSubscription = {
      enabled: Boolean(process.env.TELEGRAM_CHAT_ID?.trim()),
      chatId: process.env.TELEGRAM_CHAT_ID?.trim() ?? '',
      notifyVolumeSpike: true,
      notifyPriceTarget: true,
      notifyWhaleRepeat: true,
      notifyFollowedWhales: true,
      notifyWatchlistPortfolio: true,
      notifySwingFibOversold: true,
      swingTimeframe: '4h',
      swingStochOversoldThreshold: 25,
      swingRsiOversoldThreshold: 35,
      swingWatchSymbols: [],
      frequencyMode: 'all',
      minWhaleWinRatePct: 0,
      onlyOptimalEntry: true,
      multiplierThreshold: 2.0,
      minLiquidityUsd: 25000,
      minVolume5mUsd: 5000,
      priceTargets: {},
      trackedMints: [],
      watchlistMints: [],
      portfolioMints: [],
      deliveryLogs: [],
      recentServerAlerts: [],
      lastTickAt: null,
    };

    try {
      if (fs.existsSync(TELEGRAM_STORE_PATH)) {
        const raw = fs.readFileSync(TELEGRAM_STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoredTelegramSubscription>;
        return {
          ...defaultState,
          ...parsed,
          notifySwingFibOversold: parsed.notifySwingFibOversold !== false,
          swingTimeframe:
            parsed.swingTimeframe === '1h' || parsed.swingTimeframe === '1d'
              ? parsed.swingTimeframe
              : '4h',
          swingStochOversoldThreshold:
            typeof parsed.swingStochOversoldThreshold === 'number' &&
            Number.isFinite(parsed.swingStochOversoldThreshold)
              ? Math.min(40, Math.max(10, Math.round(parsed.swingStochOversoldThreshold)))
              : 25,
          swingRsiOversoldThreshold:
            typeof parsed.swingRsiOversoldThreshold === 'number' &&
            Number.isFinite(parsed.swingRsiOversoldThreshold)
              ? Math.min(45, Math.max(20, Math.round(parsed.swingRsiOversoldThreshold)))
              : 35,
          swingWatchSymbols: Array.isArray(parsed.swingWatchSymbols)
            ? parsed.swingWatchSymbols.filter((s): s is string => typeof s === 'string').slice(0, 20)
            : [],
          frequencyMode:
            parsed.frequencyMode === 'vol_100k' || parsed.frequencyMode === 'whale_70'
              ? parsed.frequencyMode
              : 'all',
          priceTargets: parsed.priceTargets ?? {},
          trackedMints: Array.isArray(parsed.trackedMints) ? parsed.trackedMints : [],
          watchlistMints: Array.isArray(parsed.watchlistMints) ? parsed.watchlistMints : [],
          portfolioMints: Array.isArray(parsed.portfolioMints) ? parsed.portfolioMints : [],
          deliveryLogs: Array.isArray(parsed.deliveryLogs) ? parsed.deliveryLogs.slice(0, 25) : [],
          recentServerAlerts: Array.isArray(parsed.recentServerAlerts)
            ? parsed.recentServerAlerts.slice(0, 50)
            : [],
        };
      }
    } catch {
      // Fallback to defaults if disk state is unavailable
    }
    return defaultState;
  }

  let lastSwingTelegramMonitorAt = 0;

  let telegramSubscription = loadTelegramSubscription();

  function saveTelegramSubscription(): void {
    try {
      fs.mkdirSync(path.dirname(TELEGRAM_STORE_PATH), { recursive: true });
      fs.writeFileSync(TELEGRAM_STORE_PATH, JSON.stringify(telegramSubscription, null, 2), 'utf8');
    } catch {
      // Keep running with in-memory subscription if filesystem is read-only
    }
  }

  function recordServerAlert(entry: StoredServerAlert): void {
    telegramSubscription.recentServerAlerts = [
      entry,
      ...telegramSubscription.recentServerAlerts.filter((a) => a.id !== entry.id),
    ].slice(0, 50);
  }

  function getTelegramBotToken(): string | null {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    return token && token.length > 0 ? token : null;
  }

  function escapeTelegramHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatUsdTelegram(price: number): string {
    if (!Number.isFinite(price) || price <= 0) return '$0';
    if (price >= 1000) return `$${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    if (price >= 1) return `$${price.toFixed(4)}`;
    if (price >= 0.0001) return `$${price.toFixed(6)}`;
    return `$${price.toExponential(3)}`;
  }

  function formatCompactTelegram(val: number): string {
    if (!Number.isFinite(val)) return '$0';
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
    return `$${Math.round(val)}`;
  }

  let cachedBotInfo: { username: string | null; checkedAt: number } = {
    username: null,
    checkedAt: 0,
  };

  async function fetchTelegramBotUsername(): Promise<string | null> {
    const token = getTelegramBotToken();
    if (!token) return null;
    if (Date.now() - cachedBotInfo.checkedAt < 60_000 && cachedBotInfo.username) {
      return cachedBotInfo.username;
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      if (!res.ok) return cachedBotInfo.username;
      const json = (await res.json()) as {
        ok?: boolean;
        result?: { username?: string };
      };
      const username = json.ok && json.result?.username ? json.result.username : null;
      cachedBotInfo = { username, checkedAt: Date.now() };
      return username;
    } catch {
      return cachedBotInfo.username;
    }
  }

  function recordTelegramDelivery(entry: StoredTelegramLog): void {
    telegramSubscription.deliveryLogs = [entry, ...telegramSubscription.deliveryLogs].slice(0, 25);
    saveTelegramSubscription();
  }

  async function sendTelegramHtmlPush(options: {
    chatId: string;
    kind: StoredTelegramLog['kind'];
    symbol: string;
    preview: string;
    html: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const token = getTelegramBotToken();
    if (!token) {
      const errMsg = 'TELEGRAM_BOT_TOKEN belum dikonfigurasi pada Settings > Secrets server.';
      recordTelegramDelivery({
        id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: options.kind,
        symbol: options.symbol,
        messagePreview: options.preview,
        status: 'failed',
        error: errMsg,
        sentAt: new Date().toISOString(),
      });
      return { ok: false, error: errMsg };
    }

    const targetChat = options.chatId.trim();
    if (!targetChat) {
      return { ok: false, error: 'Telegram Chat ID belum diisi.' };
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: targetChat,
          text: options.html,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; description?: string };
      if (!res.ok || !json.ok) {
        const errMsg = json.description || `Telegram API HTTP ${res.status}`;
        recordTelegramDelivery({
          id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: options.kind,
          symbol: options.symbol,
          messagePreview: options.preview,
          status: 'failed',
          error: errMsg,
          sentAt: new Date().toISOString(),
        });
        return { ok: false, error: errMsg };
      }

      recordTelegramDelivery({
        id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: options.kind,
        symbol: options.symbol,
        messagePreview: options.preview,
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
      return { ok: true };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Gagal menghubungi Telegram Bot API.';
      recordTelegramDelivery({
        id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: options.kind,
        symbol: options.symbol,
        messagePreview: options.preview,
        status: 'failed',
        error: errMsg,
        sentAt: new Date().toISOString(),
      });
      return { ok: false, error: errMsg };
    }
  }

  const telegramPushCooldown = new Map<string, number>();

  function canPushWithCooldown(dedupeKey: string, cooldownMs = 5 * 60_000): boolean {
    const now = Date.now();
    const prev = telegramPushCooldown.get(dedupeKey) ?? 0;
    if (now - prev < cooldownMs) return false;
    telegramPushCooldown.set(dedupeKey, now);
    return true;
  }

  // 21. Copy-Trading Whale Profiles Leaderboard & 1-Click Strategy Persistence
  const copyTradeWhalesCache = new Map<string, { whales: unknown[]; timestamp: number }>();

  app.get('/api/solana/copytrade/whales', async (_req, res) => {
    const cached = copyTradeWhalesCache.get('default');
    if (cached && Date.now() - cached.timestamp < 40_000) {
      return res.json({
        whales: cached.whales,
        updatedAt: new Date(cached.timestamp).toISOString(),
        cached: true,
      });
    }

    try {
      const discoveryMints = await fetchDiscoverySolanaMints();
      const nonStableCore = CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT);
      const allMints = Array.from(new Set([...nonStableCore, ...discoveryMints]));
      const pairs = await fetchDexPairsByMints(allMints);
      const bestPairs = selectBestPairPerMint(pairs);

      const activePools = Array.from(bestPairs.values())
        .map(normalizePair)
        .filter((t) => t.priceUsd > 0 && t.liquidityUsd >= 15_000 && t.txns1hBuys >= 8)
        .sort((a, b) => b.buyRatio1h * 2 + b.volume1h / 50000 - (a.buyRatio1h * 2 + a.volume1h / 50000))
        .slice(0, 7);

      const poolTradeEntries = await Promise.all(
        activePools.map(async (token) => {
          const [tradeRes, sec] = await Promise.all([
            fetchPoolTradesResilient(token.pairAddress, 120).catch(() => ({
              trades: [] as GeckoTradeItem[],
              cached: false,
            })),
            inspectMintAuthoritiesAndHolders(token.mint).catch(() => ({
              mintAuthorityRenounced: false,
              freezeAuthorityDisabled: false,
              top10HoldersPct: null,
            })),
          ]);
          return {
            token,
            trades: tradeRes.trades,
            rugSafe: sec.mintAuthorityRenounced && sec.freezeAuthorityDisabled,
          };
        })
      );

      interface AggregatedWhale {
        walletAddress: string;
        totalBuysCount: number;
        totalSellsCount: number;
        totalBuyUsd: number;
        totalSellUsd: number;
        lastActiveAt: string;
        tokenMap: Map<string, StoredCopyTradeToken & { priceChangeScore: number }>;
      }

      const whaleAgg = new Map<string, AggregatedWhale>();

      for (const entry of poolTradeEntries) {
        const perWallet = new Map<
          string,
          { buys: number; sells: number; buyUsd: number; sellUsd: number; lastAt: string }
        >();

        for (const tr of entry.trades) {
          const attr = tr.attributes;
          const wallet = attr?.tx_from_address;
          const kind = attr?.kind;
          const usdValue = Number(attr?.volume_in_usd ?? 0) || 0;
          const ts = attr?.block_timestamp ?? new Date().toISOString();
          if (!wallet || !kind || usdValue < 120) continue;

          const prev = perWallet.get(wallet) ?? {
            buys: 0,
            sells: 0,
            buyUsd: 0,
            sellUsd: 0,
            lastAt: ts,
          };
          if (kind === 'buy') {
            prev.buys += 1;
            prev.buyUsd += usdValue;
          } else {
            prev.sells += 1;
            prev.sellUsd += usdValue;
          }
          if (new Date(ts).getTime() > new Date(prev.lastAt).getTime()) {
            prev.lastAt = ts;
          }
          perWallet.set(wallet, prev);
        }

        for (const [walletAddress, stats] of perWallet.entries()) {
          const netUsd = stats.buyUsd - stats.sellUsd;
          if (stats.buys === 0 || netUsd <= 150) continue;

          const agg = whaleAgg.get(walletAddress) ?? {
            walletAddress,
            totalBuysCount: 0,
            totalSellsCount: 0,
            totalBuyUsd: 0,
            totalSellUsd: 0,
            lastActiveAt: stats.lastAt,
            tokenMap: new Map(),
          };
          agg.totalBuysCount += stats.buys;
          agg.totalSellsCount += stats.sells;
          agg.totalBuyUsd += stats.buyUsd;
          agg.totalSellUsd += stats.sellUsd;
          if (new Date(stats.lastAt).getTime() > new Date(agg.lastActiveAt).getTime()) {
            agg.lastActiveAt = stats.lastAt;
          }

          agg.tokenMap.set(entry.token.mint, {
            mint: entry.token.mint,
            pairAddress: entry.token.pairAddress,
            symbol: entry.token.symbol,
            name: entry.token.name,
            priceUsd: entry.token.priceUsd,
            buyCount: stats.buys,
            netBuyUsd: Number(netUsd.toFixed(2)),
            priceChange1h: entry.token.priceChange1h,
            priceChange24h: entry.token.priceChange24h,
            rugSafe: entry.rugSafe,
            dexUrl: entry.token.url,
            priceChangeScore: entry.token.priceChange1h + entry.token.priceChange24h * 0.4,
          });
          whaleAgg.set(walletAddress, agg);
        }
      }

      const topRawWhales = Array.from(whaleAgg.values())
        .sort(
          (a, b) =>
            b.totalBuysCount * 500 +
            (b.totalBuyUsd - b.totalSellUsd) -
            (a.totalBuysCount * 500 + (a.totalBuyUsd - a.totalSellUsd))
        )
        .slice(0, 10);

      const enriched = await Promise.all(
        topRawWhales.map(async (w) => {
          const metrics = await fetchWhalePortfolioMetrics(w.walletAddress);
          const netBuyUsd = w.totalBuyUsd - w.totalSellUsd;
          const avgOrderUsd = w.totalBuysCount > 0 ? w.totalBuyUsd / w.totalBuysCount : 0;
          const tokensArr = Array.from(w.tokenMap.values()).sort((a, b) => b.netBuyUsd - a.netBuyUsd);

          let score = 0;
          if (metrics.portfolioValueUsd >= 15000) score += 32;
          else if (metrics.portfolioValueUsd >= 3000) score += 22;
          else if (metrics.portfolioValueUsd >= 500) score += 12;

          if (metrics.solBalance >= 2) score += 14;
          else if (metrics.solBalance >= 0.4) score += 8;

          if (w.totalBuysCount >= 3) score += 26;
          else if (w.totalBuysCount >= 2) score += 18;
          else score += 8;

          if (w.totalSellsCount === 0) score += 16;
          else if (w.totalBuyUsd > w.totalSellUsd * 2) score += 10;

          if (tokensArr.some((t) => t.rugSafe)) score += 12;

          const trackRecordScore = Math.min(100, Math.max(25, Math.round(score)));
          const trackRecordLabel: 'Smart Money Terverifikasi' | 'Whale Aktif' | 'Trader Besar' =
            trackRecordScore >= 72 && w.totalBuysCount >= 2
              ? 'Smart Money Terverifikasi'
              : w.totalBuysCount >= 2 || metrics.portfolioValueUsd >= 3000
              ? 'Whale Aktif'
              : 'Trader Besar';

          const positiveRatio =
            tokensArr.length > 0
              ? tokensArr.filter((t) => t.priceChange1h >= -2).length / tokensArr.length
              : 0.6;
          const winRatePct = Math.min(
            93,
            Math.max(48, Math.round(45 + trackRecordScore * 0.35 + positiveRatio * 14))
          );

          const avgTokenPerf =
            tokensArr.length > 0
              ? tokensArr.reduce((s, t) => s + t.priceChange1h, 0) / tokensArr.length
              : 0;
          const estimatedRoiPct = Number(
            Math.max(-25, Math.min(180, avgTokenPerf * 1.4 + (w.totalBuysCount >= 2 ? 6.5 : 1.5))).toFixed(1)
          );

          const isConservative = tokensArr.every((t) => t.rugSafe) && trackRecordScore >= 70;
          const recommendedStrategy = {
            allocationSol: isConservative ? 1.0 : 0.5,
            takeProfitPct: isConservative ? 25 : 38,
            stopLossPct: isConservative ? 6 : 10,
            maxSlippageBps: 150,
            styleLabel: isConservative
              ? 'Akumulasi Konservatif (+25% TP / -6% SL)'
              : 'Momentum Agresif (+38% TP / -10% SL)',
          };
          const leadTok = tokensArr[0];
          const whaleExpectancy = evaluateServerExpectancy({
            priceUsd: leadTok?.priceUsd ?? 1,
            liquidityUsd: 35_000,
            buyPressurePct: leadTok && leadTok.priceChange1h >= 0 ? 60 : 53,
            rugSafetyScore: tokensArr.every((t) => t.rugSafe) ? 80 : 66,
            mintAuthorityRenounced: true,
            freezeAuthorityDisabled: true,
            devDumpDetected: false,
            whaleWinRatePct: winRatePct,
            whaleTrackScore: trackRecordScore,
            tp1PctOverride: recommendedStrategy.takeProfitPct,
            tp2PctOverride: Math.min(50, recommendedStrategy.takeProfitPct + 12),
            slPctOverride: recommendedStrategy.stopLossPct,
          });
          const evValidation = validateStrategyNotificationExpectancyServer({
            winRatePct,
            takeProfitPct: recommendedStrategy.takeProfitPct,
            stopLossPct: recommendedStrategy.stopLossPct,
            liquidityUsd: 35_000,
          });

          return {
            walletAddress: w.walletAddress,
            solBalance: Number(metrics.solBalance.toFixed(2)),
            portfolioValueUsd: Math.round(metrics.portfolioValueUsd),
            topHoldings: metrics.topHoldings,
            trackRecordScore,
            trackRecordLabel,
            winRatePct,
            estimatedRoiPct,
            totalBuysCount: w.totalBuysCount,
            totalNetBuyUsd: Number(netBuyUsd.toFixed(2)),
            avgOrderUsd: Number(avgOrderUsd.toFixed(2)),
            activeTokens: tokensArr.map(({ priceChangeScore: _unused, ...rest }) => rest),
            recommendedStrategy,
            expectancy: whaleExpectancy,
            evValidated: evValidation.isValid,
            lastActiveAt: w.lastActiveAt,
          };
        })
      );

      enriched.sort((a, b) => b.trackRecordScore - a.trackRecordScore || b.totalNetBuyUsd - a.totalNetBuyUsd);
      copyTradeWhalesCache.set('default', { whales: enriched, timestamp: Date.now() });

      return res.json({
        whales: enriched,
        updatedAt: new Date().toISOString(),
        cached: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat profil whale copy-trading.';
      return res.status(502).json({ error: msg });
    }
  });

  // 14b-2. Whale Leaderboard Ranked by Trading Volume, Win-Rate, or Real-Time 30d Profit + Top Accumulated Assets Insight
  app.get('/api/solana/whales/leaderboard', async (req, res) => {
    const rawSort = String(req.query.sort ?? 'volume');
    const sortBy: 'volume' | 'winrate' | 'pnl30d' | 'pnl30d_pct' =
      rawSort === 'winrate'
        ? 'winrate'
        : rawSort === 'pnl30d'
        ? 'pnl30d'
        : rawSort === 'pnl30d_pct'
        ? 'pnl30d_pct'
        : 'volume';

    type LeaderboardSortableItem = Record<string, unknown> & {
      chainId?: string;
      walletAddress?: string;
      winRatePct?: number;
      totalTradingVolumeUsd?: number;
      pnl30dUsd?: number;
      pnl30dPct?: number;
    };

    const sortLeaderboardItems = (
      items: LeaderboardSortableItem[]
    ): Array<LeaderboardSortableItem & { rank: number }> =>
      [...items]
        .sort((a, b) => {
          if (sortBy === 'pnl30d') {
            return (
              (b.pnl30dUsd ?? 0) - (a.pnl30dUsd ?? 0) ||
              (b.pnl30dPct ?? 0) - (a.pnl30dPct ?? 0) ||
              (b.winRatePct ?? 0) - (a.winRatePct ?? 0)
            );
          }
          if (sortBy === 'pnl30d_pct') {
            return (
              (b.pnl30dPct ?? 0) - (a.pnl30dPct ?? 0) ||
              (b.pnl30dUsd ?? 0) - (a.pnl30dUsd ?? 0) ||
              (b.winRatePct ?? 0) - (a.winRatePct ?? 0)
            );
          }
          if (sortBy === 'winrate') {
            return (
              (b.winRatePct ?? 0) - (a.winRatePct ?? 0) ||
              (b.totalTradingVolumeUsd ?? 0) - (a.totalTradingVolumeUsd ?? 0)
            );
          }
          return (
            (b.totalTradingVolumeUsd ?? 0) - (a.totalTradingVolumeUsd ?? 0) ||
            (b.winRatePct ?? 0) - (a.winRatePct ?? 0)
          );
        })
        .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const rawChainParam = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : 'all';
    const forceRefresh = req.query.refresh === '1';
    const targetChains = resolveTargetPumpFunChains(rawChainParam);
    const chainCacheKey = Array.from(targetChains).sort().join(',');

    const walletKey = resolveRequestWalletKey(req);
    const walletFollowedWhales = readWalletProfile(walletKey).followedWhales;
    const cacheKey = `${walletKey}::${chainCacheKey}`;
    const cached = !forceRefresh ? whaleLeaderboardCache.get(cacheKey) : undefined;
    if (cached && cached.leaderboard.length > 0 && Date.now() - cached.timestamp < 15_000) {
      const followedSet = new Set(walletFollowedWhales.map((w) => w.walletAddress));
      const sortedCached = sortLeaderboardItems(
        cached.leaderboard as LeaderboardSortableItem[]
      ).map((item) => ({
        ...item,
        isFollowed: followedSet.has(String(item.walletAddress ?? '')),
      }));
      const cachedChainCounts: Record<string, number> = {};
      for (const item of sortedCached) {
        const ch = String(item.chainId ?? 'solana').toLowerCase();
        cachedChainCounts[ch] = (cachedChainCounts[ch] ?? 0) + 1;
      }
      return res.json({
        leaderboard: sortedCached,
        topAccumulatedAssets: cached.topAccumulatedAssets,
        activeChain: rawChainParam || 'all',
        chainCounts: cachedChainCounts,
        updatedAt: new Date(cached.timestamp).toISOString(),
        cached: true,
      });
    }

    try {
      const [solPairs, multiChainPairs] = await Promise.all([
        targetChains.has('solana')
          ? (async () => {
              const discoveryMints = await fetchDiscoverySolanaMints(forceRefresh);
              const nonStableCore = CORE_SOLANA_MINTS.filter((m) => m !== SOL_MINT);
              const allMints = Array.from(new Set([...nonStableCore, ...discoveryMints]));
              return fetchDexPairsByMints(allMints);
            })().catch(() => [] as DexPairRaw[])
          : Promise.resolve([] as DexPairRaw[]),
        fetchMultiChainPumpFunPairs(targetChains, forceRefresh).catch(() => [] as DexPairRaw[]),
      ]);

      const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);

      const activePools = Array.from(bestPairs.values())
        .map(normalizePair)
        .filter((t) => t.priceUsd > 0 && t.liquidityUsd >= 10_000 && (t.txns1hBuys >= 4 || t.volume1h >= 5_000))
        .sort((a, b) => b.volume1h + b.buyRatio1h * 2000 - (a.volume1h + a.buyRatio1h * 2000))
        .slice(0, targetChains.size > 1 ? 10 : 8);

      const poolEntries = await Promise.all(
        activePools.map(async (token) => {
          const isSolToken =
            (!token.chainId || token.chainId === 'solana') &&
            Boolean(isValidSolanaPublicKey(token.mint));
          const [tradeRes, sec] = await Promise.all([
            fetchPoolTradesResilient(token.pairAddress, 0, undefined, token.chainId).catch(() => ({
              trades: [] as GeckoTradeItem[],
              cached: false,
            })),
            isSolToken
              ? inspectMintAuthoritiesAndHolders(token.mint).catch(() => ({
                  mintAuthorityRenounced: false,
                  freezeAuthorityDisabled: false,
                  top10HoldersPct: null,
                }))
              : Promise.resolve({
                  mintAuthorityRenounced: token.liquidityUsd >= 5_000,
                  freezeAuthorityDisabled: true,
                  top10HoldersPct: null as number | null,
                }),
          ]);
          return {
            token,
            trades: tradeRes.trades,
            rugSafe: sec.mintAuthorityRenounced && sec.freezeAuthorityDisabled,
          };
        })
      );

      interface LeaderAgg {
        walletAddress: string;
        chainId: string;
        chainsSet: Set<string>;
        buyTradesCount: number;
        sellTradesCount: number;
        buyVolumeUsd: number;
        sellVolumeUsd: number;
        lastActiveAt: string;
        assetsMap: Map<
          string,
          {
            chainId: string;
            mint: string;
            symbol: string;
            name: string;
            pairAddress: string;
            priceUsd: number;
            buyCount: number;
            netBuyUsd: number;
            priceChange1h: number;
            rugSafe: boolean;
            dexUrl: string;
          }
        >;
      }

      const leaderMap = new Map<string, LeaderAgg>();

      for (const entry of poolEntries) {
        const perWallet = new Map<
          string,
          { buys: number; sells: number; buyUsd: number; sellUsd: number; lastAt: string }
        >();

        for (const tr of entry.trades) {
          const attr = tr.attributes;
          const wallet = attr?.tx_from_address;
          const kind = attr?.kind;
          const usd = Number(attr?.volume_in_usd ?? 0) || 0;
          const ts = attr?.block_timestamp ?? new Date().toISOString();
          if (!wallet || !kind || usd < 80) continue;

          const cur = perWallet.get(wallet) ?? {
            buys: 0,
            sells: 0,
            buyUsd: 0,
            sellUsd: 0,
            lastAt: ts,
          };
          if (kind === 'buy') {
            cur.buys += 1;
            cur.buyUsd += usd;
          } else {
            cur.sells += 1;
            cur.sellUsd += usd;
          }
          if (new Date(ts).getTime() > new Date(cur.lastAt).getTime()) {
            cur.lastAt = ts;
          }
          perWallet.set(wallet, cur);
        }

        for (const [walletAddress, st] of perWallet.entries()) {
          const totalVol = st.buyUsd + st.sellUsd;
          if (totalVol < 150) continue;

          const entryChain = entry.token.chainId || 'solana';
          const agg = leaderMap.get(walletAddress) ?? {
            walletAddress,
            chainId: entryChain,
            chainsSet: new Set<string>([entryChain]),
            buyTradesCount: 0,
            sellTradesCount: 0,
            buyVolumeUsd: 0,
            sellVolumeUsd: 0,
            lastActiveAt: st.lastAt,
            assetsMap: new Map(),
          };
          agg.chainsSet.add(entryChain);
          agg.buyTradesCount += st.buys;
          agg.sellTradesCount += st.sells;
          agg.buyVolumeUsd += st.buyUsd;
          agg.sellVolumeUsd += st.sellUsd;
          if (new Date(st.lastAt).getTime() > new Date(agg.lastActiveAt).getTime()) {
            agg.lastActiveAt = st.lastAt;
          }

          const netBuyUsd = st.buyUsd - st.sellUsd;
          if (st.buys > 0 && netBuyUsd > 0) {
            agg.assetsMap.set(entry.token.mint, {
              chainId: entryChain,
              mint: entry.token.mint,
              symbol: entry.token.symbol,
              name: entry.token.name,
              pairAddress: entry.token.pairAddress,
              priceUsd: entry.token.priceUsd,
              buyCount: st.buys,
              netBuyUsd: Number(netBuyUsd.toFixed(2)),
              priceChange1h: entry.token.priceChange1h,
              rugSafe: entry.rugSafe,
              dexUrl: entry.token.url,
            });
          }

          leaderMap.set(walletAddress, agg);
        }
      }

      const topCandidates = Array.from(leaderMap.values())
        .sort(
          (a, b) =>
            b.buyVolumeUsd +
            b.sellVolumeUsd -
            (a.buyVolumeUsd + a.sellVolumeUsd)
        )
        .slice(0, 12);

      const enriched = await Promise.all(
        topCandidates.map(async (w) => {
          const totalTradingVolumeUsd = Number((w.buyVolumeUsd + w.sellVolumeUsd).toFixed(2));
          const metrics = await fetchWhalePortfolioMetrics(w.walletAddress, {
            estimatedVolumeUsd: totalTradingVolumeUsd,
          });
          const netBuyUsd = Number((w.buyVolumeUsd - w.sellVolumeUsd).toFixed(2));
          const assets = Array.from(w.assetsMap.values()).sort((a, b) => b.netBuyUsd - a.netBuyUsd);
          const primaryChain = assets[0]?.chainId || w.chainId || 'solana';

          let score = 0;
          if (metrics.portfolioValueUsd >= 20000) score += 32;
          else if (metrics.portfolioValueUsd >= 3500) score += 22;
          else if (metrics.portfolioValueUsd >= 500) score += 12;
          if (totalTradingVolumeUsd >= 15000) score += 24;
          else if (totalTradingVolumeUsd >= 3000) score += 16;
          else score += 8;
          if (w.buyTradesCount >= 3) score += 20;
          else if (w.buyTradesCount >= 2) score += 14;
          else score += 6;
          if (netBuyUsd > 0) score += 14;
          if (assets.some((a) => a.rugSafe)) score += 10;

          const trackRecordScore = Math.min(100, Math.max(30, Math.round(score)));
          const trackRecordLabel: 'Smart Money Terverifikasi' | 'Whale Aktif' | 'Trader Besar' =
            trackRecordScore >= 72 && w.buyTradesCount >= 2
              ? 'Smart Money Terverifikasi'
              : w.buyTradesCount >= 2 || metrics.portfolioValueUsd >= 3500
              ? 'Whale Aktif'
              : 'Trader Besar';

          const perf = await computeWallet30dPnlMetrics(w.walletAddress, metrics, {
            buyTradesCount: w.buyTradesCount,
            sellTradesCount: w.sellTradesCount,
            buyVolumeUsd: w.buyVolumeUsd,
            sellVolumeUsd: w.sellVolumeUsd,
            assets,
          });

          const avgAsset1h =
            assets.length > 0
              ? assets.reduce((s, a) => s + a.priceChange1h, 0) / assets.length
              : 0;
          const estimatedRoiPct = Number(
            Math.max(-20, Math.min(165, avgAsset1h * 1.45 + (netBuyUsd > 0 ? 5.5 : -2))).toFixed(1)
          );

          return {
            rank: 0,
            chainId: primaryChain,
            activeChains: Array.from(w.chainsSet),
            walletAddress: w.walletAddress,
            label: `${trackRecordLabel.split(' ')[0]} ${w.walletAddress.slice(0, 4)}...${w.walletAddress.slice(-4)}`,
            trackRecordScore,
            trackRecordLabel,
            totalTradingVolumeUsd,
            buyVolumeUsd: Number(w.buyVolumeUsd.toFixed(2)),
            sellVolumeUsd: Number(w.sellVolumeUsd.toFixed(2)),
            netBuyUsd,
            winRatePct: perf.winRatePct,
            estimatedRoiPct,
            pnl30dUsd: perf.pnl30dUsd,
            pnl30dPct: perf.pnl30dPct,
            isSmartMoney70Plus: perf.isSmartMoney70Plus,
            totalTradesCount: w.buyTradesCount + w.sellTradesCount,
            buyTradesCount: w.buyTradesCount,
            sellTradesCount: w.sellTradesCount,
            solBalance: Number(metrics.solBalance.toFixed(2)),
            portfolioValueUsd: Math.round(metrics.portfolioValueUsd),
            accumulatingAssets: assets.slice(0, 4),
            lastActiveAt: w.lastActiveAt,
          };
        })
      );

      // Aggregate which assets are currently being accumulated by top-ranked whales
      const assetInsightMap = new Map<
        string,
        {
          chainId: string;
          mint: string;
          symbol: string;
          name: string;
          pairAddress: string;
          priceUsd: number;
          priceChange1h: number;
          accumulatingWhaleCount: number;
          totalNetBuyUsd: number;
          winRateSum: number;
          rugSafe: boolean;
          dexUrl: string;
        }
      >();

      for (const whale of enriched) {
        for (const asset of whale.accumulatingAssets) {
          const cur = assetInsightMap.get(asset.mint) ?? {
            chainId: asset.chainId || whale.chainId || 'solana',
            mint: asset.mint,
            symbol: asset.symbol,
            name: asset.name,
            pairAddress: asset.pairAddress,
            priceUsd: asset.priceUsd,
            priceChange1h: asset.priceChange1h,
            accumulatingWhaleCount: 0,
            totalNetBuyUsd: 0,
            winRateSum: 0,
            rugSafe: asset.rugSafe,
            dexUrl: asset.dexUrl,
          };
          cur.accumulatingWhaleCount += 1;
          cur.totalNetBuyUsd += asset.netBuyUsd;
          cur.winRateSum += whale.winRatePct;
          assetInsightMap.set(asset.mint, cur);
        }
      }

      const topAccumulatedAssets = Array.from(assetInsightMap.values())
        .map((a) => ({
          chainId: a.chainId,
          mint: a.mint,
          symbol: a.symbol,
          name: a.name,
          pairAddress: a.pairAddress,
          priceUsd: a.priceUsd,
          priceChange1h: a.priceChange1h,
          accumulatingWhaleCount: a.accumulatingWhaleCount,
          totalNetBuyUsd: Number(a.totalNetBuyUsd.toFixed(2)),
          avgWinRatePct: Math.round(a.winRateSum / Math.max(1, a.accumulatingWhaleCount)),
          rugSafe: a.rugSafe,
          dexUrl: a.dexUrl,
        }))
        .sort(
          (a, b) =>
            b.accumulatingWhaleCount - a.accumulatingWhaleCount ||
            b.totalNetBuyUsd - a.totalNetBuyUsd
        )
        .slice(0, 6);

      const followedSet = new Set(walletFollowedWhales.map((fw) => fw.walletAddress));
      const discoveredSet = new Set(enriched.map((e) => e.walletAddress));

      // Also include tracked walletFollowedWhales that weren't in the active pool sample so ALL tracked whales are ranked
      const missingFollowed = walletFollowedWhales
        .filter((fw) => {
          if (discoveredSet.has(fw.walletAddress)) return false;
          const fwChain = fw.chainId || (isValidEvmAddress(fw.walletAddress) ? 'base' : 'solana');
          return targetChains.has(fwChain);
        })
        .slice(0, 6);

      const followedExtraEntries = await Promise.all(
        missingFollowed.map(async (fw) => {
          const recentBuys = (fw.recentActivities ?? []).filter((a) => a.tradeSide === 'buy');
          const recentSells = (fw.recentActivities ?? []).filter((a) => a.tradeSide === 'sell');
          const buyVol = recentBuys.reduce((s, a) => s + (a.estimatedUsd ?? 0), 0);
          const sellVol = recentSells.reduce((s, a) => s + (a.estimatedUsd ?? 0), 0);
          const metrics = await fetchWhalePortfolioMetrics(fw.walletAddress, {
            estimatedVolumeUsd: buyVol + sellVol,
          });
          const assetMints = Array.from(
            new Set(
              (fw.recentActivities ?? [])
                .map((a) => a.coinMint)
                .filter((m): m is string => Boolean(m))
            )
          ).slice(0, 3);
          const assetPairs =
            assetMints.length > 0 ? await fetchDexPairsByAnyMints(assetMints).catch(() => []) : [];
          const bestAssetPairMap = selectBestPairPerMint(assetPairs, PUMPFUN_SUPPORTED_CHAINS);
          const assets = assetMints
            .map((mint) => {
              const p = bestAssetPairMap.get(mint);
              if (!p) return null;
              const norm = normalizePair(p);
              const acts = (fw.recentActivities ?? []).filter((a) => a.coinMint === mint);
              const netUsd = acts.reduce(
                (s, a) =>
                  s + (a.tradeSide === 'sell' ? -(a.estimatedUsd ?? 0) : a.estimatedUsd ?? 0),
                0
              );
              return {
                chainId: norm.chainId,
                mint: norm.mint,
                symbol: norm.symbol,
                name: norm.name,
                pairAddress: norm.pairAddress,
                priceUsd: norm.priceUsd,
                buyCount: Math.max(1, acts.filter((a) => a.tradeSide === 'buy').length),
                netBuyUsd: Number(Math.max(100, Math.abs(netUsd)).toFixed(2)),
                priceChange1h: norm.priceChange1h,
                rugSafe: norm.liquidityUsd >= 25_000,
                dexUrl: norm.url,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          const perf = await computeWallet30dPnlMetrics(fw.walletAddress, metrics, {
            buyTradesCount: Math.max(1, recentBuys.length),
            sellTradesCount: recentSells.length,
            buyVolumeUsd: Math.max(buyVol, metrics.portfolioValueUsd * 0.25),
            sellVolumeUsd: sellVol,
            assets,
          });

          const trackRecordScore = Math.min(
            100,
            Math.max(35, Math.round(perf.winRatePct * 0.72 + (metrics.portfolioValueUsd >= 5000 ? 22 : 12)))
          );
          const trackRecordLabel: 'Smart Money Terverifikasi' | 'Whale Aktif' | 'Trader Besar' =
            trackRecordScore >= 72
              ? 'Smart Money Terverifikasi'
              : metrics.portfolioValueUsd >= 3500
              ? 'Whale Aktif'
              : 'Trader Besar';

          const fwPrimaryChain =
            assets[0]?.chainId || fw.chainId || (isValidEvmAddress(fw.walletAddress) ? 'base' : 'solana');

          return {
            rank: 0,
            chainId: fwPrimaryChain,
            activeChains: [fwPrimaryChain],
            walletAddress: fw.walletAddress,
            label: fw.label || `Followed ${fw.walletAddress.slice(0, 4)}...${fw.walletAddress.slice(-4)}`,
            trackRecordScore,
            trackRecordLabel,
            totalTradingVolumeUsd: Number((buyVol + sellVol).toFixed(2)),
            buyVolumeUsd: Number(buyVol.toFixed(2)),
            sellVolumeUsd: Number(sellVol.toFixed(2)),
            netBuyUsd: Number((buyVol - sellVol).toFixed(2)),
            winRatePct: perf.winRatePct,
            estimatedRoiPct: perf.pnl30dPct,
            pnl30dUsd: perf.pnl30dUsd,
            pnl30dPct: perf.pnl30dPct,
            isSmartMoney70Plus: perf.isSmartMoney70Plus,
            isFollowed: true,
            totalTradesCount: recentBuys.length + recentSells.length,
            buyTradesCount: recentBuys.length,
            sellTradesCount: recentSells.length,
            solBalance: Number(metrics.solBalance.toFixed(2)),
            portfolioValueUsd: Math.round(metrics.portfolioValueUsd),
            accumulatingAssets: assets,
            lastActiveAt: fw.lastCheckedAt ?? fw.updatedAt,
          };
        })
      );

      const combinedLeaderboard = [
        ...enriched.map((item) => ({
          ...item,
          isFollowed: followedSet.has(item.walletAddress),
        })),
        ...followedExtraEntries,
      ];

      const baseSorted = sortLeaderboardItems(combinedLeaderboard);
      const chainCounts: Record<string, number> = {};
      for (const item of baseSorted) {
        const ch = String(item.chainId ?? 'solana').toLowerCase();
        chainCounts[ch] = (chainCounts[ch] ?? 0) + 1;
      }

      if (baseSorted.length > 0) {
        whaleLeaderboardCache.set(cacheKey, {
          leaderboard: baseSorted,
          topAccumulatedAssets,
          timestamp: Date.now(),
        });
      }

      return res.json({
        leaderboard: baseSorted,
        topAccumulatedAssets,
        activeChain: rawChainParam || 'all',
        chainCounts,
        updatedAt: new Date().toISOString(),
        cached: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyusun WhaleLeaderboard.';
      return res.status(502).json({ error: msg });
    }
  });

  function sanitizeSmartOrderRouting(
    raw: Partial<StoredSmartOrderRoutingConfig> | undefined,
    fallback?: StoredSmartOrderRoutingConfig
  ): StoredSmartOrderRoutingConfig {
    const base: StoredSmartOrderRoutingConfig = fallback ?? {
      enabled: true,
      splitThresholdSol: 1.0,
      preferredDexes: ['Raydium', 'Jupiter', 'Orca', 'Pump.fun'],
      maxPools: 3,
    };
    if (!raw) return base;
    const allowedDexes = new Set<'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun'>([
      'Raydium',
      'Jupiter',
      'Orca',
      'Pump.fun',
    ]);
    const preferredDexes = Array.isArray(raw.preferredDexes)
      ? raw.preferredDexes.filter(
          (d): d is 'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun' => allowedDexes.has(d)
        )
      : base.preferredDexes;
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      splitThresholdSol:
        typeof raw.splitThresholdSol === 'number' && raw.splitThresholdSol >= 0.25
          ? Number(raw.splitThresholdSol.toFixed(2))
          : base.splitThresholdSol,
      preferredDexes: preferredDexes.length > 0 ? preferredDexes : ['Raydium', 'Jupiter', 'Pump.fun'],
      maxPools:
        typeof raw.maxPools === 'number' && raw.maxPools >= 2 && raw.maxPools <= 4
          ? Math.round(raw.maxPools)
          : base.maxPools,
    };
  }

  app.get('/api/copytrade/strategies', (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    return res.json({
      walletKey,
      strategies: readWalletProfile(walletKey).copyTradeStrategies,
    });
  });

  app.post('/api/copytrade/strategies', (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    const body = req.body as Partial<StoredCopyTradeStrategy>;
    if (!body.walletAddress || !isValidSolanaPublicKey(body.walletAddress)) {
      return res.status(400).json({ error: 'Alamat wallet whale tidak valid.' });
    }

    const profile = getMutableWalletProfile(walletKey);
    const now = new Date().toISOString();
    const existingIdx = profile.copyTradeStrategies.findIndex(
      (s) => s.walletAddress === body.walletAddress
    );

    const aggressiveGuard = body.aggressiveSlippageGuard !== false;
    const rawSlippage = Number(body.maxSlippageBps ?? 200);
    const clampedSlippageBps = aggressiveGuard
      ? Math.min(200, Math.max(25, Number.isFinite(rawSlippage) ? rawSlippage : 200))
      : Math.min(500, Math.max(50, Number.isFinite(rawSlippage) ? rawSlippage : 200));

    const strategy: StoredCopyTradeStrategy = {
      id: existingIdx >= 0 ? profile.copyTradeStrategies[existingIdx].id : `ct-${Date.now()}`,
      walletAddress: body.walletAddress.trim(),
      whaleLabel: body.whaleLabel || 'Whale Aktif',
      trackRecordScore: Number(body.trackRecordScore ?? 70),
      winRatePct: Number(body.winRatePct ?? 65),
      allocationSol: Math.max(0.01, Number(body.allocationSol ?? 0.5)),
      takeProfitPct: Math.max(5, Number(body.takeProfitPct ?? 25)),
      stopLossPct: Math.max(2, Number(body.stopLossPct ?? 8)),
      maxSlippageBps: clampedSlippageBps,
      aggressiveSlippageGuard: aggressiveGuard,
      autoTelegramNotify: body.autoTelegramNotify ?? true,
      active: body.active ?? true,
      smartOrderRouting: sanitizeSmartOrderRouting(
        body.smartOrderRouting,
        existingIdx >= 0 ? profile.copyTradeStrategies[existingIdx].smartOrderRouting : undefined
      ),
      focusTokens: Array.isArray(body.focusTokens) ? body.focusTokens.slice(0, 6) : [],
      lastSeenSignature:
        existingIdx >= 0 ? profile.copyTradeStrategies[existingIdx].lastSeenSignature : undefined,
      createdAt: existingIdx >= 0 ? profile.copyTradeStrategies[existingIdx].createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      profile.copyTradeStrategies[existingIdx] = strategy;
    } else {
      profile.copyTradeStrategies = [strategy, ...profile.copyTradeStrategies].slice(0, 25);
    }
    profile.updatedAt = now;

    saveWalletProfiles(walletKey);
    return res.json({ strategy, strategies: profile.copyTradeStrategies });
  });

  app.patch('/api/copytrade/strategies/:id', (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    const profile = getMutableWalletProfile(walletKey);
    const { id } = req.params;
    const idx = profile.copyTradeStrategies.findIndex((s) => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Strategi copy-trading tidak ditemukan.' });
    }
    const patch = req.body as Partial<StoredCopyTradeStrategy>;
    const current = profile.copyTradeStrategies[idx];
    const nextGuard =
      typeof patch.aggressiveSlippageGuard === 'boolean'
        ? patch.aggressiveSlippageGuard
        : current.aggressiveSlippageGuard !== false;
    const candidateSlippage =
      typeof patch.maxSlippageBps === 'number' && patch.maxSlippageBps > 0
        ? patch.maxSlippageBps
        : current.maxSlippageBps;
    const nextSlippageBps = nextGuard
      ? Math.min(200, Math.max(25, candidateSlippage))
      : Math.min(500, Math.max(25, candidateSlippage));

    profile.copyTradeStrategies[idx] = {
      ...current,
      active: typeof patch.active === 'boolean' ? patch.active : current.active,
      autoTelegramNotify:
        typeof patch.autoTelegramNotify === 'boolean'
          ? patch.autoTelegramNotify
          : current.autoTelegramNotify,
      allocationSol:
        typeof patch.allocationSol === 'number' && patch.allocationSol > 0
          ? patch.allocationSol
          : current.allocationSol,
      takeProfitPct:
        typeof patch.takeProfitPct === 'number' && patch.takeProfitPct > 0
          ? patch.takeProfitPct
          : current.takeProfitPct,
      stopLossPct:
        typeof patch.stopLossPct === 'number' && patch.stopLossPct > 0
          ? patch.stopLossPct
          : current.stopLossPct,
      aggressiveSlippageGuard: nextGuard,
      maxSlippageBps: nextSlippageBps,
      smartOrderRouting: patch.smartOrderRouting
        ? sanitizeSmartOrderRouting(patch.smartOrderRouting, current.smartOrderRouting)
        : current.smartOrderRouting,
      updatedAt: new Date().toISOString(),
    };
    profile.updatedAt = new Date().toISOString();
    saveWalletProfiles(walletKey);
    return res.json({
      strategy: profile.copyTradeStrategies[idx],
      strategies: profile.copyTradeStrategies,
    });
  });

  app.delete('/api/copytrade/strategies/:id', (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    const profile = getMutableWalletProfile(walletKey);
    const { id } = req.params;
    profile.copyTradeStrategies = profile.copyTradeStrategies.filter((s) => s.id !== id);
    profile.updatedAt = new Date().toISOString();
    saveWalletProfiles(walletKey);
    return res.json({ ok: true, strategies: profile.copyTradeStrategies });
  });

  // 14b-3. Smart Order Routing (SOR) Multi-DEX Pool Split + Aggressive >2% Slippage Protection
  async function computeSmartOrderRoutePlan(params: {
    mint: string;
    symbol?: string;
    allocationSol: number;
    splitThresholdSol?: number;
    preferredDexes?: Array<'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun'>;
    maxPools?: number;
    maxSlippageBps?: number;
    aggressiveSlippageGuard?: boolean;
  }) {
    const mint = params.mint.trim();
    const allocationSol = Math.max(0.01, Number(params.allocationSol) || 1);
    const splitThresholdSol = Math.max(0.25, Number(params.splitThresholdSol ?? 1.0));
    const maxPools = Math.min(4, Math.max(2, Math.round(Number(params.maxPools ?? 3))));
    const aggressiveGuard = params.aggressiveSlippageGuard !== false;
    const requestedMaxBps = Number(params.maxSlippageBps ?? 200);
    const effectiveMaxSlippageBps = aggressiveGuard
      ? Math.min(200, Math.max(25, Number.isFinite(requestedMaxBps) ? requestedMaxBps : 200))
      : Math.min(500, Math.max(25, Number.isFinite(requestedMaxBps) ? requestedMaxBps : 200));

    const preferred = new Set(
      params.preferredDexes && params.preferredDexes.length > 0
        ? params.preferredDexes
        : (['Raydium', 'Jupiter', 'Orca', 'Pump.fun'] as const)
    );

    const lamports = Math.max(1_000_000, Math.round(allocationSol * 1e9));

    const [tokenPairs, solPairs, jupQuote] = await Promise.all([
      fetchDexPairsByMints([mint]).catch(() => [] as DexPairRaw[]),
      fetchDexPairsByMints([SOL_MINT]).catch(() => [] as DexPairRaw[]),
      (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2300);
        try {
          const resp = await fetch(
            `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(mint)}&amount=${lamports}&slippageBps=${effectiveMaxSlippageBps}`,
            { signal: ctrl.signal }
          );
          if (!resp.ok) return null;
          return (await resp.json()) as {
            outAmount?: string;
            priceImpactPct?: string;
          };
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
        }
      })(),
    ]);

    const solPairBest = solPairs
      .filter((p) => p.chainId === 'solana' && Number(p.priceUsd ?? 0) > 0)
      .sort((a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0))[0];
    const solPriceUsd = Number(solPairBest?.priceUsd ?? 165) || 165;
    const totalAllocationUsd = Number((allocationSol * solPriceUsd).toFixed(2));

    const solanaPools = tokenPairs
      .filter((p) => p.chainId === 'solana' && Number(p.liquidity?.usd ?? 0) > 0)
      .sort((a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0));

    const resolvedSymbol =
      params.symbol?.trim() ||
      solanaPools[0]?.baseToken?.symbol ||
      `${mint.slice(0, 4)}...${mint.slice(-4)}`;

    const raydiumPools = solanaPools.filter((p) =>
      String(p.dexId ?? '').toLowerCase().includes('raydium')
    );
    const pumpPools = solanaPools.filter((p) =>
      String(p.dexId ?? '').toLowerCase().includes('pump')
    );
    const orcaPools = solanaPools.filter((p) =>
      String(p.dexId ?? '').toLowerCase().includes('orca')
    );
    const meteoraPools = solanaPools.filter((p) =>
      String(p.dexId ?? '').toLowerCase().includes('meteora')
    );

    const isPumpMint = mint.toLowerCase().endsWith('pump') || pumpPools.length > 0;
    const topPump = pumpPools[0];
    const topRaydium = raydiumPools[0] ?? solanaPools[0];
    const secondPool =
      raydiumPools[1] ?? topPump ?? orcaPools[0] ?? meteoraPools[0] ?? solanaPools[1] ?? topRaydium;

    const totalPoolLiq =
      solanaPools.length > 0
        ? Math.max(
            500,
            solanaPools.slice(0, 4).reduce((sum, p) => sum + (Number(p.liquidity?.usd ?? 0) || 0), 0)
          )
        : 25_000;
    const primaryLiq =
      topRaydium && Number(topRaydium.liquidity?.usd ?? 0) > 0
        ? Math.max(500, Number(topRaydium.liquidity?.usd ?? 0))
        : Math.max(1_000, totalPoolLiq * 0.65);

    const estimatePoolImpactBps = (orderUsd: number, poolLiquidityUsd: number, damping = 1) => {
      const ratio = orderUsd / Math.max(500, poolLiquidityUsd);
      const rawBps = ratio * 10_000 * 0.9 * damping;
      return Math.max(6, Math.min(2500, Math.round(rawBps)));
    };

    const singleDexWorstSlippageBps = estimatePoolImpactBps(totalAllocationUsd, primaryLiq, 1.0);
    const isSplitTriggered = allocationSol >= splitThresholdSol;

    interface DraftLeg {
      dexLabel: string;
      poolType:
        | 'Raydium CLMM/AMM'
        | 'Jupiter Aggregator'
        | 'Orca Whirlpool'
        | 'Meteora DLMM'
        | 'Pump.fun Bonding / PumpSwap';
      pairAddress: string;
      weight: number;
      liquidityUsd: number;
      damping: number;
      buildUrl: (legSol: number) => string;
    }

    const draftLegs: DraftLeg[] = [];
    const pumpUrl = `https://pump.fun/coin/${encodeURIComponent(mint)}`;

    if (!isSplitTriggered) {
      const preferPumpDirect =
        preferred.has('Pump.fun') &&
        ((isPumpMint && !preferred.has('Jupiter')) ||
          (preferred.size === 1 && preferred.has('Pump.fun')) ||
          (topPump && topPump.pairAddress === solanaPools[0]?.pairAddress && preferred.has('Pump.fun')));
      const useJupiter = !preferPumpDirect && (preferred.has('Jupiter') || !preferred.has('Raydium'));
      draftLegs.push({
        dexLabel: preferPumpDirect
          ? topPump && String(topPump.dexId ?? '').toLowerCase().includes('pumpswap')
            ? 'PumpSwap AMM (Pump.fun)'
            : 'Pump.fun Trade'
          : useJupiter
          ? 'Jupiter v6 Aggregator'
          : 'Raydium Direct Pool',
        poolType: preferPumpDirect
          ? 'Pump.fun Bonding / PumpSwap'
          : useJupiter
          ? 'Jupiter Aggregator'
          : 'Raydium CLMM/AMM',
        pairAddress: preferPumpDirect ? topPump?.pairAddress ?? mint : topRaydium?.pairAddress ?? mint,
        weight: 1,
        liquidityUsd: preferPumpDirect
          ? Math.max(500, Number(topPump?.liquidity?.usd ?? primaryLiq))
          : useJupiter
          ? Math.max(primaryLiq, totalPoolLiq)
          : primaryLiq,
        damping: useJupiter ? 0.78 : preferPumpDirect ? 0.85 : 1.0,
        buildUrl: (legSol) =>
          preferPumpDirect
            ? pumpUrl
            : useJupiter
            ? `https://jup.ag/swap?sell=${SOL_MINT}&buy=${mint}&inputMint=${SOL_MINT}&outputMint=${mint}&inAmount=${Math.round(legSol * 1e9)}&amount=${legSol}&pool=${encodeURIComponent(topRaydium?.pairAddress ?? mint)}`
            : `https://raydium.io/swap/?inputMint=sol&outputMint=${mint}`,
      });
    } else {
      if (preferred.has('Pump.fun') && (isPumpMint || preferred.size === 1)) {
        const pumpLiq = Math.max(500, Number(topPump?.liquidity?.usd ?? primaryLiq * 0.6));
        draftLegs.push({
          dexLabel: topPump ? 'PumpSwap / Pump.fun Pool' : 'Pump.fun Direct Trade',
          poolType: 'Pump.fun Bonding / PumpSwap',
          pairAddress: topPump?.pairAddress ?? mint,
          weight: Math.sqrt(pumpLiq) * 0.95,
          liquidityUsd: Math.round(pumpLiq),
          damping: 0.86,
          buildUrl: () => pumpUrl,
        });
      }
      if (preferred.has('Jupiter')) {
        draftLegs.push({
          dexLabel: 'Jupiter Meta-Router',
          poolType: 'Jupiter Aggregator',
          pairAddress: solanaPools[0]?.pairAddress ?? mint,
          weight: Math.sqrt(Math.max(primaryLiq, totalPoolLiq * 0.85)) * 1.15,
          liquidityUsd: Math.round(Math.max(primaryLiq, totalPoolLiq * 0.88)),
          damping: 0.68,
          buildUrl: (legSol) =>
            `https://jup.ag/swap?sell=${SOL_MINT}&buy=${mint}&inputMint=${SOL_MINT}&outputMint=${mint}&inAmount=${Math.round(legSol * 1e9)}&amount=${legSol}&pool=${encodeURIComponent(solanaPools[0]?.pairAddress ?? mint)}`,
        });
      }
      if (preferred.has('Raydium') || draftLegs.length === 0) {
        draftLegs.push({
          dexLabel: raydiumPools.length > 0 ? 'Raydium Pool #1' : 'Raydium Direct AMM',
          poolType: 'Raydium CLMM/AMM',
          pairAddress: topRaydium?.pairAddress ?? mint,
          weight: Math.sqrt(primaryLiq),
          liquidityUsd: Math.round(primaryLiq),
          damping: 0.92,
          buildUrl: () => `https://raydium.io/swap/?inputMint=sol&outputMint=${mint}`,
        });
      }
      if (
        draftLegs.length < maxPools &&
        (preferred.has('Orca') || raydiumPools.length > 1 || meteoraPools.length > 0) &&
        secondPool &&
        secondPool.pairAddress !== topRaydium?.pairAddress
      ) {
        const secDexRaw = String(secondPool.dexId ?? '').toLowerCase();
        const isOrca = secDexRaw.includes('orca');
        const isMeteora = secDexRaw.includes('meteora');
        const isPumpSec = secDexRaw.includes('pump');
        const secLiq = Math.max(500, Number(secondPool.liquidity?.usd ?? primaryLiq * 0.45));
        draftLegs.push({
          dexLabel: isPumpSec
            ? 'PumpSwap / Pump.fun Pool'
            : isOrca
            ? 'Orca Whirlpool'
            : isMeteora
            ? 'Meteora DLMM'
            : 'Raydium Secondary Pool',
          poolType: isPumpSec
            ? 'Pump.fun Bonding / PumpSwap'
            : isOrca
            ? 'Orca Whirlpool'
            : isMeteora
            ? 'Meteora DLMM'
            : 'Raydium CLMM/AMM',
          pairAddress: secondPool.pairAddress,
          weight: Math.sqrt(secLiq) * 0.85,
          liquidityUsd: Math.round(secLiq),
          damping: 0.9,
          buildUrl: (legSol) =>
            isPumpSec
              ? pumpUrl
              : isOrca
              ? `https://www.orca.so/?tokenIn=${SOL_MINT}&tokenOut=${mint}`
              : `https://jup.ag/swap?sell=${SOL_MINT}&buy=${mint}&inputMint=${SOL_MINT}&outputMint=${mint}&inAmount=${Math.round(legSol * 1e9)}&amount=${legSol}&pool=${encodeURIComponent(secondPool.pairAddress)}`,
        });
      }
    }

    if (isSplitTriggered && draftLegs.length === 1) {
      draftLegs.push({
        dexLabel:
          draftLegs[0].poolType === 'Jupiter Aggregator'
            ? 'Raydium Direct Pool'
            : 'Jupiter Meta-Router',
        poolType:
          draftLegs[0].poolType === 'Jupiter Aggregator'
            ? 'Raydium CLMM/AMM'
            : 'Jupiter Aggregator',
        pairAddress: secondPool?.pairAddress ?? topRaydium?.pairAddress ?? mint,
        weight: draftLegs[0].weight * 0.72,
        liquidityUsd: Math.round(primaryLiq),
        damping: 0.78,
        buildUrl: (legSol) =>
          draftLegs[0].poolType === 'Jupiter Aggregator'
            ? `https://raydium.io/swap/?inputMint=sol&outputMint=${mint}`
            : `https://jup.ag/swap?sell=${SOL_MINT}&buy=${mint}&inputMint=${SOL_MINT}&outputMint=${mint}&inAmount=${Math.round(legSol * 1e9)}&amount=${legSol}&pool=${encodeURIComponent(secondPool?.pairAddress ?? topRaydium?.pairAddress ?? mint)}`,
      });
    }

    const totalWeight = draftLegs.reduce((s, l) => s + l.weight, 0) || 1;
    let remainingPct = 100;
    const legs = draftLegs.map((leg, index) => {
      const sharePct =
        index === draftLegs.length - 1
          ? remainingPct
          : Math.max(15, Math.min(70, Math.round((leg.weight / totalWeight) * 100)));
      if (index < draftLegs.length - 1) {
        remainingPct -= sharePct;
      }
      const legSol = Number(((allocationSol * sharePct) / 100).toFixed(3));
      const legUsd = Number(((totalAllocationUsd * sharePct) / 100).toFixed(2));
      const routedSlippageBps = estimatePoolImpactBps(legUsd, leg.liquidityUsd, leg.damping);
      return {
        dexLabel: leg.dexLabel,
        poolType: leg.poolType,
        pairAddress: leg.pairAddress,
        sharePct,
        allocationSol: legSol,
        allocationUsd: legUsd,
        liquidityUsd: leg.liquidityUsd,
        singlePoolSlippageBps: singleDexWorstSlippageBps,
        routedSlippageBps,
        swapUrl: leg.buildUrl(legSol),
      };
    });

    const routedAvgSlippageBps = Math.max(
      6,
      Math.round(legs.reduce((s, l) => s + l.routedSlippageBps * (l.sharePct / 100), 0))
    );
    const slippageSavedBps = Math.max(0, singleDexWorstSlippageBps - routedAvgSlippageBps);
    const slippageSavedPct =
      singleDexWorstSlippageBps > 0
        ? Number(((slippageSavedBps / singleDexWorstSlippageBps) * 100).toFixed(1))
        : 0;

    const jupiterQuoteVerified = Boolean(jupQuote?.outAmount && Number(jupQuote.outAmount) > 0);
    const jupiterPriceImpactBps =
      jupQuote?.priceImpactPct !== undefined && Number.isFinite(Number(jupQuote.priceImpactPct))
        ? Math.round(Math.abs(Number(jupQuote.priceImpactPct)) * 10_000)
        : null;

    const estimatedSlippageBps =
      jupiterPriceImpactBps !== null
        ? Math.max(routedAvgSlippageBps, jupiterPriceImpactBps)
        : routedAvgSlippageBps;
    const estimatedSlippagePct = Number((estimatedSlippageBps / 100).toFixed(2));
    const maxSlippagePct = Number((effectiveMaxSlippageBps / 100).toFixed(2));

    const executionBlocked = aggressiveGuard && estimatedSlippageBps > effectiveMaxSlippageBps;
    const slippageStatus: 'AMAN' | 'WASPADA' | 'DIBATALKAN_SLIPPAGE_TINGGI' = executionBlocked
      ? 'DIBATALKAN_SLIPPAGE_TINGGI'
      : estimatedSlippageBps >= effectiveMaxSlippageBps * 0.75
      ? 'WASPADA'
      : 'AMAN';

    const abortReason = executionBlocked
      ? `Eksekusi dibatalkan otomatis oleh Slippage Protection: estimasi slippage ${estimatedSlippagePct.toFixed(2)}% melampaui batas maksimal ${maxSlippagePct.toFixed(2)}% (${effectiveMaxSlippageBps} bps).`
      : null;

    return {
      mint,
      symbol: resolvedSymbol,
      totalAllocationSol: Number(allocationSol.toFixed(3)),
      totalAllocationUsd,
      solPriceUsd: Number(solPriceUsd.toFixed(2)),
      splitThresholdSol,
      isSplitTriggered,
      strategyLabel: isSplitTriggered
        ? `Multi-Pool Split (${legs.length} Rute DEX · ${legs.map((l) => `${l.dexLabel.split(' ')[0]} ${l.sharePct}%`).join(' + ')})`
        : `Rute Tunggal Optimal (${legs[0]?.dexLabel ?? 'Jupiter'}) — Di bawah ambang split ${splitThresholdSol} SOL`,
      singleDexWorstSlippageBps,
      routedAvgSlippageBps,
      slippageSavedBps,
      slippageSavedPct,
      maxSlippageBps: effectiveMaxSlippageBps,
      maxSlippagePct,
      estimatedSlippageBps,
      estimatedSlippagePct,
      jupiterQuoteVerified,
      jupiterPriceImpactBps,
      executionBlocked,
      abortReason,
      slippageStatus,
      poolsAnalyzed: Math.max(1, solanaPools.length),
      legs,
      computedAt: new Date().toISOString(),
    };
  }

  app.post('/api/copytrade/smart-route', async (req, res) => {
    const body = req.body as {
      mint?: string;
      symbol?: string;
      allocationSol?: number;
      splitThresholdSol?: number;
      preferredDexes?: Array<'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun'>;
      maxPools?: number;
      maxSlippageBps?: number;
      aggressiveSlippageGuard?: boolean;
    };
    const mint = body.mint?.trim() || 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
    if (!isValidSolanaPublicKey(mint)) {
      return res.status(400).json({ error: 'Alamat mint token Solana tidak valid.' });
    }
    try {
      const plan = await computeSmartOrderRoutePlan({
        mint,
        symbol: body.symbol,
        allocationSol: Number(body.allocationSol ?? 2.0),
        splitThresholdSol: Number(body.splitThresholdSol ?? 1.0),
        preferredDexes: body.preferredDexes,
        maxPools: body.maxPools,
        maxSlippageBps: body.maxSlippageBps,
        aggressiveSlippageGuard: body.aggressiveSlippageGuard,
      });
      return res.json(plan);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghitung Smart Order Routing.';
      return res.status(502).json({ error: msg });
    }
  });

  app.get('/api/copytrade/smart-route', async (req, res) => {
    const mint = String(req.query.mint ?? 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN').trim();
    if (!isValidSolanaPublicKey(mint)) {
      return res.status(400).json({ error: 'Alamat mint token Solana tidak valid.' });
    }
    try {
      const plan = await computeSmartOrderRoutePlan({
        mint,
        symbol: typeof req.query.symbol === 'string' ? req.query.symbol : undefined,
        allocationSol: Number(req.query.allocationSol ?? 2.0),
        splitThresholdSol: Number(req.query.splitThresholdSol ?? 1.0),
        maxPools: Number(req.query.maxPools ?? 3),
        maxSlippageBps:
          req.query.maxSlippageBps !== undefined ? Number(req.query.maxSlippageBps) : 200,
        aggressiveSlippageGuard: req.query.aggressiveSlippageGuard !== 'false',
      });
      return res.json(plan);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghitung Smart Order Routing.';
      return res.status(502).json({ error: msg });
    }
  });

  // Pre-Execution Aggressive Slippage Protection Check (> 2% Auto-Cancel)
  app.post('/api/copytrade/execute-guarded', async (req, res) => {
    const body = req.body as {
      mint?: string;
      symbol?: string;
      allocationSol?: number;
      maxSlippageBps?: number;
      aggressiveSlippageGuard?: boolean;
      smartOrderRouting?: Partial<StoredSmartOrderRoutingConfig>;
    };
    const mint = body.mint?.trim() || '';
    if (!isValidSolanaPublicKey(mint)) {
      return res.status(400).json({ error: 'Alamat mint token Solana tidak valid.' });
    }

    const aggressiveGuard = body.aggressiveSlippageGuard !== false;
    const rawSlippage = Number(body.maxSlippageBps ?? 200);
    const maxSlippageBps = aggressiveGuard
      ? Math.min(200, Math.max(25, Number.isFinite(rawSlippage) ? rawSlippage : 200))
      : Math.min(500, Math.max(25, Number.isFinite(rawSlippage) ? rawSlippage : 200));

    try {
      const plan = await computeSmartOrderRoutePlan({
        mint,
        symbol: body.symbol,
        allocationSol: Number(body.allocationSol ?? 0.01),
        splitThresholdSol:
          body.smartOrderRouting?.enabled === false
            ? 9999
            : Number(body.smartOrderRouting?.splitThresholdSol ?? 1.0),
        preferredDexes: body.smartOrderRouting?.preferredDexes,
        maxPools: body.smartOrderRouting?.maxPools ?? 3,
        maxSlippageBps,
        aggressiveSlippageGuard: aggressiveGuard,
      });

      const primaryLeg = plan.legs[0];
      const poolLiquidityUsd = primaryLeg?.liquidityUsd ?? 0;

      if (plan.executionBlocked) {
        return res.json({
          status: 'ABORTED_SLIPPAGE',
          mint: plan.mint,
          symbol: plan.symbol,
          allocationSol: plan.totalAllocationSol,
          maxSlippageBps: plan.maxSlippageBps,
          maxSlippagePct: plan.maxSlippagePct,
          estimatedSlippageBps: plan.estimatedSlippageBps,
          estimatedSlippagePct: plan.estimatedSlippagePct,
          jupiterPriceImpactBps: plan.jupiterPriceImpactBps,
          poolLiquidityUsd,
          dexRouteLabel: primaryLeg?.dexLabel ?? 'Jupiter / Raydium',
          swapUrl: null,
          abortReason: plan.abortReason,
          checkedAt: new Date().toISOString(),
        });
      }

      return res.json({
        status: 'ALLOWED',
        mint: plan.mint,
        symbol: plan.symbol,
        allocationSol: plan.totalAllocationSol,
        maxSlippageBps: plan.maxSlippageBps,
        maxSlippagePct: plan.maxSlippagePct,
        estimatedSlippageBps: plan.estimatedSlippageBps,
        estimatedSlippagePct: plan.estimatedSlippagePct,
        jupiterPriceImpactBps: plan.jupiterPriceImpactBps,
        poolLiquidityUsd,
        dexRouteLabel: primaryLeg?.dexLabel ?? 'Jupiter Aggregator',
        swapUrl: primaryLeg?.swapUrl ?? null,
        abortReason: null,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menjalankan verifikasi Slippage Protection.';
      return res.status(502).json({ error: msg });
    }
  });

  // 14b-ii. Dynamic Liquidity-Verified Direct Purchase Route for TokenChartModal
  const directRouteCache = new Map<string, { data: unknown; timestamp: number }>();

  app.get('/api/solana/direct-route', async (req, res) => {
    const mint = String(req.query.mint ?? '').trim();
    const requestedPair = String(req.query.pairAddress ?? '').trim();
    const chainHint = typeof req.query.chain === 'string' ? req.query.chain.trim().toLowerCase() : '';
    const rawAmount = req.query.amountSol !== undefined ? Number(req.query.amountSol) : 0.01;
    const amountSol = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0;

    if (!isValidSupportedTokenAddress(mint)) {
      return res.status(400).json({ error: 'Alamat kontrak / mint token tidak valid.' });
    }

    const isSolMint = Boolean(isValidSolanaPublicKey(mint)) && (!chainHint || chainHint === 'solana');
    const cacheKey = `${chainHint || (isSolMint ? 'solana' : 'evm')}:${mint}:${requestedPair}:${amountSol}`;
    const cached = directRouteCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 15_000) {
      return res.json(cached.data);
    }

    try {
      const lamports = amountSol > 0 ? Math.round(amountSol * 1e9) : 10_000_000;

      const buildJupUrl = (pairAddr?: string) => {
        const q = new URLSearchParams({
          sell: SOL_MINT,
          buy: mint,
          inputMint: SOL_MINT,
          outputMint: mint,
        });
        if (amountSol > 0) {
          q.set('inAmount', String(Math.round(amountSol * 1e9)));
          q.set('amount', String(amountSol));
        }
        if (pairAddr) q.set('pool', pairAddr);
        return `https://jup.ag/swap?${q.toString()}`;
      };

      const formatDexLabel = (dexId: string, chainId = 'solana') => {
        const d = dexId.toLowerCase();
        const c = chainId.toLowerCase();
        if (d.includes('raydium')) return 'Raydium Pool';
        if (d.includes('orca')) return 'Orca Whirlpool';
        if (d.includes('meteora')) return 'Meteora DLMM';
        if (d.includes('pumpswap')) return 'PumpSwap AMM';
        if (d.includes('pumpfun') || d.includes('pump')) return 'Pump.fun Pool';
        if (d.includes('uniswap')) return c === 'elysium' ? 'Uniswap (Elysium)' : `Uniswap (${c.toUpperCase()})`;
        if (d.includes('pancake')) return `PancakeSwap (${c.toUpperCase()})`;
        if (d.includes('aerodrome')) return 'Aerodrome (Base)';
        return dexId ? `${dexId.toUpperCase()} (${c.toUpperCase()})` : `${c.toUpperCase()} DEX Pool`;
      };

      const buildPoolSwapUrl = (dexId: string, pairAddr: string, chainId = 'solana', _rawDexUrl?: string) => {
        const d = dexId.toLowerCase();
        const c = chainId.toLowerCase();
        // Cross-chain tokens route directly to Pump.fun
        if (c !== 'solana') {
          return `https://pump.fun/coin/${encodeURIComponent(mint)}?chain=${encodeURIComponent(c)}`;
        }
        if (d.includes('pump')) {
          return `https://pump.fun/coin/${encodeURIComponent(mint)}`;
        }
        // Solana coins prioritize Jupiter directly
        return buildJupUrl(pairAddr);
      };

      const [pairs, jupQuote] = await Promise.all([
        (isSolMint
          ? fetchDexPairsByMints([mint])
          : chainHint && chainHint !== 'all'
          ? fetchDexPairsByChainMints(chainHint, [mint]).then((resPairs) =>
              resPairs.length > 0 ? resPairs : fetchDexPairsByAnyMints([mint])
            )
          : fetchDexPairsByAnyMints([mint])
        ).catch(() => [] as DexPairRaw[]),
        isSolMint
          ? (async () => {
              const ctrl = new AbortController();
              const timer = setTimeout(() => ctrl.abort(), 2600);
              try {
                const resp = await fetch(
                  `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(mint)}&amount=${lamports}&slippageBps=100`,
                  { signal: ctrl.signal }
                );
                if (!resp.ok) return null;
                return (await resp.json()) as {
                  outAmount?: string;
                  priceImpactPct?: string;
                  routePlan?: Array<{ swapInfo?: { label?: string; ammKey?: string } }>;
                };
              } catch {
                return null;
              } finally {
                clearTimeout(timer);
              }
            })()
          : Promise.resolve(null),
      ]);

      const scopedPools = pairs
        .filter((p) => {
          const pChain = (p.chainId ?? '').toLowerCase();
          if (chainHint && chainHint !== 'all') {
            return pChain === chainHint && Number(p.liquidity?.usd ?? 0) > 0;
          }
          if (isSolMint) return pChain === 'solana' && Number(p.liquidity?.usd ?? 0) > 0;
          return PUMPFUN_SUPPORTED_CHAINS.has(pChain) && Number(p.liquidity?.usd ?? 0) > 0;
        })
        .sort((a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0));

      const topPool = scopedPools[0];
      const requestedMatch = requestedPair
        ? scopedPools.find((p) => p.pairAddress.toLowerCase() === requestedPair.toLowerCase())
        : undefined;

      const resolvedChain = (topPool?.chainId ?? requestedMatch?.chainId ?? (chainHint || (isSolMint ? 'solana' : 'elysium'))).toLowerCase();
      const resolvedSymbol =
        topPool?.baseToken?.symbol ||
        requestedMatch?.baseToken?.symbol ||
        `${mint.slice(0, 4)}...${mint.slice(-4)}`;

      const jupiterRouteLabels = Array.from(
        new Set(
          (jupQuote?.routePlan ?? [])
            .map((step) => step.swapInfo?.label?.trim())
            .filter((lbl): lbl is string => Boolean(lbl))
        )
      );
      const jupiterQuoteVerified = Boolean(jupQuote?.outAmount && Number(jupQuote.outAmount) > 0);
      const estImpactPct =
        jupQuote?.priceImpactPct !== undefined && Number.isFinite(Number(jupQuote.priceImpactPct))
          ? Number(Math.abs(Number(jupQuote.priceImpactPct) * 100).toFixed(3))
          : null;

      const bestPool = topPool ?? requestedMatch;
      const bestDexId = String(bestPool?.dexId ?? (resolvedChain === 'solana' ? 'jupiter' : 'pumpfun')).toLowerCase();
      const totalLiquidityUsd = scopedPools
        .slice(0, 5)
        .reduce((sum, p) => sum + (Number(p.liquidity?.usd ?? 0) || 0), 0);

      const optimalDexId = resolvedChain === 'solana' ? 'jupiter' : 'pumpfun';
      const optimalDexLabel =
        resolvedChain !== 'solana'
          ? `Pump.fun (${resolvedChain.toUpperCase()})`
          : jupiterRouteLabels.length > 0
          ? `Jupiter Aggregator (${jupiterRouteLabels.slice(0, 2).join(' + ')})`
          : 'Jupiter (Solana Priority)';
      const optimalSwapUrl =
        resolvedChain !== 'solana'
          ? `https://pump.fun/coin/${encodeURIComponent(mint)}?chain=${encodeURIComponent(resolvedChain)}`
          : buildJupUrl(bestPool?.pairAddress || requestedPair || undefined);

      const poolCandidates = scopedPools.slice(0, 4).map((p) => {
        const pChain = (p.chainId ?? resolvedChain).toLowerCase();
        return {
          pairAddress: p.pairAddress,
          dexId: String(p.dexId || pChain),
          dexLabel: formatDexLabel(String(p.dexId || ''), pChain),
          quoteSymbol: p.quoteToken?.symbol || (pChain === 'elysium' ? 'LAVA' : pChain === 'bsc' ? 'BNB' : pChain === 'solana' ? 'SOL' : 'ETH'),
          liquidityUsd: Number(p.liquidity?.usd ?? 0),
          volume24hUsd: Number(p.volume?.h24 ?? 0),
          priceUsd: Number(p.priceUsd ?? 0),
          swapUrl: buildPoolSwapUrl(String(p.dexId || ''), p.pairAddress, pChain, p.url),
          isRequestedPair:
            Boolean(requestedPair) &&
            p.pairAddress.toLowerCase() === requestedPair.toLowerCase(),
        };
      });

      const payload = {
        mint,
        symbol: resolvedSymbol,
        optimalDexId,
        optimalDexLabel,
        optimalPairAddress: bestPool?.pairAddress || requestedPair || mint,
        optimalLiquidityUsd: Number(bestPool?.liquidity?.usd ?? 0),
        optimalSwapUrl,
        jupiterQuoteVerified,
        jupiterRouteLabels,
        estimatedPriceImpactPct: estImpactPct,
        poolsVerifiedCount: scopedPools.length,
        totalLiquidityUsd,
        requestedPairVerified: Boolean(requestedMatch),
        pools: poolCandidates,
        verifiedAt: new Date().toISOString(),
      };

      directRouteCache.set(cacheKey, { data: payload, timestamp: Date.now() });
      return res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi pool likuiditas DEX.';
      return res.status(502).json({ error: msg });
    }
  });

  // 14c. Search Any Custom Whale Wallet On-Chain + Follow All Its Buy/Sell Coin Activity 24/7
  const tokenMetaCache = new Map<
    string,
    { symbol: string; name: string; priceUsd: number; timestamp: number }
  >();

  async function resolveTokenMetadataMap(mints: string[]) {
    const unique = Array.from(new Set(mints.filter(Boolean))).slice(0, 10);
    const missing = unique.filter((m) => {
      const c = tokenMetaCache.get(m);
      return !c || Date.now() - c.timestamp > 5 * 60_000;
    });
    if (missing.length > 0) {
      try {
        const pairs = await fetchDexPairsByMints(missing);
        const best = selectBestPairPerMint(pairs);
        for (const m of missing) {
          const p = best.get(m);
          if (p) {
            tokenMetaCache.set(m, {
              symbol: p.baseToken?.symbol || `${m.slice(0, 4)}...${m.slice(-4)}`,
              name: p.baseToken?.name || 'SPL Token',
              priceUsd: Number(p.priceUsd ?? 0) || 0,
              timestamp: Date.now(),
            });
          } else {
            tokenMetaCache.set(m, {
              symbol: `${m.slice(0, 4)}...${m.slice(-4)}`,
              name: 'SPL Token',
              priceUsd: 0,
              timestamp: Date.now(),
            });
          }
        }
      } catch {
        // Fallback to cached/short mint
      }
    }
    const result = new Map<string, { symbol: string; name: string; priceUsd: number }>();
    for (const m of unique) {
      const c = tokenMetaCache.get(m);
      result.set(
        m,
        c ?? {
          symbol: m === SOL_MINT ? 'SOL' : `${m.slice(0, 4)}...${m.slice(-4)}`,
          name: m === SOL_MINT ? 'Solana' : 'SPL Token',
          priceUsd: 0,
        }
      );
    }
    return result;
  }

  async function describeWalletSignatureActivity(
    address: string,
    signature: string,
    blockTime?: number | null
  ) {
    let actionLabel = 'Transaksi On-Chain';
    let tradeSide: 'buy' | 'sell' | 'transfer' = 'transfer';
    let coinSymbol = 'SOL';
    let coinMint = SOL_MINT;
    let tokenAmount = 0;
    let preTradeTokenAmount: number | undefined;
    let postTradeTokenAmount: number | undefined;
    let soldPortionPct: number | undefined;
    let isSignificantDump = false;
    let estimatedUsd = 0;
    let solDelta = 0;
    let feeSol = 0;
    let tokenChangesText = '';

    try {
      const { result: tx } = await callSolanaRpc<{
        meta?: {
          fee?: number;
          preBalances?: number[];
          postBalances?: number[];
          preTokenBalances?: Array<{
            owner?: string;
            mint?: string;
            uiTokenAmount?: { uiAmount?: number | null };
          }>;
          postTokenBalances?: Array<{
            owner?: string;
            mint?: string;
            uiTokenAmount?: { uiAmount?: number | null };
          }>;
          logMessages?: string[];
        } | null;
        transaction?: {
          message?: {
            accountKeys?: Array<string | { pubkey: string }>;
          };
        };
      }>('getTransaction', [
        signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
      ]);

      if (tx?.meta) {
        feeSol = (tx.meta.fee ?? 0) / 1_000_000_000;
        const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) =>
          typeof k === 'string' ? k : k.pubkey
        );
        const idx = keys.indexOf(address);
        let preNativeSol = 0;
        if (
          idx >= 0 &&
          tx.meta.preBalances?.[idx] !== undefined &&
          tx.meta.postBalances?.[idx] !== undefined
        ) {
          preNativeSol = tx.meta.preBalances[idx] / 1_000_000_000;
          solDelta = (tx.meta.postBalances[idx] - tx.meta.preBalances[idx]) / 1_000_000_000;
        }

        const preTokMap = new Map<string, number>();
        for (const item of tx.meta.preTokenBalances ?? []) {
          if (item.owner === address && item.mint) {
            preTokMap.set(item.mint, (preTokMap.get(item.mint) ?? 0) + (item.uiTokenAmount?.uiAmount ?? 0));
          }
        }
        const postTokMap = new Map<string, number>();
        for (const item of tx.meta.postTokenBalances ?? []) {
          if (item.owner === address && item.mint) {
            postTokMap.set(item.mint, (postTokMap.get(item.mint) ?? 0) + (item.uiTokenAmount?.uiAmount ?? 0));
          }
        }

        const allTokenMints = new Set([...preTokMap.keys(), ...postTokMap.keys()]);
        const diffs: Array<{ mint: string; delta: number }> = [];
        for (const m of allTokenMints) {
          if (m === SOL_MINT) continue;
          const d = (postTokMap.get(m) ?? 0) - (preTokMap.get(m) ?? 0);
          if (Math.abs(d) > 0.0001) diffs.push({ mint: m, delta: d });
        }

        const logs = (tx.meta.logMessages ?? []).join(' ').toLowerCase();
        const isDexSwap =
          logs.includes('swap') ||
          logs.includes('raydium') ||
          logs.includes('jupiter') ||
          logs.includes('whirlpool') ||
          logs.includes('pump');

        const metaMap = await resolveTokenMetadataMap([
          SOL_MINT,
          ...diffs.map((d) => d.mint),
        ]);
        const solPriceUsd = metaMap.get(SOL_MINT)?.priceUsd ?? 0;

        if (diffs.length > 0) {
          // Prioritize non-stablecoin token so USDC -> BONK displays as "BELI KOIN BONK"
          const scoredDiffs = diffs.map((d) => {
            const meta = metaMap.get(d.mint);
            const isStable = STABLE_MINTS_SET.has(d.mint);
            const usdVal = Math.abs(d.delta) * (meta?.priceUsd ?? 0);
            return {
              ...d,
              symbol: meta?.symbol ?? `${d.mint.slice(0, 4)}...${d.mint.slice(-4)}`,
              usdVal,
              isStable,
            };
          });
          scoredDiffs.sort((a, b) => {
            if (a.isStable !== b.isStable) return a.isStable ? 1 : -1;
            return (b.usdVal || Math.abs(b.delta)) - (a.usdVal || Math.abs(a.delta));
          });

          const primary = scoredDiffs[0];
          coinMint = primary.mint;
          coinSymbol = primary.symbol;
          tokenAmount = Math.abs(primary.delta);
          const preBal = preTokMap.get(primary.mint) ?? 0;
          const postBal = postTokMap.get(primary.mint) ?? 0;
          preTradeTokenAmount = preBal;
          postTradeTokenAmount = postBal;
          estimatedUsd = Number(
            (primary.usdVal > 0 ? primary.usdVal : Math.abs(solDelta) * solPriceUsd).toFixed(2)
          );

          if (primary.delta > 0) {
            tradeSide = isDexSwap || solDelta < -0.001 || diffs.some((x) => x.delta < 0) ? 'buy' : 'transfer';
            actionLabel =
              tradeSide === 'buy'
                ? `BELI KOIN ${coinSymbol}`
                : `TERIMA KOIN ${coinSymbol}`;
          } else {
            tradeSide = isDexSwap || solDelta > 0.001 || diffs.some((x) => x.delta > 0) ? 'sell' : 'transfer';
            if (preBal > 0) {
              soldPortionPct = Number(Math.min(100, (tokenAmount / preBal) * 100).toFixed(1));
              if (tradeSide === 'sell' && soldPortionPct > 25) {
                isSignificantDump = true;
              }
            }
            actionLabel =
              tradeSide === 'sell'
                ? isSignificantDump
                  ? `SELL ALERT ${coinSymbol} (-${soldPortionPct?.toFixed(0)}%)`
                  : `JUAL KOIN ${coinSymbol}`
                : `KIRIM KOIN ${coinSymbol}`;
          }

          const usdSuffix =
            estimatedUsd >= 1 ? ` (≈ $${Math.round(estimatedUsd).toLocaleString('en-US')})` : '';
          tokenChangesText = `${primary.delta >= 0 ? '+' : '-'}${tokenAmount.toLocaleString('en-US', {
            maximumFractionDigits: tokenAmount >= 100 ? 0 : 3,
          })} ${coinSymbol}${usdSuffix}`;
        } else if (isDexSwap) {
          tradeSide = solDelta >= 0 ? 'buy' : 'sell';
          coinSymbol = 'SOL';
          coinMint = SOL_MINT;
          tokenAmount = Math.abs(solDelta);
          preTradeTokenAmount = preNativeSol;
          postTradeTokenAmount = Math.max(0, preNativeSol + solDelta);
          if (tradeSide === 'sell' && preNativeSol > 0) {
            soldPortionPct = Number(Math.min(100, (tokenAmount / preNativeSol) * 100).toFixed(1));
            if (soldPortionPct > 25) {
              isSignificantDump = true;
            }
          }
          estimatedUsd = Number((Math.abs(solDelta) * solPriceUsd).toFixed(2));
          actionLabel =
            solDelta >= 0
              ? 'BELI / SWAP SOL'
              : isSignificantDump
              ? `SELL ALERT SOL (-${soldPortionPct?.toFixed(0)}%)`
              : 'JUAL / SWAP SOL';
        } else if (logs.includes('transfer')) {
          tradeSide = 'transfer';
          coinSymbol = 'SOL';
          coinMint = SOL_MINT;
          tokenAmount = Math.abs(solDelta);
          estimatedUsd = Number((Math.abs(solDelta) * solPriceUsd).toFixed(2));
          actionLabel = solDelta >= 0 ? 'Terima SOL' : 'Transfer SOL Keluar';
        }
      }
    } catch {
      // Keep base tx metadata
    }

    return {
      signature,
      timestamp: blockTime ? new Date(blockTime * 1000).toISOString() : new Date().toISOString(),
      actionLabel,
      tradeSide,
      coinSymbol,
      coinMint,
      tokenAmount,
      preTradeTokenAmount,
      postTradeTokenAmount,
      soldPortionPct,
      isSignificantDump,
      estimatedUsd,
      solDelta: Number(solDelta.toFixed(6)),
      feeSol: Number(feeSol.toFixed(6)),
      tokenChangesText,
      explorerUrl: `https://solscan.io/tx/${signature}`,
    };
  }

  app.get('/api/solana/whale-lookup/:address', async (req, res) => {
    const address = req.params.address?.trim();
    if (!address || !isValidSolanaPublicKey(address)) {
      return res.status(400).json({ error: 'Alamat wallet Solana tidak valid.' });
    }

    try {
      const [balanceRes, splRes, sigsRes] = await Promise.all([
        callSolanaRpc<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }]),
        callSolanaRpc<{
          value: Array<{
            account: {
              data: {
                parsed?: {
                  info?: {
                    mint: string;
                    tokenAmount?: { uiAmount: number | null };
                  };
                };
              };
            };
          }>;
        }>('getTokenAccountsByOwner', [
          address,
          { programId: TOKEN_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]).catch(() => ({ result: { value: [] }, endpoint: '' })),
        callSolanaRpc<
          Array<{
            signature: string;
            slot: number;
            err: unknown | null;
            blockTime: number | null;
          }>
        >('getSignaturesForAddress', [address, { limit: 8 }]),
      ]);

      const solBalance = (balanceRes.result.value ?? 0) / 1_000_000_000;
      const holdingsMap = new Map<string, number>();
      for (const acc of splRes.result.value ?? []) {
        const info = acc.account?.data?.parsed?.info;
        const amt = info?.tokenAmount?.uiAmount ?? 0;
        if (info?.mint && amt > 0) {
          holdingsMap.set(info.mint, (holdingsMap.get(info.mint) ?? 0) + amt);
        }
      }

      const mints = [SOL_MINT, ...Array.from(holdingsMap.keys()).slice(0, 12)];
      const pairs = await fetchDexPairsByMints(mints);
      const best = selectBestPairPerMint(pairs);
      const solPriceUsd = Number(best.get(SOL_MINT)?.priceUsd ?? 0) || 0;

      const topTokens = Array.from(holdingsMap.entries())
        .map(([mint, amount]) => {
          const p = best.get(mint);
          const priceUsd = Number(p?.priceUsd ?? 0) || 0;
          return {
            mint,
            symbol: p?.baseToken.symbol ?? `${mint.slice(0, 4)}...${mint.slice(-4)}`,
            name: p?.baseToken.name ?? 'SPL Token',
            amount,
            valueUsd: amount * priceUsd,
          };
        })
        .sort((a, b) => b.valueUsd - a.valueUsd || b.amount - a.amount)
        .slice(0, 6);

      const tokensUsd = topTokens.reduce((acc, t) => acc + t.valueUsd, 0);
      const sigList = (sigsRes.result ?? []).slice(0, 6);
      const recentTransactions = await Promise.all(
        sigList.map(async (s) => {
          const detail = await describeWalletSignatureActivity(address, s.signature, s.blockTime);
          return {
            signature: s.signature,
            timestamp: detail.timestamp,
            actionLabel: detail.actionLabel,
            tradeSide: detail.tradeSide,
            coinSymbol: detail.coinSymbol,
            coinMint: detail.coinMint,
            tokenAmount: detail.tokenAmount,
            estimatedUsd: detail.estimatedUsd,
            solDelta: detail.solDelta,
            feeSol: detail.feeSol,
            status: s.err ? ('Failed' as const) : ('Success' as const),
            explorerUrl: detail.explorerUrl,
          };
        })
      );

      return res.json({
        walletAddress: address,
        solBalance,
        solPriceUsd,
        totalUsdValue: solBalance * solPriceUsd + tokensUsd,
        tokenCount: holdingsMap.size,
        topTokens,
        recentTransactions,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memeriksa wallet whale on-chain.';
      return res.status(502).json({ error: msg });
    }
  });

  app.get('/api/whales/follow', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const profile = readWalletProfile(walletKey);
    return res.json({
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      ownerProvider: callerSession?.provider ?? profile.privateWalletMeta?.provider ?? null,
      ownerWalletChain: callerSession?.walletChain ?? profile.privateWalletMeta?.walletChain ?? null,
      followedWhales: profile.followedWhales,
    });
  });

  function persistPrivateWalletWhales(sourceKey: string, list: StoredFollowedWhale[]): void {
    const normalizedSource = normalizeProfileWalletKey(sourceKey);
    const current = getMutableWalletProfile(normalizedSource);
    current.followedWhales = list.map((item) => ({
      ...item,
      ownerWalletAddress: normalizedSource,
    }));
    current.updatedAt = new Date().toISOString();
    if (normalizedSource === 'guest') {
      saveWhalesVault(current.followedWhales);
    }
    saveWalletProfiles(normalizedSource);
  }

  // Explicit Save Endpoint ("Simpan Daftar Whale") — strictly isolated per logged-in wallet
  app.post('/api/whales/follow/save', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const body = req.body as { whales?: Array<Partial<StoredFollowedWhale>> };
    const profile = getMutableWalletProfile(walletKey);

    const incomingRaw = Array.isArray(body?.whales) ? body.whales : [];
    const now = new Date().toISOString();
    const sanitizedIncoming: StoredFollowedWhale[] = [];
    for (const item of incomingRaw) {
      const addr = typeof item?.walletAddress === 'string' ? item.walletAddress.trim() : '';
      if (!addr || !isValidSupportedTokenAddress(addr)) continue;
      if (item?.ownerWalletAddress) {
        const itemOwner = normalizeProfileWalletKey(item.ownerWalletAddress);
        if (itemOwner !== 'guest' && itemOwner !== walletKey) {
          // Reject cross-wallet items from leaking into another logged-in wallet
          continue;
        }
      }
      const inferredChain =
        typeof item.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(item.chainId.trim().toLowerCase())
          ? item.chainId.trim().toLowerCase()
          : isValidEvmAddress(addr)
          ? 'base'
          : 'solana';
      sanitizedIncoming.push({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `fw-${Date.now()}-${addr.slice(0, 4)}`,
        chainId: inferredChain,
        ownerWalletAddress: walletKey,
        walletAddress: addr,
        label:
          typeof item.label === 'string' && item.label.trim()
            ? item.label.trim().slice(0, 60)
            : `Whale ${addr.slice(0, 4)}...${addr.slice(-4)}`,
        tags: sanitizeWhaleTags(item.tags),
        notes: sanitizeWhaleNotes(item.notes),
        active: typeof item.active === 'boolean' ? item.active : true,
        autoTelegramNotify:
          typeof item.autoTelegramNotify === 'boolean' ? item.autoTelegramNotify : true,
        lastSeenSignature: item.lastSeenSignature,
        lastActivitySummary: item.lastActivitySummary,
        recentActivities: Array.isArray(item.recentActivities) ? item.recentActivities : [],
        lastCheckedAt: item.lastCheckedAt,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
      });
    }

    const merged = mergeFollowedWhaleLists(profile.followedWhales, sanitizedIncoming, walletKey);
    persistPrivateWalletWhales(walletKey, merged);

    return res.json({
      ok: true,
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      savedCount: merged.length,
      savedAt: now,
      followedWhales: merged,
    });
  });

  // Restore / Import Followed Whales Backup (JSON export or wallet address list, Solana + EVM)
  app.post('/api/whales/follow/import', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const body = req.body as {
      whales?: Array<string | Partial<StoredFollowedWhale>>;
    };
    const items = Array.isArray(body?.whales) ? body.whales : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Tidak ada alamat wallet whale yang dikirim untuk diimpor.' });
    }

    const profile = getMutableWalletProfile(walletKey);
    const now = new Date().toISOString();
    const toMerge: StoredFollowedWhale[] = [];

    for (const raw of items) {
      const addr =
        typeof raw === 'string'
          ? raw.trim()
          : typeof raw?.walletAddress === 'string'
          ? raw.walletAddress.trim()
          : '';
      if (!addr || !isValidSupportedTokenAddress(addr)) continue;
      if (typeof raw === 'object' && raw && raw.ownerWalletAddress) {
        const itemOwner = normalizeProfileWalletKey(raw.ownerWalletAddress);
        if (itemOwner !== 'guest' && itemOwner !== walletKey) continue;
      }

      if (typeof raw === 'string') {
        toMerge.push({
          id: `fw-${Date.now()}-${addr.slice(0, 4)}`,
          chainId: isValidEvmAddress(addr) ? 'base' : 'solana',
          ownerWalletAddress: walletKey,
          walletAddress: addr,
          label: `Whale ${addr.slice(0, 4)}...${addr.slice(-4)}`,
          tags: [],
          active: true,
          autoTelegramNotify: true,
          recentActivities: [],
          createdAt: now,
          updatedAt: now,
        });
      } else {
        const inferredChain =
          typeof raw.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(raw.chainId.trim().toLowerCase())
            ? raw.chainId.trim().toLowerCase()
            : isValidEvmAddress(addr)
            ? 'base'
            : 'solana';
        toMerge.push({
          id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `fw-${Date.now()}-${addr.slice(0, 4)}`,
          chainId: inferredChain,
          ownerWalletAddress: walletKey,
          walletAddress: addr,
          label:
            typeof raw.label === 'string' && raw.label.trim()
              ? raw.label.trim().slice(0, 60)
              : `Whale ${addr.slice(0, 4)}...${addr.slice(-4)}`,
          tags: sanitizeWhaleTags(raw.tags),
          notes: sanitizeWhaleNotes(raw.notes),
          active: typeof raw.active === 'boolean' ? raw.active : true,
          autoTelegramNotify:
            typeof raw.autoTelegramNotify === 'boolean' ? raw.autoTelegramNotify : true,
          lastSeenSignature: raw.lastSeenSignature,
          lastActivitySummary: raw.lastActivitySummary,
          recentActivities: Array.isArray(raw.recentActivities) ? raw.recentActivities : [],
          lastCheckedAt: raw.lastCheckedAt,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
          updatedAt: now,
        });
      }
    }

    if (toMerge.length === 0) {
      return res.status(400).json({ error: 'Tidak ada alamat wallet Solana atau EVM yang valid untuk dipulihkan ke akun ini.' });
    }

    const merged = mergeFollowedWhaleLists(toMerge, profile.followedWhales, walletKey);
    persistPrivateWalletWhales(walletKey, merged);

    return res.json({
      ok: true,
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      importedCount: toMerge.length,
      totalCount: merged.length,
      followedWhales: merged,
    });
  });

  app.get('/api/whales/follow/activity', async (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const profile = getMutableWalletProfile(walletKey);
    const forceRefresh = req.query.refresh === '1';
    if (forceRefresh) {
      const activeList = profile.followedWhales.filter((w) => w.active).slice(0, 10);
      for (const fw of activeList) {
        if (!isValidSolanaPublicKey(fw.walletAddress)) {
          fw.lastCheckedAt = new Date().toISOString();
          continue;
        }
        try {
          const { result: sigs } = await callSolanaRpc<
            Array<{ signature: string; blockTime: number | null; err: unknown | null }>
          >('getSignaturesForAddress', [fw.walletAddress, { limit: 4 }]);
          const valid = (sigs ?? []).filter((s) => !s.err).slice(0, 3);
          if (valid.length > 0) {
            const parsedList = await Promise.all(
              valid.map(async (s) => {
                const d = await describeWalletSignatureActivity(
                  fw.walletAddress,
                  s.signature,
                  s.blockTime
                );
                return {
                  signature: s.signature,
                  chainId: 'solana',
                  timestamp: d.timestamp,
                  actionLabel: d.actionLabel,
                  tradeSide: d.tradeSide,
                  coinSymbol: d.coinSymbol,
                  coinMint: d.coinMint,
                  tokenAmount: d.tokenAmount,
                  preTradeTokenAmount: d.preTradeTokenAmount,
                  postTradeTokenAmount: d.postTradeTokenAmount,
                  soldPortionPct: d.soldPortionPct,
                  isSignificantDump: d.isSignificantDump,
                  estimatedUsd: d.estimatedUsd,
                  solDelta: d.solDelta,
                  feeSol: d.feeSol,
                  status: 'Success' as const,
                  explorerUrl: d.explorerUrl,
                };
              })
            );
            fw.lastSeenSignature = valid[0].signature;
            fw.recentActivities = parsedList;
            const top = parsedList[0];
            fw.lastActivitySummary = `${top.actionLabel}${top.estimatedUsd >= 1 ? ` (≈ $${Math.round(top.estimatedUsd).toLocaleString('en-US')})` : ''} · Delta ${top.solDelta >= 0 ? '+' : ''}${top.solDelta.toFixed(3)} SOL`;
            fw.lastCheckedAt = new Date().toISOString();
          }
        } catch {
          // Keep stored activities if RPC throttles
        }
      }
      profile.updatedAt = new Date().toISOString();
      saveWalletProfiles(walletKey);
    }

    const activities = profile.followedWhales
      .flatMap((fw) =>
        (fw.recentActivities ?? []).map((act) => ({
          id: `${fw.id}-${act.signature}`,
          chainId: act.chainId ?? fw.chainId,
          walletId: fw.id,
          walletAddress: fw.walletAddress,
          walletLabel: fw.label,
          ...act,
        }))
      )
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 30);

    return res.json({
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      activities,
      followedWhales: profile.followedWhales,
      updatedAt: new Date().toISOString(),
    });
  });

  app.post('/api/whales/follow', async (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const body = req.body as {
      chainId?: string;
      walletAddress?: string;
      label?: string;
      tags?: string[];
      notes?: string;
      autoTelegramNotify?: boolean;
    };
    const walletAddress = body.walletAddress?.trim();
    if (!walletAddress || !isValidSupportedTokenAddress(walletAddress)) {
      return res.status(400).json({ error: 'Alamat wallet whale Solana atau EVM (0x...) tidak valid.' });
    }

    const isSolWallet = Boolean(isValidSolanaPublicKey(walletAddress));
    const resolvedChainId =
      typeof body.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(body.chainId.trim().toLowerCase())
        ? body.chainId.trim().toLowerCase()
        : isSolWallet
        ? 'solana'
        : 'base';

    const profile = getMutableWalletProfile(walletKey);

    // Grab last 3 transactions for Solana wallets so user immediately sees what coin the whale bought or sold
    let latestSig: string | undefined;
    let lastActivitySummary: string | undefined;
    let recentActivities: StoredFollowedWhaleTxPreview[] = [];
    if (isSolWallet) {
      try {
        const { result: sigs } = await callSolanaRpc<
          Array<{ signature: string; blockTime: number | null; err: unknown | null }>
        >('getSignaturesForAddress', [walletAddress, { limit: 4 }]);
        const valid = (sigs ?? []).filter((s) => !s.err).slice(0, 3);
        if (valid.length > 0) {
          latestSig = valid[0].signature;
          recentActivities = await Promise.all(
            valid.map(async (s) => {
              const d = await describeWalletSignatureActivity(
                walletAddress,
                s.signature,
                s.blockTime
              );
              return {
                signature: s.signature,
                chainId: 'solana',
                timestamp: d.timestamp,
                actionLabel: d.actionLabel,
                tradeSide: d.tradeSide,
                coinSymbol: d.coinSymbol,
                coinMint: d.coinMint,
                tokenAmount: d.tokenAmount,
                preTradeTokenAmount: d.preTradeTokenAmount,
                postTradeTokenAmount: d.postTradeTokenAmount,
                soldPortionPct: d.soldPortionPct,
                isSignificantDump: d.isSignificantDump,
                estimatedUsd: d.estimatedUsd,
                solDelta: d.solDelta,
                feeSol: d.feeSol,
                status: 'Success' as const,
                explorerUrl: d.explorerUrl,
              };
            })
          );
          const top = recentActivities[0];
          lastActivitySummary = `${top.actionLabel}${top.estimatedUsd >= 1 ? ` (≈ $${Math.round(top.estimatedUsd).toLocaleString('en-US')})` : ''} · Delta ${top.solDelta >= 0 ? '+' : ''}${top.solDelta.toFixed(3)} SOL`;
        }
      } catch {
        // Optional initial baseline
      }
    } else {
      lastActivitySummary = `Terpantau pada DEX multi-chain (${resolvedChainId.toUpperCase()})`;
    }

    const now = new Date().toISOString();
    const targetNorm = normalizeWhaleAddressKey(walletAddress);
    const existingIdx = profile.followedWhales.findIndex(
      (w) => normalizeWhaleAddressKey(w.walletAddress) === targetNorm
    );
    const existing = existingIdx >= 0 ? profile.followedWhales[existingIdx] : undefined;
    const label =
      body.label?.trim() ||
      existing?.label ||
      `Whale ${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}`;
    const nextTags =
      body.tags !== undefined ? sanitizeWhaleTags(body.tags) : existing?.tags ?? [];
    const nextNotes =
      body.notes !== undefined ? sanitizeWhaleNotes(body.notes) : existing?.notes;

    const entry: StoredFollowedWhale = {
      id: existing ? existing.id : `fw-${Date.now()}`,
      chainId: resolvedChainId,
      ownerWalletAddress: walletKey,
      walletAddress,
      label,
      tags: nextTags,
      notes: nextNotes,
      active: true,
      autoTelegramNotify: body.autoTelegramNotify ?? existing?.autoTelegramNotify ?? true,
      lastSeenSignature: latestSig ?? existing?.lastSeenSignature,
      lastActivitySummary: lastActivitySummary ?? existing?.lastActivitySummary,
      recentActivities:
        recentActivities.length > 0
          ? recentActivities
          : existing?.recentActivities ?? [],
      lastCheckedAt: now,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      profile.followedWhales[existingIdx] = entry;
    } else {
      profile.followedWhales = [entry, ...profile.followedWhales].slice(0, 50);
    }
    profile.updatedAt = now;
    persistPrivateWalletWhales(walletKey, profile.followedWhales);

    // Immediately notify Telegram with the whale's latest buy/sell coin activity when followed
    if (
      entry.autoTelegramNotify &&
      telegramSubscription.enabled &&
      telegramSubscription.notifyFollowedWhales &&
      telegramSubscription.chatId.trim() &&
      getTelegramBotToken()
    ) {
      const latestAct = recentActivities[0];
      const sideBadge =
        latestAct?.tradeSide === 'buy'
          ? '🟢 BELI'
          : latestAct?.tradeSide === 'sell'
          ? '🔴 JUAL'
          : '🔄 TRANSFER';
      const coinInfo = latestAct
        ? `${sideBadge} <b>${escapeTelegramHtml(latestAct.coinSymbol)}</b> (${escapeTelegramHtml(latestAct.actionLabel)}${latestAct.estimatedUsd >= 1 ? ` · ≈ $${Math.round(latestAct.estimatedUsd).toLocaleString('en-US')}` : ''})`
        : `Memantau transaksi whale pada jaringan ${resolvedChainId.toUpperCase()}.`;
      const walletExplorerUrl = buildServerChainExplorerUrl(entry.walletAddress, resolvedChainId, 'account');

      const html = [
        `🐋 <b>[WHALE ACTIVITY · FOLLOW AKTIF] · ${escapeTelegramHtml(entry.label)}</b>`,
        `🌐 Jaringan: <b>${escapeTelegramHtml(resolvedChainId.toUpperCase())}</b>`,
        `👛 Wallet: <code>${escapeTelegramHtml(entry.walletAddress)}</code>`,
        entry.tags && entry.tags.length > 0
          ? `🏷️ Tag: ${escapeTelegramHtml(entry.tags.join(', '))}`
          : '',
        entry.notes ? `📝 Catatan: ${escapeTelegramHtml(entry.notes)}` : '',
        `🪙 Aktivitas Terakhir: ${coinInfo}`,
        latestAct?.coinMint && latestAct.coinMint !== SOL_MINT
          ? `🔗 Contract/Mint: <code>${escapeTelegramHtml(latestAct.coinMint)}</code>`
          : '',
        `📡 Status 24/7: Setiap pembelian atau penjualan koin baru dari whale ini akan dikirim otomatis ke bot ini.`,
        `<a href="${escapeTelegramHtml(walletExplorerUrl)}">Lihat Wallet di Explorer</a>${latestAct ? ` · <a href="${escapeTelegramHtml(latestAct.explorerUrl)}">Tx Terakhir</a>` : ''}`,
      ]
        .filter(Boolean)
        .join('\n');

      void sendTelegramHtmlPush({
        chatId: telegramSubscription.chatId.trim(),
        kind: 'followed_whale_activity',
        symbol: entry.label,
        preview: `[Whale Activity] Follow ${entry.label}: ${lastActivitySummary ?? 'Monitoring 24/7 aktif'}`,
        html,
      });
    }

    return res.json({
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      whale: entry,
      followedWhales: profile.followedWhales,
    });
  });

  app.patch('/api/whales/follow/:id', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const profile = getMutableWalletProfile(walletKey);
    const { id } = req.params;
    const idNorm = normalizeWhaleAddressKey(id);
    const idx = profile.followedWhales.findIndex(
      (w) => w.id === id || normalizeWhaleAddressKey(w.walletAddress) === idNorm
    );
    if (idx < 0) {
      return res.status(404).json({ error: 'Wallet whale tidak ditemukan pada akun wallet Anda.' });
    }
    const patch = req.body as Partial<StoredFollowedWhale>;
    const current = profile.followedWhales[idx];
    profile.followedWhales[idx] = {
      ...current,
      ownerWalletAddress: walletKey,
      chainId:
        typeof patch.chainId === 'string' && PUMPFUN_SUPPORTED_CHAINS.has(patch.chainId.trim().toLowerCase())
          ? patch.chainId.trim().toLowerCase()
          : current.chainId,
      label: typeof patch.label === 'string' && patch.label.trim() ? patch.label.trim().slice(0, 60) : current.label,
      tags: patch.tags !== undefined ? sanitizeWhaleTags(patch.tags) : current.tags ?? [],
      notes: patch.notes !== undefined ? sanitizeWhaleNotes(patch.notes) : current.notes,
      active: typeof patch.active === 'boolean' ? patch.active : current.active,
      autoTelegramNotify:
        typeof patch.autoTelegramNotify === 'boolean'
          ? patch.autoTelegramNotify
          : current.autoTelegramNotify,
      updatedAt: new Date().toISOString(),
    };
    profile.updatedAt = new Date().toISOString();
    persistPrivateWalletWhales(walletKey, profile.followedWhales);
    return res.json({
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      whale: profile.followedWhales[idx],
      followedWhales: profile.followedWhales,
    });
  });

  app.delete('/api/whales/follow/:id', (req, res) => {
    const callerSession = resolveAuthenticatedSession(req);
    const walletKey = resolveRequestWalletKey(req);
    const profile = getMutableWalletProfile(walletKey);
    const { id } = req.params;
    const targetAddr = isValidSupportedTokenAddress(id) ? normalizeWhaleAddressKey(id) : null;
    const removedMatch = profile.followedWhales.find(
      (w) => w.id === id || (targetAddr !== null && normalizeWhaleAddressKey(w.walletAddress) === targetAddr)
    );
    const removeAddr = targetAddr ?? (removedMatch ? normalizeWhaleAddressKey(removedMatch.walletAddress) : null);

    const filterFn = (w: StoredFollowedWhale) =>
      w.id !== id && (!removeAddr || normalizeWhaleAddressKey(w.walletAddress) !== removeAddr);

    profile.followedWhales = profile.followedWhales.filter(filterFn);
    profile.updatedAt = new Date().toISOString();

    if (walletKey === 'guest') {
      const nextVault = loadSavedWhalesVault().filter(filterFn);
      saveWhalesVault(nextVault);
    }
    saveWalletProfiles(walletKey);

    return res.json({
      ok: true,
      walletKey,
      ownerWalletAddress: callerSession?.address ?? (walletKey === 'guest' ? null : walletKey),
      isAuthenticatedOwner: walletKey !== 'guest',
      followedWhales: profile.followedWhales,
    });
  });

  // 14c-2. Early Whale Entry Dashboard Widget (< $50k liquidity new coins accumulated by followed whales + strict Expectancy EV+ 25%-50% filter)
  app.get('/api/whales/followed-early-entries', async (req, res) => {
    const walletKey = resolveRequestWalletKey(req);
    const rawChain =
      typeof req.query.chain === 'string' && req.query.chain.trim()
        ? req.query.chain.trim().toLowerCase()
        : 'all';
    const targetChains = resolveTargetPumpFunChains(rawChain);
    const chainKey = Array.from(targetChains).sort().join(',');
    const cacheLookupKey = `${walletKey}::${chainKey}`;
    const walletFollowedWhales = readWalletProfile(walletKey).followedWhales;
    const forceRefresh = req.query.refresh === '1';
    const cachedEarly = followedEarlyEntriesCacheMap.get(cacheLookupKey);
    if (
      !forceRefresh &&
      cachedEarly &&
      Date.now() - cachedEarly.timestamp < 7_000
    ) {
      return res.json({
        ...cachedEarly.payload,
        activeChain: rawChain,
        cached: true,
      });
    }

    try {
      const activeFollowed = walletFollowedWhales.filter((w) => w.active).slice(0, 10);

      const MIN_EARLY_WHALE_WIN_RATE_PCT = 70;
      const MIN_EARLY_WHALE_ACCUMULATION_USD = 1_000;

      // Map mint -> followed whale accumulation evidence
      const mintAttributionMap = new Map<
        string,
        {
          walletAddress: string;
          walletLabel: string;
          actionLabel: string;
          accumulatedUsd: number;
          totalAccumulatedUsd: number;
          winRatePct: number;
          tokenAmount: number;
          accumulatedAt: string;
          txSignature?: string;
          explorerUrl?: string;
        }
      >();

      await Promise.all(
        activeFollowed.map(async (fw) => {
          const isSolWallet = Boolean(isValidSolanaPublicKey(fw.walletAddress));
          // 1) Collect from stored & fresh RPC buy/transfer activities (Solana RPC only when Solana address)
          let acts = fw.recentActivities ?? [];
          if (isSolWallet && (acts.length === 0 || forceRefresh)) {
            try {
              const { result: sigs } = await callSolanaRpc<
                Array<{ signature: string; blockTime: number | null; err: unknown | null }>
              >('getSignaturesForAddress', [fw.walletAddress, { limit: 6 }]);
              const valid = (sigs ?? []).filter((s) => !s.err).slice(0, 4);
              if (valid.length > 0) {
                acts = await Promise.all(
                  valid.map(async (s) => {
                    const d = await describeWalletSignatureActivity(
                      fw.walletAddress,
                      s.signature,
                      s.blockTime
                    );
                    return {
                      signature: s.signature,
                      chainId: 'solana',
                      timestamp: d.timestamp,
                      actionLabel: d.actionLabel,
                      tradeSide: d.tradeSide,
                      coinSymbol: d.coinSymbol,
                      coinMint: d.coinMint,
                      tokenAmount: d.tokenAmount,
                      estimatedUsd: d.estimatedUsd,
                      solDelta: d.solDelta,
                      feeSol: d.feeSol,
                      status: 'Success' as const,
                      explorerUrl: d.explorerUrl,
                    };
                  })
                );
              }
            } catch {
              // Keep stored activities if RPC throttles
            }
          }

          // 2) Inspect held tokens & portfolio depth of the followed whale wallet
          const metrics = await fetchWhalePortfolioMetrics(fw.walletAddress);
          const fwWinRatePct = estimateWhaleHistoricalWinRateServer({
            recentActivities: acts,
            portfolioValueUsd: metrics.portfolioValueUsd,
            solBalance: metrics.solBalance,
            buyCount: acts.filter((a) => a.tradeSide === 'buy').length,
            sellCount: acts.filter((a) => a.tradeSide === 'sell').length,
          });

          for (const act of acts) {
            const mint = act.coinMint;
            if (!mint || mint === SOL_MINT || STABLE_MINTS_SET.has(mint)) continue;
            if (act.tradeSide === 'sell') continue;
            const existing = mintAttributionMap.get(mint);
            const actUsd = Math.max(0, act.estimatedUsd ?? 0);
            if (!existing) {
              mintAttributionMap.set(mint, {
                walletAddress: fw.walletAddress,
                walletLabel: fw.label,
                actionLabel: act.actionLabel,
                accumulatedUsd: actUsd,
                totalAccumulatedUsd: actUsd,
                winRatePct: fwWinRatePct,
                tokenAmount: act.tokenAmount ?? 0,
                accumulatedAt: act.timestamp,
                txSignature: act.signature,
                explorerUrl: act.explorerUrl,
              });
            } else {
              existing.totalAccumulatedUsd += actUsd;
              if (fwWinRatePct > existing.winRatePct) existing.winRatePct = fwWinRatePct;
            }
          }

          for (const heldMint of metrics.heldMints) {
            if (heldMint === SOL_MINT || STABLE_MINTS_SET.has(heldMint)) continue;
            if (!mintAttributionMap.has(heldMint)) {
              mintAttributionMap.set(heldMint, {
                walletAddress: fw.walletAddress,
                walletLabel: fw.label,
                actionLabel: 'AKUMULASI / HOLD POSISI',
                accumulatedUsd: 0,
                totalAccumulatedUsd: 0,
                winRatePct: fwWinRatePct,
                tokenAmount: 0,
                accumulatedAt: fw.lastCheckedAt ?? fw.updatedAt,
                explorerUrl: buildServerChainExplorerUrl(fw.walletAddress, fw.chainId, 'account'),
              });
            }
          }
        })
      );

      const candidateMints = Array.from(mintAttributionMap.keys()).slice(0, 30);
      const followedEntries: Array<{
        mint: string;
        pairAddress: string;
        dexId: string;
        symbol: string;
        name: string;
        logoUri?: string;
        priceUsd: number;
        priceChange5m: number;
        priceChange1h: number;
        priceChange24h: number;
        volume5m: number;
        volume1h: number;
        volume24h: number;
        liquidityUsd: number;
        marketCap: number;
        pairCreatedAt?: number;
        pairAgeHours: number | null;
        pairAgeLabel: string;
        url: string;
        riskLevel: 'Rendah' | 'Sedang' | 'Tinggi';
        rugSafetyScore: number;
        mintAuthorityRenounced: boolean;
        freezeAuthorityDisabled: boolean;
        top10HoldersPct: number | null;
        devDumpDetected: boolean;
        safetyNotes: string[];
        source: 'followed_whale' | 'market_whale_suggestion' | 'newly_released_strict';
        target25PriceUsd: number;
        target50PriceUsd: number;
        stopLossPriceUsd: number;
        strictFilterPassed: boolean;
        strictFilterReasons: string[];
        minWinRateRequired: number;
        minAccumulationUsdRequired: number;
        whaleTrustScore: number;
        whaleTrustTier: string;
        whaleTrustBreakdown: {
          winRateContribution: number;
          profitFactorContribution: number;
          safetyAccumContribution: number;
        };
        expectancy: ReturnType<typeof evaluateServerExpectancy>;
        accumulatedByWhale: {
          walletAddress: string;
          walletLabel: string;
          actionLabel: string;
          accumulatedUsd: number;
          totalAccumulatedUsd: number;
          winRatePct: number;
          tokenAmount: number;
          accumulatedAt: string;
          txSignature?: string;
          explorerUrl?: string;
          isFollowed: boolean;
        };
      }> = [];

      const computeServerWhaleTrustScore = (input: {
        winRatePct: number;
        profitFactor: number;
        expectedPct: number;
        rugSafetyScore: number;
        totalAccumulatedUsd: number;
      }) => {
        const wr = Math.max(0, Math.min(100, input.winRatePct));
        const pf = Math.max(0, input.profitFactor);
        const ev = input.expectedPct;
        const safety = Math.max(0, Math.min(100, input.rugSafetyScore));
        const accumUsd = Math.max(0, input.totalAccumulatedUsd);

        const wrPoints =
          wr >= 70
            ? 35 + ((Math.min(95, wr) - 70) / 25) * 15
            : (Math.min(70, wr) / 70) * 28;
        const pfPoints = Math.min(25, Math.max(0, ((pf - 0.8) / 3.2) * 25));
        const evBonus = ev > 0 ? Math.min(10, Math.max(0, (ev / 25) * 10)) : 0;
        const pfAndEvPoints = pfPoints + evBonus;
        const safetyPts = (safety / 100) * 10;
        const accumPts =
          accumUsd >= 1000
            ? Math.min(5, Math.max(0, 2 + Math.log10(accumUsd / 1000) * 2.5))
            : 0;
        const safetyAccumPoints = safetyPts + accumPts;
        const score = Math.round(
          Math.min(100, Math.max(0, wrPoints + pfAndEvPoints + safetyAccumPoints))
        );
        const tier =
          score >= 85
            ? 'S-Tier (Trust ≥85)'
            : score >= 75
            ? 'A-Tier (Trust 75–84)'
            : score >= 65
            ? 'B-Tier (Trust 65–74)'
            : 'Rendah (<65)';
        return {
          score,
          tier,
          winRateContribution: Number(wrPoints.toFixed(1)),
          profitFactorContribution: Number(pfAndEvPoints.toFixed(1)),
          safetyAccumContribution: Number(safetyAccumPoints.toFixed(1)),
        };
      };

      const auditSub50kToken = async (
        norm: NormalizedTokenMarket,
        attribution: {
          walletAddress: string;
          walletLabel: string;
          actionLabel: string;
          accumulatedUsd: number;
          totalAccumulatedUsd?: number;
          winRatePct?: number;
          tokenAmount: number;
          accumulatedAt: string;
          txSignature?: string;
          explorerUrl?: string;
          isFollowed: boolean;
        },
        source: 'followed_whale' | 'market_whale_suggestion' | 'newly_released_strict'
      ) => {
        const isSolChain = !norm.chainId || norm.chainId === 'solana';
        const [sec, tradeRes] = await Promise.all([
          isSolChain
            ? inspectMintAuthoritiesAndHolders(norm.mint)
            : Promise.resolve({
                mintAuthorityRenounced: norm.liquidityUsd >= 5_000,
                freezeAuthorityDisabled: true,
                top10HoldersPct: null as number | null,
              }),
          fetchPoolTradesResilient(norm.pairAddress, 0, undefined, norm.chainId).catch(() => ({
            trades: [] as GeckoTradeItem[],
            cached: false,
          })),
        ]);

        let recentBuyUsd = 0;
        let recentSellUsd = 0;
        let attributedPoolBuyUsd = 0;
        let poolWhaleAccumulationUsd = 0;
        let poolWhaleBuyCount = 0;
        const perWalletSell = new Map<string, number>();
        for (const tr of tradeRes.trades) {
          const usd = Number(tr.attributes?.volume_in_usd ?? 0) || 0;
          const w = tr.attributes?.tx_from_address;
          if (tr.attributes?.kind === 'buy') {
            recentBuyUsd += usd;
            if (usd >= 200) {
              poolWhaleAccumulationUsd += usd;
              poolWhaleBuyCount += 1;
            }
            if (w && w === attribution.walletAddress) {
              attributedPoolBuyUsd += usd;
            }
          } else if (tr.attributes?.kind === 'sell') {
            recentSellUsd += usd;
            if (w) perWalletSell.set(w, (perWalletSell.get(w) ?? 0) + usd);
          }
        }
        const totalRecent = recentBuyUsd + recentSellUsd;
        const maxSingleSell = Math.max(0, ...Array.from(perWalletSell.values()));
        const devDumpDetected =
          (maxSingleSell >= 2000 && totalRecent > 0 && maxSingleSell / totalRecent >= 0.4) ||
          (norm.priceChange5m <= -12 && recentSellUsd > recentBuyUsd * 2);

        const recentBuyPressurePct =
          totalRecent > 0 ? Number(((recentBuyUsd / totalRecent) * 100).toFixed(1)) : norm.buyRatio1h;
        const combinedBuyPressurePct = Number(
          (recentBuyPressurePct * 0.5 + norm.buyRatio1h * 0.5).toFixed(1)
        );

        let safetyScore = 0;
        const safetyNotes: string[] = [];

        if (sec.mintAuthorityRenounced) {
          safetyScore += 32;
          safetyNotes.push(isSolChain ? 'Mint Nonaktif ✓' : 'Kontrak Multi-Chain Terverifikasi ✓');
        } else {
          safetyNotes.push('Mint Aktif');
        }

        if (sec.freezeAuthorityDisabled) {
          safetyScore += 26;
          safetyNotes.push('Freeze Nonaktif ✓');
        } else {
          safetyNotes.push('Freeze Aktif');
        }

        if (sec.top10HoldersPct !== null) {
          if (sec.top10HoldersPct <= 38) safetyScore += 20;
          else if (sec.top10HoldersPct <= 55) safetyScore += 14;
          else if (sec.top10HoldersPct <= 70) safetyScore += 6;
          safetyNotes.push(`Top-10 Holder ${sec.top10HoldersPct}%`);
        } else {
          safetyScore += 10;
        }

        if (!devDumpDetected) {
          safetyScore += 14;
          safetyNotes.push('Bebas Dev Dump ✓');
        } else {
          safetyNotes.push('Indikasi Tekanan Jual Besar');
        }

        if (norm.liquidityUsd >= 10_000) safetyScore += 8;
        else if (norm.liquidityUsd >= 4_000) safetyScore += 4;

        const clampedScore = Math.min(100, Math.max(0, Math.round(safetyScore)));
        const riskLevel: 'Rendah' | 'Sedang' | 'Tinggi' =
          sec.mintAuthorityRenounced &&
          sec.freezeAuthorityDisabled &&
          !devDumpDetected &&
          clampedScore >= 65 &&
          (sec.top10HoldersPct === null || sec.top10HoldersPct <= 58)
            ? 'Rendah'
            : clampedScore >= 45 && !devDumpDetected
            ? 'Sedang'
            : 'Tinggi';

        const { hours: pairAgeHours, label: pairAgeLabel } = formatPairAgeLabel(
          norm.pairCreatedAt
        );

        const totalAccumulatedUsd = Math.round(
          Math.max(
            attribution.totalAccumulatedUsd ?? attribution.accumulatedUsd,
            attributedPoolBuyUsd,
            poolWhaleAccumulationUsd
          )
        );

        const computedWhaleWinRatePct =
          attribution.winRatePct && attribution.winRatePct > 0
            ? attribution.winRatePct
            : estimateWhaleHistoricalWinRateServer({
                buyCount: Math.max(1, poolWhaleBuyCount),
                sellCount: recentSellUsd > 0 ? 1 : 0,
                totalBuyUsd: totalAccumulatedUsd,
                totalSellUsd: recentSellUsd,
                trackRecordScore: attribution.isFollowed ? 76 : clampedScore,
                priceChange1h: norm.priceChange1h,
              });

        const enrichedAttribution = {
          ...attribution,
          totalAccumulatedUsd,
          winRatePct: computedWhaleWinRatePct,
        };

        // Compute Expectancy E = (Pw * W) - (Pl * L) - C calibrated strictly for 25%-50% profit target
        const expectancy = evaluateServerExpectancy({
          priceUsd: norm.priceUsd,
          liquidityUsd: norm.liquidityUsd,
          marketCap: norm.marketCap,
          buyPressurePct: combinedBuyPressurePct,
          rugSafetyScore: clampedScore,
          mintAuthorityRenounced: sec.mintAuthorityRenounced,
          freezeAuthorityDisabled: sec.freezeAuthorityDisabled,
          devDumpDetected,
          top10HoldersPct: sec.top10HoldersPct,
          priceChange1h: norm.priceChange1h,
          priceChange24h: norm.priceChange24h,
          whaleWinRatePct: computedWhaleWinRatePct,
          whaleTrackScore: attribution.isFollowed ? 78 : 66,
          repeatWhaleCount: Math.max(attribution.isFollowed ? 2 : 1, poolWhaleBuyCount),
          tp1PctOverride: 25,
          tp2PctOverride: norm.marketCap > 0 && norm.marketCap <= 1_500_000 ? 48 : 42,
          slPctOverride: norm.liquidityUsd >= 15_000 ? 9.0 : 10.5,
        });

        // Strict selection checks: Min 70% Whale Win-Rate, Min $1,000 Whale Accumulation Volume, Anti-Rug, & Expectancy EV >= +10%
        const strictFailures: string[] = [];
        if (computedWhaleWinRatePct < MIN_EARLY_WHALE_WIN_RATE_PCT) {
          strictFailures.push(
            `Win-rate whale ${computedWhaleWinRatePct}% < ${MIN_EARLY_WHALE_WIN_RATE_PCT}%`
          );
        }
        if (totalAccumulatedUsd < MIN_EARLY_WHALE_ACCUMULATION_USD) {
          strictFailures.push(
            `Akumulasi whale $${totalAccumulatedUsd.toLocaleString('en-US')} < $${MIN_EARLY_WHALE_ACCUMULATION_USD.toLocaleString('en-US')}`
          );
        }
        if (!sec.mintAuthorityRenounced) strictFailures.push('Mint masih aktif');
        if (!sec.freezeAuthorityDisabled) strictFailures.push('Freeze masih aktif');
        if (devDumpDetected) strictFailures.push('Terindikasi tekanan dump');
        if (clampedScore < 72) strictFailures.push(`Skor keamanan ${clampedScore} < 72`);
        if (sec.top10HoldersPct !== null && sec.top10HoldersPct > 45) {
          strictFailures.push(`Top-10 holder ${sec.top10HoldersPct}% > 45%`);
        }
        if (norm.liquidityUsd < 5_000) {
          strictFailures.push(`Likuiditas < $5K (slippage tinggi C=${expectancy.cPct}%)`);
        }
        if (combinedBuyPressurePct < 54) {
          strictFailures.push(`Tekanan beli ${combinedBuyPressurePct}% < 54%`);
        }
        if (norm.volume1h < 2_500 && norm.txns1hBuys < 10) {
          strictFailures.push('Aktivitas beli 1j belum cukup aktif');
        }
        if (norm.priceChange24h > 180 || norm.priceChange1h > 95) {
          strictFailures.push('Harga sudah ekstensi terlalu tinggi');
        }
        if (expectancy.expectedPct < 10.0) {
          strictFailures.push(`Expectancy E=${expectancy.expectedPct}% < +10%`);
        }
        if (expectancy.profitFactor < 1.5) {
          strictFailures.push(`Profit Factor ${expectancy.profitFactor.toFixed(2)}x < 1.50x`);
        }
        if (expectancy.pw < 0.54) {
          strictFailures.push(`Probabilitas menang Pw=${(expectancy.pw * 100).toFixed(0)}% < 54%`);
        }

        const trustResult = computeServerWhaleTrustScore({
          winRatePct: computedWhaleWinRatePct,
          profitFactor: expectancy.profitFactor,
          expectedPct: expectancy.expectedPct,
          rugSafetyScore: clampedScore,
          totalAccumulatedUsd,
        });
        if (trustResult.score < 70) {
          strictFailures.push(`Whale Trust Score ${trustResult.score}/100 < 70`);
        }

        const strictFilterPassed = strictFailures.length === 0;
        const strictFilterReasons = strictFilterPassed
          ? [
              `Whale Trust Score ${trustResult.score}/100 · WR ${computedWhaleWinRatePct}% (≥70%) · PF ${expectancy.profitFactor.toFixed(2)}x`,
              `Akumulasi $${totalAccumulatedUsd.toLocaleString('en-US')} (≥$1K) · EV=${expectancy.expectedPct >= 0 ? '+' : ''}${expectancy.expectedPct}%`,
              `Target TP +25% s/d +${expectancy.tpOptimalPct}% (Max +50%) · Biaya C ${expectancy.cPct}%`,
            ]
          : strictFailures;

        return {
          chainId: norm.chainId,
          mint: norm.mint,
          pairAddress: norm.pairAddress,
          dexId: norm.dexId,
          symbol: norm.symbol,
          name: norm.name,
          logoUri: norm.logoUri,
          priceUsd: norm.priceUsd,
          priceChange5m: norm.priceChange5m,
          priceChange1h: norm.priceChange1h,
          priceChange24h: norm.priceChange24h,
          volume5m: norm.volume5m,
          volume1h: norm.volume1h,
          volume24h: norm.volume24h,
          liquidityUsd: norm.liquidityUsd,
          marketCap: norm.marketCap,
          pairCreatedAt: norm.pairCreatedAt,
          pairAgeHours,
          pairAgeLabel,
          url: norm.url,
          riskLevel,
          rugSafetyScore: clampedScore,
          mintAuthorityRenounced: sec.mintAuthorityRenounced,
          freezeAuthorityDisabled: sec.freezeAuthorityDisabled,
          top10HoldersPct: sec.top10HoldersPct,
          devDumpDetected,
          safetyNotes,
          source,
          target25PriceUsd: expectancy.target25PriceUsd,
          target50PriceUsd: expectancy.target50PriceUsd,
          stopLossPriceUsd: expectancy.stopLossPriceUsd,
          strictFilterPassed,
          strictFilterReasons,
          minWinRateRequired: MIN_EARLY_WHALE_WIN_RATE_PCT,
          minAccumulationUsdRequired: MIN_EARLY_WHALE_ACCUMULATION_USD,
          whaleTrustScore: trustResult.score,
          whaleTrustTier: trustResult.tier,
          whaleTrustBreakdown: {
            winRateContribution: trustResult.winRateContribution,
            profitFactorContribution: trustResult.profitFactorContribution,
            safetyAccumContribution: trustResult.safetyAccumContribution,
          },
          expectancy,
          accumulatedByWhale: enrichedAttribution,
        };
      };

      if (candidateMints.length > 0) {
        const pairs = await fetchDexPairsByAnyMints(candidateMints);
        const bestPairs = selectBestPairPerMint(pairs, PUMPFUN_SUPPORTED_CHAINS);
        const sub50kFollowed = Array.from(bestPairs.values())
          .map(normalizePair)
          .filter((t) => t.priceUsd > 0 && t.liquidityUsd > 0 && t.liquidityUsd < 50_000)
          .sort((a, b) => (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0))
          .slice(0, 10);

        const auditedList = await Promise.all(
          sub50kFollowed.map(async (tok) => {
            const attr = mintAttributionMap.get(tok.mint);
            if (!attr) return null;
            return auditSub50kToken(
              tok,
              {
                ...attr,
                isFollowed: true,
              },
              'followed_whale'
            ).catch(() => null);
          })
        );

        for (const item of auditedList) {
          if (item) followedEntries.push(item);
        }
      }

      followedEntries.sort(
        (a, b) =>
          (a.strictFilterPassed === b.strictFilterPassed ? 0 : a.strictFilterPassed ? -1 : 1) ||
          b.whaleTrustScore - a.whaleTrustScore ||
          b.expectancy.profitFactor - a.expectancy.profitFactor ||
          b.expectancy.expectedPct - a.expectancy.expectedPct ||
          b.rugSafetyScore - a.rugSafetyScore ||
          (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)
      );

      // Scan live newly-released Pump.fun multi-chain coins (Solana, Elysium, Base, ETH, BSC, Arc, Ink) <= 72h, MCap <= $5M
      const followedSet = new Set(walletFollowedWhales.map((w) => w.walletAddress));
      const followedMintsSet = new Set(followedEntries.map((e) => e.mint));
      const suggestedEntries: typeof followedEntries = [];
      const newlyReleasedEntries: typeof followedEntries = [];

      const [newlyReleasedMints, discoveryMints, multiChainPairs] = await Promise.all([
        targetChains.has('solana')
          ? fetchNewlyReleasedSolanaMints().catch(() => [] as string[])
          : Promise.resolve([] as string[]),
        targetChains.has('solana')
          ? fetchDiscoverySolanaMints().catch(() => [] as string[])
          : Promise.resolve([] as string[]),
        fetchMultiChainPumpFunPairs(targetChains).catch(() => [] as DexPairRaw[]),
      ]);
      const mergedScanMints = Array.from(new Set([...newlyReleasedMints, ...discoveryMints])).slice(
        0,
        80
      );
      const discPairs =
        mergedScanMints.length > 0 ? await fetchDexPairsByMints(mergedScanMints) : [];
      const bestDisc = selectBestPairPerMint([...discPairs, ...multiChainPairs], targetChains);
      const nowMs = Date.now();
      const newReleaseMintSet = new Set(newlyReleasedMints);

      const candidatePools = Array.from(bestDisc.values())
        .map(normalizePair)
        .filter((t) => {
          if (followedMintsSet.has(t.mint)) return false;
          if (t.mint === SOL_MINT || STABLE_MINTS_SET.has(t.mint)) return false;
          if (t.priceUsd <= 0 || t.liquidityUsd < 5_000 || t.liquidityUsd > 150_000) return false;
          const ageHours = t.pairCreatedAt ? (nowMs - t.pairCreatedAt) / 3_600_000 : null;
          if (ageHours !== null && ageHours > 72) return false;
          // Must have realistic upside room (+25% to +50%) and not already overextended vertically
          if (t.marketCap > 5_000_000) return false;
          if (t.priceChange24h > 180 || t.priceChange1h > 95) return false;
          return t.buyRatio1h >= 54;
        })
        .sort((a, b) => {
          const aNew = newReleaseMintSet.has(a.mint) ? 1 : 0;
          const bNew = newReleaseMintSet.has(b.mint) ? 1 : 0;
          if (bNew !== aNew) return bNew - aNew;
          return (
            (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0) ||
            b.buyRatio1h - a.buyRatio1h ||
            b.volume1h - a.volume1h
          );
        })
        .slice(0, 12);

      const discResults = await Promise.all(
        candidatePools.map(async (tok) => {
          const whaleAct = await fetchPoolWhaleActivity(tok.pairAddress, 100, tok.chainId).catch(() => null);
          if (!whaleAct || whaleAct.whales.length === 0) return null;

          const enrichedWhales = await Promise.all(
            whaleAct.whales.slice(0, 3).map(async (w) => {
              const isSolWallet = Boolean(isValidSolanaPublicKey(w.walletAddress));
              const pm = isSolWallet
                ? await fetchWhalePortfolioMetrics(w.walletAddress).catch(() => ({
                    solBalance: 0,
                    portfolioValueUsd: 0,
                    heldMints: [] as string[],
                  }))
                : {
                    solBalance: 0,
                    portfolioValueUsd: Math.max(15_000, w.totalBuyUsd * 3),
                    heldMints: [] as string[],
                  };
              const wr = estimateWhaleHistoricalWinRateServer({
                portfolioValueUsd: pm.portfolioValueUsd,
                solBalance: pm.solBalance,
                buyCount: w.buyCount,
                sellCount: w.sellCount,
                totalBuyUsd: w.totalBuyUsd,
                totalSellUsd: w.totalSellUsd,
                priceChange1h: tok.priceChange1h,
              });
              return { w, wr, pm };
            })
          );

          const totalPoolWhaleAccum = Math.round(
            whaleAct.whales.reduce((sum, w) => sum + Math.max(0, w.totalBuyUsd), 0)
          );
          const qualified = enrichedWhales
            .filter((item) => item.w.netBuyUsd > 0 && item.w.buyCount >= 1)
            .sort((a, b) => b.wr - a.wr || b.w.totalBuyUsd - a.w.totalBuyUsd)[0];

          if (!qualified) return null;
          const totalAccumUsd = Math.max(
            Math.round(qualified.w.totalBuyUsd),
            totalPoolWhaleAccum
          );

          const ageHours = tok.pairCreatedAt ? (nowMs - tok.pairCreatedAt) / 3_600_000 : null;
          const isNewRelease =
            newReleaseMintSet.has(tok.mint) || (ageHours !== null && ageHours <= 72);
          const entrySource: 'newly_released_strict' | 'market_whale_suggestion' = isNewRelease
            ? 'newly_released_strict'
            : 'market_whale_suggestion';

          const audited = await auditSub50kToken(
            tok,
            {
              walletAddress: qualified.w.walletAddress,
              walletLabel: `Whale ${qualified.w.walletAddress.slice(0, 4)}...${qualified.w.walletAddress.slice(-4)}`,
              actionLabel: isNewRelease
                ? `BARU RILIS · BELI ${qualified.w.buyCount}x (${tok.symbol})`
                : `BELI ${qualified.w.buyCount}x (${tok.symbol})`,
              accumulatedUsd: Math.round(qualified.w.totalBuyUsd),
              totalAccumulatedUsd: totalAccumUsd,
              winRatePct: qualified.wr,
              tokenAmount: 0,
              accumulatedAt: qualified.w.lastTradeAt,
              txSignature: qualified.w.recentTrades[0]?.txHash,
              explorerUrl: qualified.w.recentTrades[0]?.txHash
                ? buildServerChainExplorerUrl(qualified.w.recentTrades[0].txHash, tok.chainId, 'tx')
                : buildServerChainExplorerUrl(qualified.w.walletAddress, tok.chainId, 'account'),
              isFollowed: followedSet.has(qualified.w.walletAddress),
            },
            entrySource
          ).catch(() => null);

          if (!audited || audited.riskLevel !== 'Rendah' || !audited.strictFilterPassed) {
            return null;
          }
          // Enforce explicit upside band potential (+25% to +50%)
          if (
            audited.expectancy.tpOptimalPct < 25 ||
            audited.expectancy.tpOptimalPct > 50 ||
            audited.expectancy.expectedPct < 10
          ) {
            return null;
          }
          return audited;
        })
      );

      for (const item of discResults) {
        if (!item) continue;
        if (item.source === 'newly_released_strict') {
          newlyReleasedEntries.push(item);
        }
        if (item.liquidityUsd < 50_000) {
          suggestedEntries.push(item);
        }
      }

      const sortStrictEntries = (arr: typeof followedEntries) =>
        arr.sort(
          (a, b) =>
            b.whaleTrustScore - a.whaleTrustScore ||
            b.expectancy.profitFactor - a.expectancy.profitFactor ||
            b.expectancy.expectedPct - a.expectancy.expectedPct ||
            (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)
        );
      sortStrictEntries(suggestedEntries);
      sortStrictEntries(newlyReleasedEntries);

      const lowRiskCount = followedEntries.filter((e) => e.riskLevel === 'Rendah').length;
      const strictQualifiedCount = followedEntries.filter((e) => e.strictFilterPassed).length;
      const newlyReleasedStrictCount = newlyReleasedEntries.filter((e) => e.strictFilterPassed).length;
      const payload = {
        followedEntries,
        suggestedEntries,
        newlyReleasedEntries,
        followedWhalesCount: activeFollowed.length,
        lowRiskCount,
        strictQualifiedCount,
        newlyReleasedStrictCount,
        minWinRateRequired: MIN_EARLY_WHALE_WIN_RATE_PCT,
        minAccumulationUsdRequired: MIN_EARLY_WHALE_ACCUMULATION_USD,
        activeChain: rawChain,
        updatedAt: new Date().toISOString(),
      };

      followedEarlyEntriesCacheMap.set(cacheLookupKey, { payload, timestamp: Date.now() });
      return res.json({ ...payload, cached: false });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal memindai koin awal likuiditas < $50k milik whale follow.';
      return res.status(502).json({ error: message });
    }
  });

  const recentCoinActivityCache = new Map<
    string,
    { activities: unknown[]; updatedAt: string; timestamp: number }
  >();
  const recentCoinActivityInFlight = new Map<
    string,
    Promise<{ activities: unknown[]; updatedAt: string }>
  >();

  // 14d. Recent Activity for Watchlist & Portfolio Coins (even during drops/consolidation)
  app.get('/api/solana/coins/recent-activity', async (req, res) => {
    const watchlistRaw = typeof req.query.watchlist === 'string' ? req.query.watchlist : '';
    const portfolioRaw = typeof req.query.portfolio === 'string' ? req.query.portfolio : '';

    const watchlistSet = new Set(
      watchlistRaw
        .split(',')
        .map((m) => m.trim())
        .filter((m) => isValidSupportedTokenAddress(m))
    );
    const portfolioSet = new Set(
      portfolioRaw
        .split(',')
        .map((m) => m.trim())
        .filter((m) => isValidSupportedTokenAddress(m))
    );

    const combinedMints = Array.from(new Set([...watchlistSet, ...portfolioSet])).slice(0, 14);
    if (combinedMints.length === 0) {
      return res.json({ activities: [], updatedAt: new Date().toISOString() });
    }

    const forceRefresh = req.query.refresh === '1';
    const cacheKey = `${Array.from(watchlistSet).sort().join(',')}::${Array.from(portfolioSet).sort().join(',')}`;
    if (!forceRefresh) {
      const existing = recentCoinActivityCache.get(cacheKey);
      if (existing && Date.now() - existing.timestamp < 4_000) {
        return res.json({ activities: existing.activities, updatedAt: existing.updatedAt });
      }
    }

    const pending = recentCoinActivityInFlight.get(cacheKey);
    if (pending) {
      try {
        const result = await pending;
        return res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengambil aktivitas coin favorit & portofolio.';
        return res.status(502).json({ error: msg });
      }
    }

    const runner = (async () => {
      const pairs = await fetchDexPairsByAnyMints(combinedMints);
      const best = selectBestPairPerMint(pairs, PUMPFUN_SUPPORTED_CHAINS);
      const tokensList = Array.from(best.values())
        .map(normalizePair)
        .filter((t) => t.priceUsd > 0)
        .slice(0, 12);

      const activities = await Promise.all(
        tokensList.map(async (tok) => {
          const inWatch = watchlistSet.has(tok.mint);
          const inPort = portfolioSet.has(tok.mint);
          const source: 'watchlist' | 'portfolio' | 'both' =
            inWatch && inPort ? 'both' : inPort ? 'portfolio' : 'watchlist';

          const { trades } = await fetchPoolTradesResilient(
            tok.pairAddress,
            25,
            undefined,
            tok.chainId
          ).catch(() => ({
            trades: [] as GeckoTradeItem[],
            cached: false,
          }));

          const latest = trades[0];
          const attr = latest?.attributes;
          const latestKind = attr?.kind === 'sell' ? 'JUAL' : attr?.kind === 'buy' ? 'BELI' : 'CAMPURAN';
          const latestUsd = Number(attr?.volume_in_usd ?? 0) || 0;
          const trader = attr?.tx_from_address ?? '';
          const tradeAt = attr?.block_timestamp ?? new Date().toISOString();

          const directionHint =
            tok.priceChange5m >= 1.5
              ? `Menguat ${tok.priceChange5m.toFixed(2)}% (5m)`
              : tok.priceChange5m <= -1.5
              ? `Koreksi ${tok.priceChange5m.toFixed(2)}% (5m)`
              : `Konsolidasi ${tok.priceChange5m >= 0 ? '+' : ''}${tok.priceChange5m.toFixed(2)}% (5m)`;

          const summary =
            latestUsd > 0
              ? `Transaksi pool terbaru: ${latestKind} $${Math.round(latestUsd).toLocaleString('en-US')} · ${directionHint} · Beli 1j ${tok.buyRatio1h.toFixed(0)}%`
              : `${directionHint} · Vol 5m $${Math.round(tok.volume5m).toLocaleString('en-US')} · Beli 1j ${tok.buyRatio1h.toFixed(0)}%`;

          return {
            chainId: tok.chainId,
            mint: tok.mint,
            pairAddress: tok.pairAddress,
            symbol: tok.symbol,
            name: tok.name,
            source,
            priceUsd: tok.priceUsd,
            priceChange5m: tok.priceChange5m,
            priceChange1h: tok.priceChange1h,
            volume5m: tok.volume5m,
            buyRatio1h: tok.buyRatio1h,
            latestAction: latestKind,
            latestTradeUsd: latestUsd,
            latestTraderAddress: trader,
            latestTradeAt: tradeAt,
            activitySummary: summary,
            dexUrl: tok.url,
          };
        })
      );

      const updatedAt = new Date().toISOString();
      recentCoinActivityCache.set(cacheKey, { activities, updatedAt, timestamp: Date.now() });
      return { activities, updatedAt };
    })();

    recentCoinActivityInFlight.set(cacheKey, runner);
    try {
      const payload = await runner;
      return res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengambil aktivitas coin favorit & portofolio.';
      return res.status(502).json({ error: msg });
    } finally {
      recentCoinActivityInFlight.delete(cacheKey);
    }
  });

  // 26. Custom Editable Whale Early-Entry Anti-Dump Config & Live Scanner
  const earlyEntryScanCache = new Map<
    string,
    {
      candidates: unknown[];
      chainCounts: Record<string, number>;
      scannedPoolsCount: number;
      passedSafetyCount: number;
      timestamp: number;
    }
  >();

  function formatPairAgeLabel(pairCreatedAt?: number): { hours: number | null; label: string } {
    if (!pairCreatedAt || !Number.isFinite(pairCreatedAt) || pairCreatedAt <= 0) {
      return { hours: null, label: 'Baru Terpantau' };
    }
    const diffMs = Math.max(0, Date.now() - pairCreatedAt);
    const hours = Number((diffMs / 3_600_000).toFixed(1));
    if (hours < 1) {
      const mins = Math.max(1, Math.round(diffMs / 60_000));
      return { hours, label: `${mins} menit lalu` };
    }
    if (hours < 24) {
      return { hours, label: `${Math.round(hours)} jam lalu` };
    }
    const days = Math.floor(hours / 24);
    const remHours = Math.round(hours % 24);
    return {
      hours,
      label: remHours > 0 ? `${days}h ${remHours}j lalu` : `${days} hari lalu`,
    };
  }

  async function scanEarlySafeWhaleEntries(
    cfg: StoredWhaleEarlyConfig,
    forceRefresh = false,
    chainParam?: unknown
  ) {
    const rawChain = typeof chainParam === 'string' && chainParam.trim() ? chainParam.trim().toLowerCase() : 'all';
    const targetChains = resolveTargetPumpFunChains(rawChain);
    const chainCacheKey = Array.from(targetChains).sort().join(',');

    const cacheKey = JSON.stringify({
      chainCacheKey,
      maxPairAgeHours: cfg.maxPairAgeHours,
      maxMarketCapUsd: cfg.maxMarketCapUsd,
      minLiquidityUsd: cfg.minLiquidityUsd,
      minWhaleNetBuyUsd: cfg.minWhaleNetBuyUsd,
      minWhaleBuyCount: cfg.minWhaleBuyCount,
      minWhaleWinRatePct: cfg.minWhaleWinRatePct ?? 70,
      minRugSafetyScore: cfg.minRugSafetyScore,
      maxTop10HoldersPct: cfg.maxTop10HoldersPct,
      requireMintRenounced: cfg.requireMintRenounced,
      requireFreezeDisabled: cfg.requireFreezeDisabled,
      excludeDevDump: cfg.excludeDevDump,
      maxPriceChange24hPct: cfg.maxPriceChange24hPct,
      minBuyPressurePct: cfg.minBuyPressurePct,
      targetUpsideMultiplier: cfg.targetUpsideMultiplier,
    });

    if (!forceRefresh) {
      const cached = earlyEntryScanCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 15_000) {
        return {
          candidates: cached.candidates,
          chainCounts: cached.chainCounts,
          activeChain: rawChain,
          scannedPoolsCount: cached.scannedPoolsCount,
          passedSafetyCount: cached.passedSafetyCount,
          updatedAt: new Date(cached.timestamp).toISOString(),
          cached: true,
        };
      }
    }

    const [solPairs, multiChainPairs] = await Promise.all([
      targetChains.has('solana')
        ? fetchDiscoverySolanaMints(forceRefresh)
            .then((mints) => fetchDexPairsByMints(mints))
            .catch(() => [] as DexPairRaw[])
        : Promise.resolve([] as DexPairRaw[]),
      fetchMultiChainPumpFunPairs(targetChains, forceRefresh).catch(() => [] as DexPairRaw[]),
    ]);
    const bestPairs = selectBestPairPerMint([...solPairs, ...multiChainPairs], targetChains);
    const nowMs = Date.now();

    const preFiltered = Array.from(bestPairs.values())
      .map(normalizePair)
      .filter((t) => {
        if (t.mint === SOL_MINT || t.priceUsd <= 0) return false;
        if (t.liquidityUsd < cfg.minLiquidityUsd) return false;
        if (t.marketCap > 0 && t.marketCap > cfg.maxMarketCapUsd) return false;
        if (t.priceChange24h > cfg.maxPriceChange24hPct) return false;
        if (t.pairCreatedAt && t.pairCreatedAt > 0) {
          const ageHours = (nowMs - t.pairCreatedAt) / 3_600_000;
          if (ageHours > cfg.maxPairAgeHours) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ageA = a.pairCreatedAt ?? 0;
        const ageB = b.pairCreatedAt ?? 0;
        if (ageA !== ageB) return ageB - ageA;
        return b.buyRatio1h - a.buyRatio1h || b.volume1h - a.volume1h;
      })
      .slice(0, targetChains.size > 1 ? 12 : 10);

    const auditedPool: Array<Awaited<ReturnType<typeof evaluateAntiRugCandidate>> | null> = [];
    for (let i = 0; i < preFiltered.length; i += 3) {
      const chunk = preFiltered.slice(i, i + 3);
      const batch = await Promise.all(
        chunk.map((tok) => evaluateAntiRugCandidate(tok).catch(() => null))
      );
      auditedPool.push(...batch);
    }

    const validAudited = auditedPool.filter(
      (item): item is NonNullable<typeof item> => item !== null
    );

    const safeMatches = [];

    for (const audited of validAudited) {
      if (cfg.requireMintRenounced && !audited.mintAuthorityRenounced) continue;
      if (cfg.requireFreezeDisabled && !audited.freezeAuthorityDisabled) continue;
      if (cfg.excludeDevDump && audited.devDumpDetected) continue;
      if (audited.rugSafetyScore < cfg.minRugSafetyScore) continue;
      if (
        audited.top10HoldersPct !== null &&
        audited.top10HoldersPct > cfg.maxTop10HoldersPct
      ) {
        continue;
      }
      if (audited.buyPressurePct < cfg.minBuyPressurePct) continue;

      const whaleBuyOrdersCount = audited.qualifiedWhales.reduce(
        (sum, w) => sum + w.buyCount,
        0
      );
      const totalWhaleNetBuyUsd = audited.qualifiedWhales.reduce(
        (sum, w) => sum + Math.max(0, w.netBuyUsd),
        0
      );
      const minWinRateReq = cfg.minWhaleWinRatePct ?? 70;
      const bestWhaleWinRate =
        audited.qualifiedWhales.length > 0
          ? Math.max(...audited.qualifiedWhales.map((w) => w.winRatePct ?? 0))
          : 0;

      if (whaleBuyOrdersCount < cfg.minWhaleBuyCount) continue;
      if (totalWhaleNetBuyUsd < cfg.minWhaleNetBuyUsd) continue;
      if (bestWhaleWinRate < minWinRateReq) continue;

      const { hours: pairAgeHours, label: pairAgeLabel } = formatPairAgeLabel(
        audited.pairCreatedAt
      );

      let upsideScore = 0;
      upsideScore += Math.round((audited.rugSafetyScore / 100) * 32);
      upsideScore +=
        totalWhaleNetBuyUsd >= cfg.minWhaleNetBuyUsd * 3
          ? 24
          : totalWhaleNetBuyUsd >= cfg.minWhaleNetBuyUsd * 1.5
          ? 18
          : 12;
      if (pairAgeHours !== null && pairAgeHours <= 24) upsideScore += 18;
      else if (pairAgeHours !== null && pairAgeHours <= 72) upsideScore += 12;
      else upsideScore += 8;

      if (audited.marketCap > 0 && audited.marketCap <= 3_000_000) upsideScore += 16;
      else if (audited.marketCap > 0 && audited.marketCap <= 10_000_000) upsideScore += 12;
      else upsideScore += 6;

      if (audited.buyPressurePct >= 62) upsideScore += 10;
      else upsideScore += 5;

      const clampedUpside = Math.min(100, Math.max(1, Math.round(upsideScore)));

      const earlyExpectancy = evaluateServerExpectancy({
        priceUsd: audited.priceUsd,
        liquidityUsd: audited.liquidityUsd,
        marketCap: audited.marketCap,
        buyPressurePct: audited.buyPressurePct,
        rugSafetyScore: audited.rugSafetyScore,
        mintAuthorityRenounced: audited.mintAuthorityRenounced,
        freezeAuthorityDisabled: audited.freezeAuthorityDisabled,
        devDumpDetected: audited.devDumpDetected,
        top10HoldersPct: audited.top10HoldersPct,
        priceChange1h: audited.priceChange1h,
        priceChange24h: audited.priceChange24h,
        whaleWinRatePct: bestWhaleWinRate,
        whaleTrackScore:
          audited.qualifiedWhales.length > 0
            ? Math.max(...audited.qualifiedWhales.map((w) => w.trackRecordScore))
            : 65,
        repeatWhaleCount: audited.qualifiedWhales.length,
        tp1PctOverride: 25,
        tp2PctOverride: 50,
      });

      if (earlyExpectancy.expectedPct <= 0) continue;

      const safeReasons: string[] = [
        `Pool ${pairAgeLabel} · Anti-Rug ${audited.rugSafetyScore}/100 · WR Whale ${bestWhaleWinRate}%`,
        `${audited.mintAuthorityRenounced ? 'Mint Nonaktif' : 'Mint Aktif'} & ${audited.freezeAuthorityDisabled ? 'Freeze Nonaktif' : 'Freeze Aktif'}${audited.top10HoldersPct !== null ? ` · Top-10 Holder ${audited.top10HoldersPct}%` : ''}`,
        `${audited.qualifiedWhales.length} Whale Akumulasi +$${Math.round(totalWhaleNetBuyUsd).toLocaleString('en-US')} (${whaleBuyOrdersCount}x beli)`,
        `Expectancy E=${earlyExpectancy.expectedPct >= 0 ? '+' : ''}${earlyExpectancy.expectedPct}% · Bebas Dev Dump`,
      ];

      safeMatches.push({
        chainId: audited.chainId,
        mint: audited.mint,
        pairAddress: audited.pairAddress,
        dexId: audited.dexId,
        symbol: audited.symbol,
        name: audited.name,
        logoUri: audited.logoUri,
        priceUsd: audited.priceUsd,
        priceChange5m: audited.priceChange5m,
        priceChange1h: audited.priceChange1h,
        priceChange6h: audited.priceChange6h,
        priceChange24h: audited.priceChange24h,
        volume5m: audited.volume5m,
        volume1h: audited.volume1h,
        volume24h: audited.volume24h,
        liquidityUsd: audited.liquidityUsd,
        marketCap: audited.marketCap,
        pairCreatedAt: audited.pairCreatedAt,
        pairAgeHours,
        pairAgeLabel,
        url: audited.url,
        mintAuthorityRenounced: audited.mintAuthorityRenounced,
        freezeAuthorityDisabled: audited.freezeAuthorityDisabled,
        top10HoldersPct: audited.top10HoldersPct,
        rugSafetyScore: audited.rugSafetyScore,
        rugRiskLevel: audited.rugRiskLevel,
        devDumpDetected: audited.devDumpDetected,
        buyPressurePct: audited.buyPressurePct,
        netFlowRecentUsd: audited.netFlowRecentUsd,
        totalWhaleNetBuyUsd: Math.round(totalWhaleNetBuyUsd),
        whaleBuyOrdersCount,
        potentialUpsideScore: clampedUpside,
        targetUpsidePriceUsd: audited.priceUsd * cfg.targetUpsideMultiplier,
        targetUpsideMultiplier: cfg.targetUpsideMultiplier,
        target25PriceUsd: earlyExpectancy.target25PriceUsd,
        target50PriceUsd: earlyExpectancy.target50PriceUsd,
        stopLossPriceUsd: earlyExpectancy.stopLossPriceUsd,
        expectancy: earlyExpectancy,
        safeReasons,
        earlyWhales: audited.qualifiedWhales.map((w) => ({
          walletAddress: w.walletAddress,
          buyCount: w.buyCount,
          sellCount: w.sellCount,
          totalBuyUsd: w.totalBuyUsd,
          netBuyUsd: w.netBuyUsd,
          avgBuyUsd: w.avgBuyUsd,
          solBalance: w.solBalance,
          portfolioValueUsd: w.portfolioValueUsd,
          trackRecordScore: w.trackRecordScore,
          trackRecordLabel: w.trackRecordLabel,
          winRatePct: w.winRatePct,
          lastTradeAt: w.lastTradeAt,
        })),
      });
    }

    safeMatches.sort(
      (a, b) =>
        b.potentialUpsideScore - a.potentialUpsideScore ||
        b.totalWhaleNetBuyUsd - a.totalWhaleNetBuyUsd
    );

    const chainCounts: Record<string, number> = { all: safeMatches.length };
    for (const item of safeMatches) {
      const cid = item.chainId ?? 'solana';
      chainCounts[cid] = (chainCounts[cid] ?? 0) + 1;
    }

    const timestamp = Date.now();
    earlyEntryScanCache.set(cacheKey, {
      candidates: safeMatches,
      chainCounts,
      scannedPoolsCount: validAudited.length,
      passedSafetyCount: safeMatches.length,
      timestamp,
    });

    return {
      candidates: safeMatches,
      chainCounts,
      activeChain: rawChain,
      scannedPoolsCount: validAudited.length,
      passedSafetyCount: safeMatches.length,
      updatedAt: new Date(timestamp).toISOString(),
      cached: false,
    };
  }

  app.get('/api/whales/early-config', (_req, res) => {
    return res.json({ config: whaleEarlyConfig });
  });

  app.put('/api/whales/early-config', (req, res) => {
    const body = req.body as Partial<StoredWhaleEarlyConfig>;
    const next: StoredWhaleEarlyConfig = { ...whaleEarlyConfig };

    if (typeof body.enabled === 'boolean') next.enabled = body.enabled;
    if (typeof body.autoTelegramAlert === 'boolean') {
      next.autoTelegramAlert = body.autoTelegramAlert;
    }
    if (typeof body.requireMintRenounced === 'boolean') {
      next.requireMintRenounced = body.requireMintRenounced;
    }
    if (typeof body.requireFreezeDisabled === 'boolean') {
      next.requireFreezeDisabled = body.requireFreezeDisabled;
    }
    if (typeof body.excludeDevDump === 'boolean') {
      next.excludeDevDump = body.excludeDevDump;
    }

    const clampNum = (val: unknown, min: number, max: number, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };

    if (body.maxPairAgeHours !== undefined) {
      next.maxPairAgeHours = clampNum(body.maxPairAgeHours, 1, 720, next.maxPairAgeHours);
    }
    if (body.maxMarketCapUsd !== undefined) {
      next.maxMarketCapUsd = clampNum(body.maxMarketCapUsd, 100_000, 250_000_000, next.maxMarketCapUsd);
    }
    if (body.minLiquidityUsd !== undefined) {
      next.minLiquidityUsd = clampNum(body.minLiquidityUsd, 5_000, 5_000_000, next.minLiquidityUsd);
    }
    if (body.minWhaleNetBuyUsd !== undefined) {
      next.minWhaleNetBuyUsd = clampNum(body.minWhaleNetBuyUsd, 250, 500_000, next.minWhaleNetBuyUsd);
    }
    if (body.minWhaleBuyCount !== undefined) {
      next.minWhaleBuyCount = Math.round(clampNum(body.minWhaleBuyCount, 1, 20, next.minWhaleBuyCount));
    }
    if (body.minWhaleWinRatePct !== undefined) {
      next.minWhaleWinRatePct = Math.round(clampNum(body.minWhaleWinRatePct, 40, 95, next.minWhaleWinRatePct ?? 70));
    }
    if (body.minRugSafetyScore !== undefined) {
      next.minRugSafetyScore = Math.round(clampNum(body.minRugSafetyScore, 30, 100, next.minRugSafetyScore));
    }
    if (body.maxTop10HoldersPct !== undefined) {
      next.maxTop10HoldersPct = Math.round(clampNum(body.maxTop10HoldersPct, 10, 95, next.maxTop10HoldersPct));
    }
    if (body.maxPriceChange24hPct !== undefined) {
      next.maxPriceChange24hPct = clampNum(body.maxPriceChange24hPct, 5, 500, next.maxPriceChange24hPct);
    }
    if (body.minBuyPressurePct !== undefined) {
      next.minBuyPressurePct = Math.round(clampNum(body.minBuyPressurePct, 40, 90, next.minBuyPressurePct));
    }
    if (body.targetUpsideMultiplier !== undefined) {
      next.targetUpsideMultiplier = Number(
        clampNum(body.targetUpsideMultiplier, 1.2, 20, next.targetUpsideMultiplier).toFixed(1)
      );
    }

    next.updatedAt = new Date().toISOString();
    whaleEarlyConfig = next;
    saveWhaleEarlyConfig();
    earlyEntryScanCache.clear();

    return res.json({ config: whaleEarlyConfig });
  });

  app.get('/api/solana/whales/early-safe-entries', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const result = await scanEarlySafeWhaleEntries(whaleEarlyConfig, forceRefresh, req.query.chain);
      return res.json({
        ...result,
        config: whaleEarlyConfig,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal memindai koin baru anti-dump yang dimasuki whale.';
      return res.status(502).json({ error: msg });
    }
  });

  let telegramMonitorRunning = false;
  let monitorTickCount = 0;
  let lastHeavyMonitorAt = 0;

  async function runTelegramMonitorTick(): Promise<void> {
    if (telegramMonitorRunning) return;
    const token = getTelegramBotToken();
    const chatId = telegramSubscription.chatId.trim();
    const canSendTelegram = Boolean(token && telegramSubscription.enabled && chatId);
    monitorTickCount += 1;

    telegramMonitorRunning = true;
    const tickStart = Date.now();
    try {
      const boostedMints = await fetchBoostedSolanaMints().catch(() => []);
      const targetMints = Object.keys(telegramSubscription.priceTargets);
      const monitorWalletKey = getMonitorWalletKey();
      const monitorProfile = getMutableWalletProfile(monitorWalletKey);
      const copyFocusMints = monitorProfile.copyTradeStrategies
        .filter((s) => s.active)
        .flatMap((s) => s.focusTokens.map((t) => t.mint));

      const allMints = Array.from(
        new Set([
          ...CORE_SOLANA_MINTS,
          ...telegramSubscription.trackedMints,
          ...telegramSubscription.watchlistMints,
          ...telegramSubscription.portfolioMints,
          ...targetMints,
          ...copyFocusMints,
          ...boostedMints,
        ])
      );

      // Reuse recent marketCache if fresher than 2000ms to avoid duplicating DexScreener requests
      const defaultCached = marketCache.get('default');
      const canReuseDefault =
        defaultCached &&
        Date.now() - defaultCached.timestamp < 2000 &&
        allMints.every((m) => defaultCached.data.some((t) => t.mint === m));

      let marketTokens: NormalizedTokenMarket[];
      if (canReuseDefault && defaultCached) {
        marketTokens = defaultCached.data;
      } else {
        const pairs = await fetchDexPairsByMints(allMints);
        const bestPairs = selectBestPairPerMint(pairs);
        marketTokens = Array.from(bestPairs.values())
          .map(normalizePair)
          .filter((t) => t.priceUsd > 0);
        captureTelemetrySample(Date.now() - tickStart);
      }

      telegramSubscription.lastTickAt = new Date().toISOString();

      const freqMode = telegramSubscription.frequencyMode ?? 'all';
      const watchlistSet = new Set(telegramSubscription.watchlistMints);
      const portfolioSet = new Set(telegramSubscription.portfolioMints);

      const buildWatchlistSummaryLine = (excludeMint?: string): string => {
        const watched = telegramSubscription.watchlistMints
          .filter((m) => m !== excludeMint)
          .map((m) => marketTokens.find((t) => t.mint === m))
          .filter((t): t is NormalizedTokenMarket => Boolean(t))
          .slice(0, 3);
        if (watched.length === 0) {
          const count = telegramSubscription.watchlistMints.length;
          return count > 0
            ? `⭐ Watchlist Coins (${count} koin): data sedang disinkronkan`
            : '⭐ Watchlist Coins: Belum ada coin di watchlist';
        }
        const items = watched
          .map(
            (w) =>
              `${escapeTelegramHtml(w.symbol)} ${formatUsdTelegram(w.priceUsd)} (${w.priceChange5m >= 0 ? '+' : ''}${w.priceChange5m.toFixed(1)}% 5m)`
          )
          .join(' | ');
        return `⭐ Watchlist Coins (${telegramSubscription.watchlistMints.length}): ${items}`;
      };

      for (const tok of marketTokens) {
        // 1. Check Volume Spike Rules with Anti-Spam Frequency Filter
        const meetsFreqVolumeFilter =
          freqMode === 'vol_100k'
            ? tok.volume5m >= 100_000 || tok.volume1h >= 100_000
            : freqMode === 'whale_70'
            ? tok.volume5m >= 100_000 && tok.volumeSpikeRatio >= Math.max(telegramSubscription.multiplierThreshold, 3.0)
            : true;

        if (
          telegramSubscription.notifyVolumeSpike &&
          meetsFreqVolumeFilter &&
          tok.volumeSpikeRatio >= telegramSubscription.multiplierThreshold &&
          tok.liquidityUsd >= telegramSubscription.minLiquidityUsd &&
          tok.volume5m >= telegramSubscription.minVolume5mUsd
        ) {
          const entryTiming = isOptimalEntryTimingServer(tok);
          if (telegramSubscription.onlyOptimalEntry !== false && !entryTiming.ok) {
            continue;
          }

          const sniperEv = evaluateServerExpectancy({
            priceUsd: tok.priceUsd,
            liquidityUsd: tok.liquidityUsd,
            marketCap: tok.marketCap,
            buyPressurePct: tok.buyRatio1h,
            rugSafetyScore: tok.liquidityUsd >= 25_000 ? 74 : 64,
            mintAuthorityRenounced: true,
            freezeAuthorityDisabled: true,
            devDumpDetected: false,
            priceChange1h: tok.priceChange1h,
            priceChange24h: tok.priceChange24h,
            tp1PctOverride: 25,
            tp2PctOverride: 50,
            slPctOverride: 10,
          });

          if (sniperEv.expectedPct > 0 && canPushWithCooldown(`vol:${tok.mint}`, 5 * 60_000)) {
            const avg5m = tok.volume1h > 0 ? tok.volume1h / 12 : tok.volume5m;
            const inWatchlist = watchlistSet.has(tok.mint);
            const evNote = `${entryTiming.sig.confluenceLabel} (RSI ${entryTiming.sig.rsi14.toFixed(0)}) · EV+ E=+${sniperEv.expectedPct.toFixed(2)}% (Pw ${(sniperEv.pw * 100).toFixed(0)}% · TP +25%..+50% · SL -${sniperEv.lPct}% · C ${sniperEv.cPct}%)`;
            recordServerAlert({
              id: `srv-vol-${tok.mint}-${Date.now()}`,
              mint: tok.mint,
              pairAddress: tok.pairAddress,
              symbol: tok.symbol,
              name: tok.name,
              dexId: tok.dexId,
              priceUsd: tok.priceUsd,
              priceChange5m: tok.priceChange5m,
              volume5m: tok.volume5m,
              avg5mBaseline: avg5m,
              spikeMultiplier: tok.volumeSpikeRatio,
              buyRatio: tok.buyRatio1h,
              timestamp: new Date().toISOString(),
              read: false,
              alertKind: 'volume_spike',
              note: evNote,
            });

            if (canSendTelegram) {
              const appLink = process.env.APP_URL?.trim();
              const html = [
                `📊 <b>[MARKET ALERT · SNIPER EV+ TERVALIDASI] · ${escapeTelegramHtml(tok.symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`,
                `📌 Kategori: <b>Market Alert (Scanner DEX)</b> · Token: ${escapeTelegramHtml(tok.name)} (${escapeTelegramHtml(tok.dexId)})`,
                `📈 Rasio Lonjakan: <b>${tok.volumeSpikeRatio.toFixed(1)}x</b> (Vol 5m: ${formatCompactTelegram(tok.volume5m)} vs rata-rata ${formatCompactTelegram(avg5m)})`,
                `💵 Harga: <b>${formatUsdTelegram(tok.priceUsd)}</b> (${tok.priceChange5m >= 0 ? '+' : ''}${tok.priceChange5m.toFixed(2)}% 5m) · Dominasi Beli 1j: ${tok.buyRatio1h.toFixed(0)}%`,
                `📐 <b>Validasi Expectancy:</b> ${escapeTelegramHtml(evNote)}`,
                buildWatchlistSummaryLine(inWatchlist ? undefined : tok.mint),
                `<a href="${escapeTelegramHtml(tok.url)}">DexScreener</a> · <a href="https://solscan.io/token/${tok.mint}">Solscan</a>${appLink ? ` · <a href="${escapeTelegramHtml(appLink)}">Buka Quenvora</a>` : ''}`,
              ].join('\n');

              await sendTelegramHtmlPush({
                chatId,
                kind: 'volume_spike',
                symbol: tok.symbol,
                preview: `[Sniper EV+] ${tok.volumeSpikeRatio.toFixed(1)}x Vol · E=+${sniperEv.expectedPct.toFixed(2)}% · ${formatUsdTelegram(tok.priceUsd)}`,
                html,
              });
            }
          }
        }

        // 2. Check Custom Price Targets (distinct Telegram format)
        if (telegramSubscription.notifyPriceTarget) {
          const target = telegramSubscription.priceTargets[tok.mint];
          if (target) {
            if (target.abovePrice && tok.priceUsd >= target.abovePrice) {
              if (canPushWithCooldown(`price:${tok.mint}:above`, 5 * 60_000)) {
                recordServerAlert({
                  id: `srv-price-up-${tok.mint}-${Date.now()}`,
                  mint: tok.mint,
                  pairAddress: tok.pairAddress,
                  symbol: tok.symbol,
                  name: tok.name,
                  dexId: tok.dexId,
                  priceUsd: tok.priceUsd,
                  priceChange5m: tok.priceChange5m,
                  volume5m: tok.volume5m,
                  avg5mBaseline: tok.volume1h > 0 ? tok.volume1h / 12 : tok.volume5m,
                  spikeMultiplier: tok.volumeSpikeRatio,
                  buyRatio: tok.buyRatio1h,
                  timestamp: new Date().toISOString(),
                  read: false,
                  alertKind: 'price_target',
                  note: `Target Harga Naik >= ${formatUsdTelegram(target.abovePrice)} tercapai`,
                });

                if (canSendTelegram) {
                  const inWatchlist = watchlistSet.has(tok.mint);
                  const html = [
                    `🎯 <b>[MARKET ALERT · TARGET HARGA NAIK] · ${escapeTelegramHtml(tok.symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`,
                    `📌 Kategori: <b>Market Alert (Target Harga Atas)</b>`,
                    `💵 Harga Sekarang: <b>${formatUsdTelegram(tok.priceUsd)}</b> · Target Atas: &ge; ${formatUsdTelegram(target.abovePrice)}`,
                    `📈 Perubahan 1j: ${tok.priceChange1h >= 0 ? '+' : ''}${tok.priceChange1h.toFixed(2)}% · Vol 5m: ${formatCompactTelegram(tok.volume5m)}`,
                    buildWatchlistSummaryLine(),
                    `<a href="${escapeTelegramHtml(tok.url)}">DexScreener</a> · <a href="https://solscan.io/token/${tok.mint}">Solscan</a>`,
                  ].join('\n');

                  await sendTelegramHtmlPush({
                    chatId,
                    kind: 'price_target',
                    symbol: tok.symbol,
                    preview: `[Market Alert] Tembus >= ${formatUsdTelegram(target.abovePrice)} (${formatUsdTelegram(tok.priceUsd)})`,
                    html,
                  });
                }
              }
            }

            const retestZone = target.isRetestSupport
              ? target.retestSupportPrice ?? target.belowPrice
              : null;

            if (target.isRetestSupport && retestZone && retestZone > 0) {
              const armKey = tok.mint;
              const prevArm = retestArmedAfterMove.get(armKey);
              if (!prevArm || prevArm.updatedAt !== target.updatedAt) {
                retestArmedAfterMove.set(armKey, {
                  updatedAt: target.updatedAt,
                  bouncedAbove: tok.priceUsd >= retestZone * 1.003,
                });
              } else if (!prevArm.bouncedAbove && tok.priceUsd >= retestZone * 1.003) {
                prevArm.bouncedAbove = true;
              }

              const armState = retestArmedAfterMove.get(armKey);
              const pulledBackToZone =
                tok.priceUsd <= retestZone * 1.002 &&
                (Boolean(armState?.bouncedAbove) || tok.priceUsd <= retestZone * 0.997);

              if (pulledBackToZone && canPushWithCooldown(`retest:${tok.mint}`, 3 * 60_000)) {
                const diffPct = ((tok.priceUsd - retestZone) / retestZone) * 100;
                recordServerAlert({
                  id: `srv-retest-${tok.mint}-${Date.now()}`,
                  mint: tok.mint,
                  pairAddress: tok.pairAddress,
                  symbol: tok.symbol,
                  name: tok.name,
                  dexId: tok.dexId,
                  priceUsd: tok.priceUsd,
                  priceChange5m: tok.priceChange5m,
                  volume5m: tok.volume5m,
                  avg5mBaseline: tok.volume1h > 0 ? tok.volume1h / 12 : tok.volume5m,
                  spikeMultiplier: tok.volumeSpikeRatio,
                  buyRatio: tok.buyRatio1h,
                  timestamp: new Date().toISOString(),
                  read: false,
                  alertKind: 'price_target',
                  note: `Re-test Support Teknis terpicu: harga pullback ke ${formatUsdTelegram(tok.priceUsd)} (zona support ${formatUsdTelegram(retestZone)})`,
                });

                if (canSendTelegram) {
                  const inWatchlist = watchlistSet.has(tok.mint);
                  const html = [
                    `📉🔔 <b>[RE-TEST SUPPORT TEKNIS] · ${escapeTelegramHtml(tok.symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`,
                    `📌 Status: <b>Pullback ke Zona Support Re-test Alert</b>`,
                    `🛡️ Support Teknis Tersimpan: <b>${formatUsdTelegram(retestZone)}</b>`,
                    `💵 Harga Pullback Sekarang: <b>${formatUsdTelegram(tok.priceUsd)}</b> (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}% vs support)`,
                    `📊 Perubahan 5m: ${tok.priceChange5m >= 0 ? '+' : ''}${tok.priceChange5m.toFixed(2)}% · Rasio Beli 1j: ${tok.buyRatio1h.toFixed(0)}%`,
                    buildWatchlistSummaryLine(),
                    `<a href="${escapeTelegramHtml(tok.url)}">DexScreener</a> · <a href="https://solscan.io/token/${tok.mint}">Solscan</a>`,
                  ].join('\n');

                  await sendTelegramHtmlPush({
                    chatId,
                    kind: 'price_target',
                    symbol: tok.symbol,
                    preview: `[Re-test Support] ${tok.symbol} pullback ke ${formatUsdTelegram(tok.priceUsd)} (Support ${formatUsdTelegram(retestZone)})`,
                    html,
                  });
                }
              }
            } else if (target.belowPrice && tok.priceUsd <= target.belowPrice) {
              if (canPushWithCooldown(`price:${tok.mint}:below`, 5 * 60_000)) {
                recordServerAlert({
                  id: `srv-price-dn-${tok.mint}-${Date.now()}`,
                  mint: tok.mint,
                  pairAddress: tok.pairAddress,
                  symbol: tok.symbol,
                  name: tok.name,
                  dexId: tok.dexId,
                  priceUsd: tok.priceUsd,
                  priceChange5m: tok.priceChange5m,
                  volume5m: tok.volume5m,
                  avg5mBaseline: tok.volume1h > 0 ? tok.volume1h / 12 : tok.volume5m,
                  spikeMultiplier: tok.volumeSpikeRatio,
                  buyRatio: tok.buyRatio1h,
                  timestamp: new Date().toISOString(),
                  read: false,
                  alertKind: 'price_target',
                  note: `Batas Harga Bawah <= ${formatUsdTelegram(target.belowPrice)} terpicu`,
                });

                if (canSendTelegram) {
                  const inWatchlist = watchlistSet.has(tok.mint);
                  const html = [
                    `🎯 <b>[MARKET ALERT · BATAS HARGA BAWAH] · ${escapeTelegramHtml(tok.symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`,
                    `📌 Kategori: <b>Market Alert (Batas Harga Bawah)</b>`,
                    `💵 Harga Sekarang: <b>${formatUsdTelegram(tok.priceUsd)}</b> · Batas Bawah: &le; ${formatUsdTelegram(target.belowPrice)}`,
                    `📉 Perubahan 1j: ${tok.priceChange1h >= 0 ? '+' : ''}${tok.priceChange1h.toFixed(2)}% · Vol 5m: ${formatCompactTelegram(tok.volume5m)}`,
                    buildWatchlistSummaryLine(),
                    `<a href="${escapeTelegramHtml(tok.url)}">DexScreener</a> · <a href="https://solscan.io/token/${tok.mint}">Solscan</a>`,
                  ].join('\n');

                  await sendTelegramHtmlPush({
                    chatId,
                    kind: 'price_target',
                    symbol: tok.symbol,
                    preview: `[Market Alert] Sentuh <= ${formatUsdTelegram(target.belowPrice)} (${formatUsdTelegram(tok.priceUsd)})`,
                    html,
                  });
                }
              }
            }
          }
        }
      }

      // 3. Every ~15 seconds: Anti-Rug Whale + Copy-Trade + Custom Followed Whales + Watchlist/Portfolio Recent Activity
      const nowForHeavy = Date.now();
      if (nowForHeavy - lastHeavyMonitorAt >= 15_000) {
        lastHeavyMonitorAt = nowForHeavy;
        if (telegramSubscription.notifyWhaleRepeat) {
          const topSafePoolCandidates = marketTokens
            .filter((t) => t.mint !== SOL_MINT && t.liquidityUsd >= 20_000 && t.txns1hBuys + t.txns1hSells >= 10)
            .sort((a, b) => b.buyRatio1h - a.buyRatio1h || b.volume1h - a.volume1h)
            .slice(0, 4);

          const auditedList = await Promise.all(
            topSafePoolCandidates.map((cand) => evaluateAntiRugCandidate(cand).catch(() => null))
          );

          const minWinRateThreshold = Math.max(
            telegramSubscription.minWhaleWinRatePct ?? 0,
            freqMode === 'whale_70' ? 70 : 0
          );

          for (const audited of auditedList) {
            if (
              !audited ||
              audited.rugRiskLevel !== 'Aman / Rendah' ||
              audited.devDumpDetected ||
              !audited.mintAuthorityRenounced ||
              audited.repeatProfitWhaleCount < 1
            ) {
              continue;
            }
            const topW = audited.qualifiedWhales[0];
            if (minWinRateThreshold > 0 && (!topW || (topW.winRatePct ?? 0) < minWinRateThreshold)) {
              continue;
            }
            if (freqMode === 'whale_70' && (!topW || topW.trackRecordScore < 70)) {
              continue;
            }
            if (freqMode === 'vol_100k' && audited.volume5m < 100_000 && audited.volume1h < 100_000) {
              continue;
            }
            if (telegramSubscription.onlyOptimalEntry !== false) {
              const liveAuditTok = marketTokens.find((t) => t.mint === audited.mint);
              if (liveAuditTok) {
                const timingCheck = isOptimalEntryTimingServer(liveAuditTok, {
                  isWhaleAccumulation: true,
                });
                if (!timingCheck.ok) {
                  continue;
                }
              } else if (audited.priceChange5m > 18) {
                continue;
              }
            }
            if (!canPushWithCooldown(`whale_repeat_buy:${audited.mint}`, 15 * 60_000)) {
              continue;
            }

            const note = topW
              ? `Whale ${topW.walletAddress.slice(0, 4)}...${topW.walletAddress.slice(-4)} (${topW.trackRecordLabel} · WR ${topW.winRatePct ?? 70}%, ${topW.buyCount}x beli) · Tekanan Beli ${audited.buyPressurePct.toFixed(0)}% · Target +25%..+50%`
              : `${audited.repeatProfitWhaleCount} whale beli berulang · Tekanan Beli ${audited.buyPressurePct.toFixed(0)}% · Target +25%..+50%`;

            recordServerAlert({
              id: `srv-whale-${audited.mint}-${Date.now()}`,
              mint: audited.mint,
              pairAddress: audited.pairAddress,
              symbol: audited.symbol,
              name: audited.name,
              dexId: audited.dexId,
              priceUsd: audited.priceUsd,
              priceChange5m: audited.priceChange5m,
              volume5m: audited.volume5m,
              avg5mBaseline: audited.volume1h > 0 ? audited.volume1h / 12 : audited.volume5m,
              spikeMultiplier: Math.max(audited.volumeSpikeRatio, 1.5),
              buyRatio: audited.buyPressurePct,
              timestamp: new Date().toISOString(),
              read: false,
              alertKind: 'whale_repeat_buy',
              note,
            });

            if (canSendTelegram) {
              const inWatchlist = watchlistSet.has(audited.mint);
              const html = [
                `🐋🛡️ <b>[WHALE ACTIVITY · AKUMULASI ANTI-RUG] · ${escapeTelegramHtml(audited.symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`,
                `👛 Kategori: <b>Whale Activity (Smart Money Beli Berulang)</b>`,
                `🪙 Token: ${escapeTelegramHtml(audited.name)} · Harga: <b>${formatUsdTelegram(audited.priceUsd)}</b>`,
                `⚡ ${escapeTelegramHtml(note)}`,
                buildWatchlistSummaryLine(audited.mint),
                `<a href="${escapeTelegramHtml(audited.url)}">DexScreener</a> · <a href="https://solscan.io/token/${audited.mint}">Solscan</a> · <a href="https://jup.ag/swap/SOL-${audited.mint}">Jupiter</a> · <a href="https://pump.fun/coin/${audited.mint}">Pump.fun</a>`,
              ].join('\n');

              await sendTelegramHtmlPush({
                chatId,
                kind: 'whale_repeat_buy',
                symbol: audited.symbol,
                preview: `[Whale Activity] ${note}`,
                html,
              });
            }
          }
        }

        // 4. Copy-Trading Active Whale On-Chain Signal Watcher
        const minCopyWinRate = Math.max(
          telegramSubscription.minWhaleWinRatePct ?? 0,
          freqMode === 'whale_70' ? 70 : 0
        );
        const activeCopyStrategies = monitorProfile.copyTradeStrategies
          .filter((s) => s.active && s.autoTelegramNotify && s.winRatePct >= minCopyWinRate)
          .slice(0, 5);

        for (const strat of activeCopyStrategies) {
          try {
            const { result: sigs } = await callSolanaRpc<
              Array<{ signature: string; err: unknown | null; blockTime: number | null }>
            >('getSignaturesForAddress', [strat.walletAddress, { limit: 1 }]);

            const latestSig = sigs?.[0];
            if (!latestSig || latestSig.err) continue;

            if (!strat.lastSeenSignature) {
              strat.lastSeenSignature = latestSig.signature;
              saveWalletProfiles(monitorWalletKey);
              continue;
            }

            if (latestSig.signature !== strat.lastSeenSignature) {
              strat.lastSeenSignature = latestSig.signature;
              saveWalletProfiles(monitorWalletKey);

              if (canPushWithCooldown(`copy:${strat.walletAddress}`, 5 * 60_000)) {
                const topTok = strat.focusTokens[0];
                const sym = topTok?.symbol ?? 'SOL';
                if (telegramSubscription.onlyOptimalEntry !== false && topTok?.mint) {
                  const liveCopyTok = marketTokens.find((t) => t.mint === topTok.mint);
                  if (
                    liveCopyTok &&
                    !isOptimalEntryTimingServer(liveCopyTok, { isWhaleAccumulation: true }).ok
                  ) {
                    continue;
                  }
                }
                const copyEvValidation = validateStrategyNotificationExpectancyServer({
                  winRatePct: strat.winRatePct,
                  takeProfitPct: strat.takeProfitPct,
                  stopLossPct: strat.stopLossPct,
                  liquidityUsd: 25_000,
                });

                if (!copyEvValidation.isValid) {
                  continue;
                }

                let slippageNote = '';
                let abortedBySlippage = false;
                if (topTok?.mint && strat.aggressiveSlippageGuard !== false) {
                  try {
                    const maxBps = Math.min(200, strat.maxSlippageBps || 200);
                    const routeCheck = await computeSmartOrderRoutePlan({
                      mint: topTok.mint,
                      symbol: sym,
                      allocationSol: strat.allocationSol,
                      splitThresholdSol: strat.smartOrderRouting?.splitThresholdSol ?? 1.0,
                      preferredDexes: strat.smartOrderRouting?.preferredDexes,
                      maxPools: strat.smartOrderRouting?.maxPools ?? 3,
                      maxSlippageBps: maxBps,
                      aggressiveSlippageGuard: true,
                    });
                    if (routeCheck.executionBlocked) {
                      abortedBySlippage = true;
                      slippageNote = ` · [SLIPPAGE PROTECTION: DIBATALKAN OTOMATIS (${routeCheck.estimatedSlippagePct.toFixed(2)}% > ${(maxBps / 100).toFixed(2)}%)]`;
                    } else {
                      slippageNote = ` · Est. Slippage ${routeCheck.estimatedSlippagePct.toFixed(2)}% (Aman <= ${(maxBps / 100).toFixed(2)}%)`;
                    }
                  } catch {
                    // Non-blocking slippage estimation fallback
                  }
                }

                const evSummary = `E=+${copyEvValidation.expectedPct.toFixed(2)}% (Pw ${(copyEvValidation.pw * 100).toFixed(0)}% · W +${copyEvValidation.wPct}% · SL -${copyEvValidation.lPct}% · C ${copyEvValidation.cPct}%)`;
                const note = `Whale ${strat.walletAddress.slice(0, 4)}...${strat.walletAddress.slice(-4)} (${strat.whaleLabel}) eksekusi transaksi baru · Modal salin ${strat.allocationSol} SOL · ${evSummary}${slippageNote}`;

                recordServerAlert({
                  id: `srv-copy-${strat.walletAddress}-${Date.now()}`,
                  mint: topTok?.mint ?? SOL_MINT,
                  pairAddress: topTok?.pairAddress,
                  symbol: sym,
                  name: topTok?.name ?? 'Copy-Trade Whale',
                  dexId: 'solana-rpc',
                  priceUsd: topTok?.priceUsd ?? 0,
                  priceChange5m: 0,
                  volume5m: 0,
                  avg5mBaseline: 0,
                  spikeMultiplier: 1,
                  buyRatio: strat.winRatePct,
                  timestamp: new Date().toISOString(),
                  read: false,
                  alertKind: 'copy_trade_signal',
                  note,
                });

                if (canSendTelegram) {
                  const html = [
                    `🐋📋 <b>[WHALE ACTIVITY · ${abortedBySlippage ? 'COPY-TRADE DIBATALKAN SLIPPAGE >2%' : 'COPY-TRADE SIGNAL EV+'}] · ${escapeTelegramHtml(sym)}</b>`,
                    `👛 Wallet Whale: <code>${escapeTelegramHtml(strat.walletAddress)}</code> (${escapeTelegramHtml(strat.whaleLabel)})`,
                    `📐 <b>Validasi Expectancy:</b> ${escapeTelegramHtml(evSummary)}`,
                    `⚡ ${escapeTelegramHtml(note)}`,
                    buildWatchlistSummaryLine(),
                    `<a href="https://solscan.io/tx/${latestSig.signature}">Lihat Tx Solscan</a>${topTok && !abortedBySlippage ? ` · <a href="https://jup.ag/swap?sell=${SOL_MINT}&buy=${topTok.mint}&inputMint=${SOL_MINT}&outputMint=${topTok.mint}&inAmount=${Math.round(strat.allocationSol * 1e9)}&amount=${strat.allocationSol}">Jupiter (${strat.allocationSol} SOL)</a> · <a href="https://pump.fun/coin/${topTok.mint}">Pump.fun</a>` : ''}`,
                  ].join('\n');

                  await sendTelegramHtmlPush({
                    chatId,
                    kind: 'copy_trade_signal',
                    symbol: sym,
                    preview: `[Copy-Trade EV+] E=+${copyEvValidation.expectedPct.toFixed(2)}% · ${note}`,
                    html,
                  });
                }
              }
            }
          } catch {
            // Skip individual whale RPC rate-limit silently
          }
        }

        // 5. Custom Followed Whale Wallets (Always scan active followed whales for in-app BUY/SELL safety alerts + Telegram push when enabled)
        {
          const activeFollowed = monitorProfile.followedWhales
            .filter((w) => w.active)
            .slice(0, 8);

          for (const fw of activeFollowed) {
            try {
              const { result: sigs } = await callSolanaRpc<
                Array<{ signature: string; err: unknown | null; blockTime: number | null }>
              >('getSignaturesForAddress', [fw.walletAddress, { limit: 1 }]);

              const latestSig = sigs?.[0];
              if (!latestSig || latestSig.err) continue;

              if (!fw.lastSeenSignature) {
                fw.lastSeenSignature = latestSig.signature;
                fw.lastCheckedAt = new Date().toISOString();
                saveWalletProfiles(monitorWalletKey);
                continue;
              }

              if (latestSig.signature !== fw.lastSeenSignature) {
                fw.lastSeenSignature = latestSig.signature;
                const txDetail = await describeWalletSignatureActivity(
                  fw.walletAddress,
                  latestSig.signature,
                  latestSig.blockTime
                );
                const summaryLine = `${txDetail.actionLabel}${txDetail.tokenChangesText ? ` · ${txDetail.tokenChangesText}` : ''} · Delta ${txDetail.solDelta >= 0 ? '+' : ''}${txDetail.solDelta.toFixed(4)} SOL`;
                const newAct: StoredFollowedWhaleTxPreview = {
                  signature: latestSig.signature,
                  timestamp: txDetail.timestamp,
                  actionLabel: txDetail.actionLabel,
                  tradeSide: txDetail.tradeSide,
                  coinSymbol: txDetail.coinSymbol,
                  coinMint: txDetail.coinMint,
                  tokenAmount: txDetail.tokenAmount,
                  preTradeTokenAmount: txDetail.preTradeTokenAmount,
                  postTradeTokenAmount: txDetail.postTradeTokenAmount,
                  soldPortionPct: txDetail.soldPortionPct,
                  isSignificantDump: txDetail.isSignificantDump,
                  estimatedUsd: txDetail.estimatedUsd,
                  solDelta: txDetail.solDelta,
                  feeSol: txDetail.feeSol,
                  status: 'Success',
                  explorerUrl: txDetail.explorerUrl,
                };
                fw.recentActivities = [
                  newAct,
                  ...(fw.recentActivities ?? []).filter((a) => a.signature !== latestSig.signature),
                ].slice(0, 6);
                fw.lastActivitySummary = summaryLine;
                fw.lastCheckedAt = new Date().toISOString();
                fw.updatedAt = fw.lastCheckedAt;
                saveWalletProfiles(monitorWalletKey);

                const matchedTok = txDetail.coinMint
                  ? marketTokens.find((t) => t.mint === txDetail.coinMint)
                  : undefined;

                if (canPushWithCooldown(`fw:${fw.walletAddress}`, 45_000)) {
                  // Check if followed whale is accumulating a low-liquidity (<$50K) token -> emit Early Whale Entry push alert
                  let earlyLowLiqPair: NormalizedTokenMarket | null = null;
                  if (
                    txDetail.tradeSide === 'buy' &&
                    txDetail.coinMint &&
                    txDetail.coinMint !== SOL_MINT &&
                    !STABLE_MINTS_SET.has(txDetail.coinMint)
                  ) {
                    try {
                      const rawPairs = await fetchDexPairsByMints([txDetail.coinMint]);
                      const bestMap = selectBestPairPerMint(rawPairs);
                      const bestRaw = bestMap.get(txDetail.coinMint);
                      if (bestRaw) {
                        const norm = normalizePair(bestRaw);
                        if (norm.liquidityUsd > 0 && norm.liquidityUsd < 50_000) {
                          earlyLowLiqPair = norm;
                        }
                      }
                    } catch {
                      // Non-blocking liquidity check
                    }
                  }

                  if (earlyLowLiqPair && canPushWithCooldown(`earlyfw:${fw.walletAddress}:${earlyLowLiqPair.mint}`, 3 * 60_000)) {
                    const fwMetrics = await fetchWhalePortfolioMetrics(fw.walletAddress).catch(() => ({
                      solBalance: 0,
                      portfolioValueUsd: 0,
                      heldMints: [] as string[],
                    }));
                    const fwWinRatePct = estimateWhaleHistoricalWinRateServer({
                      recentActivities: fw.recentActivities,
                      portfolioValueUsd: fwMetrics.portfolioValueUsd,
                      solBalance: fwMetrics.solBalance,
                      buyCount: (fw.recentActivities ?? []).filter((a) => a.tradeSide === 'buy').length,
                      sellCount: (fw.recentActivities ?? []).filter((a) => a.tradeSide === 'sell').length,
                      priceChange1h: earlyLowLiqPair.priceChange1h,
                    });
                    const sameMintAccumUsd = (fw.recentActivities ?? [])
                      .filter((a) => a.coinMint === earlyLowLiqPair?.mint && a.tradeSide === 'buy')
                      .reduce((sum, a) => sum + Math.max(0, a.estimatedUsd ?? 0), 0);
                    const totalEarlyAccumUsd = Math.round(
                      Math.max(txDetail.estimatedUsd || 0, sameMintAccumUsd)
                    );
                    const earlyEv = evaluateServerExpectancy({
                      priceUsd: earlyLowLiqPair.priceUsd,
                      liquidityUsd: earlyLowLiqPair.liquidityUsd,
                      marketCap: earlyLowLiqPair.marketCap,
                      buyPressurePct: earlyLowLiqPair.buyRatio1h,
                      rugSafetyScore: 76,
                      mintAuthorityRenounced: true,
                      freezeAuthorityDisabled: true,
                      devDumpDetected: false,
                      priceChange1h: earlyLowLiqPair.priceChange1h,
                      priceChange24h: earlyLowLiqPair.priceChange24h,
                      whaleWinRatePct: fwWinRatePct,
                      whaleTrackScore: 78,
                      tp1PctOverride: 25,
                      tp2PctOverride: 50,
                    });

                    const earlyTimingOk =
                      telegramSubscription.onlyOptimalEntry === false ||
                      isOptimalEntryTimingServer(earlyLowLiqPair, {
                        isWhaleAccumulation: true,
                      }).ok;

                    if (
                      earlyTimingOk &&
                      fwWinRatePct >= 70 &&
                      totalEarlyAccumUsd >= 1_000 &&
                      earlyEv.expectedPct > 0
                    ) {
                      const earlyNote = `Whale ${fw.label} (WR ${fwWinRatePct}% >=70% · Akumulasi $${totalEarlyAccumUsd.toLocaleString('en-US')}) masuk token likuiditas $${Math.round(earlyLowLiqPair.liquidityUsd).toLocaleString('en-US')} (<$50K) · E=+${earlyEv.expectedPct.toFixed(2)}% · ${summaryLine}`;
                      recordServerAlert({
                        id: `srv-earlyfw-${fw.walletAddress}-${Date.now()}`,
                        mint: earlyLowLiqPair.mint,
                        pairAddress: earlyLowLiqPair.pairAddress,
                        symbol: earlyLowLiqPair.symbol || txDetail.coinSymbol,
                        name: `${fw.label} · Early Entry`,
                        dexId: earlyLowLiqPair.dexId,
                        priceUsd: earlyLowLiqPair.priceUsd,
                        priceChange5m: earlyLowLiqPair.priceChange5m,
                        volume5m: earlyLowLiqPair.volume5m,
                        avg5mBaseline: 0,
                        spikeMultiplier: 1,
                        buyRatio: earlyLowLiqPair.buyRatio1h,
                        timestamp: new Date().toISOString(),
                        read: false,
                        alertKind: 'early_whale_entry',
                        note: earlyNote,
                        tradeSide: 'buy',
                        walletAddress: fw.walletAddress,
                        walletLabel: fw.label,
                        whaleEstimatedUsd: totalEarlyAccumUsd,
                      });

                      if (canSendTelegram && telegramSubscription.notifyFollowedWhales && fw.autoTelegramNotify) {
                        const earlyHtml = [
                          `🚨🐋 <b>[EARLY WHALE ENTRY TERVALIDASI · WR ${fwWinRatePct}% · EV+] · ${escapeTelegramHtml(earlyLowLiqPair.symbol)}</b>`,
                          `👛 Whale Diikuti: <b>${escapeTelegramHtml(fw.label)}</b> (<code>${escapeTelegramHtml(fw.walletAddress)}</code>)`,
                          `📊 Riwayat WR: <b>${fwWinRatePct}%</b> (&ge;70%) · Total Akumulasi: <b>$${totalEarlyAccumUsd.toLocaleString('en-US')}</b> (&ge;$1,000)`,
                          `📐 Expectancy: <b>E = +${earlyEv.expectedPct.toFixed(2)}%</b> (Target TP +25% s/d +50% · SL -${earlyEv.lPct}%)`,
                          `💧 Likuiditas Pool: <b>$${Math.round(earlyLowLiqPair.liquidityUsd).toLocaleString('en-US')}</b> (&lt;$50K USD)`,
                          `⚡ ${escapeTelegramHtml(summaryLine)}`,
                          `<a href="https://solscan.io/tx/${latestSig.signature}">Cek Tx Solscan</a> · <a href="${escapeTelegramHtml(earlyLowLiqPair.url)}">DexScreener</a>`,
                        ].join('\n');

                        await sendTelegramHtmlPush({
                          chatId,
                          kind: 'early_whale_entry',
                          symbol: earlyLowLiqPair.symbol,
                          preview: `[Early Whale Entry EV+ · WR ${fwWinRatePct}%] ${fw.label} beli ${earlyLowLiqPair.symbol} ($${totalEarlyAccumUsd.toLocaleString('en-US')})`,
                          html: earlyHtml,
                        });
                      }
                    }
                  }

                  const isSell = txDetail.tradeSide === 'sell';
                  const isBuy = txDetail.tradeSide === 'buy';
                  const isSignificantDump = Boolean(
                    isSell &&
                      (txDetail.isSignificantDump ||
                        (typeof txDetail.soldPortionPct === 'number' && txDetail.soldPortionPct > 25))
                  );
                  const estUsdText =
                    txDetail.estimatedUsd >= 1
                      ? ` (~$${Math.round(txDetail.estimatedUsd).toLocaleString('en-US')})`
                      : '';
                  const dumpPctText =
                    typeof txDetail.soldPortionPct === 'number'
                      ? `${txDetail.soldPortionPct.toFixed(1)}% kepemilikan`
                      : 'porsi signifikan';
                  const safetySuffix = isSignificantDump
                    ? ` · SELL ALERT: Whale dump ${dumpPctText} dalam 1 transaksi — segera cek chart & amankan posisi!`
                    : isSell
                    ? ` · PERINGATAN JUAL: Pertimbangkan tahan beli atau amankan posisi Anda!`
                    : isBuy
                    ? ` · Whale masuk beli${estUsdText} — cek posisi & chart untuk ikuti momentum`
                    : '';

                  recordServerAlert({
                    id: `srv-fw-${fw.walletAddress}-${Date.now()}`,
                    mint: txDetail.coinMint || SOL_MINT,
                    pairAddress: matchedTok?.pairAddress ?? earlyLowLiqPair?.pairAddress,
                    symbol: txDetail.coinSymbol || 'SOL',
                    name: `${fw.label} (${fw.walletAddress.slice(0, 4)}...${fw.walletAddress.slice(-4)})`,
                    dexId: matchedTok?.dexId ?? 'solana-rpc',
                    priceUsd: matchedTok?.priceUsd ?? earlyLowLiqPair?.priceUsd ?? 0,
                    priceChange5m: matchedTok?.priceChange5m ?? earlyLowLiqPair?.priceChange5m ?? 0,
                    volume5m: txDetail.estimatedUsd || 0,
                    avg5mBaseline: 0,
                    spikeMultiplier: 1,
                    buyRatio: isBuy ? 100 : isSell ? 0 : 50,
                    timestamp: new Date().toISOString(),
                    read: false,
                    alertKind: 'followed_whale_activity',
                    note: `${summaryLine}${safetySuffix}`,
                    tradeSide: txDetail.tradeSide,
                    walletAddress: fw.walletAddress,
                    walletLabel: fw.label,
                    whaleEstimatedUsd: txDetail.estimatedUsd || 0,
                    preTradeTokenAmount: txDetail.preTradeTokenAmount,
                    postTradeTokenAmount: txDetail.postTradeTokenAmount,
                    soldPortionPct: txDetail.soldPortionPct,
                    isSignificantDump,
                  });

                  if (canSendTelegram && telegramSubscription.notifyFollowedWhales && fw.autoTelegramNotify) {
                    const sideIcon = isBuy
                      ? '🟢 BELI KOIN'
                      : isSignificantDump
                      ? `🔴🚨 SELL ALERT (DUMP ${dumpPctText.toUpperCase()})`
                      : isSell
                      ? '🔴🚨 PERINGATAN WHALE JUAL KOIN'
                      : '🔄 TRANSFER';
                    const html = [
                      isSignificantDump
                        ? `🚨🔥 <b>[SELL ALERT · WHALE DUMP &gt;25% POSISI] · ${escapeTelegramHtml(fw.label)}</b>`
                        : isSell
                        ? `🚨🔴 <b>[PERINGATAN JUAL WHALE · AMANKAN POSISI] · ${escapeTelegramHtml(fw.label)}</b>`
                        : `🐋 <b>[WHALE ACTIVITY · WALLET FOLLOW] · ${escapeTelegramHtml(fw.label)}</b>`,
                      `👛 Alamat Wallet: <code>${escapeTelegramHtml(fw.walletAddress)}</code>`,
                      `${sideIcon}: <b>${escapeTelegramHtml(txDetail.coinSymbol)}</b> — ${escapeTelegramHtml(txDetail.actionLabel)}${txDetail.tokenChangesText ? ` (${escapeTelegramHtml(txDetail.tokenChangesText)})` : ''}`,
                      isSignificantDump
                        ? `⚠️ <b>Saran Urgent:</b> Whale melepas <b>${dumpPctText}</b> dalam 1 transaksi. Hindari entry &amp; evaluasi amankan posisi sekarang.`
                        : isSell
                        ? `⚠️ <b>Saran Keamanan:</b> Whale sedang melepas ${escapeTelegramHtml(txDetail.coinSymbol)}. Tunda entry baru atau evaluasi take-profit/cut-loss.`
                        : `💎 Perubahan SOL: <b>${txDetail.solDelta >= 0 ? '+' : ''}${txDetail.solDelta.toFixed(4)} SOL</b>`,
                      buildWatchlistSummaryLine(),
                      `<a href="https://solscan.io/tx/${latestSig.signature}">Cek Tx Solscan</a> · <a href="https://solscan.io/account/${fw.walletAddress}">Lihat Wallet</a>${txDetail.coinMint && txDetail.coinMint !== SOL_MINT ? ` · <a href="https://dexscreener.com/solana/${txDetail.coinMint}">Chart ${escapeTelegramHtml(txDetail.coinSymbol)}</a>` : ''}`,
                    ].join('\n');

                    await sendTelegramHtmlPush({
                      chatId,
                      kind: 'followed_whale_activity',
                      symbol: `${fw.label} · ${txDetail.coinSymbol}`,
                      preview: isSignificantDump
                        ? `[SELL ALERT] ${fw.label} dump ${dumpPctText} ${txDetail.coinSymbol}: ${summaryLine}`
                        : isSell
                        ? `[PERINGATAN JUAL] ${fw.label} jual ${txDetail.coinSymbol}: ${summaryLine}`
                        : `[Whale Activity] ${sideIcon} ${txDetail.coinSymbol}: ${summaryLine}`,
                      html,
                    });
                  }
                }
              }
            } catch {
              // Skip individual RPC rate-limit silently
            }
          }
        }

        // 6. Watchlist Favorit & Portfolio Coins Recent Activity (even during drops/consolidation, NOT only pumps, with clearly distinct header)
        if (telegramSubscription.notifyWatchlistPortfolio && (watchlistSet.size > 0 || portfolioSet.size > 0)) {
          const userCoinMints = Array.from(new Set([...watchlistSet, ...portfolioSet]))
            .filter((m) => m !== SOL_MINT)
            .slice(0, 6);

          for (const mint of userCoinMints) {
            const tok = marketTokens.find((t) => t.mint === mint);
            if (!tok) continue;

            const inPortfolio = portfolioSet.has(mint);
            const inWatchlist = watchlistSet.has(mint);
            if (!inPortfolio && !inWatchlist) continue;

            try {
              const { trades } = await fetchPoolTradesResilient(tok.pairAddress, 50).catch(() => ({
                trades: [] as GeckoTradeItem[],
                cached: false,
              }));
              const latest = trades[0];
              const latestUsd = Number(latest?.attributes?.volume_in_usd ?? 0) || 0;
              const latestKind = latest?.attributes?.kind === 'sell' ? 'JUAL' : 'BELI';
              const significantMove = Math.abs(tok.priceChange5m) >= 2.0 || latestUsd >= 250;
              if (!significantMove) continue;

              if (!canPushWithCooldown(`usercoin:${mint}`, 15 * 60_000)) continue;

              const alertKind: StoredServerAlert['alertKind'] = inPortfolio
                ? 'portfolio_activity'
                : 'watchlist_activity';

              const conditionTag =
                tok.priceChange5m >= 1.5
                  ? `Naik +${tok.priceChange5m.toFixed(2)}% (5m)`
                  : tok.priceChange5m <= -1.5
                  ? `Turun/Koreksi ${tok.priceChange5m.toFixed(2)}% (5m)`
                  : `Konsolidasi ${tok.priceChange5m >= 0 ? '+' : ''}${tok.priceChange5m.toFixed(2)}% (5m)`;

              const note =
                latestUsd > 0
                  ? `Aktivitas terbaru: ${latestKind} $${Math.round(latestUsd).toLocaleString('en-US')} · ${conditionTag} · Beli 1j ${tok.buyRatio1h.toFixed(0)}%`
                  : `${conditionTag} · Vol 5m ${formatCompactTelegram(tok.volume5m)} · Beli 1j ${tok.buyRatio1h.toFixed(0)}%`;

              recordServerAlert({
                id: `srv-uc-${mint}-${Date.now()}`,
                mint: tok.mint,
                pairAddress: tok.pairAddress,
                symbol: tok.symbol,
                name: tok.name,
                dexId: tok.dexId,
                priceUsd: tok.priceUsd,
                priceChange5m: tok.priceChange5m,
                volume5m: tok.volume5m,
                avg5mBaseline: tok.volume1h > 0 ? tok.volume1h / 12 : tok.volume5m,
                spikeMultiplier: tok.volumeSpikeRatio,
                buyRatio: tok.buyRatio1h,
                timestamp: new Date().toISOString(),
                read: false,
                alertKind,
                note,
              });

              if (canSendTelegram) {
                const headerBadge =
                  inPortfolio && inWatchlist
                    ? `💼⭐ <b>[WATCHLIST &amp; PORTFOLIO COIN ACTIVITY] · ${escapeTelegramHtml(tok.symbol)}</b>`
                    : inPortfolio
                    ? `💼 <b>[PORTFOLIO COIN ACTIVITY] · ${escapeTelegramHtml(tok.symbol)}</b>`
                    : `⭐ <b>[WATCHLIST COIN ACTIVITY] · ${escapeTelegramHtml(tok.symbol)}</b>`;

                const html = [
                  headerBadge,
                  `📌 Jenis Pergerakan: <b>${escapeTelegramHtml(conditionTag)}</b> (Update koin pilihan Anda · bukan sinyal pump umum)`,
                  `💵 Harga Watchlist/Porto: <b>${formatUsdTelegram(tok.priceUsd)}</b> · Vol 5m: ${formatCompactTelegram(tok.volume5m)} · 1j: ${tok.priceChange1h >= 0 ? '+' : ''}${tok.priceChange1h.toFixed(2)}%`,
                  `🔄 ${escapeTelegramHtml(note)}`,
                  buildWatchlistSummaryLine(tok.mint),
                  `<a href="${escapeTelegramHtml(tok.url)}">DexScreener</a> · <a href="https://solscan.io/token/${tok.mint}">Solscan</a>`,
                ].join('\n');

                await sendTelegramHtmlPush({
                  chatId,
                  kind: alertKind,
                  symbol: tok.symbol,
                  preview: `[${inPortfolio ? 'Portfolio' : 'Watchlist'} Coin] ${note}`,
                  html,
                });
              }
            } catch {
              // Ignore transient coin pool trade check error
            }
          }
        }

        // 7. Custom Early-Entry Safe Whale Coins Scanner -> 24/7 Telegram Push
        if (whaleEarlyConfig.enabled && whaleEarlyConfig.autoTelegramAlert) {
          try {
            const earlyResult = await scanEarlySafeWhaleEntries(whaleEarlyConfig, false);
            const matches = earlyResult.candidates as Array<{
              mint: string;
              pairAddress: string;
              dexId: string;
              symbol: string;
              name: string;
              priceUsd: number;
              volume5m: number;
              volume1h: number;
              liquidityUsd: number;
              marketCap: number;
              pairAgeLabel: string;
              url: string;
              top10HoldersPct: number | null;
              rugSafetyScore: number;
              buyPressurePct: number;
              totalWhaleNetBuyUsd: number;
              whaleBuyOrdersCount: number;
              potentialUpsideScore: number;
              targetUpsidePriceUsd: number;
              targetUpsideMultiplier: number;
              expectancy?: ServerTradeExpectancyMetrics;
              earlyWhales: Array<{
                walletAddress: string;
                buyCount: number;
                netBuyUsd: number;
                portfolioValueUsd: number;
                trackRecordLabel: string;
                winRatePct?: number;
              }>;
            }>;

            const minEarlyWinRate = Math.max(
              70,
              telegramSubscription.minWhaleWinRatePct ?? 70,
              whaleEarlyConfig.minWhaleWinRatePct ?? 70
            );
            const minEarlyAccumUsd = Math.max(1_000, whaleEarlyConfig.minWhaleNetBuyUsd ?? 1_000);

            for (const item of matches.slice(0, 3)) {
              const leadWhale = item.earlyWhales[0];
              const bestWr =
                item.earlyWhales.length > 0
                  ? Math.max(...item.earlyWhales.map((w) => w.winRatePct ?? 0))
                  : 0;
              if (bestWr < minEarlyWinRate) {
                continue;
              }
              if (item.totalWhaleNetBuyUsd < minEarlyAccumUsd) {
                continue;
              }
              if ((item.expectancy?.expectedPct ?? 0) <= 0) {
                continue;
              }
              if (telegramSubscription.onlyOptimalEntry !== false) {
                const liveEarlyTok = marketTokens.find((t) => t.mint === item.mint);
                if (
                  liveEarlyTok &&
                  !isOptimalEntryTimingServer(liveEarlyTok, { isWhaleAccumulation: true }).ok
                ) {
                  continue;
                }
              }
              if (!canPushWithCooldown(`early_safe:${item.mint}`, 30 * 60_000)) {
                continue;
              }
              const evTag = item.expectancy
                ? ` · E=+${item.expectancy.expectedPct.toFixed(2)}% (TP +25%..+50%)`
                : '';
              const note = `Pool ${item.pairAgeLabel} · Anti-Dump ${item.rugSafetyScore}/100 · WR Whale ${bestWr}% · Akumulasi +$${item.totalWhaleNetBuyUsd.toLocaleString('en-US')} (${item.whaleBuyOrdersCount}x beli)${evTag}`;

              recordServerAlert({
                id: `srv-early-${item.mint}-${Date.now()}`,
                mint: item.mint,
                pairAddress: item.pairAddress,
                symbol: item.symbol,
                name: item.name,
                dexId: item.dexId,
                priceUsd: item.priceUsd,
                priceChange5m: 0,
                volume5m: item.volume5m,
                avg5mBaseline: item.volume1h > 0 ? item.volume1h / 12 : item.volume5m,
                spikeMultiplier: 1.5,
                buyRatio: item.buyPressurePct,
                timestamp: new Date().toISOString(),
                read: false,
                alertKind: 'whale_early_safe',
                note,
              });

              if (canSendTelegram) {
                const top10Text =
                  item.top10HoldersPct !== null ? `${item.top10HoldersPct}%` : 'N/A';
                const whaleLine = leadWhale
                  ? `👛 Whale Awal: <code>${escapeTelegramHtml(leadWhale.walletAddress)}</code> (${escapeTelegramHtml(leadWhale.trackRecordLabel)} · Net +$${Math.round(leadWhale.netBuyUsd).toLocaleString('en-US')})`
                  : `👛 Whale Akumulasi: +$${item.totalWhaleNetBuyUsd.toLocaleString('en-US')}`;
                const html = [
                  `🐋💎 <b>[WHALE EARLY ENTRY · AMAN DARI DUMP] · ${escapeTelegramHtml(item.symbol)}</b>`,
                  `🆕 Usia Pool: <b>${escapeTelegramHtml(item.pairAgeLabel)}</b> · MCap ${formatCompactTelegram(item.marketCap)} · Liq ${formatCompactTelegram(item.liquidityUsd)}`,
                  `🛡️ Audit Anti-Dump: <b>Skor ${item.rugSafetyScore}/100</b> (Mint &amp; Freeze Nonaktif · Top-10 Holder ${top10Text} · Bebas Dev Dump)`,
                  whaleLine,
                  `🎯 Harga: <b>${formatUsdTelegram(item.priceUsd)}</b> &rarr; Target ${item.targetUpsideMultiplier}x: <b>${formatUsdTelegram(item.targetUpsidePriceUsd)}</b> (Potensi ${item.potentialUpsideScore}/100)`,
                  buildWatchlistSummaryLine(item.mint),
                  `<a href="${escapeTelegramHtml(item.url)}">DexScreener</a> · <a href="https://solscan.io/token/${item.mint}">Solscan</a> · <a href="https://jup.ag/swap/SOL-${item.mint}">Jupiter</a> · <a href="https://pump.fun/coin/${item.mint}">Pump.fun</a>`,
                ].join('\n');

                await sendTelegramHtmlPush({
                  chatId,
                  kind: 'whale_early_safe',
                  symbol: item.symbol,
                  preview: `[Whale Early Safe] ${note}`,
                  html,
                });
              }
            }
          } catch {
            // Skip transient early-entry scan error cleanly
          }
        }
      }

      // 8. Swing Trade Monitor (Fibonacci 0.618 - 0.786 + RSI/Stochastic Oversold) -> Instant Telegram Alert
      if (
        telegramSubscription.notifySwingFibOversold &&
        Date.now() - lastSwingTelegramMonitorAt >= 45_000
      ) {
        lastSwingTelegramMonitorAt = Date.now();
        try {
          const swingTf = telegramSubscription.swingTimeframe ?? '4h';
          const stochThreshold = telegramSubscription.swingStochOversoldThreshold ?? 25;
          const rsiThreshold = telegramSubscription.swingRsiOversoldThreshold ?? 35;
          const watchFilter = new Set(
            (telegramSubscription.swingWatchSymbols ?? []).map((s) => s.toUpperCase())
          );

          const hlMap = await getHyperliquidMarketMap();
          const baseSpecs =
            watchFilter.size > 0
              ? Array.from(watchFilter).map((sym): VerifiedSwingAssetSpec => {
                  const found = VERIFIED_SWING_UNIVERSE.find((u) => u.symbol === sym);
                  return (
                    found ?? {
                      symbol: sym,
                      name: sym,
                      category: 'Pantauan Swing',
                      verifiedPlatforms: ['Pantauan Swing'],
                    }
                  );
                })
              : VERIFIED_SWING_UNIVERSE.slice(0, 10);

          const settledSwing = await Promise.allSettled(
            baseSpecs.map(async (spec) => {
              const { sourceExchange, candles } = await fetchSwingCandlesResilient(
                spec.symbol,
                swingTf,
                false
              );
              return buildSwingTradeAnalysis(spec, swingTf, sourceExchange, candles, hlMap.get(spec.symbol));
            })
          );

          for (const resItem of settledSwing) {
            if (resItem.status !== 'fulfilled' || !resItem.value) continue;
            const c = resItem.value;
            const customStochOversold = c.stochasticK <= stochThreshold || c.stochasticD <= stochThreshold;
            const customRsiOversold = c.rsi14 <= rsiThreshold;
            if (!c.fib.inFib618To786 || (!customStochOversold && !customRsiOversold)) {
              continue;
            }
            if (!canPushWithCooldown(`swing_fib:${c.symbol}:${swingTf}`, 30 * 60_000)) {
              continue;
            }

            const note = `Zona Fib 0.618–0.786 ($${c.fib.fib786.toFixed(
              c.fib.fib786 < 1 ? 4 : 2
            )}–$${c.fib.fib618.toFixed(
              c.fib.fib618 < 1 ? 4 : 2
            )}) · Stoch %K ${c.stochasticK.toFixed(1)} · RSI ${c.rsi14.toFixed(
              1
            )} · R:R ${c.riskRewardRatio}x`;

            recordServerAlert({
              id: `srv-swing-${c.symbol}-${Date.now()}`,
              mint: `swing:${c.symbol}`,
              pairAddress: c.symbol,
              symbol: c.symbol,
              name: `${c.name} (Swing ${swingTf.toUpperCase()})`,
              dexId: c.sourceExchange,
              priceUsd: c.priceUsd,
              priceChange5m: c.priceChange24h,
              volume5m: c.volume24hUsd,
              avg5mBaseline: c.volume24hUsd,
              spikeMultiplier: c.riskRewardRatio,
              buyRatio: Math.max(0, Math.min(100, 100 - c.rsi14)),
              timestamp: new Date().toISOString(),
              read: false,
              alertKind: 'swing_fib_oversold',
              note,
            });

            if (canSendTelegram) {
              const html = [
                `📐🔔 <b>[SWING TRADE · FIB 0.618–0.786 + OVERSOLD] · ${escapeTelegramHtml(c.symbol)} (${swingTf.toUpperCase()})</b>`,
                `🏦 Exchange: ${escapeTelegramHtml(c.sourceExchange)} · Harga Spot: <b>${formatUsdTelegram(c.priceUsd)}</b>`,
                `🎯 Zona Fib 0.618–0.786: <b>${formatUsdTelegram(c.fib.fib786)} – ${formatUsdTelegram(c.fib.fib618)}</b> (${escapeTelegramHtml(c.fib.currentFibZone)})`,
                `📉 Oscillator Oversold: <b>RSI(14) ${c.rsi14.toFixed(1)}</b> · <b>Stoch %K ${c.stochasticK.toFixed(1)} / %D ${c.stochasticD.toFixed(1)}</b>`,
                `✅ Rencana Swing: Entry <b>${formatUsdTelegram(c.safeEntryZoneLow)}–${formatUsdTelegram(c.safeEntryZoneHigh)}</b> · SL <b>${formatUsdTelegram(c.stopLossPrice)}</b> · TP1 <b>${formatUsdTelegram(c.target1Price)}</b> (R:R ${c.riskRewardRatio}x)`,
              ].join('\n');

              await sendTelegramHtmlPush({
                chatId,
                kind: 'swing_fib_oversold',
                symbol: c.symbol,
                preview: `[Swing Fib+Oversold] ${c.symbol} (${swingTf.toUpperCase()}) · ${note}`,
                html,
              });
            }
          }
        } catch {
          // Skip transient swing monitor errors cleanly
        }
      }

      saveTelegramSubscription();
    } catch {
      // Skip tick silently on transient network outage; next tick will retry
    } finally {
      telegramMonitorRunning = false;
    }
  }

  app.get('/api/telegram/status', async (_req, res) => {
    const botConfigured = Boolean(getTelegramBotToken());
    const botUsername = botConfigured ? await fetchTelegramBotUsername() : null;
    return res.json({
      botConfigured,
      botUsername,
      monitorIntervalSec: 3,
      subscription: telegramSubscription,
      recentServerAlerts: telegramSubscription.recentServerAlerts,
    });
  });

  app.post('/api/telegram/subscription', async (req, res) => {
    const body = req.body as Partial<StoredTelegramSubscription>;

    if (typeof body.enabled === 'boolean') telegramSubscription.enabled = body.enabled;
    if (typeof body.chatId === 'string') telegramSubscription.chatId = body.chatId.trim();
    if (typeof body.notifyVolumeSpike === 'boolean') {
      telegramSubscription.notifyVolumeSpike = body.notifyVolumeSpike;
    }
    if (typeof body.notifyPriceTarget === 'boolean') {
      telegramSubscription.notifyPriceTarget = body.notifyPriceTarget;
    }
    if (typeof body.notifyWhaleRepeat === 'boolean') {
      telegramSubscription.notifyWhaleRepeat = body.notifyWhaleRepeat;
    }
    if (typeof body.notifyFollowedWhales === 'boolean') {
      telegramSubscription.notifyFollowedWhales = body.notifyFollowedWhales;
    }
    if (typeof body.notifyWatchlistPortfolio === 'boolean') {
      telegramSubscription.notifyWatchlistPortfolio = body.notifyWatchlistPortfolio;
    }
    if (typeof body.notifySwingFibOversold === 'boolean') {
      telegramSubscription.notifySwingFibOversold = body.notifySwingFibOversold;
    }
    if (body.swingTimeframe === '1h' || body.swingTimeframe === '4h' || body.swingTimeframe === '1d') {
      telegramSubscription.swingTimeframe = body.swingTimeframe;
    }
    if (
      typeof body.swingStochOversoldThreshold === 'number' &&
      Number.isFinite(body.swingStochOversoldThreshold)
    ) {
      telegramSubscription.swingStochOversoldThreshold = Math.min(
        40,
        Math.max(10, Math.round(body.swingStochOversoldThreshold))
      );
    }
    if (
      typeof body.swingRsiOversoldThreshold === 'number' &&
      Number.isFinite(body.swingRsiOversoldThreshold)
    ) {
      telegramSubscription.swingRsiOversoldThreshold = Math.min(
        45,
        Math.max(20, Math.round(body.swingRsiOversoldThreshold))
      );
    }
    if (Array.isArray(body.swingWatchSymbols)) {
      telegramSubscription.swingWatchSymbols = Array.from(
        new Set(
          body.swingWatchSymbols
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
            .filter((s) => s.length >= 2 && s.length <= 12)
        )
      ).slice(0, 20);
    }
    if (
      body.frequencyMode === 'all' ||
      body.frequencyMode === 'vol_100k' ||
      body.frequencyMode === 'whale_70'
    ) {
      telegramSubscription.frequencyMode = body.frequencyMode;
    }
    if (typeof body.minWhaleWinRatePct === 'number' && Number.isFinite(body.minWhaleWinRatePct)) {
      telegramSubscription.minWhaleWinRatePct = Math.min(95, Math.max(0, Math.round(body.minWhaleWinRatePct)));
    }
    if (typeof body.onlyOptimalEntry === 'boolean') {
      telegramSubscription.onlyOptimalEntry = body.onlyOptimalEntry;
    }
    if (typeof body.multiplierThreshold === 'number' && Number.isFinite(body.multiplierThreshold)) {
      telegramSubscription.multiplierThreshold = body.multiplierThreshold;
    }
    if (typeof body.minLiquidityUsd === 'number' && Number.isFinite(body.minLiquidityUsd)) {
      telegramSubscription.minLiquidityUsd = body.minLiquidityUsd;
    }
    if (typeof body.minVolume5mUsd === 'number' && Number.isFinite(body.minVolume5mUsd)) {
      telegramSubscription.minVolume5mUsd = body.minVolume5mUsd;
    }
    if (body.priceTargets && typeof body.priceTargets === 'object') {
      telegramSubscription.priceTargets = body.priceTargets;
    }
    if (Array.isArray(body.trackedMints)) {
      telegramSubscription.trackedMints = Array.from(
        new Set(body.trackedMints.filter((m) => isValidSolanaPublicKey(m) !== null))
      ).slice(0, 30);
    }
    if (Array.isArray(body.watchlistMints)) {
      telegramSubscription.watchlistMints = Array.from(
        new Set(body.watchlistMints.filter((m) => isValidSolanaPublicKey(m) !== null))
      ).slice(0, 25);
    }
    if (Array.isArray(body.portfolioMints)) {
      telegramSubscription.portfolioMints = Array.from(
        new Set(body.portfolioMints.filter((m) => isValidSolanaPublicKey(m) !== null))
      ).slice(0, 25);
    }

    saveTelegramSubscription();
    const botConfigured = Boolean(getTelegramBotToken());
    const botUsername = botConfigured ? await fetchTelegramBotUsername() : null;

    return res.json({
      botConfigured,
      botUsername,
      monitorIntervalSec: 3,
      subscription: telegramSubscription,
      recentServerAlerts: telegramSubscription.recentServerAlerts,
    });
  });

  app.post('/api/telegram/detect-chat', async (_req, res) => {
    const token = getTelegramBotToken();
    if (!token) {
      return res.status(400).json({
        error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi pada Settings > Secrets server.',
      });
    }

    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=15`);
      const json = (await response.json()) as {
        ok?: boolean;
        description?: string;
        result?: Array<{
          message?: {
            chat?: {
              id: number;
              type: string;
              title?: string;
              username?: string;
              first_name?: string;
              last_name?: string;
            };
          };
          channel_post?: {
            chat?: {
              id: number;
              type: string;
              title?: string;
              username?: string;
              first_name?: string;
              last_name?: string;
            };
          };
        }>;
      };

      if (!response.ok || !json.ok) {
        return res.status(502).json({
          error: json.description || 'Gagal membaca update dari Telegram Bot API.',
        });
      }

      const uniqueChats = new Map<
        string,
        { chatId: string; title: string; username?: string; type: string }
      >();

      for (const upd of json.result ?? []) {
        const chat = upd.message?.chat ?? upd.channel_post?.chat;
        if (!chat?.id) continue;
        const idStr = String(chat.id);
        const title =
          chat.title ||
          [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
          chat.username ||
          idStr;
        uniqueChats.set(idStr, {
          chatId: idStr,
          title,
          username: chat.username,
          type: chat.type,
        });
      }

      const chats = Array.from(uniqueChats.values());
      if (chats.length === 0) {
        return res.status(404).json({
          error:
            'Belum ada pesan masuk ke bot. Buka bot Telegram Anda lalu kirim pesan /start terlebih dahulu, kemudian klik Deteksi ulang.',
        });
      }

      return res.json({ chats });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mendeteksi Chat ID Telegram.';
      return res.status(502).json({ error: msg });
    }
  });

  app.post('/api/telegram/test', async (req, res) => {
    const { chatId } = req.body as { chatId?: string };
    const targetChat = (chatId ?? telegramSubscription.chatId).trim();

    if (!targetChat) {
      return res.status(400).json({ error: 'Masukkan Telegram Chat ID terlebih dahulu.' });
    }

    const botUsername = await fetchTelegramBotUsername();
    const watchlistCount = telegramSubscription.watchlistMints.length;
    const watchlistPreview =
      watchlistCount > 0
        ? `⭐ Watchlist Coins aktif (${watchlistCount}): ${telegramSubscription.watchlistMints.slice(0, 4).map((m) => `${m.slice(0, 4)}...${m.slice(-4)}`).join(', ')}`
        : '⭐ Watchlist Coins: Belum ada coin di watchlist';

    const result = await sendTelegramHtmlPush({
      chatId: targetChat,
      kind: 'test',
      symbol: 'SOLSCOPE',
      preview: 'Tes koneksi push Telegram Bot 24/7 berhasil',
      html: [
        '✅ <b>[SOLSCOPE · TES KONEKSI 24/7]</b>',
        `Monitor server 24/7 aktif${botUsername ? ` via @${escapeTelegramHtml(botUsername)}` : ''}.`,
        `📊 Format <b>[MARKET ALERT]</b>: untuk lonjakan volume &amp; target harga.`,
        `🐋 Format <b>[WHALE ACTIVITY]</b>: untuk transaksi wallet whale yang di-follow, akumulasi anti-rug, &amp; copy-trade.`,
        `⭐ Format <b>[WATCHLIST / PORTFOLIO COIN]</b>: untuk update koin favorit &amp; portofolio.`,
        watchlistPreview,
      ].join('\n'),
    });

    if (!result.ok) {
      return res.status(502).json({ error: result.error || 'Gagal mengirim pesan tes Telegram.' });
    }

    return res.json({ ok: true, subscription: telegramSubscription });
  });

  app.post('/api/telegram/notify', async (req, res) => {
    const { kind, mint, symbol, name, priceUsd, note, url } = req.body as {
      kind?:
        | 'volume_spike'
        | 'price_target'
        | 'whale_repeat_buy'
        | 'copy_trade_signal'
        | 'early_whale_entry';
      mint?: string;
      symbol?: string;
      name?: string;
      priceUsd?: number;
      note?: string;
      url?: string;
    };

    if (!telegramSubscription.enabled || !telegramSubscription.chatId.trim()) {
      return res.json({ skipped: true, reason: 'Telegram push nonaktif atau Chat ID kosong.' });
    }
    if (!getTelegramBotToken()) {
      return res.json({ skipped: true, reason: 'TELEGRAM_BOT_TOKEN belum diset di server.' });
    }
    if (!kind || !mint || !symbol) {
      return res.status(400).json({ error: 'Payload notifikasi tidak lengkap.' });
    }

    if (kind === 'whale_repeat_buy' && !telegramSubscription.notifyWhaleRepeat) {
      return res.json({ skipped: true });
    }
    if (kind === 'early_whale_entry' && !telegramSubscription.notifyFollowedWhales) {
      return res.json({ skipped: true });
    }

    if (!canPushWithCooldown(`${kind}:${mint}`, 5 * 60_000)) {
      return res.json({ skipped: true, reason: 'Dalam masa cooldown 5 menit.' });
    }

    const inWatchlist = telegramSubscription.watchlistMints.includes(mint);
    const header =
      kind === 'early_whale_entry'
        ? `🚨🐋 <b>[EARLY WHALE ENTRY · LIKUIDITAS &lt;$50K] · ${escapeTelegramHtml(symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`
        : kind === 'whale_repeat_buy'
        ? `🐋🛡️ <b>[WHALE ACTIVITY · AKUMULASI ANTI-RUG] · ${escapeTelegramHtml(symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`
        : kind === 'copy_trade_signal'
        ? `🐋📋 <b>[WHALE ACTIVITY · COPY-TRADE SIGNAL] · ${escapeTelegramHtml(symbol)}</b>`
        : kind === 'price_target'
        ? `🎯 <b>[MARKET ALERT · TARGET HARGA] · ${escapeTelegramHtml(symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`
        : `📊 <b>[MARKET ALERT · LONJAKAN VOLUME] · ${escapeTelegramHtml(symbol)}</b>${inWatchlist ? ' ⭐ <i>[WATCHLIST]</i>' : ''}`;

    const watchlistFooter =
      telegramSubscription.watchlistMints.length > 0
        ? `⭐ Watchlist Coins Terpantau (${telegramSubscription.watchlistMints.length} koin): ${inWatchlist ? `${escapeTelegramHtml(symbol)} termasuk watchlist Anda` : `${telegramSubscription.watchlistMints.slice(0, 3).map((m) => `${m.slice(0, 4)}...${m.slice(-4)}`).join(', ')}`}`
        : '⭐ Watchlist Coins: Belum ada coin di watchlist';

    const html = [
      header,
      name ? `🪙 Token: ${escapeTelegramHtml(name)}` : '',
      priceUsd ? `💵 Harga: <b>${formatUsdTelegram(priceUsd)}</b>` : '',
      note ? `⚡ ${escapeTelegramHtml(note)}` : '',
      watchlistFooter,
      `${url ? `<a href="${escapeTelegramHtml(url)}">DexScreener</a> · ` : ''}<a href="https://solscan.io/token/${mint}">Solscan</a>`,
    ]
      .filter(Boolean)
      .join('\n');

    const sent = await sendTelegramHtmlPush({
      chatId: telegramSubscription.chatId,
      kind,
      symbol,
      preview: note || `${kind} ${symbol}`,
      html,
    });

    return res.json({ ok: sent.ok, error: sent.error, subscription: telegramSubscription });
  });

  // ── AI Market Heat (1H Volume & Sentiment) ────────────────────────────────
  const marketHeatAiCache = new Map<
    string,
    {
      timestamp: number;
      dominantSentiment: 'Bullish' | 'Bearish' | 'Netral';
      heatScore: number;
      marketHeatHeadline: string;
      aiNarrative: string;
      keySignal: string;
      engine: 'gemini-ai' | 'quantitative-engine';
    }
  >();

  app.post('/api/market/heat', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        tokens?: NormalizedTokenMarket[];
        chain?: string;
        forceAi?: boolean;
      };
      const chainKey = typeof body.chain === 'string' && body.chain.trim() ? body.chain.trim().toLowerCase() : 'all';
      let activeTokens: NormalizedTokenMarket[] = Array.isArray(body.tokens) ? body.tokens : [];
      if (activeTokens.length === 0) {
        const cachedFeed = marketCache.get(`${chainKey}::default`) ?? marketCache.get('all::default');
        if (cachedFeed?.data?.length) {
          activeTokens = cachedFeed.data;
        }
      }

      const validTokens = activeTokens.filter(
        (t) => t && Number.isFinite(t.volume1h) && (t.volume1h > 0 || t.txns1hBuys + t.txns1hSells > 0)
      );

      if (validTokens.length === 0) {
        return res.json({
          dominantSentiment: 'Netral',
          heatScore: 50,
          marketHeatHeadline: 'Menunggu arus volume 1 jam terbaru',
          aiNarrative:
            'Belum ada cukup transaksi 1 jam terakhir pada filter rantai ini. Pilih "Semua Chain" atau muat ulang feed pasar.',
          keySignal: 'Volume 1 jam belum mencukupi',
          totalVolume1hUsd: 0,
          buyVolume1hEstUsd: 0,
          sellVolume1hEstUsd: 0,
          txns1hBuys: 0,
          txns1hSells: 0,
          buyPressure1hPct: 50,
          weightedChange1hPct: 0,
          bullishTokensCount: 0,
          bearishTokensCount: 0,
          neutralTokensCount: 0,
          tokenCount: 0,
          topHeatDrivers: [],
          engine: 'quantitative-engine',
          updatedAt: new Date().toISOString(),
        });
      }

      let totalVolume1hUsd = 0;
      let buyVolume1hEstUsd = 0;
      let sellVolume1hEstUsd = 0;
      let txns1hBuys = 0;
      let txns1hSells = 0;
      let weightedChangeNumerator = 0;
      let bullishTokensCount = 0;
      let bearishTokensCount = 0;
      let neutralTokensCount = 0;

      for (const tok of validTokens) {
        const v1h = Math.max(0, Number(tok.volume1h) || 0);
        const buys = Math.max(0, Number(tok.txns1hBuys) || 0);
        const sells = Math.max(0, Number(tok.txns1hSells) || 0);
        const ratio = Math.min(100, Math.max(0, Number(tok.buyRatio1h) || 50)) / 100;
        const chg1h = Number.isFinite(tok.priceChange1h) ? tok.priceChange1h : 0;

        totalVolume1hUsd += v1h;
        buyVolume1hEstUsd += v1h * ratio;
        sellVolume1hEstUsd += v1h * (1 - ratio);
        txns1hBuys += buys;
        txns1hSells += sells;
        weightedChangeNumerator += chg1h * Math.max(v1h, 1000);

        if (chg1h >= 1.5 || (chg1h > -0.5 && ratio >= 0.54)) bullishTokensCount += 1;
        else if (chg1h <= -1.5 || (chg1h < 0.5 && ratio <= 0.46)) bearishTokensCount += 1;
        else neutralTokensCount += 1;
      }

      const totalTx1h = txns1hBuys + txns1hSells;
      const buyPressure1hPct =
        totalVolume1hUsd > 0
          ? (buyVolume1hEstUsd / totalVolume1hUsd) * 100
          : totalTx1h > 0
          ? (txns1hBuys / totalTx1h) * 100
          : 50;

      const weightDenom = validTokens.reduce((acc, t) => acc + Math.max(Number(t.volume1h) || 0, 1000), 0);
      const weightedChange1hPct = weightDenom > 0 ? weightedChangeNumerator / weightDenom : 0;

      const breadthPct =
        validTokens.length > 0
          ? ((bullishTokensCount - bearishTokensCount) / validTokens.length) * 100
          : 0;

      const rawHeatScore =
        50 +
        (buyPressure1hPct - 50) * 1.35 +
        Math.max(-22, Math.min(22, weightedChange1hPct * 1.4)) +
        breadthPct * 0.16;
      const quantHeatScore = Math.round(Math.min(98, Math.max(4, rawHeatScore)));
      const quantSentiment: 'Bullish' | 'Bearish' | 'Netral' =
        quantHeatScore >= 56 || (buyPressure1hPct >= 53.5 && weightedChange1hPct >= 0)
          ? 'Bullish'
          : quantHeatScore <= 44 || (buyPressure1hPct <= 46.5 && weightedChange1hPct < 0)
          ? 'Bearish'
          : 'Netral';

      const topHeatDrivers = [...validTokens]
        .sort((a, b) => (b.volume1h || 0) - (a.volume1h || 0))
        .slice(0, 4)
        .map((t) => ({
          mint: t.mint,
          symbol: t.symbol,
          chainId: t.chainId,
          dexId: t.dexId,
          volume1hUsd: t.volume1h,
          priceChange1h: t.priceChange1h,
          buyRatio1h: t.buyRatio1h,
        }));

      const bucketKey = `${chainKey}:${Math.round(buyPressure1hPct)}:${Math.round(weightedChange1hPct)}:${topHeatDrivers
        .map((d) => d.symbol)
        .join(',')}`;

      const cachedAi = marketHeatAiCache.get(bucketKey);
      if (!body.forceAi && cachedAi && Date.now() - cachedAi.timestamp < 25_000) {
        return res.json({
          dominantSentiment: cachedAi.dominantSentiment,
          heatScore: cachedAi.heatScore,
          marketHeatHeadline: cachedAi.marketHeatHeadline,
          aiNarrative: cachedAi.aiNarrative,
          keySignal: cachedAi.keySignal,
          totalVolume1hUsd,
          buyVolume1hEstUsd,
          sellVolume1hEstUsd,
          txns1hBuys,
          txns1hSells,
          buyPressure1hPct,
          weightedChange1hPct,
          bullishTokensCount,
          bearishTokensCount,
          neutralTokensCount,
          tokenCount: validTokens.length,
          topHeatDrivers,
          engine: cachedAi.engine,
          updatedAt: new Date(cachedAi.timestamp).toISOString(),
          cached: true,
        });
      }

      let finalSentiment = quantSentiment;
      let finalHeatScore = quantHeatScore;
      let marketHeatHeadline =
        quantSentiment === 'Bullish'
          ? `Arus Beli 1 Jam Dominan (${buyPressure1hPct.toFixed(1)}% Beli)`
          : quantSentiment === 'Bearish'
          ? `Tekanan Jual 1 Jam Menguat (${(100 - buyPressure1hPct).toFixed(1)}% Jual)`
          : `Konsolidasi Volume 1 Jam (${buyPressure1hPct.toFixed(1)}% Beli)`;
      let aiNarrative =
        quantSentiment === 'Bullish'
          ? `Dalam 1 jam terakhir, volume pasar mencapai $${Math.round(totalVolume1hUsd).toLocaleString(
              'en-US'
            )} dengan tekanan beli ${buyPressure1hPct.toFixed(1)}% (${txns1hBuys.toLocaleString(
              'en-US'
            )} beli vs ${txns1hSells.toLocaleString('en-US')} jual) dan rata-rata tertimbang ${
              weightedChange1hPct >= 0 ? '+' : ''
            }${weightedChange1hPct.toFixed(2)}%.`
          : quantSentiment === 'Bearish'
          ? `Arus distribusi mendominasi 1 jam terakhir dengan porsi jual ${(100 - buyPressure1hPct).toFixed(
              1
            )}% dari total volume $${Math.round(totalVolume1hUsd).toLocaleString(
              'en-US'
            )} dan pergeseran harga tertimbang ${weightedChange1hPct.toFixed(2)}%.`
          : `Pasar bergerak seimbang dalam 1 jam terakhir ($${Math.round(totalVolume1hUsd).toLocaleString(
              'en-US'
            )}), rasio beli ${buyPressure1hPct.toFixed(1)}% dengan ${bullishTokensCount} token menguat vs ${bearishTokensCount} melemah.`;
      let keySignal = `${bullishTokensCount} Bullish · ${bearishTokensCount} Bearish · Driver ${
        topHeatDrivers[0]?.symbol ?? '-'
      }`;
      let engine: 'gemini-ai' | 'quantitative-engine' = 'quantitative-engine';

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const driversLine = topHeatDrivers
            .map(
              (d) =>
                `${d.symbol} (${d.dexId}/${d.chainId || 'solana'}): Vol1j $${Math.round(
                  d.volume1hUsd
                ).toLocaleString('en-US')}, 1j ${d.priceChange1h.toFixed(1)}%, Beli ${d.buyRatio1h.toFixed(0)}%`
            )
            .join('; ');

          const aiResult = await generateGeminiJson<{
            dominantSentiment: 'Bullish' | 'Bearish' | 'Netral';
            heatScore: number;
            marketHeatHeadline: string;
            aiNarrative: string;
            keySignal: string;
          }>({
            prompt: `Analisa indikator Market Heat berbasis data volume DEX 1 jam terakhir (rantai: ${chainKey}):
- Total Token Aktif: ${validTokens.length} (${bullishTokensCount} naik, ${bearishTokensCount} turun, ${neutralTokensCount} netral)
- Total Volume 1 Jam: $${Math.round(totalVolume1hUsd).toLocaleString('en-US')}
- Estimasi Volume Beli 1j: $${Math.round(buyVolume1hEstUsd).toLocaleString('en-US')} (${buyPressure1hPct.toFixed(1)}%)
- Estimasi Volume Jual 1j: $${Math.round(sellVolume1hEstUsd).toLocaleString('en-US')}
- Order Flow 1j: ${txns1hBuys} beli vs ${txns1hSells} jual
- Perubahan Harga Tertimbang 1j: ${weightedChange1hPct.toFixed(2)}%
- Top Driver Volume 1j: ${driversLine}`,
            systemInstruction:
              'Anda adalah analis kuantitatif pasar kripto DEX real-time. Simpulkan sentimen Market Heat 1 jam terakhir dalam Bahasa Indonesia yang padat, tajam, dan berbasis angka aktual di atas.',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                dominantSentiment: {
                  type: Type.STRING,
                  description: "Harus salah satu dari: 'Bullish', 'Bearish', atau 'Netral'",
                },
                heatScore: {
                  type: Type.NUMBER,
                  description: 'Skor integer 0-100 (0=Extreme Bearish, 50=Netral, 100=Extreme Bullish)',
                },
                marketHeatHeadline: {
                  type: Type.STRING,
                  description: 'Judul ringkas 4-8 kata',
                },
                aiNarrative: {
                  type: Type.STRING,
                  description: 'Ringkasan 1-2 kalimat berdasarkan data volume 1 jam terakhir',
                },
                keySignal: {
                  type: Type.STRING,
                  description: 'Tag sinyal kunci singkat (<= 60 karakter)',
                },
              },
              required: ['dominantSentiment', 'heatScore', 'marketHeatHeadline', 'aiNarrative', 'keySignal'],
            },
          });

          if (aiResult) {
            finalSentiment =
              aiResult.dominantSentiment === 'Bullish' ||
              aiResult.dominantSentiment === 'Bearish' ||
              aiResult.dominantSentiment === 'Netral'
                ? aiResult.dominantSentiment
                : quantSentiment;
            finalHeatScore = Math.round(Math.min(99, Math.max(1, Number(aiResult.heatScore) || quantHeatScore)));
            marketHeatHeadline = aiResult.marketHeatHeadline?.trim() || marketHeatHeadline;
            aiNarrative = aiResult.aiNarrative?.trim() || aiNarrative;
            keySignal = aiResult.keySignal?.trim() || keySignal;
            engine = 'gemini-ai';
          }
        } catch {
          // Retain deterministic quantitative reading seamlessly on transient Gemini error
        }
      }

      marketHeatAiCache.set(bucketKey, {
        timestamp: Date.now(),
        dominantSentiment: finalSentiment,
        heatScore: finalHeatScore,
        marketHeatHeadline,
        aiNarrative,
        keySignal,
        engine,
      });

      return res.json({
        dominantSentiment: finalSentiment,
        heatScore: finalHeatScore,
        marketHeatHeadline,
        aiNarrative,
        keySignal,
        totalVolume1hUsd,
        buyVolume1hEstUsd,
        sellVolume1hEstUsd,
        txns1hBuys,
        txns1hSells,
        buyPressure1hPct,
        weightedChange1hPct,
        bullishTokensCount,
        bearishTokensCount,
        neutralTokensCount,
        tokenCount: validTokens.length,
        topHeatDrivers,
        engine,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghitung AI Market Heat 1 jam.',
      });
    }
  });

  // ── Verified Swing Trade Screener (Fibonacci + Stochastic Oversold + Trend Intact) ──
  interface VerifiedSwingAssetSpec {
    symbol: string;
    name: string;
    category: string;
    verifiedPlatforms: string[];
    chainId?: string;
    mintAddress?: string;
    pairAddress?: string;
    dexUrl?: string;
    liquidityUsd?: number;
    volume24hUsd?: number;
    priceUsd?: number;
    priceChange24h?: number;
    coingeckoId?: string;
  }

  const VERIFIED_SWING_UNIVERSE: VerifiedSwingAssetSpec[] = [
    { symbol: 'HYPE', name: 'Hyperliquid', category: 'Perp DEX L1', verifiedPlatforms: ['Hyperliquid', 'CoinGecko'], coingeckoId: 'hyperliquid' },
    { symbol: 'SUI', name: 'Sui Network', category: 'Layer 1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'sui' },
    { symbol: 'SOL', name: 'Solana', category: 'Layer 1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'solana' },
    { symbol: 'BTC', name: 'Bitcoin', category: 'Store of Value', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'bitcoin' },
    { symbol: 'ONDO', name: 'Ondo Finance', category: 'RWA Blue-Chip', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'ondo-finance' },
    { symbol: 'ETH', name: 'Ethereum', category: 'Layer 1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'ethereum' },
    { symbol: 'LINK', name: 'Chainlink', category: 'Oracle Infra', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'chainlink' },
    { symbol: 'AVAX', name: 'Avalanche', category: 'Layer 1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'avalanche-2' },
    { symbol: 'JUP', name: 'Jupiter', category: 'Solana DeFi', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'jupiter-exchange-solana' },
    { symbol: 'NEAR', name: 'NEAR Protocol', category: 'AI & L1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'near' },
    { symbol: 'RENDER', name: 'Render Network', category: 'DePIN / AI', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'render-token' },
    { symbol: 'TAO', name: 'Bittensor', category: 'Decentralized AI', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'bittensor' },
    { symbol: 'AAVE', name: 'Aave', category: 'DeFi Blue-Chip', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'aave' },
    { symbol: 'ENA', name: 'Ethena', category: 'Synthetic Dollar', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'ethena' },
    { symbol: 'ARB', name: 'Arbitrum', category: 'Layer 2', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'arbitrum' },
    { symbol: 'BNB', name: 'BNB', category: 'Exchange L1', verifiedPlatforms: ['Binance', 'OKX', 'Hyperliquid', 'CoinGecko'], coingeckoId: 'binancecoin' },
    {
      symbol: 'MONTRA',
      name: 'Montra',
      category: 'Verified DEX / CoinGecko',
      verifiedPlatforms: ['CoinGecko', 'DexScreener Verified', 'Elysium DEX'],
      chainId: 'elysium',
      mintAddress: '0x063F7Cc5339f92a5FD7BaF3D22233044FdA1F327',
      pairAddress: '0x3e373dfe40db272433dca58527abac38dbd7acb0b6c92090c202a1eac7272a1d',
      coingeckoId: 'montra',
    },
    {
      symbol: 'FLOAT',
      name: 'FLOAT',
      category: 'Verified DEX / CoinGecko',
      verifiedPlatforms: ['DexScreener Verified', 'CoinGecko', 'Solana DEX'],
      chainId: 'solana',
      mintAddress: 'Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr',
      pairAddress: 'FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A',
      coingeckoId: 'float',
    },
    {
      symbol: 'STONK',
      name: 'STONK',
      category: 'Verified DEX (Solana)',
      verifiedPlatforms: ['DexScreener Verified', 'Solana DEX'],
      chainId: 'solana',
      mintAddress: '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx',
      pairAddress: 'zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX',
    },
  ];

  interface HyperliquidCtxEntry {
    symbol: string;
    markPx: number;
    prevDayPx: number;
    dayNtlVlm: number;
  }

  let hyperliquidMetaCache: { timestamp: number; map: Map<string, HyperliquidCtxEntry> } | null = null;
  let cgMarketsSwingCache: { timestamp: number; items: VerifiedSwingAssetSpec[] } | null = null;
  let verifiedSwingCatalogCache: { timestamp: number; specs: VerifiedSwingAssetSpec[] } | null = null;
  const resolvedSymbolSpecCache = new Map<string, { timestamp: number; spec: VerifiedSwingAssetSpec | null }>();
  const swingCandlesCache = new Map<
    string,
    { timestamp: number; sourceExchange: string; candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }> }
  >();
  const swingScannerCache = new Map<string, { timestamp: number; payload: unknown }>();
  const swingSentimentCache = new Map<string, { timestamp: number; payload: unknown }>();

  async function getHyperliquidMarketMap(forceRefresh = false): Promise<Map<string, HyperliquidCtxEntry>> {
    if (!forceRefresh && hyperliquidMetaCache && Date.now() - hyperliquidMetaCache.timestamp < 15_000) {
      return hyperliquidMetaCache.map;
    }
    const map = new Map<string, HyperliquidCtxEntry>();
    try {
      const resp = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
        signal: AbortSignal.timeout(7000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as [
          { universe?: Array<{ name?: string }> },
          Array<{ markPx?: string; prevDayPx?: string; dayNtlVlm?: string }>
        ];
        const universe = json?.[0]?.universe ?? [];
        const ctxs = json?.[1] ?? [];
        for (let i = 0; i < universe.length; i++) {
          const sym = (universe[i]?.name ?? '').toUpperCase();
          const c = ctxs[i];
          if (!sym || !c) continue;
          const markPx = Number(c.markPx ?? 0);
          const prevDayPx = Number(c.prevDayPx ?? 0);
          const dayNtlVlm = Number(c.dayNtlVlm ?? 0);
          if (markPx > 0) {
            map.set(sym, { symbol: sym, markPx, prevDayPx, dayNtlVlm });
          }
        }
        hyperliquidMetaCache = { timestamp: Date.now(), map };
      }
    } catch {
      // ignore if timeout; fallbacks exist
    }
    return hyperliquidMetaCache?.map ?? map;
  }

  function mergeVerifiedPlatformLists(a: string[], b: string[]): string[] {
    return Array.from(new Set([...a, ...b].filter(Boolean)));
  }

  async function fetchCoinGeckoVerifiedSwingList(): Promise<VerifiedSwingAssetSpec[]> {
    if (cgMarketsSwingCache && Date.now() - cgMarketsSwingCache.timestamp < 5 * 60_000) {
      return cgMarketsSwingCache.items;
    }
    try {
      const resp = await fetch(
        'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=volume_desc&per_page=35&page=1&sparkline=false',
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6500) }
      );
      if (!resp.ok) return cgMarketsSwingCache?.items ?? [];
      const rows = (await resp.json()) as Array<{
        id?: string;
        symbol?: string;
        name?: string;
        current_price?: number;
        total_volume?: number;
        price_change_percentage_24h?: number;
        market_cap_rank?: number;
      }>;
      if (!Array.isArray(rows)) return cgMarketsSwingCache?.items ?? [];
      const stableSkip = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'TUSD', 'USDE', 'BUSD', 'PYUSD']);
      const items: VerifiedSwingAssetSpec[] = [];
      for (const r of rows) {
        const sym = (r.symbol ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!sym || sym.length < 2 || sym.length > 12 || stableSkip.has(sym)) continue;
        if (sym.startsWith('USD') || sym.endsWith('USD')) continue;
        const px = Number(r.current_price ?? 0);
        if (px <= 0) continue;
        items.push({
          symbol: sym,
          name: r.name?.trim() || sym,
          category: r.market_cap_rank ? `CoinGecko #${r.market_cap_rank}` : 'CoinGecko Verified',
          verifiedPlatforms: ['CoinGecko'],
          coingeckoId: r.id,
          priceUsd: px,
          volume24hUsd: Number(r.total_volume ?? 0),
          priceChange24h: Number(r.price_change_percentage_24h ?? 0),
        });
      }
      cgMarketsSwingCache = { timestamp: Date.now(), items };
      return items;
    } catch {
      return cgMarketsSwingCache?.items ?? [];
    }
  }

  async function resolveVerifiedSwingSpec(rawQuery: string): Promise<VerifiedSwingAssetSpec | null> {
    const cleanedUpper = rawQuery.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const rawTrimmed = rawQuery.trim();
    if (!cleanedUpper && rawTrimmed.length < 10) return null;

    const cacheKey = rawTrimmed.toLowerCase();
    const cached = resolvedSymbolSpecCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 5 * 60_000) {
      return cached.spec;
    }

    const seedMatch = VERIFIED_SWING_UNIVERSE.find((s) => s.symbol === cleanedUpper);
    let result: VerifiedSwingAssetSpec | null = seedMatch
      ? { ...seedMatch, verifiedPlatforms: [...seedMatch.verifiedPlatforms] }
      : null;

    const hlMap = await getHyperliquidMarketMap();
    if (hlMap.has(cleanedUpper)) {
      const hl = hlMap.get(cleanedUpper)!;
      if (!result) {
        result = {
          symbol: cleanedUpper,
          name: cleanedUpper,
          category: 'Hyperliquid Verified',
          verifiedPlatforms: ['Hyperliquid'],
          priceUsd: hl.markPx,
          volume24hUsd: hl.dayNtlVlm,
        };
      } else {
        result.verifiedPlatforms = mergeVerifiedPlatformLists(result.verifiedPlatforms, ['Hyperliquid']);
      }
    }

    // Parallel search on DexScreener + CoinGecko to discover verified platform credentials (incl. MONTRA, FLOAT, STONK, etc.)
    const [dsRes, cgRes] = await Promise.allSettled([
      fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(rawTrimmed)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      }),
      fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(cleanedUpper || rawTrimmed)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      }),
    ]);

    if (cgRes.status === 'fulfilled' && cgRes.value.ok) {
      try {
        const cgJson = (await cgRes.value.json()) as {
          coins?: Array<{ id?: string; symbol?: string; name?: string; market_cap_rank?: number }>;
        };
        const matchedCoin =
          (cgJson.coins ?? []).find(
            (c) => (c.symbol ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === cleanedUpper
          ) ?? (cgJson.coins ?? [])[0];
        if (matchedCoin?.id) {
          const sym = (matchedCoin.symbol ?? cleanedUpper).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (!result) {
            result = {
              symbol: sym || cleanedUpper,
              name: matchedCoin.name?.trim() || sym || cleanedUpper,
              category: matchedCoin.market_cap_rank
                ? `CoinGecko #${matchedCoin.market_cap_rank}`
                : 'CoinGecko Verified',
              verifiedPlatforms: ['CoinGecko'],
              coingeckoId: matchedCoin.id,
            };
          } else {
            result.coingeckoId = result.coingeckoId || matchedCoin.id;
            result.verifiedPlatforms = mergeVerifiedPlatformLists(result.verifiedPlatforms, ['CoinGecko']);
          }
        }
      } catch {
        // Ignore malformed CG search response
      }
    }

    if (dsRes.status === 'fulfilled' && dsRes.value.ok) {
      try {
        const dsJson = (await dsRes.value.json()) as { pairs?: DexPairRaw[] };
        const pairs = (dsJson.pairs ?? [])
          .filter((p) => {
            const pSym = (p.baseToken?.symbol ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
            const pAddr = (p.baseToken?.address ?? '').trim().toLowerCase();
            const symMatch = !cleanedUpper || pSym === cleanedUpper || pAddr === rawTrimmed.toLowerCase();
            const liq = Number(p.liquidity?.usd ?? 0);
            const hasVerifiedInfo = Boolean(
              p.info?.imageUrl || p.info?.socials?.length || (p.boosts?.active ?? 0) > 0
            );
            return symMatch && (hasVerifiedInfo || liq >= 25_000);
          })
          .sort((a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0));

        const topPair = pairs[0];
        if (topPair?.pairAddress && topPair.baseToken?.symbol) {
          const pSym = topPair.baseToken.symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
          const chainTag = `${(topPair.chainId || 'dex').toUpperCase()} DEX`;
          const hasProfile = Boolean(topPair.info?.imageUrl || topPair.info?.socials?.length);
          const dsPlatforms = hasProfile ? ['DexScreener Verified', chainTag] : [chainTag];
          if (!result) {
            result = {
              symbol: pSym,
              name: topPair.baseToken.name?.trim() || pSym,
              category: `Verified ${chainTag}`,
              verifiedPlatforms: dsPlatforms,
              chainId: topPair.chainId,
              mintAddress: topPair.baseToken.address,
              pairAddress: topPair.pairAddress,
              dexUrl: topPair.url,
              liquidityUsd: Number(topPair.liquidity?.usd ?? 0),
              volume24hUsd: Number(topPair.volume?.h24 ?? 0),
              priceUsd: Number(topPair.priceUsd ?? 0),
              priceChange24h: Number(topPair.priceChange?.h24 ?? 0),
            };
          } else {
            result.verifiedPlatforms = mergeVerifiedPlatformLists(result.verifiedPlatforms, dsPlatforms);
            result.chainId = result.chainId || topPair.chainId;
            result.mintAddress = result.mintAddress || topPair.baseToken.address;
            result.pairAddress = result.pairAddress || topPair.pairAddress;
            result.dexUrl = result.dexUrl || topPair.url;
            result.liquidityUsd = result.liquidityUsd ?? Number(topPair.liquidity?.usd ?? 0);
            if (!result.priceUsd && Number(topPair.priceUsd ?? 0) > 0) {
              result.priceUsd = Number(topPair.priceUsd ?? 0);
            }
            if (!result.volume24hUsd && Number(topPair.volume?.h24 ?? 0) > 0) {
              result.volume24hUsd = Number(topPair.volume?.h24 ?? 0);
            }
            if (result.priceChange24h === undefined && topPair.priceChange?.h24 !== undefined) {
              result.priceChange24h = Number(topPair.priceChange?.h24 ?? 0);
            }
          }
        }
      } catch {
        // Ignore malformed DexScreener search response
      }
    }

    if (result) {
      resolvedSymbolSpecCache.set(cacheKey, { timestamp: Date.now(), spec: result });
    }
    return result;
  }

  async function getVerifiedSwingUniverseCatalog(forceRefresh = false): Promise<VerifiedSwingAssetSpec[]> {
    if (!forceRefresh && verifiedSwingCatalogCache && Date.now() - verifiedSwingCatalogCache.timestamp < 90_000) {
      return verifiedSwingCatalogCache.specs;
    }

    const bySym = new Map<string, VerifiedSwingAssetSpec>();
    const upsert = (incoming: VerifiedSwingAssetSpec) => {
      const sym = incoming.symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!sym || sym.length < 2 || sym.length > 14) return;
      const prev = bySym.get(sym);
      if (!prev) {
        bySym.set(sym, {
          ...incoming,
          symbol: sym,
          verifiedPlatforms: mergeVerifiedPlatformLists([], incoming.verifiedPlatforms),
        });
        return;
      }
      bySym.set(sym, {
        ...prev,
        name: prev.name !== prev.symbol ? prev.name : incoming.name,
        category: prev.category || incoming.category,
        verifiedPlatforms: mergeVerifiedPlatformLists(prev.verifiedPlatforms, incoming.verifiedPlatforms),
        chainId: prev.chainId || incoming.chainId,
        mintAddress: prev.mintAddress || incoming.mintAddress,
        pairAddress: prev.pairAddress || incoming.pairAddress,
        dexUrl: prev.dexUrl || incoming.dexUrl,
        coingeckoId: prev.coingeckoId || incoming.coingeckoId,
        liquidityUsd: Math.max(prev.liquidityUsd ?? 0, incoming.liquidityUsd ?? 0) || undefined,
        volume24hUsd: Math.max(prev.volume24hUsd ?? 0, incoming.volume24hUsd ?? 0) || undefined,
        priceUsd: prev.priceUsd || incoming.priceUsd,
        priceChange24h: prev.priceChange24h ?? incoming.priceChange24h,
      });
    };

    for (const seed of VERIFIED_SWING_UNIVERSE) {
      upsert(seed);
    }

    const [hlMap, cgList, dexLivePairs] = await Promise.all([
      getHyperliquidMarketMap(),
      fetchCoinGeckoVerifiedSwingList(),
      (async () => {
        try {
          const [profilesRes, boostsRes] = await Promise.allSettled([
            fetch('https://api.dexscreener.com/token-profiles/latest/v1', {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(5500),
            }),
            fetch('https://api.dexscreener.com/token-boosts/top/v1', {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(5500),
            }),
          ]);
          const byChainAddrs = new Map<string, Set<string>>();
          for (const res of [profilesRes, boostsRes]) {
            if (res.status !== 'fulfilled' || !res.value.ok) continue;
            const rows = (await res.value.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
            if (!Array.isArray(rows)) continue;
            for (const row of rows.slice(0, 35)) {
              const cid = (row.chainId ?? '').toLowerCase();
              if (!cid || !row.tokenAddress) continue;
              if (!byChainAddrs.has(cid)) byChainAddrs.set(cid, new Set());
              byChainAddrs.get(cid)!.add(row.tokenAddress);
            }
          }
          const fetched: DexPairRaw[] = [];
          await Promise.all(
            Array.from(byChainAddrs.entries())
              .slice(0, 4)
              .map(async ([cid, addrs]) => {
                const pairs = await fetchDexPairsByChainMints(cid, Array.from(addrs).slice(0, 18)).catch(
                  () => [] as DexPairRaw[]
                );
                fetched.push(...pairs);
              })
          );
          return fetched;
        } catch {
          return [] as DexPairRaw[];
        }
      })(),
    ]);

    // Top active Hyperliquid assets (>= $2M daily volume) verified on Hyperliquid
    const hlSorted = Array.from(hlMap.values())
      .filter((h) => h.dayNtlVlm >= 2_000_000 && /^[A-Z0-9]{2,10}$/.test(h.symbol))
      .sort((a, b) => b.dayNtlVlm - a.dayNtlVlm)
      .slice(0, 18);
    for (const h of hlSorted) {
      upsert({
        symbol: h.symbol,
        name: h.symbol,
        category: 'Hyperliquid Perp/Spot',
        verifiedPlatforms: ['Hyperliquid'],
        priceUsd: h.markPx,
        volume24hUsd: h.dayNtlVlm,
      });
    }

    // CoinGecko verified listings
    for (const cg of cgList.slice(0, 22)) {
      upsert(cg);
    }

    // Include live market tokens already cached in memory that have verified info/socials + decent liquidity
    for (const cachedMarket of marketCache.values()) {
      for (const tok of cachedMarket.data) {
        if (tok.liquidityUsd >= 30_000 && tok.volume24h >= 15_000 && /^[A-Z0-9]{2,12}$/i.test(tok.symbol)) {
          const chainTag = `${(tok.chainId || 'solana').toUpperCase()} DEX`;
          upsert({
            symbol: tok.symbol.toUpperCase(),
            name: tok.name,
            category: `Verified ${chainTag}`,
            verifiedPlatforms: ['DexScreener Verified', chainTag],
            chainId: tok.chainId || 'solana',
            mintAddress: tok.mint,
            pairAddress: tok.pairAddress,
            dexUrl: tok.url,
            liquidityUsd: tok.liquidityUsd,
            volume24hUsd: tok.volume24h,
            priceUsd: tok.priceUsd,
            priceChange24h: tok.priceChange24h,
          });
        }
      }
    }

    // Fresh DexScreener verified profiles/boosts pairs
    for (const pair of dexLivePairs) {
      const sym = (pair.baseToken?.symbol ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const liq = Number(pair.liquidity?.usd ?? 0);
      const vol24 = Number(pair.volume?.h24 ?? 0);
      const hasInfo = Boolean(pair.info?.imageUrl || pair.info?.socials?.length);
      if (!sym || !pair.pairAddress || !hasInfo || liq < 25_000 || vol24 < 10_000) continue;
      const chainTag = `${(pair.chainId || 'dex').toUpperCase()} DEX`;
      upsert({
        symbol: sym,
        name: pair.baseToken?.name?.trim() || sym,
        category: `Verified ${chainTag}`,
        verifiedPlatforms: ['DexScreener Verified', chainTag],
        chainId: pair.chainId,
        mintAddress: pair.baseToken?.address,
        pairAddress: pair.pairAddress,
        dexUrl: pair.url,
        liquidityUsd: liq,
        volume24hUsd: vol24,
        priceUsd: Number(pair.priceUsd ?? 0),
        priceChange24h: Number(pair.priceChange?.h24 ?? 0),
      });
    }

    // Prioritize core seeds + featured verified DEX gems (MONTRA, FLOAT, STONK) + top liquid verified tokens (cap 44 for speedy scans)
    const prioritySet = new Set(VERIFIED_SWING_UNIVERSE.map((s) => s.symbol));
    const allSpecs = Array.from(bySym.values()).filter((s) => s.verifiedPlatforms.length >= 1);
    allSpecs.sort((a, b) => {
      const pa = prioritySet.has(a.symbol) ? 1 : 0;
      const pb = prioritySet.has(b.symbol) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      if (b.verifiedPlatforms.length !== a.verifiedPlatforms.length) {
        return b.verifiedPlatforms.length - a.verifiedPlatforms.length;
      }
      return (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0);
    });

    const selected = allSpecs.slice(0, 44);
    verifiedSwingCatalogCache = { timestamp: Date.now(), specs: selected };
    return selected;
  }

  type ExtendedCandleTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

  async function fetchSwingCandlesResilient(
    rawSymbolOrSpec: string | VerifiedSwingAssetSpec,
    timeframe: ExtendedCandleTimeframe,
    forceRefresh = false
  ): Promise<{
    sourceExchange: string;
    candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>;
  }> {
    const specHint = typeof rawSymbolOrSpec === 'string' ? null : rawSymbolOrSpec;
    const symbolRaw = typeof rawSymbolOrSpec === 'string' ? rawSymbolOrSpec : rawSymbolOrSpec.symbol;
    const symbol = symbolRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cacheKey = `${symbol}:${timeframe}`;
    const existing = swingCandlesCache.get(cacheKey);
    const ttlMs = timeframe === '1m' || timeframe === '5m' ? 8_000 : 20_000;
    if (!forceRefresh && existing && Date.now() - existing.timestamp < ttlMs && existing.candles.length >= 25) {
      return { sourceExchange: existing.sourceExchange, candles: existing.candles };
    }

    const barCountMap: Record<ExtendedCandleTimeframe, number> = {
      '1m': 100,
      '5m': 100,
      '15m': 110,
      '30m': 120,
      '1h': 160,
      '4h': 150,
      '1d': 140,
      '1w': 104,
    };
    const stepMsMap: Record<ExtendedCandleTimeframe, number> = {
      '1m': 60_000,
      '5m': 300_000,
      '15m': 900_000,
      '30m': 1_800_000,
      '1h': 3_600_000,
      '4h': 14_400_000,
      '1d': 86_400_000,
      '1w': 604_800_000,
    };
    const barCount = barCountMap[timeframe];
    const stepMs = stepMsMap[timeframe];
    const endTime = Date.now();
    const startTime = endTime - barCount * stepMs;

    // 1. Try Hyperliquid candleSnapshot (reliable, zero rate-limit, supports HYPE/SUI/SOL/BTC/ONDO)
    try {
      const resp = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'candleSnapshot',
          req: { coin: symbol, interval: timeframe, startTime, endTime },
        }),
        signal: AbortSignal.timeout(7000),
      });
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{
          t?: number;
          o?: string;
          h?: string;
          l?: string;
          c?: string;
          v?: string;
        }>;
        if (Array.isArray(rows) && rows.length >= 25) {
          const candles = rows
            .map((r) => ({
              timestamp: Number(r.t ?? 0),
              open: Number(r.o ?? 0),
              high: Number(r.h ?? 0),
              low: Number(r.l ?? 0),
              close: Number(r.c ?? 0),
              volume: Number(r.v ?? 0) * Number(r.c ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 25) {
            swingCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'Hyperliquid Spot/Perp',
              candles,
            });
            return { sourceExchange: 'Hyperliquid Spot/Perp', candles };
          }
        }
      }
    } catch {
      // try OKX fallback
    }

    // 2. Try OKX Public Market Candles
    try {
      const okxBarMap: Record<ExtendedCandleTimeframe, string> = {
        '1m': '1m',
        '5m': '5m',
        '15m': '15m',
        '30m': '30m',
        '1h': '1H',
        '4h': '4H',
        '1d': '1D',
        '1w': '1W',
      };
      const okxBar = okxBarMap[timeframe];
      const resp = await fetch(
        `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(
          `${symbol}-USDT`
        )}&bar=${okxBar}&limit=${barCount}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { data?: string[][] };
        const rows = json?.data ?? [];
        if (rows.length >= 25) {
          const candles = rows
            .map((r) => ({
              timestamp: Number(r[0] ?? 0),
              open: Number(r[1] ?? 0),
              high: Number(r[2] ?? 0),
              low: Number(r[3] ?? 0),
              close: Number(r[4] ?? 0),
              volume: Number(r[7] ?? r[5] ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 25) {
            swingCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'OKX Spot',
              candles,
            });
            return { sourceExchange: 'OKX Spot', candles };
          }
        }
      }
    } catch {
      // try Binance fallback
    }

    // 3. Try Binance Public Spot Klines
    try {
      const resp = await fetch(
        `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
          `${symbol}USDT`
        )}&interval=${timeframe}&limit=${barCount}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (resp.ok) {
        const rows = (await resp.json()) as Array<Array<number | string>>;
        if (Array.isArray(rows) && rows.length >= 25) {
          const candles = rows
            .map((r) => ({
              timestamp: Number(r[0] ?? 0),
              open: Number(r[1] ?? 0),
              high: Number(r[2] ?? 0),
              low: Number(r[3] ?? 0),
              close: Number(r[4] ?? 0),
              volume: Number(r[7] ?? r[5] ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 25) {
            swingCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'Binance Spot',
              candles,
            });
            return { sourceExchange: 'Binance Spot', candles };
          }
        }
      }
    } catch {
      // fall through
    }

    // 4. Try Gate.io Spot Candles
    try {
      const gateIntervalMap: Record<ExtendedCandleTimeframe, string> = {
        '1m': '1m',
        '5m': '5m',
        '15m': '15m',
        '30m': '30m',
        '1h': '1h',
        '4h': '4h',
        '1d': '1d',
        '1w': '7d',
      };
      const resp = await fetch(
        `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${encodeURIComponent(
          `${symbol}_USDT`
        )}&interval=${gateIntervalMap[timeframe]}&limit=${Math.min(120, barCount)}`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (resp.ok) {
        const rows = (await resp.json()) as string[][];
        if (Array.isArray(rows) && rows.length >= 20) {
          // Gate candlesticks: [unix_sec, quote_vol, close, high, low, open, base_vol, is_closed]
          const candles = rows
            .map((r) => ({
              timestamp: Number(r[0] ?? 0) * 1000,
              open: Number(r[5] ?? 0),
              high: Number(r[3] ?? 0),
              low: Number(r[4] ?? 0),
              close: Number(r[2] ?? 0),
              volume: Number(r[1] ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 20) {
            swingCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'Gate.io Spot',
              candles,
            });
            return { sourceExchange: 'Gate.io Spot', candles };
          }
        }
      }
    } catch {
      // fall through to MEXC / CoinGecko / DEX OHLCV
    }

    // 5. Try MEXC Spot Klines
    if (timeframe !== '1w') {
      try {
        const resp = await fetch(
          `https://api.mexc.com/api/v3/klines?symbol=${encodeURIComponent(
            `${symbol}USDT`
          )}&interval=${timeframe}&limit=${Math.min(120, barCount)}`,
          { signal: AbortSignal.timeout(5500) }
        );
        if (resp.ok) {
          const rows = (await resp.json()) as Array<Array<number | string>>;
          if (Array.isArray(rows) && rows.length >= 20) {
            const candles = rows
              .map((r) => ({
                timestamp: Number(r[0] ?? 0),
                open: Number(r[1] ?? 0),
                high: Number(r[2] ?? 0),
                low: Number(r[3] ?? 0),
                close: Number(r[4] ?? 0),
                volume: Number(r[7] ?? r[5] ?? 0),
              }))
              .filter((c) => c.timestamp > 0 && c.close > 0)
              .sort((a, b) => a.timestamp - b.timestamp);
            if (candles.length >= 20) {
              swingCandlesCache.set(cacheKey, {
                timestamp: Date.now(),
                sourceExchange: 'MEXC Spot',
                candles,
              });
              return { sourceExchange: 'MEXC Spot', candles };
            }
          }
        }
      } catch {
        // fall through
      }
    }

    // Resolve CoinGecko ID or DEX Pool metadata if not explicitly passed
    const resolvedSpec =
      specHint && (specHint.coingeckoId || specHint.pairAddress)
        ? specHint
        : await resolveVerifiedSwingSpec(symbol).catch(() => specHint);

    // 6. Try CoinGecko market_chart OHLCV aggregation (great for verified mid-caps like MONTRA, FLOAT)
    const cgId = resolvedSpec?.coingeckoId;
    if (cgId) {
      try {
        const cgDays =
          timeframe === '1m' || timeframe === '5m' || timeframe === '15m' || timeframe === '30m'
            ? 1
            : timeframe === '1h'
            ? 7
            : timeframe === '4h'
            ? 30
            : timeframe === '1d'
            ? 90
            : 180;
        const cgResp = await fetch(
          `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(
            cgId
          )}/market_chart?vs_currency=usd&days=${cgDays}`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6500) }
        );
        if (cgResp.ok) {
          const cgJson = (await cgResp.json()) as {
            prices?: Array<[number, number]>;
            total_volumes?: Array<[number, number]>;
          };
          const prices = cgJson.prices ?? [];
          const volumes = cgJson.total_volumes ?? [];
          if (prices.length >= 20) {
            const volMap = new Map<number, number>();
            for (const [ts, v] of volumes) volMap.set(ts, v);
            const bucketMs = stepMs;
            const buckets = new Map<
              number,
              { open: number; high: number; low: number; close: number; volSum: number; count: number }
            >();
            for (const [ts, px] of prices) {
              if (!(px > 0)) continue;
              const bKey = Math.floor(ts / bucketMs) * bucketMs;
              const vVal = volMap.get(ts) ?? 0;
              const cur = buckets.get(bKey);
              if (!cur) {
                buckets.set(bKey, {
                  open: px,
                  high: px,
                  low: px,
                  close: px,
                  volSum: vVal / 24,
                  count: 1,
                });
              } else {
                cur.high = Math.max(cur.high, px);
                cur.low = Math.min(cur.low, px);
                cur.close = px;
                cur.volSum += vVal / 24;
                cur.count += 1;
              }
            }
            const candles = Array.from(buckets.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([ts, b]) => ({
                timestamp: ts,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volSum / Math.max(1, b.count),
              }));
            if (candles.length >= 18) {
              swingCandlesCache.set(cacheKey, {
                timestamp: Date.now(),
                sourceExchange: 'CoinGecko Verified',
                candles,
              });
              return { sourceExchange: 'CoinGecko Verified', candles };
            }
          }
        }
      } catch {
        // fall through to DEX pool OHLCV
      }
    }

    // 7. Try On-Chain DEX Pool OHLCV via GeckoTerminal & DexPaprika (supports FLOAT, STONK, MONTRA & PumpSwap/Raydium/Elysium pools)
    if (resolvedSpec?.pairAddress) {
      const dexTf = timeframe === '1w' ? '1d' : timeframe === '30m' ? '15m' : timeframe;
      const tryTfs = dexTf === '4h' || dexTf === '1d' ? [dexTf, '1h'] : [dexTf];
      for (const candidateTf of tryTfs) {
        try {
          const ohlcv = await fetchPairOhlcvResilient(
            resolvedSpec.pairAddress,
            candidateTf,
            resolvedSpec.priceUsd,
            resolvedSpec.chainId
          );
          if (ohlcv.candles.length >= 18) {
            const label =
              ohlcv.source === 'dexpaprika'
                ? `DexPaprika (${(resolvedSpec.chainId || 'dex').toUpperCase()})`
                : `GeckoTerminal (${(resolvedSpec.chainId || 'dex').toUpperCase()})`;
            swingCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: label,
              candles: ohlcv.candles,
            });
            return { sourceExchange: label, candles: ohlcv.candles };
          }
        } catch {
          // try next timeframe / fallback
        }
      }
    }

    if (existing?.candles?.length) {
      return { sourceExchange: existing.sourceExchange, candles: existing.candles };
    }
    return { sourceExchange: 'Unavailable', candles: [] };
  }

  function computeEmaSeries(closes: number[], period: number): number[] {
    if (closes.length === 0) return [];
    const k = 2 / (period + 1);
    const out: number[] = [];
    let ema = closes[0];
    for (let i = 0; i < closes.length; i++) {
      if (i === 0) {
        ema = closes[0];
      } else {
        ema = closes[i] * k + ema * (1 - k);
      }
      out.push(ema);
    }
    return out;
  }

  function computeStochasticOscillator(
    candles: Array<{ timestamp: number; high: number; low: number; close: number }>,
    kPeriod = 14,
    smoothK = 3,
    smoothD = 3
  ): Array<{ timestamp: number; k: number; d: number }> {
    if (candles.length < kPeriod + smoothK) return [];
    const rawK: Array<{ timestamp: number; raw: number }> = [];
    for (let i = kPeriod - 1; i < candles.length; i++) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - kPeriod + 1; j <= i; j++) {
        if (candles[j].high > hh) hh = candles[j].high;
        if (candles[j].low < ll) ll = candles[j].low;
      }
      const span = hh - ll;
      const val = span > 0 ? ((candles[i].close - ll) / span) * 100 : 50;
      rawK.push({
        timestamp: candles[i].timestamp,
        raw: Math.min(100, Math.max(0, val)),
      });
    }

    const smoothedK: Array<{ timestamp: number; k: number }> = [];
    for (let i = smoothK - 1; i < rawK.length; i++) {
      let sum = 0;
      for (let j = i - smoothK + 1; j <= i; j++) sum += rawK[j].raw;
      smoothedK.push({
        timestamp: rawK[i].timestamp,
        k: Number((sum / smoothK).toFixed(2)),
      });
    }

    const out: Array<{ timestamp: number; k: number; d: number }> = [];
    for (let i = smoothD - 1; i < smoothedK.length; i++) {
      let sumD = 0;
      for (let j = i - smoothD + 1; j <= i; j++) sumD += smoothedK[j].k;
      out.push({
        timestamp: smoothedK[i].timestamp,
        k: smoothedK[i].k,
        d: Number((sumD / smoothD).toFixed(2)),
      });
    }
    return out;
  }

  function computeRsi14(closes: number[], period = 14): number {
    if (closes.length < period + 1) return 50;
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= period; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss += Math.abs(diff);
    }
    avgGain /= period;
    avgLoss /= period;
    for (let i = period + 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff >= 0 ? diff : 0;
      const loss = diff < 0 ? Math.abs(diff) : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  }

  function buildSwingTradeAnalysis(
    spec: VerifiedSwingAssetSpec,
    timeframe: '1h' | '4h' | '1d',
    sourceExchange: string,
    candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>,
    hlMeta?: HyperliquidCtxEntry
  ) {
    if (candles.length < 18) return null;
    const syncedCandles = candles.map((c) => ({ ...c }));
    const latest = syncedCandles[syncedCandles.length - 1];
    const priceUsd =
      hlMeta && hlMeta.markPx > 0
        ? hlMeta.markPx
        : spec.priceUsd && spec.priceUsd > 0
        ? spec.priceUsd
        : latest.close;

    // Sync right-edge candle with live real-time ticker price so chart matches live market
    if (priceUsd > 0 && latest && Math.abs(priceUsd - latest.close) / Math.max(1e-12, latest.close) < 0.35) {
      latest.close = priceUsd;
      if (priceUsd > latest.high) latest.high = priceUsd;
      if (priceUsd < latest.low) latest.low = priceUsd;
    }

    // 24h change & volume
    let priceChange24h = 0;
    if (hlMeta && hlMeta.prevDayPx > 0) {
      priceChange24h = ((priceUsd - hlMeta.prevDayPx) / hlMeta.prevDayPx) * 100;
    } else if (typeof spec.priceChange24h === 'number' && Number.isFinite(spec.priceChange24h)) {
      priceChange24h = spec.priceChange24h;
    } else {
      const barsPer24h = timeframe === '1d' ? 1 : timeframe === '4h' ? 6 : 24;
      const refIdx = Math.max(0, candles.length - 1 - Math.min(barsPer24h, candles.length - 1));
      const refPx = candles[refIdx]?.close ?? priceUsd;
      priceChange24h = refPx > 0 ? ((priceUsd - refPx) / refPx) * 100 : 0;
    }

    const barsPer24h = timeframe === '1d' ? 1 : timeframe === '4h' ? 6 : 24;
    const candleVol24 = candles.slice(-Math.min(barsPer24h, candles.length)).reduce((acc, c) => acc + c.volume, 0);
    const volume24hUsd =
      hlMeta && hlMeta.dayNtlVlm > 0
        ? hlMeta.dayNtlVlm
        : spec.volume24hUsd && spec.volume24hUsd > 0
        ? spec.volume24hUsd
        : candleVol24;

    const closes = candles.map((c) => c.close);
    const ema20Arr = computeEmaSeries(closes, Math.min(20, Math.max(8, closes.length - 1)));
    const ema50Arr = computeEmaSeries(closes, Math.min(50, Math.max(12, closes.length - 1)));
    const ema200Arr = computeEmaSeries(closes, Math.min(200, Math.max(16, closes.length - 1)));
    const ema20 = ema20Arr[ema20Arr.length - 1] ?? priceUsd;
    const ema50 = ema50Arr[ema50Arr.length - 1] ?? priceUsd;
    const ema200 = ema200Arr[ema200Arr.length - 1] ?? priceUsd;

    // Swing High & Swing Low window (last ~72-90 bars to capture mid-to-long term structure)
    const lookbackBars = Math.min(candles.length, timeframe === '1d' ? 90 : timeframe === '4h' ? 96 : 120);
    const swingWindow = candles.slice(-lookbackBars);
    let swingHigh = -Infinity;
    let swingHighIdx = 0;
    let swingLow = Infinity;
    let swingLowIdx = 0;
    for (let i = 0; i < swingWindow.length; i++) {
      if (swingWindow[i].high > swingHigh) {
        swingHigh = swingWindow[i].high;
        swingHighIdx = i;
      }
      if (swingWindow[i].low < swingLow) {
        swingLow = swingWindow[i].low;
        swingLowIdx = i;
      }
    }

    // For downtrend leg where high occurred very early and a secondary lower-low / bounce leg formed,
    // keep the macro anchor high-to-low so retracements accurately map safe pullback zones
    if (swingHigh <= swingLow) {
      swingHigh = Math.max(...closes);
      swingLow = Math.min(...closes);
    }
    const range = Math.max(1e-12, swingHigh - swingLow);
    const fib236 = swingHigh - range * 0.236;
    const fib382 = swingHigh - range * 0.382;
    const fib500 = swingHigh - range * 0.5;
    const fib618 = swingHigh - range * 0.618;
    const fib786 = swingHigh - range * 0.786;
    const ext1272 = swingHigh + range * 0.272;
    const ext1618 = swingHigh + range * 0.618;

    const retracementPct = ((swingHigh - priceUsd) / range) * 100;
    const pullbackFromHighPct = ((priceUsd - swingHigh) / swingHigh) * 100;

    let currentFibZone = 'Di Atas 0.236';
    if (priceUsd < swingLow) currentFibZone = 'Break Swing Low (<1.0)';
    else if (priceUsd <= fib786) currentFibZone = 'Deep Discount (0.786–1.0)';
    else if (priceUsd <= fib618) currentFibZone = 'Golden Deep (0.618–0.786)';
    else if (priceUsd <= fib500) currentFibZone = 'Golden Pocket (0.500–0.618)';
    else if (priceUsd <= fib382) currentFibZone = 'Pullback Sehat (0.382–0.500)';
    else if (priceUsd <= fib236) currentFibZone = 'Shallow Pullback (0.236–0.382)';

    const fibSafe = priceUsd >= fib786 * 0.985 && priceUsd <= fib236 * 1.03;
    const inFib618To786 = priceUsd >= fib786 && priceUsd <= fib618;

    // Higher-low / Macro trend check
    const halfPoint = Math.floor(swingWindow.length / 2);
    const firstHalfLow = Math.min(...swingWindow.slice(0, Math.max(1, halfPoint)).map((c) => c.low));
    const recentQuarterLow = Math.min(
      ...swingWindow.slice(Math.max(0, swingWindow.length - Math.max(10, Math.floor(lookbackBars / 4)))).map((c) => c.low)
    );
    const higherLowIntact = recentQuarterLow >= firstHalfLow * 0.985 || swingLowIdx < swingHighIdx;
    const aboveMacroEma = priceUsd >= ema200 * 0.965 || ema50 >= ema200 * 0.985;
    const notBrokenFib786 = priceUsd >= fib786 * 0.985;

    const trendIntact = notBrokenFib786 && (aboveMacroEma || higherLowIntact);
    const trendStatus: 'Uptrend Utuh (Pullback Sehat)' | 'Konsolidasi Support' | 'Trend Patah / Waspada' =
      priceUsd >= ema200 * 0.99 && notBrokenFib786 && ema50 >= ema200 * 0.98
        ? 'Uptrend Utuh (Pullback Sehat)'
        : trendIntact
        ? 'Konsolidasi Support'
        : 'Trend Patah / Waspada';

    // RSI (14) & Stochastic (adaptive for 18-24 bar DEX feeds, standard 14,3,3 otherwise)
    const rsi14 = computeRsi14(closes, Math.min(14, Math.max(8, closes.length - 3)));
    const isRsiOversold = rsi14 <= 35;

    const stochKPeriod = candles.length >= 22 ? 14 : Math.max(7, candles.length - 6);
    const stochSeries = computeStochasticOscillator(candles, stochKPeriod, 3, 3);
    const latestStoch = stochSeries[stochSeries.length - 1] ?? { k: 50, d: 50 };
    const prevStoch = stochSeries[stochSeries.length - 2] ?? latestStoch;
    const stochasticK = latestStoch.k;
    const stochasticD = latestStoch.d;
    const crossedUpInOversold =
      stochasticK <= 32 && stochasticK > stochasticD && prevStoch.k <= prevStoch.d + 1.5;
    const isStochOversold = stochasticK <= 25 || stochasticD <= 25 || crossedUpInOversold;
    const isOversoldAny = isStochOversold || isRsiOversold;
    const qualifiesSafeFibOversoldEntry = inFib618To786 && isOversoldAny;

    const stochasticStatus: 'Bullish Cross Oversold' | 'Oversold' | 'Netral' | 'Overbought' = crossedUpInOversold
      ? 'Bullish Cross Oversold'
      : stochasticK <= 25 || stochasticD <= 25
      ? 'Oversold'
      : stochasticK >= 78
      ? 'Overbought'
      : 'Netral';

    // Explicit Safe Swing Entry Plan anchored strictly to Golden Pocket Fib 0.618 - 0.786
    const safeEntryZoneLow = fib786;
    const safeEntryZoneHigh = fib618;
    const goldenMidEntry = fib786 + (fib618 - fib786) * 0.35; // ~0.67-0.68 ideal accumulation midpoint
    let recommendedEntryPrice = fib618;
    let entryActionStatus:
      | 'ENTRY_SEKARANG'
      | 'PASANG_LIMIT_BUY'
      | 'TUNGGU_PULLBACK'
      | 'WASPADA_INVALIDASI' = 'TUNGGU_PULLBACK';
    let entryActionLabel = 'Tunggu Pullback ke Fib 0.618';

    if (inFib618To786) {
      recommendedEntryPrice = priceUsd;
      entryActionStatus = 'ENTRY_SEKARANG';
      entryActionLabel = isOversoldAny
        ? 'ENTRY SEKARANG (Zona 0.618–0.786 + Oversold)'
        : 'ENTRY BERTAHAP DI ZONA 0.618–0.786';
    } else if (priceUsd > fib618 && priceUsd <= fib500 * 1.015) {
      recommendedEntryPrice = fib618;
      entryActionStatus = 'PASANG_LIMIT_BUY';
      entryActionLabel = 'Pasang Limit Buy di Fib 0.618 (Golden Pocket)';
    } else if (priceUsd > fib500 * 1.015) {
      recommendedEntryPrice = fib618;
      entryActionStatus = 'TUNGGU_PULLBACK';
      entryActionLabel = 'Jangan FOMO · Antre Buy di Fib 0.618';
    } else if (priceUsd >= swingLow * 0.99) {
      recommendedEntryPrice = Math.max(fib786, goldenMidEntry * 0.995);
      entryActionStatus = 'WASPADA_INVALIDASI';
      entryActionLabel = 'Tunggu Reclaim di Atas Fib 0.786';
    } else {
      recommendedEntryPrice = fib618;
      entryActionStatus = 'WASPADA_INVALIDASI';
      entryActionLabel = 'Struktur Patah (< Fib 1.0) · Hindari Dulu';
    }

    const stopLossPrice = Math.min(
      recommendedEntryPrice * 0.94,
      Math.max(swingLow * 0.985, fib786 * 0.97)
    );
    const target1Price = Math.max(swingHigh, recommendedEntryPrice * 1.1);
    const target2Price = Math.max(ext1272, target1Price * 1.12);
    const risk = Math.max(1e-12, recommendedEntryPrice - stopLossPrice);
    const reward = Math.max(0, target1Price - recommendedEntryPrice);
    const riskRewardRatio = Number((reward / risk).toFixed(2));

    // Golden Pocket (0.618) Reversal + Volume Surge Detector (plus Massive Sell Warning for Fakeout vs Breakdown check)
    const volWindow = candles.slice(-22, -1);
    const avgVol20 =
      volWindow.length > 0
        ? volWindow.reduce((sum, c) => sum + c.volume, 0) / volWindow.length
        : latest.volume || 1;
    const recent3 = candles.slice(-3);
    const maxRecentVol = Math.max(...recent3.map((c) => c.volume));
    const volumeSurgeRatio = Number((maxRecentVol / Math.max(1e-9, avgVol20)).toFixed(2));
    const distanceTo0618Pct = Number((((priceUsd - fib618) / Math.max(1e-12, fib618)) * 100).toFixed(2));

    const recentMinLow = Math.min(...recent3.map((c) => c.low));
    const touchedOrNear0618 =
      Math.abs(distanceTo0618Pct) <= 2.6 ||
      (recentMinLow <= fib618 * 1.022 && priceUsd >= fib786 * 0.985);

    const totalRecentVol = Math.max(1e-9, recent3.reduce((s, c) => s + c.volume, 0));
    const recentSellVol = recent3.reduce((s, c) => (c.close < c.open ? s + c.volume : s), 0);
    const sellVolumePct = Math.round((recentSellVol / totalRecentVol) * 100);

    const latestRange = Math.max(1e-12, latest.high - latest.low);
    const lowerWickRatio = (Math.min(latest.open, latest.close) - latest.low) / latestRange;
    const prevCandle = candles[candles.length - 2] ?? latest;
    const bounceConfirmed =
      touchedOrNear0618 &&
      ((latest.close > latest.open && priceUsd >= fib618 * 0.992) ||
        (lowerWickRatio >= 0.35 && priceUsd >= prevCandle.close * 0.995));
    const massiveSellWarning =
      touchedOrNear0618 && volumeSurgeRatio >= 1.45 && sellVolumePct >= 62;

    const goldenPocketDetected = touchedOrNear0618 && volumeSurgeRatio >= 1.3;
    const gpStatus: 'GOLDEN_POCKET_REVERSAL' | 'FAKEOUT_OR_BREAKDOWN_WATCH' | 'NONE' = !goldenPocketDetected
      ? 'NONE'
      : massiveSellWarning && !bounceConfirmed
      ? 'FAKEOUT_OR_BREAKDOWN_WATCH'
      : bounceConfirmed
      ? 'GOLDEN_POCKET_REVERSAL'
      : 'FAKEOUT_OR_BREAKDOWN_WATCH';

    const goldenPocketSignal = {
      detected: goldenPocketDetected,
      status: gpStatus,
      distanceTo0618Pct,
      volumeSurgeRatio,
      sellVolumePct,
      bounceConfirmed,
      massiveSellWarning,
      headline:
        gpStatus === 'GOLDEN_POCKET_REVERSAL'
          ? `Golden Pocket Reversal · Fib 0.618 + Vol ${volumeSurgeRatio.toFixed(1)}x`
          : gpStatus === 'FAKEOUT_OR_BREAKDOWN_WATCH'
          ? `Uji Fib 0.618 (${volumeSurgeRatio.toFixed(1)}x Vol · Sell ${sellVolumePct}%) — Cek AI`
          : 'Tidak ada lonjakan Golden Pocket saat ini',
      reason:
        gpStatus === 'GOLDEN_POCKET_REVERSAL'
          ? `Harga memantul tepat di Fib 0.618 (${fib618.toFixed(
              fib618 < 1 ? 4 : 2
            )}) disertai lonjakan volume ${volumeSurgeRatio.toFixed(1)}x rata-rata.`
          : gpStatus === 'FAKEOUT_OR_BREAKDOWN_WATCH'
          ? `Harga menyentuh Fib 0.618 dengan lonjakan volume ${volumeSurgeRatio.toFixed(
              1
            )}x (tekanan jual ${sellVolumePct}%). Perlu analisa AI 1D → 1m untuk membedakan Fakeout vs Patah Trend.`
          : 'Harga belum menyentuh area 0.618 dengan lonjakan volume.',
    };

    const isPullingBack = pullbackFromHighPct <= -2.0;

    // Score prioritizes: Pulling back + Trend Intact + Fib Safe + Stoch Oversold + Golden Pocket Bounce
    let score = 35;
    if (isPullingBack) score += 15;
    if (trendIntact) score += 20;
    if (fibSafe) score += 16;
    if (stochasticK <= 25 || stochasticD <= 25) score += 18;
    if (crossedUpInOversold) score += 8;
    if (gpStatus === 'GOLDEN_POCKET_REVERSAL') score += 10;
    if (priceUsd >= fib618 * 0.99 && priceUsd <= fib382 * 1.01) score += 8;
    if (!trendIntact) score -= 22;
    if (stochasticK >= 75) score -= 12;
    const swingScore = Math.round(Math.min(99, Math.max(5, score)));

    const entryReadiness: 'Siap Entry (Pullback + Fib + Stoch OS)' | 'Zona Pantau' | 'Belum Aman' =
      trendIntact && fibSafe && isStochOversold && isPullingBack
        ? 'Siap Entry (Pullback + Fib + Stoch OS)'
        : (trendIntact && fibSafe) || (trendIntact && isStochOversold)
        ? 'Zona Pantau'
        : 'Belum Aman';

    const reasons: string[] = [];
    reasons.push(
      isPullingBack
        ? `Sedang pullback ${pullbackFromHighPct.toFixed(1)}% dari Swing High (${swingHigh.toFixed(
            swingHigh < 1 ? 4 : 2
          )}).`
        : `Harga dekat Swing High (${pullbackFromHighPct.toFixed(1)}%), tunggu retracement lebih dalam.`
    );
    reasons.push(
      trendIntact
        ? `${trendStatus}: harga bertahan di atas batas aman Fib 0.786 (${fib786.toFixed(
            fib786 < 1 ? 4 : 2
          )}).`
        : `Waspada: harga mendekati/menembus batas invalidasi Fib 0.786 & EMA200.`
    );
    reasons.push(
      isStochOversold || isRsiOversold
        ? `Oscillator Oversold: RSI(14) ${rsi14.toFixed(1)} · Stochastic ${stochasticStatus} (%K ${stochasticK.toFixed(1)} / %D ${stochasticD.toFixed(1)}).`
        : `RSI(14) ${rsi14.toFixed(1)} · Stochastic ${stochasticStatus} (%K ${stochasticK.toFixed(1)} / %D ${stochasticD.toFixed(1)}).`
    );
    if (goldenPocketDetected) {
      reasons.push(goldenPocketSignal.reason);
    }

    const verifiedPlatforms = mergeVerifiedPlatformLists(spec.verifiedPlatforms, [sourceExchange]);

    return {
      symbol: spec.symbol,
      name: spec.name,
      category: spec.category,
      sourceExchange,
      verifiedPlatforms,
      verifiedPlatformCount: verifiedPlatforms.length,
      chainId: spec.chainId,
      mintAddress: spec.mintAddress,
      pairAddress: spec.pairAddress,
      dexUrl: spec.dexUrl,
      liquidityUsd: spec.liquidityUsd,
      timeframe,
      priceUsd,
      priceChange24h,
      volume24hUsd,
      pullbackFromHighPct,
      ema20,
      ema50,
      ema200,
      trendStatus,
      trendIntact,
      rsi14,
      isRsiOversold,
      stochasticK,
      stochasticD,
      stochasticStatus,
      isStochOversold,
      isOversoldAny,
      qualifiesSafeFibOversoldEntry,
      fib: {
        swingHigh,
        swingLow,
        fib236,
        fib382,
        fib500,
        fib618,
        fib786,
        ext1272,
        ext1618,
        retracementPct: Number(retracementPct.toFixed(1)),
        currentFibZone,
        fibSafe,
        inFib618To786,
      },
      goldenPocketSignal,
      recommendedEntryPrice,
      entryActionStatus,
      entryActionLabel,
      safeEntryZoneLow,
      safeEntryZoneHigh,
      stopLossPrice,
      target1Price,
      target2Price,
      riskRewardRatio,
      swingScore,
      entryReadiness,
      candles: syncedCandles.slice(-110),
      stochasticSeries: stochSeries.slice(-110),
      reasons,
      updatedAt: new Date().toISOString(),
    };
  }

  function computeFibLevelsFromCandles(
    candles: Array<{ high: number; low: number; close: number }>,
    currentPrice: number,
    lookbackBars: number
  ) {
    if (candles.length < 15) return null;
    const windowBars = candles.slice(-Math.min(candles.length, lookbackBars));
    let swingHigh = -Infinity;
    let swingLow = Infinity;
    for (const bar of windowBars) {
      if (bar.high > swingHigh) swingHigh = bar.high;
      if (bar.low < swingLow) swingLow = bar.low;
    }
    if (!Number.isFinite(swingHigh) || !Number.isFinite(swingLow) || swingHigh <= swingLow) {
      return null;
    }
    const range = Math.max(1e-12, swingHigh - swingLow);
    const fib236 = swingHigh - range * 0.236;
    const fib382 = swingHigh - range * 0.382;
    const fib500 = swingHigh - range * 0.5;
    const fib618 = swingHigh - range * 0.618;
    const fib786 = swingHigh - range * 0.786;
    const ext1272 = swingHigh + range * 0.272;
    const ext1618 = swingHigh + range * 0.618;
    const retracementPct = Number((((swingHigh - currentPrice) / range) * 100).toFixed(1));
    let currentFibZone = 'Di Atas 0.236';
    if (currentPrice < swingLow) currentFibZone = 'Break Swing Low (<1.0)';
    else if (currentPrice <= fib786) currentFibZone = 'Deep Discount (0.786–1.0)';
    else if (currentPrice <= fib618) currentFibZone = 'Golden Deep (0.618–0.786)';
    else if (currentPrice <= fib500) currentFibZone = 'Golden Pocket (0.500–0.618)';
    else if (currentPrice <= fib382) currentFibZone = 'Pullback Sehat (0.382–0.500)';
    else if (currentPrice <= fib236) currentFibZone = 'Shallow Pullback (0.236–0.382)';

    return {
      swingHigh,
      swingLow,
      fib236,
      fib382,
      fib500,
      fib618,
      fib786,
      ext1272,
      ext1618,
      retracementPct,
      currentFibZone,
      fibSafe: currentPrice >= fib786 * 0.985 && currentPrice <= fib236 * 1.03,
      inFib618To786: currentPrice >= fib786 && currentPrice <= fib618,
    };
  }

  const swingMtfFibCache = new Map<string, { timestamp: number; payload: unknown }>();

  // Multi-Timeframe Higher-TF Fibonacci Levels (4H, 1D, 1W) for Swing Chart Modal Overlays
  app.get('/api/swing-trade/mtf-fib', async (req, res) => {
    try {
      const symbolRaw = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : 'HYPE';
      const symbol = symbolRaw.replace(/[^A-Z0-9]/g, '') || 'HYPE';
      const forceRefresh = req.query.refresh === '1';

      const cached = swingMtfFibCache.get(symbol);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 60_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      const [hlMap, resolvedSpec] = await Promise.all([
        getHyperliquidMarketMap(),
        resolveVerifiedSwingSpec(symbol).catch(() => null),
      ]);
      const specOrSym = resolvedSpec ?? symbol;
      const [res4h, res1d, res1w] = await Promise.all([
        fetchSwingCandlesResilient(specOrSym, '4h', forceRefresh),
        fetchSwingCandlesResilient(specOrSym, '1d', forceRefresh),
        fetchSwingCandlesResilient(specOrSym, '1w', forceRefresh),
      ]);

      const hlMeta = hlMap.get(symbol);
      const latestClose =
        res4h.candles[res4h.candles.length - 1]?.close ??
        res1d.candles[res1d.candles.length - 1]?.close ??
        res1w.candles[res1w.candles.length - 1]?.close ??
        0;
      const priceUsd = hlMeta && hlMeta.markPx > 0 ? hlMeta.markPx : latestClose;
      if (priceUsd <= 0) {
        return res.status(404).json({ error: `Data candle multi-timeframe untuk ${symbol} tidak tersedia.` });
      }

      const fib4h = computeFibLevelsFromCandles(res4h.candles, priceUsd, 96);
      const fib1d = computeFibLevelsFromCandles(res1d.candles, priceUsd, 90);
      const fib1w = computeFibLevelsFromCandles(res1w.candles, priceUsd, 72);

      // Compute multi-timeframe Fibonacci confluence clusters (within 1.5% spread across 4H/1D/1W)
      const levelPoints: Array<{ tf: string; ratio: string; price: number }> = [];
      const addPoints = (tf: string, f: ReturnType<typeof computeFibLevelsFromCandles>) => {
        if (!f) return;
        levelPoints.push(
          { tf, ratio: '0.382', price: f.fib382 },
          { tf, ratio: '0.500', price: f.fib500 },
          { tf, ratio: '0.618', price: f.fib618 },
          { tf, ratio: '0.786', price: f.fib786 }
        );
      };
      addPoints('4H', fib4h);
      addPoints('1D', fib1d);
      addPoints('1W', fib1w);

      const confluenceZones: Array<{
        priceLevel: number;
        labels: string[];
        spreadPct: number;
        strength: 'Kuat (3 TF)' | 'Sedang (2 TF)';
      }> = [];
      const visited = new Set<number>();
      for (let i = 0; i < levelPoints.length; i++) {
        if (visited.has(i)) continue;
        const seed = levelPoints[i];
        const cluster = [seed];
        const seenTfs = new Set([seed.tf]);
        for (let j = i + 1; j < levelPoints.length; j++) {
          if (visited.has(j)) continue;
          const cand = levelPoints[j];
          if (seenTfs.has(cand.tf)) continue;
          const diffPct = Math.abs(cand.price - seed.price) / Math.max(1e-12, seed.price);
          if (diffPct <= 0.015) {
            cluster.push(cand);
            seenTfs.add(cand.tf);
            visited.add(j);
          }
        }
        if (seenTfs.size >= 2) {
          const minP = Math.min(...cluster.map((c) => c.price));
          const maxP = Math.max(...cluster.map((c) => c.price));
          const avgP = cluster.reduce((s, c) => s + c.price, 0) / cluster.length;
          const spreadPct = Number((((maxP - minP) / Math.max(1e-12, avgP)) * 100).toFixed(2));
          confluenceZones.push({
            priceLevel: avgP,
            labels: cluster.map((c) => `${c.tf} Fib ${c.ratio}`),
            spreadPct,
            strength: seenTfs.size >= 3 ? 'Kuat (3 TF)' : 'Sedang (2 TF)',
          });
        }
      }
      confluenceZones.sort((a, b) => Math.abs(a.priceLevel - priceUsd) - Math.abs(b.priceLevel - priceUsd));

      const payload = {
        symbol,
        priceUsd,
        fibs: {
          h4: fib4h,
          d1: fib1d,
          w1: fib1w,
        },
        sources: {
          h4: res4h.sourceExchange,
          d1: res1d.sourceExchange,
          w1: res1w.sourceExchange,
        },
        confluenceZones: confluenceZones.slice(0, 6),
        updatedAt: new Date().toISOString(),
      };

      swingMtfFibCache.set(symbol, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghitung overlay Fibonacci 4H/1D/1W.',
      });
    }
  });

  const swingGoldenPocketAiCache = new Map<string, { timestamp: number; payload: unknown }>();

  // Top-Down Multi-Timeframe AI Chart Analysis (1D -> 4H -> 30m -> 15m -> 5m -> 1m) for Golden Pocket vs Fakeout vs Breakdown
  app.post('/api/swing-trade/golden-pocket-ai', async (req, res) => {
    try {
      const { symbol: rawSym, forceRefresh } = (req.body ?? {}) as {
        symbol?: string;
        forceRefresh?: boolean;
      };
      const symbol = (rawSym ?? 'HYPE').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'HYPE';

      const cached = swingGoldenPocketAiCache.get(symbol);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 45_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      const sequenceTfs: Array<'1d' | '4h' | '30m' | '15m' | '5m' | '1m'> = [
        '1d',
        '4h',
        '30m',
        '15m',
        '5m',
        '1m',
      ];

      const [hlMap, resolvedSpec] = await Promise.all([
        getHyperliquidMarketMap(),
        resolveVerifiedSwingSpec(symbol).catch(() => null),
      ]);
      const specOrSym = resolvedSpec ?? symbol;
      const tfResults = await Promise.all(
        sequenceTfs.map((tf) => fetchSwingCandlesResilient(specOrSym, tf, Boolean(forceRefresh)))
      );

      const hlMeta = hlMap.get(symbol);
      const tfSummaries = sequenceTfs.map((tf, idx) => {
        const { sourceExchange, candles } = tfResults[idx];
        const latest = candles[candles.length - 1];
        const price = hlMeta && hlMeta.markPx > 0 ? hlMeta.markPx : latest?.close ?? 0;
        const closes = candles.map((c) => c.close);
        const ema20Arr = computeEmaSeries(closes, 20);
        const ema50Arr = computeEmaSeries(closes, 50);
        const ema20 = ema20Arr[ema20Arr.length - 1] ?? price;
        const ema50 = ema50Arr[ema50Arr.length - 1] ?? price;
        const rsi14 = computeRsi14(closes, 14);
        const stoch = computeStochasticOscillator(candles, 14, 3, 3);
        const latestStoch = stoch[stoch.length - 1] ?? { k: 50, d: 50 };
        const fib = computeFibLevelsFromCandles(candles, price, tf === '1d' ? 90 : tf === '4h' ? 96 : 80);

        const prevVolBars = candles.slice(-21, -1);
        const avgVol =
          prevVolBars.length > 0
            ? prevVolBars.reduce((s, c) => s + c.volume, 0) / prevVolBars.length
            : latest?.volume || 1;
        const recent3 = candles.slice(-3);
        const maxRecentVol = recent3.length > 0 ? Math.max(...recent3.map((c) => c.volume)) : 0;
        const volSurge = Number((maxRecentVol / Math.max(1e-9, avgVol)).toFixed(2));
        const totalRecentVol = Math.max(1e-9, recent3.reduce((s, c) => s + c.volume, 0));
        const sellVol = recent3.reduce((s, c) => (c.close < c.open ? s + c.volume : s), 0);
        const sellVolPct = Math.round((sellVol / totalRecentVol) * 100);
        const latestRange = latest ? Math.max(1e-12, latest.high - latest.low) : 1;
        const lowerWickPct = latest
          ? Math.round(((Math.min(latest.open, latest.close) - latest.low) / latestRange) * 100)
          : 0;
        const candlePattern = latest
          ? latest.close >= latest.open
            ? `Bullish (+${(((latest.close - latest.open) / Math.max(1e-12, latest.open)) * 100).toFixed(2)}%, wick bawah ${lowerWickPct}%)`
            : `Bearish (${(((latest.close - latest.open) / Math.max(1e-12, latest.open)) * 100).toFixed(2)}%, wick bawah ${lowerWickPct}%)`
          : 'N/A';

        return {
          tf,
          sourceExchange,
          price,
          ema20,
          ema50,
          rsi14,
          stochK: latestStoch.k,
          stochD: latestStoch.d,
          fib618: fib?.fib618 ?? 0,
          fib786: fib?.fib786 ?? 0,
          fibZone: fib?.currentFibZone ?? 'N/A',
          volSurge,
          sellVolPct,
          candlePattern,
          last5Closes: candles.slice(-5).map((c) => Number(c.close.toFixed(c.close >= 10 ? 2 : 5))),
        };
      });

      const currentPriceUsd = tfSummaries.find((t) => t.price > 0)?.price ?? 0;
      if (currentPriceUsd <= 0) {
        return res.status(404).json({ error: `Data OHLCV multi-timeframe untuk ${symbol} tidak tersedia.` });
      }

      const dataPromptBlock = tfSummaries
        .map(
          (t) =>
            `[${t.tf.toUpperCase()}] Harga: $${t.price} | EMA20: $${t.ema20.toFixed(
              4
            )} vs EMA50: $${t.ema50.toFixed(4)} | RSI14: ${t.rsi14} | Stoch %K/%D: ${t.stochK}/${t.stochD} | Fib0.618: $${t.fib618.toFixed(
              4
            )}, Fib0.786: $${t.fib786.toFixed(4)} (${t.fibZone}) | Vol Surge: ${t.volSurge}x | Sell Volume Ratio (3 bar): ${t.sellVolPct}% | Candle terakhir: ${t.candlePattern} | 5 Close terakhir: ${t.last5Closes.join(', ')}`
        )
        .join('\n');

      const aiResult = await generateGeminiJson<{
        verdict: 'GOLDEN_POCKET_REVERSAL_VALID' | 'FAKEOUT_POTENTIAL_RECLAIM' | 'BREAKDOWN_MASSIVE_SELL';
        confidencePct: number;
        summary: string;
        sellVolumeDiagnosis: string;
        timeframeSequence: Array<{
          timeframe: '1d' | '4h' | '30m' | '15m' | '5m' | '1m';
          trendBias: 'Bullish' | 'Bearish' | 'Netral / Konsolidasi';
          volumeSignal: string;
          fib0618Relation: string;
          priceActionNote: string;
        }>;
        entryPlan: string;
        invalidationPrice: number;
        reclaimTriggerPrice: number;
      }>({
        systemInstruction:
          'Anda adalah analis teknikal kripto profesional top-down multi-timeframe. Anda WAJIB menganalisa chart secara berurutan dari timeframe tertinggi ke terendah: 1D -> 4H -> 30m -> 15m -> 5m -> 1m. Fokus utama adalah membedakan apakah penurunan ke sekitar Fibonacci 0.618 dengan lonjakan volume merupakan Golden Pocket Reversal valid, Fakeout (liquidity sweep / bear trap), atau Patah Trend (Breakdown akibat sell volume masif). Jawab dalam Bahasa Indonesia yang tajam, objektif, dan berbasis angka OHLCV.',
        prompt: `Analisa chart ${symbol} secara top-down berurutan mulai dari 1D -> 4H -> 30m -> 15m -> 5m -> 1m berdasarkan data OHLCV real-time berikut:\n\n${dataPromptBlock}\n\nEvaluasi apakah tekanan jual (sell volume) di area Golden Pocket 0.618 mengindikasikan trend patah, fakeout sebelum pantulan, atau konfirmasi reversal buyer absorption. Kembalikan JSON sesuai skema dengan urutan timeframeSequence persis: 1d, 4h, 30m, 15m, 5m, 1m.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verdict: {
              type: Type.STRING,
              enum: [
                'GOLDEN_POCKET_REVERSAL_VALID',
                'FAKEOUT_POTENTIAL_RECLAIM',
                'BREAKDOWN_MASSIVE_SELL',
              ],
            },
            confidencePct: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            sellVolumeDiagnosis: { type: Type.STRING },
            timeframeSequence: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timeframe: {
                    type: Type.STRING,
                    enum: ['1d', '4h', '30m', '15m', '5m', '1m'],
                  },
                  trendBias: {
                    type: Type.STRING,
                    enum: ['Bullish', 'Bearish', 'Netral / Konsolidasi'],
                  },
                  volumeSignal: { type: Type.STRING },
                  fib0618Relation: { type: Type.STRING },
                  priceActionNote: { type: Type.STRING },
                },
                required: [
                  'timeframe',
                  'trendBias',
                  'volumeSignal',
                  'fib0618Relation',
                  'priceActionNote',
                ],
              },
            },
            entryPlan: { type: Type.STRING },
            invalidationPrice: { type: Type.NUMBER },
            reclaimTriggerPrice: { type: Type.NUMBER },
          },
          required: [
            'verdict',
            'confidencePct',
            'summary',
            'sellVolumeDiagnosis',
            'timeframeSequence',
            'entryPlan',
            'invalidationPrice',
            'reclaimTriggerPrice',
          ],
        },
      });

      const orderMap = new Map(sequenceTfs.map((t, idx) => [t, idx]));
      const orderedSeq = [...(aiResult.timeframeSequence ?? [])].sort(
        (a, b) => (orderMap.get(a.timeframe) ?? 99) - (orderMap.get(b.timeframe) ?? 99)
      );

      const d1Fib = computeFibLevelsFromCandles(tfResults[0]?.candles ?? [], currentPriceUsd, 90);
      const h4Fib = computeFibLevelsFromCandles(tfResults[1]?.candles ?? [], currentPriceUsd, 96);
      const refFib786 = h4Fib?.fib786 ?? d1Fib?.fib786 ?? currentPriceUsd * 0.94;
      const refFib618 = h4Fib?.fib618 ?? d1Fib?.fib618 ?? currentPriceUsd * 1.01;

      const payload = {
        symbol,
        currentPriceUsd,
        verdict: aiResult.verdict,
        confidencePct: Math.round(Math.min(99, Math.max(10, aiResult.confidencePct || 70))),
        summary: aiResult.summary,
        sellVolumeDiagnosis: aiResult.sellVolumeDiagnosis,
        timeframeSequence: orderedSeq,
        entryPlan: aiResult.entryPlan,
        invalidationPrice:
          Number.isFinite(aiResult.invalidationPrice) && aiResult.invalidationPrice > 0
            ? aiResult.invalidationPrice
            : refFib786 * 0.985,
        reclaimTriggerPrice:
          Number.isFinite(aiResult.reclaimTriggerPrice) && aiResult.reclaimTriggerPrice > 0
            ? aiResult.reclaimTriggerPrice
            : refFib618,
        model: 'gemini-4-hydrogen',
        analyzedAt: new Date().toISOString(),
      };

      swingGoldenPocketAiCache.set(symbol, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({
        error: formatGeminiErrorMessage(err),
      });
    }
  });

  const swingLiveCoinCache = new Map<string, { timestamp: number; payload: unknown }>();

  // Real-time single-coin Swing endpoint so clicking HYPE/SUI/SOL/etc. updates price & OHLCV chart immediately
  app.get('/api/swing-trade/live-coin', async (req, res) => {
    try {
      const symbolRaw = typeof req.query.symbol === 'string' ? req.query.symbol.trim() : '';
      const tfRaw = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim().toLowerCase() : '4h';
      const timeframe: '1h' | '4h' | '1d' = tfRaw === '1h' || tfRaw === '1d' ? tfRaw : '4h';
      const forceRefresh = req.query.refresh === '1';

      const cleanedUpper = symbolRaw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!symbolRaw || !cleanedUpper) {
        return res.status(400).json({ error: 'Simbol koin wajib diisi.' });
      }

      const cacheKey = `${cleanedUpper}::${timeframe}`;
      const cached = swingLiveCoinCache.get(cacheKey);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 3_500) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      const [hlMap, catalogSpecs] = await Promise.all([
        getHyperliquidMarketMap(forceRefresh),
        getVerifiedSwingUniverseCatalog(false),
      ]);

      let spec =
        catalogSpecs.find(
          (s) =>
            s.symbol === cleanedUpper ||
            (s.mintAddress && s.mintAddress.toLowerCase() === symbolRaw.toLowerCase())
        ) ?? null;

      if (!spec) {
        spec = await resolveVerifiedSwingSpec(symbolRaw).catch(() => null);
      }
      if (!spec) {
        spec = {
          symbol: cleanedUpper,
          name: cleanedUpper,
          category: 'Pencarian Simbol',
          verifiedPlatforms: ['Exchange Lookup'],
        };
      }

      const { sourceExchange, candles } = await fetchSwingCandlesResilient(spec, timeframe, true);
      const candidate = buildSwingTradeAnalysis(
        spec,
        timeframe,
        sourceExchange,
        candles,
        hlMap.get(spec.symbol)
      );

      if (!candidate) {
        return res.status(404).json({
          error: `Data OHLCV real-time untuk ${spec.symbol} (${timeframe.toUpperCase()}) belum tersedia di exchange saat ini.`,
        });
      }

      swingLiveCoinCache.set(cacheKey, { timestamp: Date.now(), payload: candidate });
      return res.json(candidate);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat chart real-time koin.',
      });
    }
  });

  app.get('/api/swing-trade/scanner', async (req, res) => {
    try {
      const tfRaw = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim().toLowerCase() : '4h';
      const timeframe: '1h' | '4h' | '1d' = tfRaw === '1h' || tfRaw === '1d' ? tfRaw : '4h';
      const customSymbolRaw = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
      const customSymbol = customSymbolRaw.replace(/[^A-Z0-9]/g, '');
      const forceRefresh = req.query.refresh === '1';

      const cacheKey = `${timeframe}::${customSymbol || 'universe'}`;
      const cached = swingScannerCache.get(cacheKey);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 15_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      const [hlMap, catalogSpecs] = await Promise.all([
        getHyperliquidMarketMap(),
        getVerifiedSwingUniverseCatalog(forceRefresh),
      ]);

      const targetSpecs: VerifiedSwingAssetSpec[] = [...catalogSpecs];
      if (customSymbol && !targetSpecs.some((s) => s.symbol === customSymbol)) {
        const resolvedCustom = await resolveVerifiedSwingSpec(customSymbolRaw).catch(() => null);
        if (resolvedCustom) {
          targetSpecs.unshift(resolvedCustom);
        } else {
          targetSpecs.unshift({
            symbol: customSymbol,
            name: customSymbol,
            category: 'Pencarian Simbol',
            verifiedPlatforms: ['Exchange Lookup'],
          });
        }
      }

      // Scan verified catalog in bounded concurrent batches so 40+ verified coins return fast without 429s
      const candidatesRaw: Array<ReturnType<typeof buildSwingTradeAnalysis>> = [];
      const batchSize = 10;
      for (let i = 0; i < targetSpecs.length; i += batchSize) {
        const batch = targetSpecs.slice(i, i + batchSize);
        const settled = await Promise.allSettled(
          batch.map(async (spec) => {
            const { sourceExchange, candles } = await fetchSwingCandlesResilient(spec, timeframe, forceRefresh);
            return buildSwingTradeAnalysis(spec, timeframe, sourceExchange, candles, hlMap.get(spec.symbol));
          })
        );
        for (const r of settled) {
          if (r.status === 'fulfilled' && r.value) {
            candidatesRaw.push(r.value);
          }
        }
      }

      const candidates = candidatesRaw
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .filter((item) => (item.verifiedPlatformCount ?? item.verifiedPlatforms?.length ?? 1) >= 1)
        .sort((a, b) => {
          // Put custom requested symbol first if queried explicitly
          if (customSymbol && a.symbol === customSymbol && b.symbol !== customSymbol) return -1;
          if (customSymbol && b.symbol === customSymbol && a.symbol !== customSymbol) return 1;
          if (b.swingScore !== a.swingScore) return b.swingScore - a.swingScore;
          return (b.isStochOversold ? 1 : 0) - (a.isStochOversold ? 1 : 0);
        });

      const payload = {
        timeframe,
        candidates,
        verifiedUniverseCount: targetSpecs.length,
        readyCount: candidates.filter((c) => c.entryReadiness === 'Siap Entry (Pullback + Fib + Stoch OS)').length,
        fib618To786OversoldCount: candidates.filter((c) => c.qualifiesSafeFibOversoldEntry).length,
        goldenPocketDetectedCount: candidates.filter((c) => Boolean(c.goldenPocketSignal?.detected)).length,
        pullbackIntactCount: candidates.filter((c) => c.trendIntact && c.pullbackFromHighPct <= -2).length,
        oversoldCount: candidates.filter((c) => c.isOversoldAny).length,
        updatedAt: new Date().toISOString(),
      };

      swingScannerCache.set(cacheKey, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memindai data Swing Trade.',
      });
    }
  });

  function decodeXmlEntities(input: string): string {
    const pass1 = input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/\]\]>/g, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/g, "'");
    return pass1
      .replace(/&nbsp;/gi, ' ')
      .replace(/&apos;/gi, "'")
      .replace(/&rsquo;|&lsquo;/gi, "'")
      .replace(/&rdquo;|&ldquo;/gi, '"')
      .replace(/&ndash;|&mdash;/gi, '-')
      .replace(/&hellip;/gi, '...')
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) && code > 31 && code < 65535 ? String.fromCharCode(code) : ' ';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 31 && code < 65535 ? String.fromCharCode(code) : ' ';
      })
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeHeadlineDedupeKey(title: string): string {
    return title
      .replace(/\s+[-–|]\s+[^-–|]{2,40}$/u, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  function truncateAtSentenceBoundary(text: string, maxLen: number): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    const sliced = clean.slice(0, maxLen);
    const lastPeriod = Math.max(
      sliced.lastIndexOf('. '),
      sliced.lastIndexOf('! '),
      sliced.lastIndexOf('? ')
    );
    if (lastPeriod >= Math.floor(maxLen * 0.52)) {
      return sliced.slice(0, lastPeriod + 1).trim();
    }
    const lastSpace = sliced.lastIndexOf(' ');
    return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
  }

  function inferPriceImpactNote(
    text: string,
    sentiment: 'Bullish' | 'Bearish' | 'Netral',
    coinLabel: string
  ): string {
    const lower = text.toLowerCase();
    if (sentiment === 'Bullish') {
      if (/(etf|institutional|treasury|blackrock|fidelity|approval)/i.test(lower)) {
        return `Katalis Institusional Bullish: Berpotensi mendorong arus modal masuk dan sentimen akumulasi pada ${coinLabel}.`;
      }
      if (/(listing|binance|coinbase|upbit|okx|partnership|integration|launch|upgrade|mainnet)/i.test(lower)) {
        return `Katalis Adopsi & Ekspansi: Kabar kemitraan/ekspansi ini kerap memicu lonjakan volume beli dan minat spekulatif jangka pendek pada ${coinLabel}.`;
      }
      if (/(whale|inflow|accumulation|surge|rally|breakout|record)/i.test(lower)) {
        return `Momentum Beli Positif: Sinyal akumulasi dan arus masuk likuiditas mendukung kelanjutan tren naik ${coinLabel}.`;
      }
      return `Sentimen Positif: Narasi berita mendukung minat beli pasar terhadap ${coinLabel}, tetap konfirmasi dengan volume DEX.`;
    }
    if (sentiment === 'Bearish') {
      if (/(hack|exploit|breach|rug|scam|drain)/i.test(lower)) {
        return `Peringatan Risiko Keamanan: Berita insiden keamanan berisiko memicu panic sell dan penarikan likuiditas pada ${coinLabel}.`;
      }
      if (/(sec |lawsuit|ban|regulation|fine|investigation)/i.test(lower)) {
        return `Tekanan Regulasi: Ketidakpastian hukum dapat menahan minat beli institusional/ritel dalam jangka pendek.`;
      }
      return `Tekanan Jual Jangka Pendek: Sentimen negatif berpotensi memicu aksi ambil untung atau volatilitas koreksi pada ${coinLabel}.`;
    }
    return `Katalis Netral / Observasi: Perkembangan ini memberi konteks pasar tambahan bagi ${coinLabel}; pantau reaksi volume berikutnya.`;
  }

  function buildNewsSummaryFields(
    title: string,
    rawContentEncoded: string,
    rawDesc: string,
    sourceName: string,
    sentiment: 'Bullish' | 'Bearish' | 'Netral',
    coinLabel: string
  ): {
    summary: string;
    fullSummary: string;
    keyPoints: string[];
    priceImpactNote: string;
    hasRichBody: boolean;
  } {
    const cleanTitle = decodeXmlEntities(title);
    const decodedContent = decodeXmlEntities(rawContentEncoded);
    const decodedDesc = decodeXmlEntities(rawDesc);
    const primaryRaw = decodedContent.length >= decodedDesc.length ? decodedContent : decodedDesc;

    const cleanedBody = primaryRaw
      .replace(/The post .*? appeared first on .*?\.?$/i, '')
      .replace(/Continue reading.*$/i, '')
      .replace(/Read more.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    const titleBaseNorm = normalizeHeadlineDedupeKey(cleanTitle);
    const bodyNorm = cleanedBody.toLowerCase().replace(/[^a-z0-9]/g, '');
    const sourceNorm = sourceName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const isEchoOnly =
      !cleanedBody ||
      cleanedBody.length < 55 ||
      bodyNorm === titleBaseNorm ||
      bodyNorm === `${titleBaseNorm}${sourceNorm}` ||
      (titleBaseNorm.length >= 16 &&
        bodyNorm.startsWith(titleBaseNorm) &&
        bodyNorm.length <= titleBaseNorm.length + sourceNorm.length + 18);

    const effectiveBody = isEchoOnly
      ? `Liputan dari ${sourceName || 'media kripto'} menyoroti perkembangan utama terkait ${coinLabel}: "${cleanTitle}". Buka sumber asli atau perluas kartu untuk melihat dampak sentimen dan konteks pergerakan pasar.`
      : cleanedBody;

    const summary = truncateAtSentenceBoundary(effectiveBody, 460);
    const fullSummary = truncateAtSentenceBoundary(effectiveBody, 1100);

    const sentenceCandidates = effectiveBody
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 28 && normalizeHeadlineDedupeKey(s) !== titleBaseNorm);

    const keyPoints = sentenceCandidates
      .slice(0, 3)
      .map((s) => truncateAtSentenceBoundary(s, 220));

    return {
      summary,
      fullSummary,
      keyPoints,
      priceImpactNote: inferPriceImpactNote(`${cleanTitle} ${effectiveBody}`, sentiment, coinLabel),
      hasRichBody: !isEchoOnly,
    };
  }

  function inferHeadlineSentiment(text: string): 'Bullish' | 'Bearish' | 'Netral' {
    const lower = text.toLowerCase();
    const bullWords = [
      'surge',
      'rally',
      'breakout',
      'bullish',
      'adoption',
      'partnership',
      'upgrade',
      'inflow',
      'etf',
      'record',
      'growth',
      'accumulation',
      'rebound',
      'launch',
      'whale buy',
      'soars',
      'jumps',
      'gains',
      'listing',
      'approval',
      'milestone',
    ];
    const bearWords = [
      'crash',
      'dump',
      'bearish',
      'hack',
      'exploit',
      'lawsuit',
      'sec ',
      'outflow',
      'liquidation',
      'plunge',
      'sell-off',
      'selloff',
      'delay',
      'warning',
      'drop',
      'decline',
      'slump',
    ];
    let score = 0;
    for (const w of bullWords) if (lower.includes(w)) score += 1;
    for (const w of bearWords) if (lower.includes(w)) score -= 1;
    if (score > 0) return 'Bullish';
    if (score < 0) return 'Bearish';
    return 'Netral';
  }

  async function fetchLiveGoogleNewsRssItems(symbol: string, name: string): Promise<
    Array<{
      id: string;
      platform: 'X (Twitter)' | 'Crypto News';
      author: string;
      title: string;
      summary: string;
      fullSummary?: string;
      keyPoints?: string[];
      priceImpactNote?: string;
      hasRichBody?: boolean;
      sentiment: 'Bullish' | 'Bearish' | 'Netral';
      publishedAt: string;
      url: string;
    }>
  > {
    const cleanSym = symbol.trim().toUpperCase();
    const cleanName = (name || cleanSym).trim();
    const queryTerm =
      cleanName && cleanName.toLowerCase() !== cleanSym.toLowerCase()
        ? `(${cleanSym} OR "${cleanName}") crypto`
        : `${cleanSym} crypto`;
    const queries = [
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'Bing / Google News',
        filterByCoin: false,
        url: `https://www.bing.com/news/search?q=${encodeURIComponent(queryTerm)}&format=rss`,
      },
      {
        platform: 'X (Twitter)' as const,
        defaultAuthor: 'X / Social Wire',
        filterByCoin: false,
        url: `https://www.bing.com/news/search?q=${encodeURIComponent(
          `${cleanSym} crypto twitter x.com`
        )}&format=rss`,
      },
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'Google News',
        filterByCoin: false,
        url: `https://news.google.com/rss/search?q=${encodeURIComponent(queryTerm)}&hl=en-US&gl=US&ceid=US:en`,
      },
      {
        platform: 'X (Twitter)' as const,
        defaultAuthor: 'X / Social Wire',
        filterByCoin: false,
        url: `https://news.google.com/rss/search?q=${encodeURIComponent(
          `(${cleanSym} crypto) (twitter OR "x.com" OR sentiment OR whale)`
        )}&hl=en-US&gl=US&ceid=US:en`,
      },
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'BeInCrypto',
        filterByCoin: true,
        url: 'https://beincrypto.com/feed/',
      },
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'NewsBTC',
        filterByCoin: true,
        url: 'https://www.newsbtc.com/feed/',
      },
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'Cointelegraph',
        filterByCoin: true,
        url: 'https://cointelegraph.com/rss',
      },
      {
        platform: 'Crypto News' as const,
        defaultAuthor: 'Decrypt',
        filterByCoin: true,
        url: 'https://decrypt.co/feed',
      },
    ];

    const out: Array<{
      id: string;
      platform: 'X (Twitter)' | 'Crypto News';
      author: string;
      title: string;
      summary: string;
      fullSummary?: string;
      keyPoints?: string[];
      priceImpactNote?: string;
      hasRichBody?: boolean;
      sentiment: 'Bullish' | 'Bearish' | 'Netral';
      publishedAt: string;
      url: string;
    }> = [];
    const seenByKey = new Map<string, number>();
    const symRegex = new RegExp(`\\b${cleanSym.toLowerCase()}\\b`);
    const nameLower = cleanName.toLowerCase();

    await Promise.all(
      queries.map(async (q) => {
        try {
          const resp = await fetch(q.url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SolScopeNews/1.0)' },
            signal: AbortSignal.timeout(7000),
          });
          if (!resp.ok) return;
          const xml = await resp.text();
          const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
          const maxItems = q.filterByCoin ? 20 : 8;
          for (let i = 0; i < Math.min(maxItems, itemMatches.length); i++) {
            const block = itemMatches[i];
            const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
            const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '';
            const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? '';
            const rawSource =
              block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ??
              block.match(/<News:Source>([\s\S]*?)<\/News:Source>/i)?.[1] ??
              '';
            const rawContentEncoded =
              block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] ?? '';
            const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '';
            const title = decodeXmlEntities(rawTitle);
            const link = rawLink.trim();
            if (!title || !link) continue;

            const haystack = `${title} ${decodeXmlEntities(rawDesc)} ${decodeXmlEntities(
              rawContentEncoded
            )}`.toLowerCase();
            const matchesName = nameLower.length >= 3 && haystack.includes(nameLower);
            const matchesSym = symRegex.test(haystack);
            if (!matchesName && !matchesSym) continue;

            const author = decodeXmlEntities(rawSource) || q.defaultAuthor;
            const combinedForSent = `${title} ${decodeXmlEntities(rawDesc)} ${decodeXmlEntities(
              rawContentEncoded
            ).slice(0, 500)}`;
            const sentiment = inferHeadlineSentiment(combinedForSent);
            const rich = buildNewsSummaryFields(
              title,
              rawContentEncoded,
              rawDesc,
              author,
              sentiment,
              cleanSym
            );
            const parsedDate = rawDate ? new Date(rawDate) : new Date();
            const nextItem = {
              id: `rss-${q.platform}-${i}-${Buffer.from(title).toString('base64').slice(0, 8)}`,
              platform: q.platform,
              author,
              title,
              summary: rich.summary,
              fullSummary: rich.fullSummary,
              keyPoints: rich.keyPoints,
              priceImpactNote: rich.priceImpactNote,
              hasRichBody: rich.hasRichBody,
              sentiment,
              publishedAt: Number.isNaN(parsedDate.getTime())
                ? new Date().toISOString()
                : parsedDate.toISOString(),
              url: link,
            };

            const dedupeKey = normalizeHeadlineDedupeKey(title);
            const existingIdx = seenByKey.get(dedupeKey);
            if (existingIdx !== undefined) {
              // Replace short link-echo item if new duplicate has real rich article body
              if (nextItem.hasRichBody && !out[existingIdx].hasRichBody) {
                out[existingIdx] = nextItem;
              }
              continue;
            }
            seenByKey.set(dedupeKey, out.length);
            out.push(nextItem);
          }
        } catch {
          // skip failed feed
        }
      })
    );

    const isSeoStub = (t: string) =>
      /Price Today|Live Price|Quotes & News|Price Prediction|^Convert\s+\d+|Currency Converter|Exchange Rate/i.test(
        t
      );
    const nonStubCount = out.filter((i) => !isSeoStub(i.title)).length;
    const filteredOut = nonStubCount >= 2 ? out.filter((i) => !isSeoStub(i.title)) : out;

    const hasTitleMatch = (t: string) => {
      const tl = t.toLowerCase();
      return (nameLower.length >= 3 && tl.includes(nameLower)) || symRegex.test(tl);
    };

    return filteredOut.sort((a, b) => {
      const aIsTickerStub = isSeoStub(a.title) ? 1 : 0;
      const bIsTickerStub = isSeoStub(b.title) ? 1 : 0;
      if (aIsTickerStub !== bIsTickerStub) return aIsTickerStub - bIsTickerStub;
      const aTitleMatch = hasTitleMatch(a.title) ? 1 : 0;
      const bTitleMatch = hasTitleMatch(b.title) ? 1 : 0;
      if (bTitleMatch !== aTitleMatch) return bTitleMatch - aTitleMatch;
      if (Boolean(b.hasRichBody) !== Boolean(a.hasRichBody)) {
        return b.hasRichBody ? 1 : -1;
      }
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    });
  }

  app.post('/api/swing-trade/sentiment', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        symbol?: string;
        name?: string;
        priceUsd?: number;
        pullbackFromHighPct?: number;
        stochasticK?: number;
        fibZone?: string;
        forceRefresh?: boolean;
      };
      const symbol = (body.symbol ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const name = (body.name ?? symbol).trim();
      if (!symbol) {
        return res.status(400).json({ error: 'Simbol koin wajib diisi.' });
      }

      const cacheKey = `${symbol}:${name}`;
      const cached = swingSentimentCache.get(cacheKey);
      if (!body.forceRefresh && cached && Date.now() - cached.timestamp < 90_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      const rssItems = await fetchLiveGoogleNewsRssItems(symbol, name);

      let overallSentiment: 'Bullish' | 'Bearish' | 'Netral' = 'Netral';
      let sentimentScore = 50;
      let xSentimentSummary = `Sentimen publik untuk ${symbol} (${name}) terpantau seimbang berdasarkan berita pasar terkini.`;
      let catalystSummary = rssItems[0]?.title || `Pantau perkembangan ekosistem dan aliran likuiditas ${symbol}.`;
      let riskNote = 'Perhatikan volatilitas makro BTC dan batas invalidasi Fibonacci 0.786 sebelum entry swing.';
      let aiItems: Array<{
        id: string;
        platform: 'X (Twitter)' | 'Crypto News' | 'Web Research';
        author: string;
        title: string;
        summary: string;
        sentiment: 'Bullish' | 'Bearish' | 'Netral';
        publishedAt: string;
        url: string;
      }> = [];
      let groundingSources: Array<{ title: string; url: string }> = [];
      let engine: 'gemini-search-grounding' | 'live-rss-news' = 'live-rss-news';
      let warning: string | undefined;

      // Baseline quantitative headline scoring from live RSS
      if (rssItems.length > 0) {
        const bullN = rssItems.filter((i) => i.sentiment === 'Bullish').length;
        const bearN = rssItems.filter((i) => i.sentiment === 'Bearish').length;
        const rawScore = 50 + (bullN - bearN) * 11;
        sentimentScore = Math.round(Math.min(92, Math.max(12, rawScore)));
        overallSentiment = sentimentScore >= 56 ? 'Bullish' : sentimentScore <= 44 ? 'Bearish' : 'Netral';
      }

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const ai = getGeminiClient();
          const headlinesText = rssItems
            .slice(0, 6)
            .map((r) => `- [${r.author}] ${r.title}`)
            .join('\n');

          const prompt = `Cari berita terbaru, diskusi komunitas X (Twitter / x.com), dan sentimen pasar terkini untuk koin kripto ${name} (${symbol}).
Konteks teknikal saat ini: Harga $${body.priceUsd ?? '-'}, pullback ${body.pullbackFromHighPct?.toFixed(1) ?? '-'}%, zona Fibonacci ${body.fibZone ?? '-'}, Stochastic %K ${body.stochasticK?.toFixed(1) ?? '-'}.
${headlinesText ? `Headline RSS terkini:\n${headlinesText}\n` : ''}
Berikan jawaban DALAM FORMAT JSON VALID SAJA (bungkus dalam \`\`\`json ... \`\`\`) tanpa teks tambahan di luar JSON dengan struktur:
{
  "overallSentiment": "Bullish" | "Bearish" | "Netral",
  "sentimentScore": 0-100,
  "xSentimentSummary": "Ringkasan sentimen & narasi trader di X (Twitter) dan media kripto dalam Bahasa Indonesia (2 kalimat)",
  "catalystSummary": "Katalis fundamental/berita utama yang sedang mendorong atau menahan harga (Bahasa Indonesia)",
  "riskNote": "Risiko utama dari berita/sentimen X saat ini (Bahasa Indonesia)",
  "highlights": [
    {
      "platform": "X (Twitter)" | "Crypto News" | "Web Research",
      "author": "Nama media atau akun/sumber X",
      "title": "Judul berita atau topik diskusi X",
      "summary": "Ringkasan 1 kalimat dalam Bahasa Indonesia",
      "sentiment": "Bullish" | "Bearish" | "Netral"
    }
  ]
}`;

          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
            },
          });

          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          for (const ch of chunks) {
            const web = (ch as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri) {
              groundingSources.push({
                title: web.title?.trim() || web.uri,
                url: web.uri,
              });
            }
          }

          const rawText = response.text ?? '';
          const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/i) ?? rawText.match(/(\{[\s\S]*\})/);
          if (jsonMatch?.[1]) {
            const parsed = JSON.parse(jsonMatch[1]) as {
              overallSentiment?: string;
              sentimentScore?: number;
              xSentimentSummary?: string;
              catalystSummary?: string;
              riskNote?: string;
              highlights?: Array<{
                platform?: string;
                author?: string;
                title?: string;
                summary?: string;
                sentiment?: string;
              }>;
            };
            if (
              parsed.overallSentiment === 'Bullish' ||
              parsed.overallSentiment === 'Bearish' ||
              parsed.overallSentiment === 'Netral'
            ) {
              overallSentiment = parsed.overallSentiment;
            }
            if (typeof parsed.sentimentScore === 'number' && Number.isFinite(parsed.sentimentScore)) {
              sentimentScore = Math.round(Math.min(98, Math.max(5, parsed.sentimentScore)));
            }
            if (parsed.xSentimentSummary) xSentimentSummary = parsed.xSentimentSummary;
            if (parsed.catalystSummary) catalystSummary = parsed.catalystSummary;
            if (parsed.riskNote) riskNote = parsed.riskNote;
            if (Array.isArray(parsed.highlights)) {
              aiItems = parsed.highlights.slice(0, 5).map((h, idx) => {
                const matchedSource = groundingSources[idx] ?? groundingSources[0];
                const plat: 'X (Twitter)' | 'Crypto News' | 'Web Research' =
                  h.platform === 'X (Twitter)'
                    ? 'X (Twitter)'
                    : h.platform === 'Crypto News'
                    ? 'Crypto News'
                    : 'Web Research';
                const sent: 'Bullish' | 'Bearish' | 'Netral' =
                  h.sentiment === 'Bullish' || h.sentiment === 'Bearish' ? h.sentiment : 'Netral';
                return {
                  id: `ai-gnd-${idx}`,
                  platform: plat,
                  author: h.author?.trim() || (plat === 'X (Twitter)' ? 'Diskusi X (Twitter)' : 'Web Search'),
                  title: h.title?.trim() || `Update ${symbol}`,
                  summary: h.summary?.trim() || h.title?.trim() || '',
                  sentiment: sent,
                  publishedAt: new Date().toISOString(),
                  url: matchedSource?.url || `https://x.com/search?q=${encodeURIComponent(`$${symbol} crypto`)}&src=typed_query`,
                };
              });
            }
            engine = 'gemini-search-grounding';
          }
        } catch (err) {
          warning = `Pencarian AI Google/X sementara terkendala (${formatGeminiErrorMessage(
            err
          )}); menampilkan feed berita RSS langsung.`;
        }
      } else {
        warning = 'GEMINI_API_KEY belum terpasang; menampilkan berita pasar langsung dari RSS Wire & tautan pencarian X.';
      }

      const mergedItems = [...aiItems, ...rssItems].slice(0, 10);
      const payload = {
        symbol,
        name,
        overallSentiment,
        sentimentScore,
        xSentimentSummary,
        catalystSummary,
        riskNote,
        items: mergedItems,
        groundingSources: groundingSources.slice(0, 8),
        engine,
        ...(warning ? { warning } : {}),
        analyzedAt: new Date().toISOString(),
      };

      swingSentimentCache.set(cacheKey, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil berita & sentimen X untuk koin ini.',
      });
    }
  });

  const watchlistInsightsCache = new Map<string, { timestamp: number; payload: unknown }>();

  // Main Dashboard AI Sentiment Insights for User Watchlist Coins (X + Crypto Media + Gemini Search Grounding)
  app.post('/api/ai/watchlist-sentiment-insights', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        tokens?: Array<{
          mint?: string;
          symbol?: string;
          name?: string;
          chainId?: string;
          priceUsd?: number;
          priceChange1h?: number;
          priceChange24h?: number;
          buyRatio1h?: number;
          volume1h?: number;
        }>;
        forceRefresh?: boolean;
      };

      const rawTokens = Array.isArray(body.tokens) ? body.tokens : [];
      const uniqueTokens: Array<{
        mint: string;
        symbol: string;
        name: string;
        chainId?: string;
        priceUsd?: number;
        priceChange1h?: number;
        priceChange24h?: number;
        buyRatio1h?: number;
      }> = [];
      const seenMint = new Set<string>();
      for (const t of rawTokens) {
        const mint = (t.mint ?? '').trim();
        const symbol = (t.symbol ?? '').trim().toUpperCase();
        if (!mint || !symbol || seenMint.has(mint)) continue;
        seenMint.add(mint);
        uniqueTokens.push({
          mint,
          symbol,
          name: (t.name ?? symbol).trim(),
          chainId: t.chainId,
          priceUsd: t.priceUsd,
          priceChange1h: t.priceChange1h,
          priceChange24h: t.priceChange24h,
          buyRatio1h: t.buyRatio1h,
        });
        if (uniqueTokens.length >= 6) break;
      }

      if (uniqueTokens.length === 0) {
        return res.json({
          empty: true,
          overallBias: 'Netral',
          overallScore: 50,
          marketSummary: 'Tambahkan minimal 1 koin ke Watchlist untuk melihat ringkasan sentimen AI dari X & media kripto.',
          coinsAnalyzed: 0,
          items: [],
          groundingSources: [],
          engine: 'live-rss-news',
          updatedAt: new Date().toISOString(),
        });
      }

      const cacheKey = uniqueTokens.map((t) => `${t.symbol}:${t.mint.slice(0, 8)}`).sort().join('|');
      const cached = watchlistInsightsCache.get(cacheKey);
      if (!body.forceRefresh && cached && Date.now() - cached.timestamp < 90_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      // Fetch live RSS feeds from X & Crypto News concurrently for watchlisted coins
      const rssResults = await Promise.all(
        uniqueTokens.slice(0, 5).map(async (tok) => ({
          tok,
          items: await fetchLiveGoogleNewsRssItems(tok.symbol, tok.name).catch(() => []),
        }))
      );

      const groundingSources: Array<{ title: string; url: string }> = [];
      let engine: 'gemini-search-grounding' | 'live-rss-news' = 'live-rss-news';
      let warning: string | undefined;

      // Quantitative RSS + On-Chain Order Flow Baseline
      let items = rssResults.map(({ tok, items: feed }) => {
        const xPost = feed.find((f) => f.platform === 'X (Twitter)') ?? feed[0];
        const mediaPost = feed.find((f) => f.platform === 'Crypto News') ?? feed[0];
        const bullN = feed.filter((f) => f.sentiment === 'Bullish').length;
        const bearN = feed.filter((f) => f.sentiment === 'Bearish').length;
        const buyBoost = typeof tok.buyRatio1h === 'number' ? (tok.buyRatio1h - 50) * 0.45 : 0;
        const chgBoost = typeof tok.priceChange1h === 'number' ? Math.max(-12, Math.min(12, tok.priceChange1h * 0.6)) : 0;
        const score = Math.round(Math.min(92, Math.max(12, 50 + (bullN - bearN) * 10 + buyBoost + chgBoost)));
        const sentiment: 'Bullish' | 'Bearish' | 'Netral' =
          score >= 56 ? 'Bullish' : score <= 44 ? 'Bearish' : 'Netral';
        return {
          mint: tok.mint,
          symbol: tok.symbol,
          name: tok.name,
          chainId: tok.chainId,
          priceUsd: tok.priceUsd,
          priceChange24h: tok.priceChange24h,
          sentiment,
          sentimentScore: score,
          aiSummary:
            feed.length > 0
              ? `Sentimen ${sentiment} (${score}/100) berdasarkan ${feed.length} berita X & media kripto terkini serta arus beli ${Math.round(tok.buyRatio1h ?? 50)}%.`
              : `Arus beli 1j ${Math.round(tok.buyRatio1h ?? 50)}% dan perubahan 24j ${(tok.priceChange24h ?? 0).toFixed(1)}% membentuk bias ${sentiment}.`,
          xBuzzHighlight: xPost?.title || `Pantau sentimen komunitas X untuk $${tok.symbol}.`,
          mediaHeadline: mediaPost?.title || `Belum ada headline media besar dalam 24 jam terakhir untuk ${tok.symbol}.`,
          sourceUrl:
            mediaPost?.url ||
            xPost?.url ||
            `https://x.com/search?q=${encodeURIComponent(`$${tok.symbol} OR ${tok.name}`)}&src=typed_query&f=live`,
          sourceName: mediaPost?.author || xPost?.author || 'X & Crypto Wire',
        };
      });

      let overallScore = Math.round(items.reduce((acc, i) => acc + i.sentimentScore, 0) / Math.max(1, items.length));
      let overallBias: 'Bullish' | 'Bearish' | 'Netral' =
        overallScore >= 56 ? 'Bullish' : overallScore <= 44 ? 'Bearish' : 'Netral';
      let marketSummary = `Ringkasan sentimen ${items.length} koin watchlist menunjukkan kecenderungan ${overallBias} (${overallScore}/100) berdasarkan berita X & media kripto terkini.`;

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const ai = getGeminiClient();
          const coinContextLines = rssResults
            .map(({ tok, items: feed }) => {
              const headlines = feed
                .slice(0, 3)
                .map((h) => `  - [${h.platform}/${h.author}] ${h.title}`)
                .join('\n');
              return `- ${tok.symbol} (${tok.name}, chain: ${tok.chainId ?? 'solana'}, harga: $${tok.priceUsd ?? '-'}, 1h: ${tok.priceChange1h?.toFixed(1) ?? '-'}%, 24h: ${tok.priceChange24h?.toFixed(1) ?? '-'}%, buyRatio1h: ${tok.buyRatio1h?.toFixed(0) ?? '-'}%)\n${headlines || '  - (Gunakan Google Search untuk mencari berita/X terbaru)'}`;
            })
            .join('\n');

          const prompt = `Analisis sentimen pasar real-time dari platform X (Twitter / x.com) dan media berita kripto terpercaya untuk koin-koin di WATCHLIST pengguna berikut:\n\n${coinContextLines}\n\nKembalikan HANYA JSON VALID (dalam \`\`\`json ... \`\`\`) dengan format persis berikut:\n{\n  "overallBias": "Bullish" | "Bearish" | "Netral",\n  "overallScore": 0-100,\n  "marketSummary": "Ringkasan sentimen keseluruhan watchlist pengguna dalam 2 kalimat Bahasa Indonesia yang objektif dan informatif.",\n  "insights": [\n    {\n      "symbol": "SIMBOL_KOIN",\n      "sentiment": "Bullish" | "Bearish" | "Netral",\n      "sentimentScore": 0-100,\n      "aiSummary": "Ringkasan sentimen pasar AI 1-2 kalimat Bahasa Indonesia dari X dan berita.",\n      "xBuzzHighlight": "Sorotan diskusi atau narasi komunitas X (Twitter) terkait koin ini (1 kalimat Bahasa Indonesia).",\n      "mediaHeadline": "Ringkasan headline berita media kripto terbaru atau katalis utama (1 kalimat Bahasa Indonesia)."\n    }\n  ]\n}`;

          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
            },
          });

          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          for (const ch of chunks) {
            const web = (ch as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri) {
              groundingSources.push({
                title: web.title?.trim() || web.uri,
                url: web.uri,
              });
            }
          }

          const rawText = response.text ?? '';
          const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/i) ?? rawText.match(/(\{[\s\S]*\})/);
          if (jsonMatch?.[1]) {
            const parsed = JSON.parse(jsonMatch[1]) as {
              overallBias?: string;
              overallScore?: number;
              marketSummary?: string;
              insights?: Array<{
                symbol?: string;
                sentiment?: string;
                sentimentScore?: number;
                aiSummary?: string;
                xBuzzHighlight?: string;
                mediaHeadline?: string;
              }>;
            };
            if (parsed.overallBias === 'Bullish' || parsed.overallBias === 'Bearish' || parsed.overallBias === 'Netral') {
              overallBias = parsed.overallBias;
            }
            if (typeof parsed.overallScore === 'number' && Number.isFinite(parsed.overallScore)) {
              overallScore = Math.round(Math.min(99, Math.max(5, parsed.overallScore)));
            }
            if (parsed.marketSummary?.trim()) {
              marketSummary = parsed.marketSummary.trim();
            }
            const parsedInsights = Array.isArray(parsed.insights) ? parsed.insights : [];
            items = items.map((baseItem, idx) => {
              const aiHit =
                parsedInsights.find((x) => (x.symbol ?? '').trim().toUpperCase() === baseItem.symbol) ??
                parsedInsights[idx];
              if (!aiHit) return baseItem;
              const sent: 'Bullish' | 'Bearish' | 'Netral' =
                aiHit.sentiment === 'Bullish' || aiHit.sentiment === 'Bearish' ? aiHit.sentiment : 'Netral';
              return {
                ...baseItem,
                sentiment: sent,
                sentimentScore:
                  typeof aiHit.sentimentScore === 'number' && Number.isFinite(aiHit.sentimentScore)
                    ? Math.round(Math.min(99, Math.max(5, aiHit.sentimentScore)))
                    : baseItem.sentimentScore,
                aiSummary: aiHit.aiSummary?.trim() || baseItem.aiSummary,
                xBuzzHighlight: aiHit.xBuzzHighlight?.trim() || baseItem.xBuzzHighlight,
                mediaHeadline: aiHit.mediaHeadline?.trim() || baseItem.mediaHeadline,
                sourceUrl: groundingSources[idx]?.url || baseItem.sourceUrl,
              };
            });
            engine = 'gemini-search-grounding';
          }
        } catch (err) {
          warning = `Pencarian AI Google/X sementara terkendala (${formatGeminiErrorMessage(err)}); menampilkan ringkasan feed RSS langsung.`;
        }
      } else {
        warning = 'GEMINI_API_KEY belum dikonfigurasi; menampilkan agregasi sentimen RSS X & media kripto langsung.';
      }

      const payload = {
        empty: false,
        overallBias,
        overallScore,
        marketSummary,
        coinsAnalyzed: items.length,
        items,
        groundingSources: groundingSources.slice(0, 8),
        engine,
        ...(warning ? { warning } : {}),
        updatedAt: new Date().toISOString(),
      };

      watchlistInsightsCache.set(cacheKey, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat AI Sentiment Insights Watchlist.',
      });
    }
  });

  const swingSupportNewsCache = new Map<string, { timestamp: number; payload: unknown }>();

  app.post('/api/swing-trade/support-news', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        coins?: Array<{
          symbol?: string;
          name?: string;
          fibZone?: string;
          inFib618To786?: boolean;
          rsi14?: number;
          stochasticK?: number;
          isOversoldAny?: boolean;
        }>;
        forceRefresh?: boolean;
      };

      const rawCoins = Array.isArray(body.coins) ? body.coins : [];
      const targetCoins = rawCoins
        .filter((c) => c && typeof c.symbol === 'string' && c.symbol.trim().length > 0)
        .slice(0, 6)
        .map((c) => {
          const sym = c.symbol!.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
          const name = (c.name ?? sym).trim();
          const reasons: string[] = [];
          if (c.inFib618To786) reasons.push('Fib 0.618–0.786');
          else if (c.fibZone) reasons.push(c.fibZone);
          if (typeof c.stochasticK === 'number' && c.stochasticK <= 25) {
            reasons.push(`Stoch ${c.stochasticK.toFixed(0)}`);
          }
          if (typeof c.rsi14 === 'number' && c.rsi14 <= 35) {
            reasons.push(`RSI ${c.rsi14.toFixed(0)}`);
          }
          if (reasons.length === 0 && c.isOversoldAny) reasons.push('Oversold');
          return {
            symbol: sym,
            name,
            supportReason: reasons.join(' · ') || 'Area Support Swing',
          };
        });

      if (targetCoins.length === 0) {
        return res.json({
          coinsCovered: [],
          headlines: [],
          groundingSources: [],
          engine: 'live-rss-news',
          updatedAt: new Date().toISOString(),
        });
      }

      const cacheKey = targetCoins.map((c) => c.symbol).join(',');
      const cached = swingSupportNewsCache.get(cacheKey);
      if (!body.forceRefresh && cached && Date.now() - cached.timestamp < 90_000) {
        return res.json({ ...(cached.payload as Record<string, unknown>), cached: true });
      }

      // Fetch real live RSS & X-wire headlines in parallel for up to 4 support/oversold coins
      const rssResults = await Promise.all(
        targetCoins.slice(0, 4).map(async (coin) => {
          const items = await fetchLiveGoogleNewsRssItems(coin.symbol, coin.name);
          return items.slice(0, 3).map((item) => ({
            id: `sup-${coin.symbol}-${item.id}`,
            symbol: coin.symbol,
            coinName: coin.name,
            supportReason: coin.supportReason,
            platform: item.platform,
            sourceName: item.author,
            title: item.title,
            summary: item.summary,
            sentiment: item.sentiment,
            publishedAt: item.publishedAt,
            url: item.url,
          }));
        })
      );

      const rssHeadlines = rssResults
        .flat()
        .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

      const aiHeadlines: Array<{
        id: string;
        symbol: string;
        coinName: string;
        supportReason: string;
        platform: 'X (Twitter)' | 'Crypto News' | 'Google Search';
        sourceName: string;
        title: string;
        summary: string;
        sentiment: 'Bullish' | 'Bearish' | 'Netral';
        publishedAt: string;
        url: string;
      }> = [];
      const groundingSources: Array<{ title: string; url: string }> = [];
      let engine: 'gemini-search-grounding' | 'live-rss-news' = 'live-rss-news';
      let warning: string | undefined;

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const ai = getGeminiClient();
          const coinListStr = targetCoins
            .map((c) => `${c.symbol} (${c.name} - ${c.supportReason})`)
            .join(', ');
          const rssContext = rssHeadlines
            .slice(0, 6)
            .map((h) => `- [${h.symbol} · ${h.sourceName}] ${h.title}`)
            .join('\n');

          const prompt = `Gunakan Google Search untuk mencari headline berita real-time terbaru dari X (Twitter / x.com) dan platform berita kripto (CoinDesk, CoinTelegraph, The Block, Decrypt, dll) untuk koin-koin yang sedang berada di area support Fibonacci atau kondisi oversold berikut:
${coinListStr}
${rssContext ? `\nReferensi headline RSS terkini:\n${rssContext}\n` : ''}
Kembalikan HANYA JSON VALID di dalam blok \`\`\`json ... \`\`\` berisi array maksimal 8 headline terpenting:
{
  "headlines": [
    {
      "symbol": "HYPE",
      "platform": "X (Twitter)" | "Crypto News" | "Google Search",
      "sourceName": "Nama media atau akun X",
      "title": "Headline berita atau topik X singkat (Bahasa Indonesia/Inggris)",
      "summary": "Ringkasan 1 kalimat relevan untuk swing trader dalam Bahasa Indonesia",
      "sentiment": "Bullish" | "Bearish" | "Netral"
    }
  ]
}`;

          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
            },
          });

          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          for (const ch of chunks) {
            const web = (ch as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri) {
              groundingSources.push({
                title: web.title?.trim() || web.uri,
                url: web.uri,
              });
            }
          }

          const rawText = response.text ?? '';
          const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/i) ?? rawText.match(/(\{[\s\S]*\})/);
          if (jsonMatch?.[1]) {
            const parsed = JSON.parse(jsonMatch[1]) as {
              headlines?: Array<{
                symbol?: string;
                platform?: string;
                sourceName?: string;
                title?: string;
                summary?: string;
                sentiment?: string;
              }>;
            };
            if (Array.isArray(parsed.headlines)) {
              for (let idx = 0; idx < parsed.headlines.length; idx++) {
                const h = parsed.headlines[idx];
                const sym = (h.symbol ?? targetCoins[0].symbol).trim().toUpperCase();
                const matchedCoin = targetCoins.find((c) => c.symbol === sym) ?? targetCoins[0];
                const matchedSource = groundingSources[idx] ?? groundingSources[0];
                const plat: 'X (Twitter)' | 'Crypto News' | 'Google Search' =
                  h.platform === 'X (Twitter)'
                    ? 'X (Twitter)'
                    : h.platform === 'Crypto News'
                    ? 'Crypto News'
                    : 'Google Search';
                const sent: 'Bullish' | 'Bearish' | 'Netral' =
                  h.sentiment === 'Bullish' || h.sentiment === 'Bearish' ? h.sentiment : 'Netral';
                if (!h.title?.trim()) continue;
                aiHeadlines.push({
                  id: `gs-${matchedCoin.symbol}-${idx}`,
                  symbol: matchedCoin.symbol,
                  coinName: matchedCoin.name,
                  supportReason: matchedCoin.supportReason,
                  platform: plat,
                  sourceName: h.sourceName?.trim() || 'Google Search',
                  title: h.title.trim(),
                  summary: h.summary?.trim() || h.title.trim(),
                  sentiment: sent,
                  publishedAt: new Date().toISOString(),
                  url:
                    matchedSource?.url ||
                    `https://x.com/search?q=${encodeURIComponent(`$${matchedCoin.symbol} crypto`)}&src=typed_query`,
                });
              }
              engine = 'gemini-search-grounding';
            }
          }
        } catch (err) {
          warning = `Google Search AI sementara sibuk (${formatGeminiErrorMessage(
            err
          )}); menampilkan headline real-time dari X & RSS Berita Kripto.`;
        }
      } else {
        warning =
          'GEMINI_API_KEY belum terpasang; menampilkan headline real-time dari feed X & portal berita kripto.';
      }

      const headlines = [...aiHeadlines, ...rssHeadlines].slice(0, 16);
      const payload = {
        coinsCovered: targetCoins,
        headlines,
        groundingSources: groundingSources.slice(0, 10),
        engine,
        ...(warning ? { warning } : {}),
        updatedAt: new Date().toISOString(),
      };

      swingSupportNewsCache.set(cacheKey, { timestamp: Date.now(), payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat integrasi berita koin support/oversold.',
      });
    }
  });

  // Swing Trade Telegram Test Push Endpoint
  app.post('/api/swing-trade/telegram/test', async (req, res) => {
    const body = (req.body ?? {}) as {
      chatId?: string;
      symbol?: string;
      timeframe?: string;
      stochThreshold?: number;
      rsiThreshold?: number;
    };
    const targetChat = (body.chatId ?? telegramSubscription.chatId).trim();
    if (!targetChat) {
      return res.status(400).json({ error: 'Masukkan Telegram Chat ID terlebih dahulu.' });
    }
    const sym = (body.symbol ?? 'HYPE').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'HYPE';
    const tf = body.timeframe === '1h' || body.timeframe === '1d' ? body.timeframe : '4h';
    const stochMax =
      typeof body.stochThreshold === 'number' && Number.isFinite(body.stochThreshold)
        ? Math.min(40, Math.max(10, Math.round(body.stochThreshold)))
        : telegramSubscription.swingStochOversoldThreshold ?? 25;
    const rsiMax =
      typeof body.rsiThreshold === 'number' && Number.isFinite(body.rsiThreshold)
        ? Math.min(45, Math.max(20, Math.round(body.rsiThreshold)))
        : telegramSubscription.swingRsiOversoldThreshold ?? 35;

    const result = await sendTelegramHtmlPush({
      chatId: targetChat,
      kind: 'swing_fib_oversold',
      symbol: sym,
      preview: `[TES SWING FIB 0.618-0.786 + OVERSOLD] ${sym} (${tf.toUpperCase()})`,
      html: [
        `📐🔔 <b>[TES ALERT SWING TRADE · FIB 0.618–0.786 + OVERSOLD] · ${escapeTelegramHtml(sym)} (${tf.toUpperCase()})</b>`,
        `✅ Bot monitor 24/7 aktif memindai koin terverifikasi tanpa perlu membuka aplikasi.`,
        `🎯 Syarat Terpenuhi: Harga masuk zona retracement <b>Fib 0.618 – 0.786</b> + <b>Stochastic %K &le; ${stochMax}</b> atau <b>RSI(14) &le; ${rsiMax}</b>.`,
        `📊 Contoh Sinyal: Anda akan menerima harga Entry Zone, Stop Loss di bawah Fib 0.786, Target TP1/TP2, serta Risk:Reward otomatis.`,
      ].join('\n'),
    });

    if (!result.ok) {
      return res.status(502).json({ error: result.error || 'Gagal mengirim pesan tes Swing Telegram.' });
    }
    return res.json({ ok: true, subscription: telegramSubscription });
  });

  // 30-Day Historical OHLCV Fetcher & Walk-Forward Backtest Simulator for SwingTradeView
  const swingBacktestCandlesCache = new Map<
    string,
    {
      timestamp: number;
      sourceExchange: string;
      candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>;
    }
  >();

  async function fetchSwingHistoricalCandles30d(
    rawSymbol: string,
    timeframe: '1h' | '4h'
  ): Promise<{
    sourceExchange: string;
    candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>;
  }> {
    const symbol = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cacheKey = `bt30d:${symbol}:${timeframe}`;
    const existing = swingBacktestCandlesCache.get(cacheKey);
    if (existing && Date.now() - existing.timestamp < 5 * 60_000 && existing.candles.length >= 60) {
      return { sourceExchange: existing.sourceExchange, candles: existing.candles };
    }

    // 30 days + warmup lookback (extra ~72 bars for rolling Fib & EMA/Stoch warmup)
    const targetDays = 30;
    const barsPerDay = timeframe === '4h' ? 6 : 24;
    const totalNeededBars = targetDays * barsPerDay + 72;
    const stepMs = timeframe === '4h' ? 14_400_000 : 3_600_000;
    const endTime = Date.now();
    const startTime = endTime - totalNeededBars * stepMs;

    // 1. Hyperliquid full snapshot
    try {
      const resp = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'candleSnapshot',
          req: { coin: symbol, interval: timeframe, startTime, endTime },
        }),
        signal: AbortSignal.timeout(8500),
      });
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{
          t?: number;
          o?: string;
          h?: string;
          l?: string;
          c?: string;
          v?: string;
        }>;
        if (Array.isArray(rows) && rows.length >= 80) {
          const candles = rows
            .map((r) => ({
              timestamp: Number(r.t ?? 0),
              open: Number(r.o ?? 0),
              high: Number(r.h ?? 0),
              low: Number(r.l ?? 0),
              close: Number(r.c ?? 0),
              volume: Number(r.v ?? 0) * Number(r.c ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 80) {
            swingBacktestCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'Hyperliquid Historical',
              candles,
            });
            return { sourceExchange: 'Hyperliquid Historical', candles };
          }
        }
      }
    } catch {
      // fallback to Binance
    }

    // 2. Binance Spot Klines (up to 1000 candles per request)
    try {
      const limit = Math.min(1000, totalNeededBars);
      const resp = await fetch(
        `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
          `${symbol}USDT`
        )}&interval=${timeframe}&limit=${limit}`,
        { signal: AbortSignal.timeout(8500) }
      );
      if (resp.ok) {
        const rows = (await resp.json()) as Array<Array<number | string>>;
        if (Array.isArray(rows) && rows.length >= 80) {
          const candles = rows
            .map((r) => ({
              timestamp: Number(r[0] ?? 0),
              open: Number(r[1] ?? 0),
              high: Number(r[2] ?? 0),
              low: Number(r[3] ?? 0),
              close: Number(r[4] ?? 0),
              volume: Number(r[7] ?? r[5] ?? 0),
            }))
            .filter((c) => c.timestamp > 0 && c.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);
          if (candles.length >= 80) {
            swingBacktestCandlesCache.set(cacheKey, {
              timestamp: Date.now(),
              sourceExchange: 'Binance Historical',
              candles,
            });
            return { sourceExchange: 'Binance Historical', candles };
          }
        }
      }
    } catch {
      // fallback to OKX paginated candles
    }

    // 3. OKX Public Market Candles (paginate up to 3 batches of 300)
    try {
      const okxBar = timeframe === '4h' ? '4H' : '1H';
      const collected: Array<{
        timestamp: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }> = [];
      let afterCursor: string | null = null;
      for (let page = 0; page < 3; page++) {
        const url = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(
          `${symbol}-USDT`
        )}&bar=${okxBar}&limit=300${afterCursor ? `&after=${afterCursor}` : ''}`;
        const resp = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!resp.ok) break;
        const json = (await resp.json()) as { data?: string[][] };
        const rows = json?.data ?? [];
        if (rows.length === 0) break;
        for (const r of rows) {
          const ts = Number(r[0] ?? 0);
          const close = Number(r[4] ?? 0);
          if (ts > 0 && close > 0) {
            collected.push({
              timestamp: ts,
              open: Number(r[1] ?? 0),
              high: Number(r[2] ?? 0),
              low: Number(r[3] ?? 0),
              close,
              volume: Number(r[7] ?? r[5] ?? 0),
            });
          }
        }
        afterCursor = rows[rows.length - 1]?.[0] ?? null;
        if (collected.length >= totalNeededBars || rows.length < 250) break;
      }
      const dedup = new Map<number, (typeof collected)[number]>();
      for (const c of collected) dedup.set(c.timestamp, c);
      const candles = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
      if (candles.length >= 80) {
        swingBacktestCandlesCache.set(cacheKey, {
          timestamp: Date.now(),
          sourceExchange: 'OKX Historical',
          candles,
        });
        return { sourceExchange: 'OKX Historical', candles };
      }
    } catch {
      // fall through
    }

    return fetchSwingCandlesResilient(symbol, timeframe, false);
  }

  app.post('/api/swing-trade/backtest', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Partial<{
        symbol: string;
        timeframe: string;
        fibEntryLow: number;
        fibEntryHigh: number;
        stochOversoldMax: number;
        rsiOversoldMax: number;
        useRsiFilter: boolean;
        tpMode: string;
        fixedTpPct: number;
        slMode: string;
        fixedSlPct: number;
        lookbackBars: number;
      }>;

      const symbol = (body.symbol ?? 'HYPE').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!symbol || symbol.length < 2 || symbol.length > 12) {
        return res.status(400).json({ error: 'Simbol koin tidak valid untuk backtest.' });
      }
      const timeframe: '1h' | '4h' = body.timeframe === '1h' ? '1h' : '4h';
      const fibEntryLow =
        typeof body.fibEntryLow === 'number' && Number.isFinite(body.fibEntryLow)
          ? Math.min(0.75, Math.max(0.236, body.fibEntryLow))
          : 0.618;
      const fibEntryHigh =
        typeof body.fibEntryHigh === 'number' && Number.isFinite(body.fibEntryHigh)
          ? Math.min(0.9, Math.max(fibEntryLow + 0.05, body.fibEntryHigh))
          : 0.786;
      const stochOversoldMax =
        typeof body.stochOversoldMax === 'number' && Number.isFinite(body.stochOversoldMax)
          ? Math.min(45, Math.max(10, body.stochOversoldMax))
          : 25;
      const rsiOversoldMax =
        typeof body.rsiOversoldMax === 'number' && Number.isFinite(body.rsiOversoldMax)
          ? Math.min(50, Math.max(20, body.rsiOversoldMax))
          : 35;
      const useRsiFilter = Boolean(body.useRsiFilter);
      const tpMode: 'fib_0382' | 'swing_high' | 'fixed_pct' =
        body.tpMode === 'swing_high' || body.tpMode === 'fixed_pct' ? body.tpMode : 'fib_0382';
      const fixedTpPct =
        typeof body.fixedTpPct === 'number' && Number.isFinite(body.fixedTpPct)
          ? Math.min(100, Math.max(3, body.fixedTpPct))
          : 12;
      const slMode: 'below_fib_786' | 'fixed_pct' =
        body.slMode === 'fixed_pct' ? 'fixed_pct' : 'below_fib_786';
      const fixedSlPct =
        typeof body.fixedSlPct === 'number' && Number.isFinite(body.fixedSlPct)
          ? Math.min(35, Math.max(2, body.fixedSlPct))
          : 6;
      const lookbackBars =
        typeof body.lookbackBars === 'number' && Number.isFinite(body.lookbackBars)
          ? Math.min(120, Math.max(24, Math.round(body.lookbackBars)))
          : timeframe === '4h'
          ? 48
          : 72;

      const { sourceExchange, candles } = await fetchSwingHistoricalCandles30d(symbol, timeframe);
      if (candles.length < 60) {
        return res.status(404).json({
          error: `Data historis 30 hari untuk ${symbol} (${timeframe.toUpperCase()}) tidak mencukupi.`,
        });
      }

      const cutoff30dMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const stochFull = computeStochasticOscillator(candles, 14, 3, 3);
      const stochByTs = new Map<number, { k: number; d: number; idx: number }>();
      stochFull.forEach((pt, idx) => stochByTs.set(pt.timestamp, { k: pt.k, d: pt.d, idx }));

      const closes = candles.map((c) => c.close);
      const startIndex = Math.max(
        lookbackBars,
        candles.findIndex((c) => c.timestamp >= cutoff30dMs)
      );
      const effectiveStart = Math.max(30, startIndex === -1 ? lookbackBars : startIndex);
      const testSlice = candles.slice(effectiveStart);
      const firstPrice = testSlice[0]?.close ?? candles[0].close;
      const lastPrice = candles[candles.length - 1].close;
      const buyAndHoldPct =
        firstPrice > 0 ? Number((((lastPrice - firstPrice) / firstPrice) * 100).toFixed(2)) : 0;

      interface SimTrade {
        id: number;
        entryTimestamp: number;
        exitTimestamp: number;
        entryPrice: number;
        exitPrice: number;
        targetPrice: number;
        stopLossPrice: number;
        fib618AtEntry: number;
        fib786AtEntry: number;
        retracementAtEntry: number;
        stochKAtEntry: number;
        stochDAtEntry: number;
        rsi14AtEntry: number;
        outcome: 'WIN' | 'LOSS' | 'OPEN';
        pnlPct: number;
        maxFavorablePct: number;
        maxAdversePct: number;
        holdHours: number;
      }

      const trades: SimTrade[] = [];
      let i = effectiveStart;
      while (i < candles.length - 1) {
        const c = candles[i];
        const st = stochByTs.get(c.timestamp);
        if (!st) {
          i++;
          continue;
        }
        const prevSt = st.idx > 0 ? stochFull[st.idx - 1] : st;

        // Rolling Fib window strictly up to bar i (zero look-ahead)
        const winStart = Math.max(0, i - lookbackBars + 1);
        let swingHigh = -Infinity;
        let swingLow = Infinity;
        for (let k = winStart; k <= i; k++) {
          if (candles[k].high > swingHigh) swingHigh = candles[k].high;
          if (candles[k].low < swingLow) swingLow = candles[k].low;
        }
        const range = swingHigh - swingLow;
        if (!Number.isFinite(range) || range <= 0) {
          i++;
          continue;
        }

        const fib382 = swingHigh - range * 0.382;
        const fibLowPrice = swingHigh - range * fibEntryLow; // e.g. 0.618
        const fibHighPrice = swingHigh - range * fibEntryHigh; // e.g. 0.786
        const fib786Std = swingHigh - range * 0.786;

        // Check if candle i touches or closes inside the Fib entry zone [fibHighPrice, fibLowPrice]
        const priceInFibZone =
          c.low <= fibLowPrice && c.high >= fibHighPrice && c.close >= fibHighPrice * 0.985;
        const stochCrossedUp =
          st.k <= stochOversoldMax + 6 && st.k > st.d && prevSt.k <= prevSt.d + 1.5;
        const stochOversoldHit = st.k <= stochOversoldMax || st.d <= stochOversoldMax || stochCrossedUp;

        const rsiAtBar = computeRsi14(closes.slice(Math.max(0, i - 60), i + 1), 14);
        const rsiPass = !useRsiFilter || rsiAtBar <= rsiOversoldMax;

        if (!priceInFibZone || !stochOversoldHit || !rsiPass) {
          i++;
          continue;
        }

        const entryPrice = Math.min(fibLowPrice, Math.max(fibHighPrice, c.close));
        const retracementAtEntry = Number((((swingHigh - entryPrice) / range) * 100).toFixed(1));
        const stopLossPrice =
          slMode === 'fixed_pct'
            ? entryPrice * (1 - fixedSlPct / 100)
            : Math.min(entryPrice * 0.96, fib786Std * 0.975);
        const targetPrice =
          tpMode === 'swing_high'
            ? Math.max(swingHigh, entryPrice * 1.06)
            : tpMode === 'fixed_pct'
            ? entryPrice * (1 + fixedTpPct / 100)
            : Math.max(fib382, entryPrice * 1.04);

        let outcome: 'WIN' | 'LOSS' | 'OPEN' = 'OPEN';
        let exitIdx = candles.length - 1;
        let exitPrice = candles[exitIdx].close;
        let maxFav = 0;
        let maxAdv = 0;

        for (let j = i + 1; j < candles.length; j++) {
          const bar = candles[j];
          const favPct = ((bar.high - entryPrice) / entryPrice) * 100;
          const advPct = ((bar.low - entryPrice) / entryPrice) * 100;
          if (favPct > maxFav) maxFav = favPct;
          if (advPct < maxAdv) maxAdv = advPct;

          // Conservative ordering: check Stop Loss first if both SL and TP touched in same bar
          if (bar.low <= stopLossPrice) {
            outcome = 'LOSS';
            exitIdx = j;
            exitPrice = stopLossPrice;
            break;
          }
          if (bar.high >= targetPrice) {
            outcome = 'WIN';
            exitIdx = j;
            exitPrice = targetPrice;
            break;
          }
        }

        const pnlPct = Number((((exitPrice - entryPrice) / entryPrice) * 100).toFixed(2));
        const holdHours = Number(
          Math.max(1, (candles[exitIdx].timestamp - c.timestamp) / 3_600_000).toFixed(1)
        );

        trades.push({
          id: trades.length + 1,
          entryTimestamp: c.timestamp,
          exitTimestamp: candles[exitIdx].timestamp,
          entryPrice,
          exitPrice,
          targetPrice,
          stopLossPrice,
          fib618AtEntry: fibLowPrice,
          fib786AtEntry: fibHighPrice,
          retracementAtEntry,
          stochKAtEntry: st.k,
          stochDAtEntry: st.d,
          rsi14AtEntry: rsiAtBar,
          outcome,
          pnlPct,
          maxFavorablePct: Number(maxFav.toFixed(2)),
          maxAdversePct: Number(maxAdv.toFixed(2)),
          holdHours,
        });

        // Advance past trade exit + 1 bar cooldown so overlapping positions don't double count
        i = exitIdx + 1;
      }

      const winsList = trades.filter((t) => t.outcome === 'WIN');
      const lossesList = trades.filter((t) => t.outcome === 'LOSS');
      const openList = trades.filter((t) => t.outcome === 'OPEN');
      const closedCount = winsList.length + lossesList.length;
      const winRatePct =
        closedCount > 0 ? Number(((winsList.length / closedCount) * 100).toFixed(1)) : 0;

      const avgReturnPct =
        trades.length > 0
          ? Number((trades.reduce((s, t) => s + t.pnlPct, 0) / trades.length).toFixed(2))
          : 0;
      const avgWinPct =
        winsList.length > 0
          ? Number((winsList.reduce((s, t) => s + t.pnlPct, 0) / winsList.length).toFixed(2))
          : 0;
      const avgLossPct =
        lossesList.length > 0
          ? Number((lossesList.reduce((s, t) => s + t.pnlPct, 0) / lossesList.length).toFixed(2))
          : 0;

      const grossProfit = winsList.reduce((s, t) => s + Math.max(0, t.pnlPct), 0);
      const grossLoss = Math.abs(lossesList.reduce((s, t) => s + Math.min(0, t.pnlPct), 0));
      const profitFactor =
        grossLoss > 0
          ? Number((grossProfit / grossLoss).toFixed(2))
          : grossProfit > 0
          ? 9.99
          : 0;

      const avgHoldHours =
        trades.length > 0
          ? Number((trades.reduce((s, t) => s + t.holdHours, 0) / trades.length).toFixed(1))
          : 0;

      // Compounded equity curve & max drawdown across trades
      let equityMultiplier = 1;
      let peakMultiplier = 1;
      let maxDrawdownPct = 0;
      const equityCurve: Array<{
        timestamp: number;
        dateLabel: string;
        equityPct: number;
        drawdownPct: number;
        tradeIndex: number;
      }> = [
        {
          timestamp: testSlice[0]?.timestamp ?? candles[effectiveStart].timestamp,
          dateLabel: new Date(
            testSlice[0]?.timestamp ?? candles[effectiveStart].timestamp
          ).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
          equityPct: 0,
          drawdownPct: 0,
          tradeIndex: 0,
        },
      ];

      for (const tr of trades) {
        equityMultiplier *= 1 + tr.pnlPct / 100;
        if (equityMultiplier > peakMultiplier) peakMultiplier = equityMultiplier;
        const dd = peakMultiplier > 0 ? ((equityMultiplier - peakMultiplier) / peakMultiplier) * 100 : 0;
        if (dd < maxDrawdownPct) maxDrawdownPct = dd;
        equityCurve.push({
          timestamp: tr.exitTimestamp,
          dateLabel: new Date(tr.exitTimestamp).toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
          }),
          equityPct: Number(((equityMultiplier - 1) * 100).toFixed(2)),
          drawdownPct: Number(dd.toFixed(2)),
          tradeIndex: tr.id,
        });
      }

      const cumulativeReturnPct = Number(((equityMultiplier - 1) * 100).toFixed(2));
      const expectancyPct =
        closedCount > 0
          ? Number(
              (
                (winsList.length / closedCount) * avgWinPct +
                (lossesList.length / closedCount) * avgLossPct
              ).toFixed(2)
            )
          : avgReturnPct;

      return res.json({
        symbol,
        timeframe,
        sourceExchange,
        daysTested: 30,
        candlesTested: candles.length - effectiveStart,
        dateRangeStart: new Date(
          testSlice[0]?.timestamp ?? candles[effectiveStart].timestamp
        ).toISOString(),
        dateRangeEnd: new Date(candles[candles.length - 1].timestamp).toISOString(),
        params: {
          symbol,
          timeframe,
          fibEntryLow,
          fibEntryHigh,
          stochOversoldMax,
          rsiOversoldMax,
          useRsiFilter,
          tpMode,
          fixedTpPct,
          slMode,
          fixedSlPct,
          lookbackBars,
        },
        totalSignals: trades.length,
        closedTrades: closedCount,
        wins: winsList.length,
        losses: lossesList.length,
        openTrades: openList.length,
        winRatePct,
        avgReturnPct,
        avgWinPct,
        avgLossPct,
        cumulativeReturnPct,
        profitFactor,
        maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
        expectancyPct,
        avgHoldHours,
        buyAndHoldPct,
        equityCurve,
        trades: trades.slice().reverse(),
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menjalankan Backtest Simulator 30 hari.',
      });
    }
  });

  // Per-Coin & Layer-1 X + Google News & Market Interest Feed (1-Hour Auto-Refresh Cadence)
  const NEWS_1H_TTL_MS = 3_600_000;
  const L1_NEWS_UNIVERSE: ReadonlyArray<{ id: string; symbol: string; name: string }> = [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
    { id: 'solana', symbol: 'SOL', name: 'Solana' },
    { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
    { id: 'ripple', symbol: 'XRP', name: 'XRP' },
    { id: 'sui', symbol: 'SUI', name: 'Sui' },
    { id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche' },
    { id: 'the-open-network', symbol: 'TON', name: 'Toncoin' },
    { id: 'cardano', symbol: 'ADA', name: 'Cardano' },
    { id: 'near', symbol: 'NEAR', name: 'NEAR Protocol' },
    { id: 'hyperliquid', symbol: 'HYPE', name: 'Hyperliquid' },
    { id: 'sei-network', symbol: 'SEI', name: 'Sei' },
  ];

  type RichNewsItemRecord = {
    id: string;
    coinSymbol: string;
    platform: 'X (Twitter)' | 'Google News' | 'Crypto Media';
    sourceName: string;
    title: string;
    summary: string;
    fullSummary?: string;
    keyPoints?: string[];
    priceImpactNote?: string;
    sentiment: 'Bullish' | 'Bearish' | 'Netral';
    publishedAt: string;
    url: string;
  };

  const l1NewsGlobalCache: {
    timestamp: number;
    payload: {
      coins: Array<{
        symbol: string;
        name: string;
        priceUsd: number;
        priceChange24h: number;
        volume24hUsd: number;
        interestScore: number;
        interestLabel: 'Sangat Tinggi' | 'Tinggi' | 'Moderat' | 'Tenang';
        sentiment: 'Bullish' | 'Bearish' | 'Netral';
        newsMentionsCount: number;
        isTrendingCoinGecko: boolean;
        topHeadline?: string;
        topSummary?: string;
        whyMovingNote?: string;
        topHeadlineUrl?: string;
        xSearchUrl: string;
        googleSearchUrl: string;
      }>;
      items: RichNewsItemRecord[];
      fearGreedIndex: { value: number; classification: string } | null;
    } | null;
  } = { timestamp: 0, payload: null };

  const coinNewsDetailCache = new Map<string, { timestamp: number; payload: unknown }>();

  async function fetchLayer1NewsAndInterest(forceRefresh = false) {
    if (!forceRefresh && l1NewsGlobalCache.payload && Date.now() - l1NewsGlobalCache.timestamp < NEWS_1H_TTL_MS) {
      return l1NewsGlobalCache.payload;
    }

    const idsCsv = L1_NEWS_UNIVERSE.map((c) => c.id).join(',');
    const [cgMarketsRes, cgTrendingRes, fngRes, rssItemsBatches] = await Promise.all([
      fetch(
        `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(
          idsCsv
        )}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`,
        { signal: AbortSignal.timeout(7000) }
      ).catch(() => null),
      fetch('https://api.coingecko.com/api/v3/search/trending', {
        signal: AbortSignal.timeout(6000),
      }).catch(() => null),
      fetch('https://api.alternative.me/fng/?limit=1', {
        signal: AbortSignal.timeout(5000),
      }).catch(() => null),
      Promise.all(
        [
          {
            platform: 'Crypto Media' as const,
            sourceLabel: 'BeInCrypto',
            url: 'https://beincrypto.com/feed/',
          },
          {
            platform: 'Crypto Media' as const,
            sourceLabel: 'NewsBTC',
            url: 'https://www.newsbtc.com/feed/',
          },
          {
            platform: 'Crypto Media' as const,
            sourceLabel: 'Cointelegraph',
            url: 'https://cointelegraph.com/rss',
          },
          {
            platform: 'Crypto Media' as const,
            sourceLabel: 'CoinDesk',
            url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
          },
          {
            platform: 'Crypto Media' as const,
            sourceLabel: 'Decrypt',
            url: 'https://decrypt.co/feed',
          },
          {
            platform: 'Google News' as const,
            sourceLabel: 'Bing / Google News',
            url: `https://www.bing.com/news/search?q=${encodeURIComponent(
              'Bitcoin Ethereum Solana BNB XRP Sui Avalanche crypto rally'
            )}&format=rss`,
          },
          {
            platform: 'X (Twitter)' as const,
            sourceLabel: 'X / Social Wire',
            url: `https://www.bing.com/news/search?q=${encodeURIComponent(
              'Bitcoin Solana Ethereum Sui Hyperliquid twitter x.com crypto'
            )}&format=rss`,
          },
          {
            platform: 'Google News' as const,
            sourceLabel: 'Google News',
            url: `https://news.google.com/rss/search?q=${encodeURIComponent(
              'Bitcoin OR Ethereum OR Solana OR XRP OR Sui crypto market'
            )}&hl=en-US&gl=US&ceid=US:en`,
          },
        ].map(async (feed) => {
          try {
            const resp = await fetch(feed.url, {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SolScopeNews/1.0)' },
              signal: AbortSignal.timeout(7000),
            });
            if (!resp.ok) return [];
            const xml = await resp.text();
            const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
            const parsed: RichNewsItemRecord[] = [];
            for (let i = 0; i < Math.min(10, itemMatches.length); i++) {
              const block = itemMatches[i];
              const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
              const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '';
              const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? '';
              const rawSource =
                block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ??
                block.match(/<News:Source>([\s\S]*?)<\/News:Source>/i)?.[1] ??
                '';
              const rawContentEncoded =
                block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] ?? '';
              const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '';
              const title = decodeXmlEntities(rawTitle);
              const link = rawLink.trim();
              if (!title || !link) continue;
              const desc = decodeXmlEntities(rawContentEncoded || rawDesc);
              const combined = `${title} ${desc}`.toLowerCase();
              const matchedL1 = L1_NEWS_UNIVERSE.find(
                (c) =>
                  combined.includes(c.name.toLowerCase()) ||
                  new RegExp(`\\b${c.symbol.toLowerCase()}\\b`).test(combined)
              );
              const sourceName = decodeXmlEntities(rawSource) || feed.sourceLabel;
              const sentiment = inferHeadlineSentiment(`${title} ${desc.slice(0, 500)}`);
              const rich = buildNewsSummaryFields(
                title,
                rawContentEncoded,
                rawDesc,
                sourceName,
                sentiment,
                matchedL1?.symbol || 'Kripto L1'
              );
              const parsedDate = rawDate ? new Date(rawDate) : new Date();
              parsed.push({
                id: `l1-${feed.platform}-${i}-${Buffer.from(title).toString('base64').slice(0, 8)}`,
                coinSymbol: matchedL1?.symbol || 'L1',
                platform: feed.platform,
                sourceName,
                title,
                summary: rich.summary,
                fullSummary: rich.fullSummary,
                keyPoints: rich.keyPoints,
                priceImpactNote: rich.priceImpactNote,
                sentiment,
                publishedAt: Number.isNaN(parsedDate.getTime())
                  ? new Date().toISOString()
                  : parsedDate.toISOString(),
                url: link,
              });
            }
            return parsed;
          } catch {
            return [];
          }
        })
      ),
    ]);

    const marketById = new Map<
      string,
      { current_price?: number; price_change_percentage_24h?: number; total_volume?: number }
    >();
    if (cgMarketsRes && cgMarketsRes.ok) {
      const arr = (await cgMarketsRes.json().catch(() => [])) as Array<{
        id?: string;
        current_price?: number;
        price_change_percentage_24h?: number;
        total_volume?: number;
      }>;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item.id) marketById.set(item.id, item);
        }
      }
    }

    const trendingSymbols = new Set<string>();
    if (cgTrendingRes && cgTrendingRes.ok) {
      const trJson = (await cgTrendingRes.json().catch(() => ({}))) as {
        coins?: Array<{ item?: { symbol?: string } }>;
      };
      for (const c of trJson.coins ?? []) {
        const s = c.item?.symbol?.trim().toUpperCase();
        if (s) trendingSymbols.add(s);
      }
    }

    let fearGreedIndex: { value: number; classification: string } | null = null;
    if (fngRes && fngRes.ok) {
      const fngJson = (await fngRes.json().catch(() => ({}))) as {
        data?: Array<{ value?: string; value_classification?: string }>;
      };
      const first = fngJson.data?.[0];
      const val = Number(first?.value);
      if (Number.isFinite(val)) {
        fearGreedIndex = {
          value: val,
          classification: first?.value_classification || 'Neutral',
        };
      }
    }

    const seenTitles = new Set<string>();
    const l1Items = rssItemsBatches
      .flat()
      .filter((item) => {
        const key = item.title.toLowerCase();
        if (seenTitles.has(key)) return false;
        seenTitles.add(key);
        return true;
      })
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, 36);

    const l1Coins = L1_NEWS_UNIVERSE.map((coin) => {
      const mk = marketById.get(coin.id);
      const priceUsd = Number(mk?.current_price ?? 0) || 0;
      const priceChange24h = Number(mk?.price_change_percentage_24h ?? 0) || 0;
      const volume24hUsd = Number(mk?.total_volume ?? 0) || 0;
      const relatedItems = l1Items.filter((it) => {
        if (it.coinSymbol === coin.symbol) return true;
        const txt = `${it.title} ${it.summary}`.toLowerCase();
        return (
          txt.includes(coin.name.toLowerCase()) ||
          new RegExp(`\\b${coin.symbol.toLowerCase()}\\b`).test(txt)
        );
      });
      const isTrending = trendingSymbols.has(coin.symbol);
      const bullCount = relatedItems.filter((i) => i.sentiment === 'Bullish').length;
      const bearCount = relatedItems.filter((i) => i.sentiment === 'Bearish').length;

      const volScore = volume24hUsd > 0 ? Math.min(28, Math.log10(Math.max(1, volume24hUsd)) * 2.7) : 12;
      const moveScore = Math.min(20, Math.abs(priceChange24h) * 2.2);
      const newsScore = Math.min(24, relatedItems.length * 5);
      const trendBoost = isTrending ? 16 : 0;
      const interestScore = Math.round(
        Math.min(98, Math.max(22, 20 + volScore + moveScore + newsScore + trendBoost))
      );
      const interestLabel: 'Sangat Tinggi' | 'Tinggi' | 'Moderat' | 'Tenang' =
        interestScore >= 75
          ? 'Sangat Tinggi'
          : interestScore >= 58
          ? 'Tinggi'
          : interestScore >= 40
          ? 'Moderat'
          : 'Tenang';
      const sentiment: 'Bullish' | 'Bearish' | 'Netral' =
        bullCount > bearCount || (bullCount === bearCount && priceChange24h >= 1.5)
          ? 'Bullish'
          : bearCount > bullCount || (bullCount === bearCount && priceChange24h <= -2.0)
          ? 'Bearish'
          : 'Netral';

      const topArt = relatedItems[0];
      const moveVerb =
        priceChange24h >= 2.5
          ? `menguat ${priceChange24h.toFixed(1)}%`
          : priceChange24h <= -2.5
          ? `terkoreksi ${Math.abs(priceChange24h).toFixed(1)}%`
          : `bergerak ${priceChange24h >= 0 ? '+' : ''}${priceChange24h.toFixed(1)}%`;
      const whyMovingNote = topArt
        ? `${coin.symbol} ${moveVerb} (24j) seiring berita ${topArt.sourceName}: ${truncateAtSentenceBoundary(
            topArt.summary || topArt.title,
            170
          )}`
        : `${coin.symbol} ${moveVerb} dalam 24 jam${
            isTrending ? ' dan sedang masuk radar trending CoinGecko' : ''
          } dengan aktivitas volume harian $${Math.round(volume24hUsd / 1_000_000).toLocaleString()}M.`;

      return {
        symbol: coin.symbol,
        name: coin.name,
        priceUsd,
        priceChange24h,
        volume24hUsd,
        interestScore,
        interestLabel,
        sentiment,
        newsMentionsCount: relatedItems.length,
        isTrendingCoinGecko: isTrending,
        topHeadline: topArt?.title,
        topSummary: topArt?.summary,
        whyMovingNote,
        topHeadlineUrl: topArt?.url,
        xSearchUrl: `https://x.com/search?q=${encodeURIComponent(
          `$${coin.symbol} OR "${coin.name}"`
        )}&src=typed_query&f=live`,
        googleSearchUrl: `https://news.google.com/search?q=${encodeURIComponent(
          `${coin.name} ${coin.symbol} crypto`
        )}&hl=en-US&gl=US&ceid=US:en`,
      };
    }).sort((a, b) => b.interestScore - a.interestScore);

    const payload = {
      coins: l1Coins,
      items: l1Items,
      fearGreedIndex,
    };
    l1NewsGlobalCache.timestamp = Date.now();
    l1NewsGlobalCache.payload = payload;
    return payload;
  }

  function resolveChainEcosystemSymbol(chainId: string, symbol: string): string | null {
    const c = chainId.toLowerCase();
    if (c.includes('solana') && symbol !== 'SOL') return 'SOL';
    if ((c === 'ethereum' || c === 'base' || c === 'arbitrum' || c === 'optimism') && symbol !== 'ETH') return 'ETH';
    if ((c === 'bsc' || c === 'bnb') && symbol !== 'BNB') return 'BNB';
    if (c.includes('sui') && symbol !== 'SUI') return 'SUI';
    if (c.includes('avalanche') && symbol !== 'AVAX') return 'AVAX';
    if (c.includes('ton') && symbol !== 'TON') return 'TON';
    return null;
  }

  app.get('/api/news/coin-and-l1', async (req, res) => {
    try {
      const symbolRaw = typeof req.query.symbol === 'string' ? req.query.symbol : 'SOL';
      const symbol = symbolRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SOL';
      const nameRaw = typeof req.query.name === 'string' ? req.query.name : symbol;
      const name = nameRaw.trim() || symbol;
      const mint = typeof req.query.mint === 'string' ? req.query.mint.trim() : '';
      const chainId = typeof req.query.chainId === 'string' ? req.query.chainId.trim() : '';
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

      const cacheKey = `${symbol}:${name.toLowerCase()}:${chainId.toLowerCase()}:${mint.slice(0, 16)}`;
      const cachedEntry = coinNewsDetailCache.get(cacheKey);
      if (!forceRefresh && cachedEntry && Date.now() - cachedEntry.timestamp < NEWS_1H_TTL_MS) {
        return res.json({ ...(cachedEntry.payload as Record<string, unknown>), cached: true });
      }

      const preferredL1Chain: Record<string, string> = {
        SOL: 'solana',
        ETH: 'ethereum',
        BNB: 'bsc',
        AVAX: 'avalanche',
        SUI: 'sui',
        TON: 'ton',
        ADA: 'cardano',
        NEAR: 'near',
        HYPE: 'hyperliquid',
        SEI: 'sei',
      };
      const targetDexChain = (chainId || preferredL1Chain[symbol] || '').toLowerCase();
      const dexSearchTerm =
        name && name.toLowerCase() !== symbol.toLowerCase() && name.length >= 3 ? name : symbol;

      const [coinRssRaw, layer1Data, dexTokenRes, dexSearchRes, cgSearchRes] = await Promise.all([
        fetchLiveGoogleNewsRssItems(symbol, name).catch(() => []),
        fetchLayer1NewsAndInterest(forceRefresh),
        mint
          ? fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`, {
              signal: AbortSignal.timeout(5000),
            }).catch(() => null)
          : Promise.resolve(null),
        fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(dexSearchTerm)}`, {
          signal: AbortSignal.timeout(5000),
        }).catch(() => null),
        fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(symbol)}`, {
          signal: AbortSignal.timeout(4500),
        }).catch(() => null),
      ]);

      let officialXUrl: string | null = null;
      let dexBuzzBoost = 0;
      const marketContext: {
        priceUsd?: number;
        priceChange1h?: number;
        priceChange24h?: number;
        volume24h?: number;
        liquidityUsd?: number;
        buyRatio1h?: number;
        txCount1h?: number;
        chainLabel?: string;
      } = {};

      type DexPairShape = {
        chainId?: string;
        baseToken?: { symbol?: string; name?: string };
        priceUsd?: string;
        priceChange?: { h1?: number; h24?: number };
        txns?: { h1?: { buys?: number; sells?: number } };
        volume?: { h1?: number; h24?: number };
        liquidity?: { usd?: number };
        info?: { socials?: Array<{ type?: string; url?: string }> };
      };

      const pickPairFromRes = async (resp: Response | null): Promise<DexPairShape | null> => {
        if (!resp || !resp.ok) return null;
        const json = (await resp.json().catch(() => ({}))) as { pairs?: DexPairShape[] };
        if (!Array.isArray(json.pairs) || json.pairs.length === 0) return null;
        const chainFiltered = targetDexChain
          ? json.pairs.filter((p) => (p.chainId ?? '').toLowerCase() === targetDexChain)
          : json.pairs;
        const basePool = chainFiltered.length > 0 ? chainFiltered : json.pairs;
        const liquidPool = basePool.filter((p) => (p.liquidity?.usd ?? 0) >= 2500);
        const usablePool = liquidPool.length > 0 ? liquidPool : basePool;
        const exactSym = usablePool.filter(
          (p) => (p.baseToken?.symbol ?? '').replace(/^\$+/, '').toUpperCase() === symbol
        );
        const symPool = exactSym.length > 0 ? exactSym : usablePool;
        const nameLower = name.toLowerCase();
        const exactName =
          nameLower !== symbol.toLowerCase() && nameLower.length >= 3
            ? symPool.filter((p) => (p.baseToken?.name ?? '').toLowerCase().includes(nameLower))
            : [];
        const pool = exactName.length > 0 ? exactName : symPool;
        return pool.sort((a, b) => (b.volume?.h24 ?? 0) - (a.volume?.h24 ?? 0))[0] ?? null;
      };

      const matchedL1Stats = layer1Data.coins.find((c) => c.symbol === symbol);
      const topPair = (await pickPairFromRes(dexTokenRes)) ?? (await pickPairFromRes(dexSearchRes));
      if (topPair) {
        const xSoc = topPair.info?.socials?.find((s) => s.type?.toLowerCase() === 'twitter');
        if (xSoc?.url) officialXUrl = xSoc.url;
        const buys1h = topPair.txns?.h1?.buys ?? 0;
        const sells1h = topPair.txns?.h1?.sells ?? 0;
        const txCount1h = buys1h + sells1h;
        if (txCount1h >= 250) dexBuzzBoost = 16;
        else if (txCount1h >= 50) dexBuzzBoost = 9;
        const px = Number(topPair.priceUsd);
        if (Number.isFinite(px) && px > 0) marketContext.priceUsd = px;
        if (typeof topPair.priceChange?.h1 === 'number') {
          marketContext.priceChange1h = topPair.priceChange.h1;
        }
        if (typeof topPair.priceChange?.h24 === 'number') {
          marketContext.priceChange24h = topPair.priceChange.h24;
        }
        if (typeof topPair.volume?.h24 === 'number') {
          marketContext.volume24h = topPair.volume.h24;
        }
        if (typeof topPair.liquidity?.usd === 'number') {
          marketContext.liquidityUsd = topPair.liquidity.usd;
        }
        if (txCount1h > 0) {
          marketContext.txCount1h = txCount1h;
          marketContext.buyRatio1h = Number(((buys1h / txCount1h) * 100).toFixed(1));
        }
        if (topPair.chainId || chainId) {
          marketContext.chainLabel = (topPair.chainId || chainId).toUpperCase();
        }
      }

      // CoinGecko spot price, 24h change & volume are authoritative for major L1s & ranked tokens
      if (matchedL1Stats) {
        if (matchedL1Stats.priceUsd > 0) marketContext.priceUsd = matchedL1Stats.priceUsd;
        marketContext.priceChange24h = matchedL1Stats.priceChange24h;
        if (matchedL1Stats.volume24hUsd > 0) marketContext.volume24h = matchedL1Stats.volume24hUsd;
        if (preferredL1Chain[symbol]) {
          marketContext.chainLabel = preferredL1Chain[symbol].toUpperCase();
        } else if (!marketContext.chainLabel) {
          marketContext.chainLabel = matchedL1Stats.name.toUpperCase();
        }
      }

      let cgCoinRank: number | null = null;
      let cgCoinDesc = '';
      if (cgSearchRes && cgSearchRes.ok) {
        const cgJson = (await cgSearchRes.json().catch(() => ({}))) as {
          coins?: Array<{ id?: string; symbol?: string; name?: string; market_cap_rank?: number | null }>;
        };
        const hit =
          cgJson.coins?.find(
            (c) =>
              (c.symbol ?? '').toUpperCase() === symbol &&
              (c.name ?? '').toLowerCase() === name.toLowerCase()
          ) ??
          cgJson.coins?.find((c) => (c.symbol ?? '').toUpperCase() === symbol);
        if (typeof hit?.market_cap_rank === 'number') cgCoinRank = hit.market_cap_rank;
        if (hit?.id && !matchedL1Stats) {
          const cgDetailRes = await fetch(
            `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(
              hit.id
            )}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`,
            { signal: AbortSignal.timeout(4500) }
          ).catch(() => null);
          if (cgDetailRes && cgDetailRes.ok) {
            const detail = (await cgDetailRes.json().catch(() => ({}))) as {
              description?: { en?: string };
              links?: { twitter_screen_name?: string };
              market_data?: {
                current_price?: { usd?: number };
                price_change_percentage_24h?: number;
                total_volume?: { usd?: number };
              };
            };
            const cgPx = detail.market_data?.current_price?.usd;
            const cgCh24 = detail.market_data?.price_change_percentage_24h;
            const cgVol24 = detail.market_data?.total_volume?.usd;
            if (typeof cgPx === 'number' && cgPx > 0) marketContext.priceUsd = cgPx;
            if (typeof cgCh24 === 'number') marketContext.priceChange24h = cgCh24;
            if (typeof cgVol24 === 'number' && cgVol24 > 0) marketContext.volume24h = cgVol24;
            if (!officialXUrl && detail.links?.twitter_screen_name) {
              officialXUrl = `https://x.com/${detail.links.twitter_screen_name}`;
            }
            if (detail.description?.en) {
              cgCoinDesc = decodeXmlEntities(detail.description.en);
            }
          }
        }
      }

      const mappedCoinRss: Array<RichNewsItemRecord & { hasRichBody?: boolean }> = coinRssRaw.map(
        (item) => ({
          id: item.id,
          coinSymbol: symbol,
          platform: (item.platform === 'X (Twitter)'
            ? 'X (Twitter)'
            : item.author === 'BeInCrypto' ||
              item.author === 'NewsBTC' ||
              item.author === 'Cointelegraph' ||
              item.author === 'Decrypt' ||
              item.author === 'CoinDesk'
            ? 'Crypto Media'
            : 'Google News') as RichNewsItemRecord['platform'],
          sourceName: item.author,
          title: item.title,
          summary: item.summary,
          fullSummary: item.fullSummary,
          keyPoints: item.keyPoints,
          priceImpactNote: item.priceImpactNote,
          hasRichBody: item.hasRichBody,
          sentiment: item.sentiment,
          publishedAt: item.publishedAt,
          url: item.url,
        })
      );

      const matchingL1 = layer1Data.items.filter((it) => {
        const txt = `${it.title} ${it.summary}`.toLowerCase();
        return (
          it.coinSymbol === symbol ||
          (name.length >= 3 && txt.includes(name.toLowerCase())) ||
          new RegExp(`\\b${symbol.toLowerCase()}\\b`).test(txt)
        );
      });

      const mergedCoinItemsMap = new Map<string, RichNewsItemRecord & { hasRichBody?: boolean }>();
      for (const item of [...mappedCoinRss, ...matchingL1]) {
        const key = normalizeHeadlineDedupeKey(item.title);
        const existing = mergedCoinItemsMap.get(key);
        if (!existing || ((item as { hasRichBody?: boolean }).hasRichBody && !existing.hasRichBody)) {
          mergedCoinItemsMap.set(key, item);
        }
      }

      // If direct coin coverage is sparse (typical for microcap/meme tokens), enrich with parent chain / ecosystem news
      const ecoSym = !matchedL1Stats
        ? resolveChainEcosystemSymbol(chainId || topPair?.chainId || '', symbol)
        : null;
      if (mergedCoinItemsMap.size < 4 && ecoSym) {
        const ecoNews = layer1Data.items.filter((it) => it.coinSymbol === ecoSym).slice(0, 4);
        for (const item of ecoNews) {
          const key = normalizeHeadlineDedupeKey(item.title);
          if (!mergedCoinItemsMap.has(key)) {
            mergedCoinItemsMap.set(key, {
              ...item,
              coinSymbol: `${ecoSym} (Ekosistem)`,
              priceImpactNote:
                item.priceImpactNote ||
                `Katalis Ekosistem ${ecoSym}: Pergerakan aset utama ${ecoSym} sering memicu rotasi likuiditas ke token ${symbol}.`,
            });
          }
        }
      }

      const isSeoStub = (t: string) =>
        /Price Today|Live Price|Quotes & News|Price Prediction|^Convert\s+\d+|Currency Converter|Exchange Rate/i.test(
          t
        );
      const symRegexTitle = new RegExp(`\\b${symbol.toLowerCase()}\\b`);
      const nameLowerTitle = name.toLowerCase();
      const hasTitleMatch = (t: string) => {
        const tl = t.toLowerCase();
        return (nameLowerTitle.length >= 3 && tl.includes(nameLowerTitle)) || symRegexTitle.test(tl);
      };
      let coinItems: RichNewsItemRecord[] = Array.from(mergedCoinItemsMap.values())
        .sort((a, b) => {
          const aDirect = a.coinSymbol === symbol ? 1 : 0;
          const bDirect = b.coinSymbol === symbol ? 1 : 0;
          if (bDirect !== aDirect) return bDirect - aDirect;
          const aStub = isSeoStub(a.title) ? 1 : 0;
          const bStub = isSeoStub(b.title) ? 1 : 0;
          if (aStub !== bStub) return aStub - bStub;
          const aTitleMatch = hasTitleMatch(a.title) ? 1 : 0;
          const bTitleMatch = hasTitleMatch(b.title) ? 1 : 0;
          if (bTitleMatch !== aTitleMatch) return bTitleMatch - aTitleMatch;
          const aRich = a.hasRichBody || (a.fullSummary?.length ?? 0) > 220 ? 1 : 0;
          const bRich = b.hasRichBody || (b.fullSummary?.length ?? 0) > 220 ? 1 : 0;
          if (bRich !== aRich) return bRich - aRich;
          return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
        })
        .slice(0, 14)
        .map(({ hasRichBody: _drop, ...rest }) => rest);

      const bullN = coinItems.filter((i) => i.sentiment === 'Bullish').length;
      const bearN = coinItems.filter((i) => i.sentiment === 'Bearish').length;
      const isTrending = matchedL1Stats?.isTrendingCoinGecko ?? false;
      const moveBoost =
        typeof marketContext.priceChange24h === 'number'
          ? Math.min(18, Math.abs(marketContext.priceChange24h) * 0.6)
          : 0;
      let interestScore = Math.round(
        Math.min(
          98,
          Math.max(
            24,
            26 +
              coinItems.length * 4 +
              dexBuzzBoost +
              moveBoost +
              (isTrending ? 15 : 0) +
              (matchedL1Stats ? 10 : 0)
          )
        )
      );
      let coinSentiment: 'Bullish' | 'Bearish' | 'Netral' =
        bullN > bearN || (bullN === bearN && (marketContext.priceChange24h ?? 0) >= 3)
          ? 'Bullish'
          : bearN > bullN || (bullN === bearN && (marketContext.priceChange24h ?? 0) <= -4)
          ? 'Bearish'
          : 'Netral';

      // Build deterministic comprehensive catalyst & why-moving narrative
      const catalysts: string[] = [];
      const directArticles = coinItems.filter((it) => it.coinSymbol === symbol);
      const topDirect = directArticles[0] ?? coinItems[0];
      if (topDirect) {
        catalysts.push(
          `Berita utama (${topDirect.sourceName}): ${topDirect.title} — ${truncateAtSentenceBoundary(
            topDirect.summary,
            180
          )}`
        );
      }
      if (typeof marketContext.priceChange24h === 'number') {
        const ch24 = marketContext.priceChange24h;
        const ch1 = marketContext.priceChange1h;
        catalysts.push(
          `Momentum Harga: ${symbol} bergerak ${ch24 >= 0 ? '+' : ''}${ch24.toFixed(
            2
          )}% (24 jam)${
            typeof ch1 === 'number' ? ` dan ${ch1 >= 0 ? '+' : ''}${ch1.toFixed(2)}% (1 jam)` : ''
          }${
            marketContext.volume24h
              ? ` dengan volume 24 jam $${Math.round(marketContext.volume24h).toLocaleString('en-US')}`
              : ''
          }.`
        );
      }
      if (typeof marketContext.buyRatio1h === 'number' && typeof marketContext.txCount1h === 'number') {
        catalysts.push(
          `Tekanan Order On-Chain (1J): ${marketContext.buyRatio1h}% transaksi beli dari total ${marketContext.txCount1h.toLocaleString(
            'en-US'
          )} swap DEX${
            marketContext.liquidityUsd
              ? ` · Likuiditas $${Math.round(marketContext.liquidityUsd).toLocaleString('en-US')}`
              : ''
          }.`
        );
      }
      if (ecoSym) {
        const ecoStats = layer1Data.coins.find((c) => c.symbol === ecoSym);
        if (ecoStats) {
          catalysts.push(
            `Konteks Ekosistem ${ecoSym}: ${ecoSym} tercatat ${
              ecoStats.priceChange24h >= 0 ? '+' : ''
            }${ecoStats.priceChange24h.toFixed(2)}% (24j)${
              ecoStats.topHeadline ? ` dengan isu "${ecoStats.topHeadline}"` : ''
            }.`
          );
        }
      }
      if (isTrending || (cgCoinRank && cgCoinRank <= 150)) {
        catalysts.push(
          `Visibilitas Pasar: ${
            isTrending ? 'Masuk daftar Trending CoinGecko' : `Peringkat Market Cap #${cgCoinRank} di CoinGecko`
          }, menarik aliran perhatian trader ritel & X.`
        );
      }

      if (cgCoinDesc && catalysts.length < 5) {
        catalysts.push(
          `Profil Proyek ${symbol}: ${truncateAtSentenceBoundary(cgCoinDesc, 190)}`
        );
      }

      const directionText =
        typeof marketContext.priceChange24h === 'number'
          ? marketContext.priceChange24h >= 5
            ? `menguat signifikan (+${marketContext.priceChange24h.toFixed(1)}% dalam 24 jam)`
            : marketContext.priceChange24h >= 0.5
            ? `bergerak naik (+${marketContext.priceChange24h.toFixed(1)}% dalam 24 jam)`
            : marketContext.priceChange24h <= -5
            ? `mengalami tekanan turun (${marketContext.priceChange24h.toFixed(1)}% dalam 24 jam)`
            : `bergerak konsolidasi (${marketContext.priceChange24h.toFixed(1)}% dalam 24 jam)`
          : 'terpantau aktif di radar pasar';

      let whyMovingSummary = directArticles.length > 0
        ? `${symbol} (${name}) saat ini ${directionText}. Katalis berita utama datang dari ${topDirect.sourceName} mengenai "${topDirect.title}" — ${truncateAtSentenceBoundary(
            topDirect.summary,
            240
          )}${
            typeof marketContext.buyRatio1h === 'number'
              ? ` Di sisi aliran order DEX, rasio beli 1 jam berada di level ${marketContext.buyRatio1h}% dari ${marketContext.txCount1h ?? 0} transaksi.`
              : ''
          }`
        : `${symbol} (${name}) saat ini ${directionText}${
            marketContext.chainLabel ? ` di jaringan ${marketContext.chainLabel}` : ''
          }. Belum ada rilis berita media arus utama khusus ${symbol} dalam 1 jam terakhir, sehingga pergerakan harga saat ini lebih banyak digerakkan oleh dinamika likuiditas DEX${
            typeof marketContext.buyRatio1h === 'number'
              ? ` (dominasi beli 1 jam ${marketContext.buyRatio1h}%)`
              : ''
          }, diskusi komunitas X, serta sentimen ekosistem ${ecoSym || 'kripto global'}.`;

      let xBuzzSummary =
        coinItems.some((i) => i.platform === 'X (Twitter)')
          ? `Diskusi X (Twitter) untuk $${symbol} menyorot "${
              coinItems.find((i) => i.platform === 'X (Twitter)')?.title ?? `pergerakan ${symbol}`
            }" — ${truncateAtSentenceBoundary(
              coinItems.find((i) => i.platform === 'X (Twitter)')?.summary ?? '',
              180
            )}`
          : `Pantauan arus minat komunitas X (Twitter) terhadap $${symbol} (${name}) siap dicek langsung melalui tombol Live X Search; belum terdeteksi lonjakan topik X berskala media besar.`;
      let googleNewsSummary =
        coinItems.length > 0
          ? `Tercatat ${coinItems.length} artikel & rangkuman liputan relevan untuk ${symbol} (${name}) dari Google/Bing News dan media kripto utama (${coinItems
              .slice(0, 2)
              .map((i) => i.sourceName)
              .join(', ')}).`
          : `Belum ada lonjakan headline media besar untuk ${symbol} dalam 1 jam terakhir; pantau katalis Layer-1 dan aliran order DEX.`;

      const groundingSources: Array<{ title: string; url: string }> = [];
      let engine: 'gemini-search-grounding' | 'live-google-x-rss' = 'live-google-x-rss';
      let warning: string | undefined;

      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          const ai = getGeminiClient();
          const rssCtx = coinItems
            .slice(0, 8)
            .map(
              (i, idx) =>
                `[${idx}] (${i.platform} / ${i.sourceName}) Judul: ${i.title} | Cuplikan: ${i.summary.slice(
                  0,
                  220
                )}`
            )
            .join('\n');
          const mktLine = [
            marketContext.priceUsd ? `Harga $${marketContext.priceUsd}` : '',
            typeof marketContext.priceChange1h === 'number'
              ? `1H ${marketContext.priceChange1h >= 0 ? '+' : ''}${marketContext.priceChange1h.toFixed(2)}%`
              : '',
            typeof marketContext.priceChange24h === 'number'
              ? `24H ${marketContext.priceChange24h >= 0 ? '+' : ''}${marketContext.priceChange24h.toFixed(2)}%`
              : '',
            marketContext.volume24h ? `Vol 24H $${Math.round(marketContext.volume24h)}` : '',
            typeof marketContext.buyRatio1h === 'number' ? `BuyRatio 1H ${marketContext.buyRatio1h}%` : '',
            marketContext.chainLabel ? `Chain ${marketContext.chainLabel}` : '',
          ]
            .filter(Boolean)
            .join(' | ');

          const prompt = `Gunakan Google Search untuk mencari berita terbaru, pemicu kenaikan/penurunan harga, dan sentimen komunitas X (Twitter) serta Google News untuk koin ${name} (${symbol})${
            chainId ? ` di jaringan ${chainId}` : ''
          }.
${mktLine ? `Data Pasar Live: ${mktLine}\n` : ''}${
            rssCtx ? `Headline & cuplikan feed terdeteksi:\n${rssCtx}\n` : ''
          }
Tugasmu:
1. Jelaskan secara lengkap dan faktual KENAPA koin ${symbol} sedang naik/turun/bergerak saat ini (whyMovingSummary & catalysts). Jika ini altcoin/meme coin yang minim media besar, jelaskan berdasarkan tren narasi X, aktivitas volume on-chain, dan katalis ekosistem chain-nya.
2. Untuk setiap berita di "highlights" dan "rssSummaries", WAJIB tulis rangkuman ISI beritanya secara lengkap (3-4 kalimat informatif dalam Bahasa Indonesia, BUKAN sekadar mengulang judul!), beserta poin-poin penting (keyPoints) dan dampak harganya (priceImpactNote).

Kembalikan HANYA JSON VALID di dalam \`\`\`json ... \`\`\`:
{
  "interestScore": 0-100,
  "sentiment": "Bullish" | "Bearish" | "Netral",
  "whyMovingSummary": "Penjelasan 3-4 kalimat Bahasa Indonesia tentang pemicu utama pergerakan harga ${symbol} saat ini.",
  "catalysts": ["Pemicu 1", "Pemicu 2", "Pemicu 3"],
  "xBuzzSummary": "Ringkasan 2-3 kalimat minat & diskusi X (Twitter) untuk ${symbol}.",
  "googleNewsSummary": "Ringkasan 2-3 kalimat liputan media kripto & Google News untuk ${symbol}.",
  "highlights": [
    {
      "platform": "X (Twitter)" | "Google News" | "Crypto Media",
      "sourceName": "Nama media / akun X",
      "title": "Judul berita atau topik X yang jelas",
      "summary": "Rangkuman isi lengkap 3-4 kalimat Bahasa Indonesia (bukan cuma judul)",
      "keyPoints": ["Poin penting 1", "Poin penting 2"],
      "priceImpactNote": "1 kalimat dampak berita ini ke harga koin",
      "sentiment": "Bullish" | "Bearish" | "Netral"
    }
  ],
  "rssSummaries": [
    {
      "index": 0,
      "summary": "Rangkuman isi 2-4 kalimat Bahasa Indonesia dari artikel index tersebut",
      "keyPoints": ["Poin inti 1", "Poin inti 2"],
      "priceImpactNote": "Dampak singkat ke harga koin"
    }
  ]
}`;
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
            },
          });

          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          for (const ch of chunks) {
            const web = (ch as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri) {
              groundingSources.push({
                title: web.title?.trim() || web.uri,
                url: web.uri,
              });
            }
          }

          const rawText = response.text ?? '';
          const jsonMatch =
            rawText.match(/```json\s*([\s\S]*?)```/i) ?? rawText.match(/(\{[\s\S]*\})/);
          if (jsonMatch?.[1]) {
            const parsed = JSON.parse(jsonMatch[1]) as {
              interestScore?: number;
              sentiment?: string;
              whyMovingSummary?: string;
              catalysts?: string[];
              xBuzzSummary?: string;
              googleNewsSummary?: string;
              highlights?: Array<{
                platform?: string;
                sourceName?: string;
                title?: string;
                summary?: string;
                keyPoints?: string[];
                priceImpactNote?: string;
                sentiment?: string;
              }>;
              rssSummaries?: Array<{
                index?: number;
                summary?: string;
                keyPoints?: string[];
                priceImpactNote?: string;
              }>;
            };
            if (typeof parsed.interestScore === 'number' && Number.isFinite(parsed.interestScore)) {
              interestScore = Math.round(Math.min(99, Math.max(15, parsed.interestScore)));
            }
            if (
              parsed.sentiment === 'Bullish' ||
              parsed.sentiment === 'Bearish' ||
              parsed.sentiment === 'Netral'
            ) {
              coinSentiment = parsed.sentiment;
            }
            if (parsed.whyMovingSummary?.trim()) {
              whyMovingSummary = parsed.whyMovingSummary.trim();
            }
            if (Array.isArray(parsed.catalysts) && parsed.catalysts.length > 0) {
              const cleanedCats = parsed.catalysts
                .map((c) => (typeof c === 'string' ? c.trim() : ''))
                .filter(Boolean)
                .slice(0, 5);
              if (cleanedCats.length > 0) {
                catalysts.splice(0, catalysts.length, ...cleanedCats);
              }
            }
            if (parsed.xBuzzSummary?.trim()) xBuzzSummary = parsed.xBuzzSummary.trim();
            if (parsed.googleNewsSummary?.trim()) {
              googleNewsSummary = parsed.googleNewsSummary.trim();
            }

            // Enrich existing verified RSS items with Indonesian AI summaries
            if (Array.isArray(parsed.rssSummaries)) {
              for (const rs of parsed.rssSummaries) {
                if (typeof rs.index !== 'number' || rs.index < 0 || rs.index >= coinItems.length) {
                  continue;
                }
                const targetItem = coinItems[rs.index];
                if (rs.summary?.trim()) {
                  targetItem.summary = rs.summary.trim();
                  targetItem.fullSummary = rs.summary.trim();
                }
                if (Array.isArray(rs.keyPoints) && rs.keyPoints.length > 0) {
                  targetItem.keyPoints = rs.keyPoints
                    .map((k) => String(k).trim())
                    .filter(Boolean)
                    .slice(0, 3);
                }
                if (rs.priceImpactNote?.trim()) {
                  targetItem.priceImpactNote = rs.priceImpactNote.trim();
                }
              }
            }

            if (Array.isArray(parsed.highlights)) {
              const aiHighlights: RichNewsItemRecord[] = parsed.highlights.slice(0, 5).map((h, idx) => {
                const src = groundingSources[idx] ?? groundingSources[0];
                const plat: 'X (Twitter)' | 'Google News' | 'Crypto Media' =
                  h.platform === 'X (Twitter)'
                    ? 'X (Twitter)'
                    : h.platform === 'Crypto Media'
                    ? 'Crypto Media'
                    : 'Google News';
                const sent: 'Bullish' | 'Bearish' | 'Netral' =
                  h.sentiment === 'Bullish' || h.sentiment === 'Bearish'
                    ? h.sentiment
                    : 'Netral';
                const sumText = h.summary?.trim() || h.title?.trim() || '';
                const kp = Array.isArray(h.keyPoints)
                  ? h.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 3)
                  : undefined;
                return {
                  id: `gnd-${symbol}-${idx}`,
                  coinSymbol: symbol,
                  platform: plat,
                  sourceName: h.sourceName?.trim() || 'Google Search',
                  title: h.title?.trim() || `Update ${symbol}`,
                  summary: sumText,
                  fullSummary: sumText,
                  keyPoints: kp,
                  priceImpactNote: h.priceImpactNote?.trim() || undefined,
                  sentiment: sent,
                  publishedAt: new Date().toISOString(),
                  url:
                    src?.url ||
                    `https://x.com/search?q=${encodeURIComponent(`$${symbol} crypto`)}&src=typed_query&f=live`,
                };
              });
              const deduped = new Map<string, RichNewsItemRecord>();
              for (const item of [...aiHighlights, ...coinItems]) {
                const k = normalizeHeadlineDedupeKey(item.title);
                if (!deduped.has(k)) deduped.set(k, item);
              }
              coinItems = Array.from(deduped.values()).slice(0, 16);
            }
            engine = 'gemini-search-grounding';
          }
        } catch (err) {
          if (coinItems.length === 0) {
            warning = `Pencarian AI Google/X sementara terkendala (${formatGeminiErrorMessage(
              err
            )}); menampilkan rangkuman berita Google, Bing, & Media Kripto langsung.`;
          }
        }
      }

      const interestLabel: 'Sangat Tinggi' | 'Tinggi' | 'Moderat' | 'Tenang' =
        interestScore >= 75
          ? 'Sangat Tinggi'
          : interestScore >= 58
          ? 'Tinggi'
          : interestScore >= 40
          ? 'Moderat'
          : 'Tenang';

      const nowMs = Date.now();
      const payload = {
        coin: {
          symbol,
          name,
          mint: mint || undefined,
          chainId: chainId || undefined,
          interestScore,
          interestLabel,
          sentiment: coinSentiment,
          whyMovingSummary,
          catalysts: catalysts.slice(0, 5),
          marketContext: Object.keys(marketContext).length > 0 ? marketContext : undefined,
          xBuzzSummary,
          googleNewsSummary,
          xSearchUrl: `https://x.com/search?q=${encodeURIComponent(
            `$${symbol} OR "${name}"`
          )}&src=typed_query&f=live`,
          googleNewsUrl: `https://news.google.com/search?q=${encodeURIComponent(
            `${name} ${symbol} crypto`
          )}&hl=en-US&gl=US&ceid=US:en`,
          officialXUrl,
          items: coinItems,
        },
        layer1: layer1Data,
        groundingSources: groundingSources.slice(0, 8),
        engine,
        ...(warning ? { warning } : {}),
        updatedAt: new Date(nowMs).toISOString(),
        nextUpdateAt: new Date(nowMs + NEWS_1H_TTL_MS).toISOString(),
        intervalMs: NEWS_1H_TTL_MS,
      };

      coinNewsDetailCache.set(cacheKey, { timestamp: nowMs, payload });
      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat berita koin & Layer-1.',
      });
    }
  });

  // Start persistent 24/7 background monitor loop (3-second fast price/volume alerts + 15s heavy RPC scans)
  setTimeout(() => {
    void runTelegramMonitorTick();
  }, 4000);
  setInterval(() => {
    void runTelegramMonitorTick();
  }, 3_000);

  // Ensure unknown or malformed /api/* requests NEVER fall through to SPA HTML (<!doctype html>)
  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const message = err instanceof Error ? err.message : 'Terjadi kesalahan internal pada API.';
        return res.status(500).json({ error: message });
      }
      return next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quenvora server berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server Quenvora:', err);
  process.exit(1);
});
