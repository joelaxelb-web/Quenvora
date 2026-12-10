import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BarChart2,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  GitBranch,
  Link2,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CopyTradeStrategy,
  CopyTradeWhaleToken,
  DismissedEntryCoin,
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  OhlcvCandle,
  PumpFunChainId,
  SmartOrderRoutingConfig,
  TokenNetFlowTimeframeMetric,
  WalletSession,
  Whale2xAnalysisResult,
  Whale2xCandidate,
  WhaleAutoBehaviorTag,
  WhaleEntityCategory,
  WhaleFundingClusterGraphResponse,
  WhaleLivePositionsResponse,
  WhaleWalletClusterTraceResponse,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  isValidEvmAddress,
  PUMPFUN_CHAIN_LIST,
  shortenAddress,
} from '../utils/solanaWallet';
import { TokenChartPanel } from './TokenChartPanel';
import { WHALE_BEHAVIOR_TAG_PRESETS, WhaleWatcherList } from './WhaleWatcherList';
import { WhaleLeaderboard } from './WhaleLeaderboard';
import { WhalePnlLeaderboard } from './WhalePnlLeaderboard';
import { WhaleEarlyEntryPanel } from './WhaleEarlyEntryPanel';
import { DismissedCoinsManager } from './DismissedCoinsManager';
import { WhaleClusterNodeGraph } from './WhaleClusterNodeGraph';

interface WhaleRadarViewProps {
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
  followedWhales: FollowedWhaleProfile[];
  copyStrategies?: CopyTradeStrategy[];
  onSaveCopyStrategy?: (payload: {
    walletAddress: string;
    whaleLabel: string;
    trackRecordScore: number;
    winRatePct: number;
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    autoTelegramNotify: boolean;
    active?: boolean;
    smartOrderRouting?: SmartOrderRoutingConfig;
    focusTokens: CopyTradeWhaleToken[];
  }) => Promise<void>;
  onPatchCopyStrategy?: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      allocationSol: number;
      takeProfitPct: number;
      stopLossPct: number;
      smartOrderRouting: SmartOrderRoutingConfig;
    }>
  ) => Promise<void>;
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    tags?: string[];
    notes?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onPatchFollowedWhale: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      label: string;
      tags: string[];
      notes: string;
    }>
  ) => Promise<void>;
  onDeleteFollowedWhale: (id: string) => Promise<void>;
  onSaveFollowedWhales?: () => Promise<{ savedCount: number; savedAt: string }>;
  onImportFollowedWhales?: (
    whales: Array<string | Partial<FollowedWhaleProfile>>
  ) => Promise<{ importedCount: number; totalCount: number }>;
  onOpenFullChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
    target2xPriceUsd?: number;
  }) => void;
  onAddWatchlist: (mint: string) => void;
  onInspectMint?: (mint: string) => void;
  onNewWhaleActivities?: (items: FollowedWhaleLiveActivityItem[]) => void;
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
  ownerWalletAddress?: string | null;
  ownerProvider?: string | null;
  ownerWalletChain?: string | null;
}

type WhaleFilterTab = 'all' | 'routine' | 'discount' | 'high_2x';

export const WhaleRadarView: React.FC<WhaleRadarViewProps> = ({
  selectedChain,
  onSelectChain,
  followedWhales,
  copyStrategies = [],
  onSaveCopyStrategy,
  onPatchCopyStrategy,
  onFollowWhale,
  onPatchFollowedWhale,
  onDeleteFollowedWhale,
  onSaveFollowedWhales,
  onImportFollowedWhales,
  onOpenFullChart,
  onAddWatchlist,
  onInspectMint,
  onNewWhaleActivities,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
  ownerWalletAddress,
  ownerProvider,
  ownerWalletChain,
}) => {
  const [localChain, setLocalChain] = useState<PumpFunChainId>('all');
  const activeChain = selectedChain ?? localChain;
  const handleSelectChain = (nextChain: PumpFunChainId) => {
    if (onSelectChain) onSelectChain(nextChain);
    else setLocalChain(nextChain);
  };

  const [candidates, setCandidates] = useState<Whale2xCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<WhaleFilterTab>('all');
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [smartMoneyOnly, setSmartMoneyOnly] = useState<boolean>(false);
  const [maxMcap, setMaxMcap] = useState<number>(60_000_000);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [recentCandles, setRecentCandles] = useState<OhlcvCandle[]>([]);

  const [aiResult, setAiResult] = useState<Whale2xAnalysisResult | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Inspect any discovered whale wallet's full on-chain portfolio + live PnL% per coin
  const [inspectedWhale, setInspectedWhale] = useState<WalletSession | null>(null);
  const [inspectedPositions, setInspectedPositions] = useState<WhaleLivePositionsResponse | null>(null);
  const [inspectingAddress, setInspectingAddress] = useState<string | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);

  // Noise filtering & Auto On-Chain Behavioral Tag filtering in Whale Radar
  const [hideNoiseEvents, setHideNoiseEvents] = useState<boolean>(true);
  const [entityFilter, setEntityFilter] = useState<
    'all' | 'smart_money' | 'dex_trader' | 'bridge_user' | 'fund_mm' | 'exchange_dev'
  >('all');

  // Pool-Wide Shared Funding Cluster Graph (Node Graph)
  const [poolFundingGraph, setPoolFundingGraph] = useState<WhaleFundingClusterGraphResponse | null>(null);
  const [loadingFundingGraph, setLoadingFundingGraph] = useState<boolean>(false);
  const [fundingGraphError, setFundingGraphError] = useState<string | null>(null);
  const [showFundingGraphPanel, setShowFundingGraphPanel] = useState<boolean>(true);

  // Deep Same-Owner Wallet & Cluster Forensic Tracer
  const [manualTraceInput, setManualTraceInput] = useState<string>('');
  const [clusterTrace, setClusterTrace] = useState<WhaleWalletClusterTraceResponse | null>(null);
  const [clusterHistory, setClusterHistory] = useState<string[]>([]);
  const [tracingAddress, setTracingAddress] = useState<string | null>(null);
  const [clusterTraceError, setClusterTraceError] = useState<string | null>(null);
  const [clusterTxFilter, setClusterTxFilter] = useState<'all' | 'real' | 'noise'>('all');

  // Inline note & behavioral tag editor for detected whale wallets
  const [editingNoteWallet, setEditingNoteWallet] = useState<string | null>(null);
  const [draftNoteTags, setDraftNoteTags] = useState<string[]>([]);
  const [draftCustomTag, setDraftCustomTag] = useState('');
  const [draftNoteText, setDraftNoteText] = useState('');
  const [savingNoteWallet, setSavingNoteWallet] = useState(false);

  const inFlightRef = useRef(false);

  const fetchWhaleRadar = async (showSpinner = false, forceRefresh = false) => {
    if (inFlightRef.current && !showSpinner && !forceRefresh) return;
    inFlightRef.current = true;
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch(
        `/api/solana/whales?maxMcap=${maxMcap}&minLiquidity=15000&chain=${encodeURIComponent(
          activeChain
        )}${forceRefresh || showSpinner ? '&refresh=1' : ''}`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memindai aktivitas whale multi-chain.');
      }
      const data = (await res.json()) as {
        candidates: Whale2xCandidate[];
        updatedAt: string;
      };
      setCandidates(data.candidates ?? []);
      setUpdatedAt(data.updatedAt);
      setError(null);
      setSelectedMint((prev) => {
        if (prev && (data.candidates ?? []).some((c) => c.mint === prev)) return prev;
        return data.candidates?.[0]?.mint ?? null;
      });
    } catch (err) {
      if (showSpinner) {
        setError(err instanceof Error ? err.message : 'Gagal memuat radar whale.');
      }
    } finally {
      inFlightRef.current = false;
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchWhaleRadar(true, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchWhaleRadar(false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchWhaleRadar(false, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxMcap, activeChain, refreshRateSec, isAutoRefreshPaused]);

  const isWhaleSmartMoney = (w: Whale2xCandidate['topWhales'][number]) =>
    (w.winRatePct ?? 0) > 70 && (w.pnl30dUsd ?? 0) > 0;

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );

  const filteredCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (dismissedMintSet.has(c.mint)) return false;
      if (smartMoneyOnly && !c.topWhales.some(isWhaleSmartMoney)) return false;
      if (filterTab === 'routine') return c.routineWhaleCount >= 1;
      if (filterTab === 'discount') return c.priceChange24h <= 15;
      if (filterTab === 'high_2x') return c.upside2xScore >= 70;
      return true;
    });
  }, [candidates, dismissedMintSet, filterTab, smartMoneyOnly]);

  const activeCandidate = useMemo(() => {
    const matchedInFiltered = filteredCandidates.find((c) => c.mint === selectedMint);
    if (matchedInFiltered) return matchedInFiltered;
    if (smartMoneyOnly || dismissedMintSet.size > 0) return filteredCandidates[0] ?? null;
    return (
      candidates.find((c) => c.mint === selectedMint) ??
      filteredCandidates[0] ??
      candidates[0] ??
      null
    );
  }, [candidates, filteredCandidates, selectedMint, smartMoneyOnly, dismissedMintSet.size]);

  const followedAddressSet = useMemo(
    () => new Set(followedWhales.map((fw) => fw.walletAddress)),
    [followedWhales]
  );

  const visibleTopWhales = useMemo(() => {
    if (!activeCandidate) return [];
    return activeCandidate.topWhales.filter((w) => {
      const tags = w.autoBehaviorTags ?? [];
      if (smartMoneyOnly && !isWhaleSmartMoney(w)) return false;
      if (hideNoiseEvents && (w.isNoiseEntity || w.isBridgeUserNoise) && entityFilter !== 'bridge_user') {
        return false;
      }
      if (
        entityFilter === 'smart_money' &&
        w.entityCategory !== 'smart_money' &&
        !w.isSmartMoney70Plus &&
        !tags.includes('Smart Money')
      ) {
        return false;
      }
      if (
        entityFilter === 'dex_trader' &&
        !tags.includes('DEX Trader') &&
        w.entityCategory !== 'dex_contract'
      ) {
        return false;
      }
      if (
        entityFilter === 'bridge_user' &&
        !tags.includes('Bridge User') &&
        w.entityCategory !== 'bridge' &&
        !w.isBridgeUserNoise
      ) {
        return false;
      }
      if (
        entityFilter === 'fund_mm' &&
        w.entityCategory !== 'fund' &&
        w.entityCategory !== 'market_maker' &&
        !tags.includes('Market Maker')
      ) {
        return false;
      }
      if (
        entityFilter === 'exchange_dev' &&
        w.entityCategory !== 'exchange' &&
        w.entityCategory !== 'dev_wallet' &&
        !tags.includes('CEX Connected') &&
        !tags.includes('Dev / Deployer')
      ) {
        return false;
      }
      return true;
    });
  }, [activeCandidate, smartMoneyOnly, hideNoiseEvents, entityFilter]);

  const fetchPoolFundingClusterGraph = async (candidate: Whale2xCandidate) => {
    const wallets = candidate.topWhales.slice(0, 8);
    if (wallets.length === 0) {
      setPoolFundingGraph(null);
      return;
    }
    setLoadingFundingGraph(true);
    setFundingGraphError(null);
    try {
      const res = await fetch('/api/solana/whales/funding-cluster-graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addresses: wallets.map((w) => w.walletAddress),
          chainId: candidate.chainId || 'solana',
          tokenSymbol: candidate.symbol,
          walletMeta: wallets.map((w) => ({
            address: w.walletAddress,
            netBuyUsd: w.netBuyUsd,
            entityCategory: w.entityCategory,
            entityLabel: w.entityLabel,
            autoBehaviorTags: w.autoBehaviorTags,
          })),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memetakan graf pendanaan antar wallet.');
      }
      const data = (await res.json()) as WhaleFundingClusterGraphResponse;
      setPoolFundingGraph(data);
    } catch (err) {
      setFundingGraphError(
        err instanceof Error ? err.message : 'Gagal memuat peta cluster pendanaan.'
      );
    } finally {
      setLoadingFundingGraph(false);
    }
  };

  useEffect(() => {
    setAiResult(null);
    setAiError(null);
    setInspectedWhale(null);
    setInspectedPositions(null);
    setInspectError(null);
    setClusterTrace(null);
    setClusterTraceError(null);
    setClusterHistory([]);
    setPoolFundingGraph(null);
    setFundingGraphError(null);
    if (activeCandidate && activeCandidate.topWhales.length > 0 && showFundingGraphPanel) {
      void fetchPoolFundingClusterGraph(activeCandidate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCandidate?.mint]);

  const summary = useMemo(() => {
    const routineTotal = candidates.reduce((s, c) => s + c.routineWhaleCount, 0);
    const totalNetFlow = candidates.reduce((s, c) => s + c.totalWhaleNetBuyUsd, 0);
    const high2xCount = candidates.filter((c) => c.upside2xScore >= 70).length;
    return {
      preBaggerCount: candidates.length,
      routineTotal,
      totalNetFlow,
      high2xCount,
    };
  }, [candidates]);

  const handleAnalyzeWhale2x = async () => {
    if (!activeCandidate) return;
    setAnalyzingAi(true);
    setAiError(null);
    try {
      const res = await fetch('/api/whales/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate: activeCandidate,
          recentCandles: recentCandles.slice(-24),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal menjalankan analisa AI Whale 2x.');
      }
      const data = (await res.json()) as Partial<Whale2xAnalysisResult>;
      setAiResult({
        mint: data.mint || activeCandidate.mint,
        symbol: data.symbol || activeCandidate.symbol,
        verdict:
          data.verdict === 'Akumulasi Kuat 2x' || data.verdict === 'Waspada Distribusi'
            ? data.verdict
            : 'Pantau Konfirmasi',
        thesis2x: data.thesis2x || 'Menunggu konfirmasi likuiditas dan akumulasi lanjutan.',
        whaleBehaviorRead: data.whaleBehaviorRead || 'Memantau pola transaksi wallet whale pool.',
        chartStructureRead: data.chartStructureRead || 'Struktur harga dipantau dari candle OHLCV.',
        invalidationLevel: data.invalidationLevel || 'Batas stop-loss di bawah support terdekat.',
        riskFactors: Array.isArray(data.riskFactors)
          ? data.riskFactors.map((r) => String(r)).filter(Boolean)
          : ['Pantau perubahan likuiditas dan aksi jual wallet besar.'],
        analyzedAt: data.analyzedAt || new Date().toISOString(),
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gagal menganalisa aktivitas whale.');
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleInspectWhalePortfolio = async (walletAddress: string, hintChainId?: string) => {
    setInspectingAddress(walletAddress);
    setInspectError(null);
    const chainParam = encodeURIComponent(
      hintChainId ||
        activeCandidate?.chainId ||
        (isValidEvmAddress(walletAddress)
          ? activeChain !== 'all' && activeChain !== 'solana'
            ? activeChain
            : 'elysium'
          : 'solana')
    );
    try {
      const [walletSettled, positionsSettled] = await Promise.allSettled([
        fetch(`/api/solana/wallet/${encodeURIComponent(walletAddress)}?chain=${chainParam}`),
        fetch(
          `/api/solana/whale/${encodeURIComponent(walletAddress)}/live-positions?chain=${chainParam}`
        ),
      ]);

      if (walletSettled.status !== 'fulfilled' || !walletSettled.value.ok) {
        const err =
          walletSettled.status === 'fulfilled'
            ? ((await walletSettled.value.json().catch(() => ({}))) as { error?: string })
            : {};
        throw new Error(err.error || 'Gagal membaca portofolio whale.');
      }

      const data = (await walletSettled.value.json()) as Omit<
        WalletSession,
        'provider' | 'verified'
      >;
      setInspectedWhale({
        ...data,
        provider: 'manual',
        verified: false,
      });

      if (positionsSettled.status === 'fulfilled' && positionsSettled.value.ok) {
        const posJson = (await positionsSettled.value.json()) as WhaleLivePositionsResponse;
        setInspectedPositions(posJson);
      } else {
        setInspectedPositions(null);
      }
    } catch (err) {
      setInspectError(
        err instanceof Error ? err.message : 'Gagal memeriksa portofolio on-chain whale.'
      );
    } finally {
      setInspectingAddress(null);
    }
  };

  const handleTraceWhaleCluster = async (
    walletAddress: string,
    options?: { chainId?: string; mint?: string; appendBreadcrumb?: boolean }
  ) => {
    const cleanAddr = walletAddress.trim();
    if (!cleanAddr) return;
    setTracingAddress(cleanAddr);
    setClusterTraceError(null);

    const inferredChain =
      options?.chainId ||
      activeCandidate?.chainId ||
      (isValidEvmAddress(cleanAddr)
        ? activeChain !== 'all' && activeChain !== 'solana'
          ? activeChain
          : 'ethereum'
        : 'solana');

    try {
      const qs = new URLSearchParams({ chain: inferredChain });
      if (options?.mint || activeCandidate?.mint) {
        qs.set('mint', options?.mint || activeCandidate?.mint || '');
      }
      const res = await fetch(
        `/api/solana/whale/${encodeURIComponent(cleanAddr)}/cluster-trace?${qs.toString()}`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal menelusuri cluster & owner wallet.');
      }
      const traceData = (await res.json()) as WhaleWalletClusterTraceResponse;
      setClusterTrace(traceData);
      setClusterTxFilter('all');
      if (options?.appendBreadcrumb) {
        setClusterHistory((prev) =>
          prev[prev.length - 1] === cleanAddr ? prev : [...prev.slice(-5), cleanAddr]
        );
      } else {
        setClusterHistory([cleanAddr]);
      }
    } catch (err) {
      setClusterTraceError(
        err instanceof Error ? err.message : 'Gagal menelusuri jaringan wallet on-chain.'
      );
    } finally {
      setTracingAddress(null);
    }
  };

  const getEntityBadgeStyle = (cat?: WhaleEntityCategory) => {
    switch (cat) {
      case 'smart_money':
        return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
      case 'fund':
        return 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200';
      case 'market_maker':
        return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200';
      case 'exchange':
        return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
      case 'dev_wallet':
        return 'border-red-500/45 bg-red-500/15 text-red-300';
      case 'bridge':
      case 'dex_contract':
      case 'internal_transfer':
        return 'border-slate-700 bg-slate-800/80 text-slate-400';
      default:
        return 'border-slate-700 bg-slate-800/60 text-slate-200';
    }
  };

  const getAutoBehaviorBadgeStyle = (tag: WhaleAutoBehaviorTag) => {
    switch (tag) {
      case 'Smart Money':
        return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
      case 'DEX Trader':
        return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
      case 'Bridge User':
        return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
      case 'CEX Connected':
        return 'border-yellow-500/40 bg-yellow-500/15 text-yellow-200';
      case 'Market Maker':
        return 'border-indigo-500/45 bg-indigo-500/15 text-indigo-200';
      case 'Dev / Deployer':
        return 'border-red-500/45 bg-red-500/15 text-red-300';
      case 'Internal Cluster':
        return 'border-violet-500/45 bg-violet-500/15 text-violet-200';
      default:
        return 'border-slate-700 bg-slate-800 text-slate-300';
    }
  };

  const renderNetFlowStatusTone = (status: TokenNetFlowTimeframeMetric['status']) => {
    if (status === 'Akumulasi Kuat') return 'text-emerald-400';
    if (status === 'Akumulasi') return 'text-emerald-300';
    if (status === 'Distribusi Kuat') return 'text-red-400';
    if (status === 'Distribusi') return 'text-red-300';
    return 'text-slate-300';
  };

  const handleCopyWallet = async (walletAddress: string) => {
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopiedWallet(walletAddress);
      window.setTimeout(() => setCopiedWallet(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleOpenNoteEditor = (walletAddress: string) => {
    if (editingNoteWallet === walletAddress) {
      setEditingNoteWallet(null);
      return;
    }
    const existing = followedWhales.find((fw) => fw.walletAddress === walletAddress);
    setEditingNoteWallet(walletAddress);
    setDraftNoteTags(existing?.tags ?? []);
    setDraftCustomTag('');
    setDraftNoteText(existing?.notes ?? '');
  };

  const handleToggleDraftTag = (tag: string) => {
    const clean = tag.trim().slice(0, 32);
    if (!clean) return;
    setDraftNoteTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === clean.toLowerCase());
      if (exists) return prev.filter((t) => t.toLowerCase() !== clean.toLowerCase());
      return prev.length >= 8 ? prev : [...prev, clean];
    });
  };

  const handleSaveWhaleNoteAndTags = async (
    walletAddress: string,
    defaultSymbol: string,
    coinChainId?: string
  ) => {
    setSavingNoteWallet(true);
    try {
      const existing = followedWhales.find((fw) => fw.walletAddress === walletAddress);
      if (existing) {
        await onPatchFollowedWhale(existing.id, {
          tags: draftNoteTags,
          notes: draftNoteText.trim(),
        });
      } else {
        await onFollowWhale({
          walletAddress,
          label: `Whale ${defaultSymbol}`,
          chainId: coinChainId,
          tags: draftNoteTags,
          notes: draftNoteText.trim() || undefined,
          autoTelegramNotify: true,
        });
      }
      setEditingNoteWallet(null);
    } finally {
      setSavingNoteWallet(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Column Whale Radar KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Koin Belum Bagger Terpantau</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
            {summary.preBaggerCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Kenaikan 24j &lt; 65% · Siap ekspansi
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Wallet Akumulasi Rutin</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {summary.routineTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Wallet dengan &ge;2x beli &amp; net flow positif
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Net Flow Whale Terdeteksi</p>
          <p
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              summary.totalNetFlow >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {summary.totalNetFlow >= 0 ? '+' : ''}
            {formatCompactUsd(Math.abs(summary.totalNetFlow))}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Selisih transaksi beli vs jual besar
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Kandidat Skor 2x Tinggi (&ge;70)</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {summary.high2xCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Target ekspansi 2.0x (+100%)
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {/* Multi-Chain Pump.fun Network Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F1623] px-5 py-3.5">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-200">
            Deteksi Whale Canggih Multi-Chain Pump.fun
          </p>
          <p className="text-[11px] text-slate-400">
            Pantau whale accumulation, leaderboard 30H, dan early entry aman di seluruh jaringan Pump.fun
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PUMPFUN_CHAIN_LIST.map((chain) => {
            const isActive = activeChain === chain.id;
            return (
              <button
                key={chain.id}
                type="button"
                onClick={() => handleSelectChain(chain.id)}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? chain.badgeClass
                    : 'border-slate-700 bg-[#090D16] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {chain.id === 'all' ? 'Semua Chain' : `${chain.label} (${chain.shortLabel})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Smart Money Focus Filter Bar (Win-Rate > 70% & Positive 30d PNL) */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0F1623] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Filter Fokus Smart Money (Win-Rate &gt; 70% &amp; PNL 30 Hari Positif)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Saring seluruh Radar Whale &amp; WhaleLeaderboard agar hanya menampilkan wallet whale yang terbukti profit dalam 30 hari terakhir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSmartMoneyOnly((prev) => !prev)}
          aria-pressed={smartMoneyOnly}
          className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            smartMoneyOnly
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
          }`}
        >
          {smartMoneyOnly && <Check className="h-3.5 w-3.5 text-emerald-400" />}
          <span>
            {smartMoneyOnly
              ? 'Filter Aktif: Smart Money (>70% WR & PNL 30H +)'
              : 'Aktifkan Filter Smart Money (>70% WR & PNL +)'}
          </span>
        </button>
      </div>

      {/* Editable Early-Entry Safe Whale Coin Filter & Scanner */}
      <WhaleEarlyEntryPanel
        selectedChain={activeChain}
        followedWhales={followedWhales}
        onFollowWhale={onFollowWhale}
        onAddWatchlist={onAddWatchlist}
        onOpenFullChart={onOpenFullChart}
        dismissedCoins={dismissedCoins}
        onDismissCoin={onDismissCoin}
        onRestoreCoin={onRestoreCoin}
        onClearDismissedCoins={onClearDismissedCoins}
        refreshRateSec={refreshRateSec}
        isAutoRefreshPaused={isAutoRefreshPaused}
      />

      {/* WhaleLeaderboard: Ranked by Trading Volume & Win-Rate + Top Accumulated Assets Insight */}
      <WhaleLeaderboard
        selectedChain={activeChain}
        followedWhales={followedWhales}
        smartMoneyOnly={smartMoneyOnly}
        onToggleSmartMoneyOnly={setSmartMoneyOnly}
        onFollowWhale={onFollowWhale}
        onAddWatchlist={onAddWatchlist}
        refreshRateSec={refreshRateSec}
        isAutoRefreshPaused={isAutoRefreshPaused}
        onInspectAssetChart={(asset) =>
          onOpenFullChart({
            mint: asset.mint,
            pairAddress: asset.pairAddress,
            symbol: asset.symbol,
            name: asset.name,
            priceUsd: asset.priceUsd,
            url: asset.dexUrl,
            chainId: asset.chainId,
            target2xPriceUsd: asset.priceUsd * 2,
          })
        }
      />

      {onSaveCopyStrategy && onPatchCopyStrategy && (
        <WhalePnlLeaderboard
          selectedChain={activeChain}
          strategies={copyStrategies}
          onSaveStrategy={onSaveCopyStrategy}
          onPatchStrategy={onPatchCopyStrategy}
          onAddWatchlist={onAddWatchlist}
          refreshRateSec={refreshRateSec}
          isAutoRefreshPaused={isAutoRefreshPaused}
          onOpenChart={(tok) =>
            onOpenFullChart({
              mint: tok.mint,
              pairAddress: tok.pairAddress,
              symbol: tok.symbol,
              name: tok.name || tok.symbol,
              priceUsd: tok.priceUsd,
              url:
                tok.url ||
                `https://dexscreener.com/${encodeURIComponent(tok.chainId || 'solana')}/${tok.pairAddress}`,
              chainId: tok.chainId,
              target2xPriceUsd: tok.target2xPrice ?? tok.priceUsd * 2,
            })
          }
        />
      )}

      {/* Main Split: Left Pre-Bagger Coin List (5 cols) + Right Chart, Whale Wallets & AI Analysis (7 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Coins Not Yet Bagger with Whale Activity */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F1623]">
          <div className="border-b border-slate-800 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Radar Whale · Koin Belum Bagger (2x)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Menyaring koin yang belum naik 2x dengan jejak pembelian berulang wallet besar
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchWhaleRadar(true, true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Pindai
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800/80 bg-[#090D16] p-1 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'routine', label: 'Whale Rutin' },
                    { id: 'discount', label: 'Fase Awal' },
                    { id: 'high_2x', label: 'Skor >= 70' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterTab === tab.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
                  <button
                    type="button"
                    aria-expanded={showDismissedManager}
                    onClick={() => setShowDismissedManager((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      showDismissedManager || dismissedCoins.length > 0
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-amber-500/40'
                    }`}
                  >
                    <EyeOff className="h-3 w-3 shrink-0" />
                    <span>Disembunyikan ({dismissedCoins.length})</span>
                  </button>
                )}
                <select
                  aria-label="Batas Market Cap"
                  value={maxMcap}
                  onChange={(e) => setMaxMcap(Number(e.target.value))}
                  className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={15_000_000}>MCap &lt; $15M</option>
                  <option value={40_000_000}>MCap &lt; $40M</option>
                  <option value={60_000_000}>MCap &lt; $60M</option>
                </select>
              </div>
            </div>

            {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <DismissedCoinsManager
                dismissedCoins={dismissedCoins}
                onDismissCoin={onDismissCoin}
                onRestoreCoin={onRestoreCoin}
                onClearDismissedCoins={onClearDismissedCoins}
                onClose={() => setShowDismissedManager(false)}
                knownCoins={candidates.map((c) => ({
                  mint: c.mint,
                  symbol: c.symbol,
                  name: c.name,
                }))}
              />
            )}
          </div>

          <div className="divide-y divide-slate-800/70">
            {loading && candidates.length === 0 ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="p-4">
                  <div className="h-12 w-full rounded bg-slate-800/40" />
                </div>
              ))
            ) : filteredCandidates.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-400 space-y-2.5">
                <p>
                  {smartMoneyOnly
                    ? 'Tidak ada koin pre-bagger saat ini yang memiliki whale dengan Win-Rate > 70% dan PNL 30 hari positif.'
                    : 'Belum ada koin yang cocok dengan filter radar whale saat ini. Coba pilih tab "Semua" atau naikkan batas Market Cap.'}
                </p>
                {smartMoneyOnly && (
                  <button
                    type="button"
                    onClick={() => setSmartMoneyOnly(false)}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
                  >
                    Reset Filter Smart Money
                  </button>
                )}
              </div>
            ) : (
              filteredCandidates.map((item, idx) => {
                const isSelected = activeCandidate?.mint === item.mint;
                const itemChainMeta = getPumpFunChainMeta(item.chainId, item.mint);
                return (
                  <div
                    key={`${item.chainId || 'sol'}-${item.mint.toLowerCase()}-${item.pairAddress || idx}`}
                    onClick={() => setSelectedMint(item.mint)}
                    className={`cursor-pointer p-4 transition-colors space-y-2 ${
                      isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.logoUri ? (
                          <img
                            src={item.logoUri}
                            alt={item.symbol}
                            referrerPolicy="no-referrer"
                            className="h-7 w-7 shrink-0 rounded-full bg-slate-800 object-cover"
                          />
                        ) : (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                            {item.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-slate-100 truncate">
                              {item.symbol}
                            </span>
                            <span
                              className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${itemChainMeta.badgeClass}`}
                            >
                              {itemChainMeta.shortLabel}
                            </span>
                            <span className="text-[11px] text-emerald-400 font-medium truncate">
                              {item.belumBaggerLabel}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Cap {formatCompactUsd(item.marketCap)} · Liq {formatCompactUsd(item.liquidityUsd)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="text-xs font-semibold text-slate-100">
                          Skor 2x: {item.upside2xScore}/100
                        </p>
                        <p className="text-[11px] text-emerald-400">
                          Target 2x: {formatPrice(item.target2xPriceUsd)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-300">
                      <span>
                        Harga {formatPrice(item.priceUsd)} (
                        <span className={item.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {formatSignedPct(item.priceChange24h)} 24j
                        </span>
                        )
                      </span>
                      <span>
                        Whale Rutin:{' '}
                        <strong className={item.routineWhaleCount > 0 ? 'text-amber-400' : 'text-slate-400'}>
                          {item.routineWhaleCount} wallet
                        </strong>{' '}
                        · Net{' '}
                        <strong className={item.totalWhaleNetBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {item.totalWhaleNetBuyUsd >= 0 ? '+' : '-'}
                          {formatCompactUsd(Math.abs(item.totalWhaleNetBuyUsd))}
                        </strong>
                      </span>
                    </div>

                    {item.netFlowTimeframes && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                        <span>
                          Net Flow:{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.h1.status)}>
                            1J {item.netFlowTimeframes.h1.netFlowScore}/100
                          </span>{' '}
                          ·{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.h24.status)}>
                            24J {item.netFlowTimeframes.h24.netFlowScore}/100
                          </span>{' '}
                          ·{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.d7.status)}>
                            7H {item.netFlowTimeframes.d7.netFlowScore}/100
                          </span>
                        </span>
                        {item.noiseStats && item.noiseStats.noiseEvents > 0 && (
                          <span className="text-slate-500">
                            {item.noiseStats.noiseEvents} noise disaring
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {updatedAt && (
            <div className="border-t border-slate-800/80 px-4 py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Sumber transaksi: GeckoTerminal &amp; DexScreener Multi-Chain</span>
              <span className="font-mono tabular-nums">
                {new Date(updatedAt).toLocaleTimeString('id-ID')}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live Specific Chart + Whale Wallets List + AI 2x Verification */}
        <div className="lg:col-span-7 space-y-5">
          {activeCandidate ? (
            <>
              {/* Top Action Header + Live Interactive Specific Chart */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-50">
                        {activeCandidate.symbol} · {activeCandidate.name}
                      </h3>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          getPumpFunChainMeta(activeCandidate.chainId, activeCandidate.mint).badgeClass
                        }`}
                      >
                        {getPumpFunChainMeta(activeCandidate.chainId, activeCandidate.mint).label}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-slate-400 tabular-nums">
                      Harga {formatPrice(activeCandidate.priceUsd)} &rarr; Target 2x{' '}
                      <span className="text-emerald-400 font-semibold">
                        {formatPrice(activeCandidate.target2xPriceUsd)}
                      </span>{' '}
                      · DEX {activeCandidate.dexId}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenFullChart(activeCandidate)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                    >
                      <BarChart2 className="h-3.5 w-3.5" />
                      Perbesar Chart
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddWatchlist(activeCandidate.mint)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      + Watchlist
                    </button>
                    {onDismissCoin && (
                      <button
                        type="button"
                        onClick={() =>
                          onDismissCoin({
                            mint: activeCandidate.mint,
                            symbol: activeCandidate.symbol,
                            name: activeCandidate.name,
                            reason: 'Disembunyikan dari Radar Whale 2x',
                          })
                        }
                        title={`Jangan munculkan lagi ${activeCandidate.symbol} di saran entry`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        <EyeOff className="h-3.5 w-3.5 shrink-0" />
                        <span>Jangan Munculkan</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={analyzingAi}
                      onClick={handleAnalyzeWhale2x}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
                    >
                      {analyzingAi ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{analyzingAi ? 'Menganalisa...' : 'Analisa Whale & Peluang 2x'}</span>
                    </button>
                  </div>
                </div>

                {/* Live Specific Coin Chart right inside the Whale Radar inspector */}
                <TokenChartPanel
                  chainId={activeCandidate.chainId}
                  mint={activeCandidate.mint}
                  pairAddress={activeCandidate.pairAddress}
                  symbol={activeCandidate.symbol}
                  name={activeCandidate.name}
                  currentPrice={activeCandidate.priceUsd}
                  dexUrl={activeCandidate.url}
                  target50Price={activeCandidate.priceUsd * 1.5}
                  target2xPrice={activeCandidate.target2xPriceUsd}
                  height={270}
                  onCandlesLoaded={setRecentCandles}
                />
              </div>

              {/* AI 2x Analysis Output (when triggered) */}
              {aiError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
                  {aiError}
                </div>
              )}

              {aiResult && (
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        Verdict AI Peluang 2x · {aiResult.symbol}
                      </h4>
                    </div>
                    <span
                      className={`font-display text-sm font-bold ${
                        aiResult.verdict === 'Akumulasi Kuat 2x'
                          ? 'text-emerald-400'
                          : aiResult.verdict === 'Pantau Konfirmasi'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }`}
                    >
                      {aiResult.verdict}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-slate-200">{aiResult.thesis2x}</p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-300">Perilaku Wallet Whale</p>
                      <p className="leading-relaxed text-slate-400">{aiResult.whaleBehaviorRead}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-300">Pembacaan Struktur Chart</p>
                      <p className="leading-relaxed text-slate-400">{aiResult.chartStructureRead}</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
                    <p className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Batas Invalidasi Skenario 2x
                    </p>
                    <p className="text-slate-300 leading-relaxed">{aiResult.invalidationLevel}</p>
                  </div>

                  <ul className="space-y-1 text-slate-400">
                    {(Array.isArray(aiResult.riskFactors) ? aiResult.riskFactors : []).map((rf, i) => (
                      <li key={i} className="inline-flex items-start gap-1.5 block">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                        <span>{rf}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Multi-Timeframe Net Flow Score Panel (1 Jam / 24 Jam / 7 Hari) */}
              {activeCandidate.netFlowTimeframes && (
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        Skor Net Flow {activeCandidate.symbol} (Akumulasi vs Distribusi)
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Mengukur dominasi beli/jual asli pada jendela 1 jam, 24 jam, dan 7 hari (transfer internal, bridge &amp; router DEX dipisahkan).
                      </p>
                    </div>
                    {activeCandidate.noiseStats && (
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {activeCandidate.noiseStats.realTradeEvents} trade asli · {activeCandidate.noiseStats.noiseEvents} noise disaring
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(
                      [
                        activeCandidate.netFlowTimeframes.h1,
                        activeCandidate.netFlowTimeframes.h24,
                        activeCandidate.netFlowTimeframes.d7,
                      ] as TokenNetFlowTimeframeMetric[]
                    ).map((tf) => {
                      const isPositive = tf.netFlowUsd >= 0;
                      return (
                        <div
                          key={tf.window}
                          className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-400">{tf.label}</span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${renderNetFlowStatusTone(
                                tf.status
                              )}`}
                            >
                              {tf.netFlowScore}/100
                            </span>
                          </div>

                          <div className="flex items-baseline justify-between gap-2">
                            <span
                              className={`text-sm font-bold ${renderNetFlowStatusTone(tf.status)}`}
                            >
                              {tf.status}
                            </span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                isPositive ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {isPositive ? '+' : '-'}
                              {formatCompactUsd(Math.abs(tf.netFlowUsd))}
                            </span>
                          </div>

                          {/* Buy vs Sell Proportional Flow Bar */}
                          <div className="space-y-1">
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-red-500/35">
                              <div
                                className="h-full bg-emerald-400 transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, tf.buySharePct))}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                              <span className="text-emerald-400">
                                Beli {tf.buySharePct}% ({formatCompactUsd(tf.buyUsd)})
                              </span>
                              <span className="text-red-400">
                                Jual {100 - tf.buySharePct}% ({formatCompactUsd(tf.sellUsd)})
                              </span>
                            </div>
                          </div>

                          <p className="text-[10px] text-slate-500">
                            {tf.sourceBasis}
                            {typeof tf.noiseExcludedCount === 'number' && tf.noiseExcludedCount > 0
                              ? ` · ${tf.noiseExcludedCount} noise (${formatCompactUsd(
                                  tf.noiseExcludedUsd ?? 0
                                )}) dikecualikan`
                              : ''}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Detected Whale Wallets Actively Accumulating This Coin */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623]">
                <div className="space-y-3 border-b border-slate-800 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        Wallet Whale &amp; Entitas Terdeteksi · {activeCandidate.symbol}
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Dilengkapi label entitas, arah aliran exchange, % volume &amp; supply, histori profitabilitas, filter noise, serta pelacakan cluster pemilik yang sama.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                      {activeCandidate.whaleBuyCount} beli asli · {activeCandidate.whaleSellCount} jual asli
                    </span>
                  </div>

                  {/* Noise Filter Toggle + Entity Category Filter + Direct Address Cluster Search */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHideNoiseEvents((prev) => !prev)}
                        aria-pressed={hideNoiseEvents}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          hideNoiseEvents
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <Filter className="h-3 w-3" />
                        <span>
                          {hideNoiseEvents
                            ? `Filter Noise Aktif (${
                                activeCandidate.noiseStats?.noiseEvents ?? 0
                              } Transfer/Bridge/DEX Disaring)`
                            : 'Tampilkan Semua (Termasuk Noise)'}
                        </span>
                      </button>

                      {(
                        [
                          { id: 'all', label: 'Semua Tag' },
                          { id: 'smart_money', label: 'Smart Money' },
                          { id: 'dex_trader', label: 'DEX Trader' },
                          { id: 'bridge_user', label: 'Bridge User' },
                          { id: 'fund_mm', label: 'Fund & MM' },
                          { id: 'exchange_dev', label: 'CEX & Dev' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setEntityFilter(tab.id)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            entityFilter === tab.id
                              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => {
                          const next = !showFundingGraphPanel;
                          setShowFundingGraphPanel(next);
                          if (next && !poolFundingGraph && activeCandidate) {
                            void fetchPoolFundingClusterGraph(activeCandidate);
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          showFundingGraphPanel
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-[#090D16] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Network className="h-3 w-3" />
                        <span>{showFundingGraphPanel ? 'Node Graph Aktif' : 'Buka Node Graph'}</span>
                      </button>
                    </div>

                    {activeCandidate.noiseStats && activeCandidate.noiseStats.noiseEvents > 0 && (
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Noise: {activeCandidate.noiseStats.internalTransferCount} transfer internal ·{' '}
                        {activeCandidate.noiseStats.bridgeCount} bridge ·{' '}
                        {activeCandidate.noiseStats.dexContractCount} kontrak DEX
                      </p>
                    )}
                  </div>

                  {/* Manual Wallet Cluster Investigation Bar */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (manualTraceInput.trim()) {
                        void handleTraceWhaleCluster(manualTraceInput.trim(), {
                          chainId: activeCandidate.chainId,
                          mint: activeCandidate.mint,
                          appendBreadcrumb: false,
                        });
                      }
                    }}
                    className="flex flex-col gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] p-2.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-1 items-center gap-2 min-w-0">
                      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <input
                        type="text"
                        value={manualTraceInput}
                        onChange={(e) => setManualTraceInput(e.target.value)}
                        placeholder="Telusuri alamat wallet Solana/EVM apa saja (cek apakah hanya wallet swap/bridge & cari owner aslinya)..."
                        className="w-full bg-transparent font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!manualTraceInput.trim() || Boolean(tracingAddress)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 shrink-0"
                    >
                      <GitBranch className="h-3 w-3" />
                      <span>{tracingAddress ? 'Menelusuri...' : 'Telusuri Cluster Owner'}</span>
                    </button>
                  </form>
                </div>

                {/* Visual Shared-Funding Cluster Detection Node Graph Panel */}
                {showFundingGraphPanel && activeCandidate.topWhales.length > 0 && (
                  <div className="border-b border-slate-800 p-4 space-y-2.5 bg-[#0B101B]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <Network className="h-3.5 w-3.5 text-cyan-400" />
                        <span className="font-semibold text-slate-100">
                          Visual Cluster Detection · Korelasi Sumber Pendanaan Pool {activeCandidate.symbol}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={loadingFundingGraph}
                        onClick={() => void fetchPoolFundingClusterGraph(activeCandidate)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${loadingFundingGraph ? 'animate-spin' : ''}`} />
                        <span>{loadingFundingGraph ? 'Memindai Pendanaan...' : 'Pindai Ulang Cluster'}</span>
                      </button>
                    </div>

                    {fundingGraphError && (
                      <div className="rounded border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                        {fundingGraphError}
                      </div>
                    )}

                    {loadingFundingGraph && !poolFundingGraph ? (
                      <div className="flex h-48 items-center justify-center rounded-xl border border-slate-800 bg-[#090D16] text-xs text-slate-400">
                        Memetakan sumber pendanaan (funding) &amp; keterhubungan antar wallet whale di {activeCandidate.symbol}...
                      </div>
                    ) : (
                      poolFundingGraph && (
                        <WhaleClusterNodeGraph
                          graphData={poolFundingGraph}
                          chainId={activeCandidate.chainId}
                          followedAddresses={followedAddressSet}
                          onSelectTraceAddress={(addr, ch) =>
                            void handleTraceWhaleCluster(addr, {
                              chainId: ch,
                              mint: activeCandidate.mint,
                              appendBreadcrumb: false,
                            })
                          }
                          onFollowAddress={(payload) =>
                            void onFollowWhale({
                              ...payload,
                              autoTelegramNotify: true,
                            })
                          }
                          title={`Graf Keterhubungan Wallet · ${activeCandidate.symbol}`}
                        />
                      )
                    )}
                  </div>
                )}

                <div className="divide-y divide-slate-800/70">
                  {visibleTopWhales.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400 space-y-2.5">
                      <p>
                        {smartMoneyOnly
                          ? 'Tidak ada wallet pada pool ini yang memenuhi kriteria Win-Rate > 70% dan PNL 30 hari positif.'
                          : activeCandidate.topWhales.length > 0
                          ? 'Semua transaksi pada kategori filter saat ini terklasifikasi sebagai noise (transfer internal/bridge/kontrak DEX) atau di luar filter entitas.'
                          : 'Belum ada transaksi besar teragregasi pada jendela waktu terbaru di pool ini.'}
                      </p>
                      {activeCandidate.topWhales.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHideNoiseEvents(false);
                            setEntityFilter('all');
                          }}
                          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:text-white"
                        >
                          Tampilkan Semua Entitas &amp; Noise ({activeCandidate.topWhales.length})
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleTopWhales.map((whale) => {
                      const followedProfile = followedWhales.find(
                        (fw) => fw.walletAddress === whale.walletAddress
                      );
                      const isNoteOpen = editingNoteWallet === whale.walletAddress;
                      const whaleExplorerLabel = getChainExplorerLabel(
                        activeCandidate.chainId,
                        whale.walletAddress
                      );
                      const displayedRecentTrades = hideNoiseEvents
                        ? whale.recentTrades.filter((tr) => !tr.isNoise)
                        : whale.recentTrades;

                      return (
                      <div key={whale.walletAddress} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Wallet className="h-3.5 w-3.5 text-slate-400" />
                            <span className="font-mono text-xs font-semibold text-slate-100">
                              {shortenAddress(whale.walletAddress, 6)}
                            </span>
                            <span
                              title={whale.entityBadgeReason || whale.entityLabel}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getEntityBadgeStyle(
                                whale.entityCategory
                              )}`}
                            >
                              {whale.entityLabel || 'Whale Pool'}
                            </span>
                            {(whale.autoBehaviorTags ?? []).map((autoTag) => (
                              <span
                                key={autoTag}
                                title={
                                  whale.onChainProfileBasis ||
                                  (whale.smartContractInteractions?.length
                                    ? whale.smartContractInteractions
                                        .map((c) => `${c.name} (${c.callCount}x)`)
                                        .join(', ')
                                    : autoTag)
                                }
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getAutoBehaviorBadgeStyle(
                                  autoTag
                                )}`}
                              >
                                {autoTag}
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => handleCopyWallet(whale.walletAddress)}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100"
                            >
                              {copiedWallet === whale.walletAddress ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{copiedWallet === whale.walletAddress ? 'Disalin' : 'Salin'}</span>
                            </button>
                            <span className="text-slate-700" aria-hidden="true">·</span>
                            {whale.isRoutineAccumulator ? (
                              <span className="text-[11px] font-semibold text-emerald-400">
                                Akumulasi Rutin ({whale.buyCount}x Beli)
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {whale.buyCount}x Beli / {whale.sellCount}x Jual
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={tracingAddress === whale.walletAddress}
                              onClick={() =>
                                void handleTraceWhaleCluster(whale.walletAddress, {
                                  chainId: activeCandidate.chainId,
                                  mint: activeCandidate.mint,
                                  appendBreadcrumb: false,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-cyan-500/45 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 transition-colors"
                            >
                              <GitBranch className="h-3 w-3" />
                              <span>
                                {tracingAddress === whale.walletAddress
                                  ? 'Melacak...'
                                  : 'Telusuri Cluster & Owner'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={inspectingAddress === whale.walletAddress}
                              onClick={() =>
                                handleInspectWhalePortfolio(
                                  whale.walletAddress,
                                  activeCandidate.chainId
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors"
                            >
                              <Eye className="h-3 w-3" />
                              <span>
                                {inspectingAddress === whale.walletAddress
                                  ? 'Membaca RPC...'
                                  : 'Cek Portofolio'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenNoteEditor(whale.walletAddress)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                isNoteOpen ||
                                (followedProfile?.tags && followedProfile.tags.length > 0) ||
                                followedProfile?.notes
                                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200'
                              }`}
                            >
                              <Tag className="h-3 w-3" />
                              <span>
                                {followedProfile ? 'Edit Tag' : 'Tag'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onFollowWhale({
                                  walletAddress: whale.walletAddress,
                                  label: `${whale.entityLabel || 'Whale'} ${activeCandidate.symbol}`,
                                  chainId: activeCandidate.chainId,
                                  autoTelegramNotify: true,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                            >
                              <span>
                                {followedProfile ? 'Terpantau ✓' : '+ Follow'}
                              </span>
                            </button>
                            <a
                              href={buildChainExplorerAccountUrl(
                                whale.walletAddress,
                                activeCandidate.chainId,
                                activeCandidate.url
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                            >
                              <span>{whaleExplorerLabel}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>

                        {/* Wallet Context Strip: Exchange Direction, % Daily Volume, % Supply & Historical Profit Verdict */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[#090D16] px-3 py-1.5 text-[11px] text-slate-300">
                          {whale.flowDirection && (
                            <span
                              className={`font-medium ${
                                whale.exchangeFlowContext === 'to_exchange' ||
                                whale.exchangeFlowContext === 'dex_distribution'
                                  ? 'text-red-300'
                                  : whale.exchangeFlowContext === 'from_exchange' ||
                                    whale.exchangeFlowContext === 'dex_accumulation'
                                  ? 'text-emerald-300'
                                  : 'text-slate-300'
                              }`}
                            >
                              Arah: {whale.flowDirection}
                            </span>
                          )}
                          {typeof whale.pctOfDailyVolume === 'number' && (
                            <span className="font-mono tabular-nums text-slate-400">
                              · Porsi Vol 24J:{' '}
                              <strong className="text-slate-200">{whale.pctOfDailyVolume}%</strong>
                            </span>
                          )}
                          {typeof whale.pctOfSupply === 'number' && (
                            <span className="font-mono tabular-nums text-slate-400">
                              · Estimasi Supply/MCap:{' '}
                              <strong className="text-slate-200">{whale.pctOfSupply}%</strong>
                            </span>
                          )}
                          {whale.historicalVerdict && (
                            <span className="text-slate-400">
                              · Histori Wallet:{' '}
                              <strong
                                className={
                                  whale.historicalVerdict === 'Biasanya Untung'
                                    ? 'text-emerald-400'
                                    : whale.historicalVerdict === 'Sering Rugi'
                                    ? 'text-red-400'
                                    : 'text-amber-300'
                                }
                              >
                                {whale.historicalVerdict}
                              </strong>
                            </span>
                          )}
                          {typeof whale.noiseTxCount === 'number' && whale.noiseTxCount > 0 && (
                            <span className="font-mono text-[10px] text-slate-500">
                              · {whale.noiseTxCount} order noise terdeteksi
                            </span>
                          )}
                          {whale.smartContractInteractions && whale.smartContractInteractions.length > 0 && (
                            <span className="font-mono text-[10px] text-cyan-300/90">
                              · Kontrak On-Chain:{' '}
                              {whale.smartContractInteractions
                                .slice(0, 3)
                                .map((c) => `${c.name} (${c.callCount}x)`)
                                .join(', ')}
                            </span>
                          )}
                        </div>

                        {followedProfile &&
                          ((followedProfile.tags && followedProfile.tags.length > 0) ||
                            followedProfile.notes) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(followedProfile.tags ?? []).map((t) => (
                                <span
                                  key={t}
                                  className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-200"
                                >
                                  {t}
                                </span>
                              ))}
                              {followedProfile.notes && (
                                <span className="rounded border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200/90">
                                  Catatan: {followedProfile.notes}
                                </span>
                              )}
                            </div>
                          )}

                        {isNoteOpen && (
                          <div className="rounded-lg border border-cyan-500/35 bg-[#090D16] p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-medium text-slate-400 mr-1">
                                Tag Perilaku:
                              </span>
                              {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                                const selected = draftNoteTags.some(
                                  (t) => t.toLowerCase() === preset.toLowerCase()
                                );
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => handleToggleDraftTag(preset)}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                      selected
                                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                                        : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {selected ? `✓ ${preset}` : `+ ${preset}`}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={draftCustomTag}
                                onChange={(e) => setDraftCustomTag(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleToggleDraftTag(draftCustomTag);
                                    setDraftCustomTag('');
                                  }
                                }}
                                placeholder="Tag kustom (Enter)..."
                                className="w-44 rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                              {draftNoteTags.map((t) => (
                                <span
                                  key={t}
                                  className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                                >
                                  {t}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleDraftTag(t)}
                                    className="text-cyan-300 hover:text-white"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </span>
                              ))}
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                value={draftNoteText}
                                onChange={(e) => setDraftNoteText(e.target.value.slice(0, 280))}
                                placeholder="Catatan kustom (misal: Entry cepat saat breakout, rutin scalp +30%)..."
                                className="flex-1 rounded border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                              />
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteWallet(null)}
                                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  disabled={savingNoteWallet}
                                  onClick={() =>
                                    void handleSaveWhaleNoteAndTags(
                                      whale.walletAddress,
                                      activeCandidate.symbol,
                                      activeCandidate.chainId
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>
                                    {savingNoteWallet
                                      ? 'Menyimpan...'
                                      : followedProfile
                                      ? 'Simpan Catatan'
                                      : 'Simpan & Follow'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs tabular-nums text-slate-300">
                          <span>
                            Total Beli:{' '}
                            <strong className="text-emerald-400">
                              {formatCompactUsd(whale.totalBuyUsd)}
                            </strong>
                          </span>
                          <span>
                            Total Jual:{' '}
                            <strong className="text-red-400">
                              {formatCompactUsd(whale.totalSellUsd)}
                            </strong>
                          </span>
                          <span>
                            Net Akumulasi:{' '}
                            <strong
                              className={whale.netBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}
                            >
                              {whale.netBuyUsd >= 0 ? '+' : '-'}
                              {formatCompactUsd(Math.abs(whale.netBuyUsd))}
                            </strong>
                          </span>
                          <span>
                            Rata-rata/Order:{' '}
                            <strong className="text-slate-200">
                              {formatCompactUsd(whale.avgBuyUsd)}
                            </strong>
                          </span>
                          {typeof whale.winRatePct === 'number' && (
                            <span>
                              Win-Rate:{' '}
                              <strong
                                className={
                                  whale.winRatePct > 70 ? 'text-emerald-400' : 'text-slate-200'
                                }
                              >
                                {whale.winRatePct}%
                              </strong>
                            </span>
                          )}
                          {typeof whale.pnl30dUsd === 'number' && (
                            <span>
                              PNL 30H:{' '}
                              <strong
                                className={
                                  whale.pnl30dUsd > 0 ? 'text-emerald-400' : 'text-red-400'
                                }
                              >
                                {whale.pnl30dUsd >= 0 ? '+' : '-'}
                                {formatCompactUsd(Math.abs(whale.pnl30dUsd))}
                                {typeof whale.pnl30dPct === 'number'
                                  ? ` (${whale.pnl30dPct >= 0 ? '+' : ''}${whale.pnl30dPct}%)`
                                  : ''}
                              </strong>
                            </span>
                          )}
                        </div>

                        {/* Verifiable Explorer Transaction Links (Real Trades vs Noise Tagging) */}
                        {displayedRecentTrades.length > 0 && (
                          <div className="space-y-1 pt-0.5">
                            <p className="text-[11px] font-medium text-slate-400">
                              Verifikasi Transaksi On-Chain ({whaleExplorerLabel}):
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                              {displayedRecentTrades.map((tr) => {
                                const txHref =
                                  tr.explorerUrl ||
                                  buildChainExplorerTxUrl(
                                    tr.txHash,
                                    activeCandidate.chainId,
                                    activeCandidate.url
                                  );
                                return (
                                  <a
                                    key={`${tr.txHash}-${tr.timestamp}`}
                                    href={txHref}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={
                                      tr.noiseReason ||
                                      tr.flowDirection ||
                                      `Buka bukti transaksi di ${whaleExplorerLabel}`
                                    }
                                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors hover:brightness-125 ${
                                      tr.isNoise
                                        ? 'border-slate-700 bg-slate-900/70 text-slate-400'
                                        : tr.kind === 'buy'
                                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                        : 'border-red-500/30 bg-red-500/10 text-red-300'
                                    }`}
                                  >
                                    <span>
                                      {tr.isNoise
                                        ? tr.categoryLabel || 'Noise'
                                        : tr.kind === 'buy'
                                        ? 'Beli'
                                        : 'Jual'}{' '}
                                      {formatCompactUsd(tr.usdValue)}
                                    </span>
                                    {typeof tr.pctOfDailyVolume === 'number' &&
                                      tr.pctOfDailyVolume >= 0.1 && (
                                        <span className="text-[9px] opacity-75">
                                          ({tr.pctOfDailyVolume}% vol)
                                        </span>
                                      )}
                                    <span className="text-[9px] text-slate-400">
                                      · {tr.txHash.slice(0, 4)}..{tr.txHash.slice(-3)}
                                    </span>
                                    <ArrowUpRight className="h-3 w-3 shrink-0" />
                                  </a>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      );
                    })
                  )}
                </div>

                {/* Deep Forensic Same-Owner Wallet & Cluster Investigation Drawer */}
                {clusterTraceError && (
                  <div className="border-t border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200">
                    {clusterTraceError}
                  </div>
                )}

                {clusterTrace && (
                  <div className="border-t border-cyan-500/35 bg-[#090D16] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <GitBranch className="h-4 w-4 text-cyan-400" />
                          <h5 className="font-display text-sm font-bold text-slate-100">
                            Investigasi Mendalam Wallet &amp; Cluster Owner On-Chain
                          </h5>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              clusterTrace.isProxyOrTransitWallet
                                ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {clusterTrace.walletRoleLabel}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Confidence {clusterTrace.confidencePct}%
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-300">
                          <span>{shortenAddress(clusterTrace.address, 6)}</span>
                          <span>· {clusterTrace.entityLabel}</span>
                          <span>
                            · Saldo {clusterTrace.nativeBalance.toFixed(3)} {clusterTrace.nativeSymbol}
                          </span>
                          <span>
                            · Portofolio {formatCompactUsd(clusterTrace.portfolioValueUsd)}
                          </span>
                          <span>· {clusterTrace.historicalSummary}</span>
                          <a
                            href={clusterTrace.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                          >
                            <span>
                              {getChainExplorerLabel(clusterTrace.chainId, clusterTrace.address)}
                            </span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {clusterHistory.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const prevStack = clusterHistory.slice(0, -1);
                              const prevAddr = prevStack[prevStack.length - 1];
                              setClusterHistory(prevStack);
                              if (prevAddr) {
                                void handleTraceWhaleCluster(prevAddr, {
                                  chainId: clusterTrace.chainId,
                                  mint: activeCandidate?.mint,
                                  appendBreadcrumb: false,
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
                          >
                            <ArrowLeft className="h-3 w-3" />
                            <span>Kembali</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setClusterTrace(null);
                            setClusterHistory([]);
                          }}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          Tutup Cluster
                        </button>
                      </div>
                    </div>

                    {/* Verdict & Stats Breakdown */}
                    <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3.5 space-y-2">
                      <p className="text-xs leading-relaxed text-slate-200">
                        {clusterTrace.forensicVerdict}
                      </p>
                      <p className="text-[11px] text-slate-400">{clusterTrace.ownerClusterSummary}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-[11px] tabular-nums text-slate-300">
                        <span>Dipindai: {clusterTrace.scannedTxCount} tx</span>
                        <span className="text-emerald-400">
                          Beli/Jual Asli: {clusterTrace.realBuySellTxCount} tx
                        </span>
                        <span className="text-amber-300">
                          Swap Transit / Bridge: {clusterTrace.swapOrBridgePassThroughCount} tx
                        </span>
                        <span className="text-slate-400">
                          Transfer Gas / Internal: {clusterTrace.internalTransferCount} tx
                        </span>
                        <span className="text-slate-500">Sumber: {clusterTrace.dataSource}</span>
                      </div>
                      {clusterTrace.autoBehaviorTags && clusterTrace.autoBehaviorTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-slate-400">Auto-Label On-Chain:</span>
                          {clusterTrace.autoBehaviorTags.map((tag) => (
                            <span
                              key={tag}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getAutoBehaviorBadgeStyle(
                                tag
                              )}`}
                            >
                              {tag}
                            </span>
                          ))}
                          {clusterTrace.onChainProfileBasis && (
                            <span className="font-mono text-[10px] text-slate-400">
                              · {clusterTrace.onChainProfileBasis}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Visual Single-Wallet Cluster Node Graph */}
                    <WhaleClusterNodeGraph
                      traceData={clusterTrace}
                      chainId={clusterTrace.chainId}
                      followedAddresses={followedAddressSet}
                      onSelectTraceAddress={(addr, ch) =>
                        void handleTraceWhaleCluster(addr, {
                          chainId: ch,
                          mint: activeCandidate?.mint,
                          appendBreadcrumb: true,
                        })
                      }
                      onFollowAddress={(payload) =>
                        void onFollowWhale({
                          ...payload,
                          autoTelegramNotify: true,
                        })
                      }
                      title={`Peta Koneksi Wallet ${shortenAddress(clusterTrace.address, 5)}`}
                      subtitle={clusterTrace.ownerClusterSummary}
                    />

                    {/* Primary Suspected Real Owner Wallet Highlight */}
                    {clusterTrace.primaryRealOwnerWallet && (
                      <div className="flex flex-col gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-semibold text-emerald-300">
                            Wallet Utama / Owner Asli Terduga ({clusterTrace.primaryRealOwnerWallet.confidencePct}% Keyakinan)
                          </p>
                          <p className="font-mono text-xs text-slate-100 truncate">
                            {clusterTrace.primaryRealOwnerWallet.address}
                          </p>
                          <p className="text-[11px] text-slate-300">
                            {clusterTrace.primaryRealOwnerWallet.reason}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void handleTraceWhaleCluster(
                                clusterTrace.primaryRealOwnerWallet!.address,
                                {
                                  chainId: clusterTrace.chainId,
                                  mint: activeCandidate?.mint,
                                  appendBreadcrumb: true,
                                }
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-[#090D16] px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-slate-800"
                          >
                            <GitBranch className="h-3 w-3" />
                            <span>Telusuri Wallet Asli</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onFollowWhale({
                                walletAddress: clusterTrace.primaryRealOwnerWallet!.address,
                                label: `Owner Asli ${activeCandidate?.symbol || ''}`.trim(),
                                chainId: clusterTrace.chainId,
                                autoTelegramNotify: true,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                          >
                            <span>+ Follow Wallet Asli</span>
                          </button>
                          <a
                            href={clusterTrace.primaryRealOwnerWallet.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Connected Cluster Wallets */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-200">
                          Wallet Terhubung dalam Jaringan ({clusterTrace.linkedWallets.length})
                        </p>
                        <span className="text-[11px] text-slate-500">
                          Klik &ldquo;Telusuri Lanjut&rdquo; untuk melacak hop berikutnya
                        </span>
                      </div>

                      {clusterTrace.linkedWallets.length === 0 ? (
                        <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-4 text-xs text-slate-400">
                          Tidak ditemukan wallet penerima sweep, sumber gas, atau sibling yang dominan pada {clusterTrace.scannedTxCount} transaksi terbaru.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                          {clusterTrace.linkedWallets.map((lw) => {
                            const isFollowedLw = followedWhales.some(
                              (fw) => fw.walletAddress === lw.address
                            );
                            return (
                              <div
                                key={lw.address}
                                className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <Link2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                                    <span className="font-mono text-xs font-semibold text-slate-100">
                                      {shortenAddress(lw.address, 5)}
                                    </span>
                                    <span
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getEntityBadgeStyle(
                                        lw.entityCategory
                                      )}`}
                                    >
                                      {lw.entityLabel}
                                    </span>
                                  </div>
                                  <span
                                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                                      lw.confidencePct >= 80
                                        ? 'text-emerald-400'
                                        : 'text-amber-300'
                                    }`}
                                  >
                                    {lw.confidencePct}% · {lw.suspectedOwnerMatch}
                                  </span>
                                </div>

                                <div className="text-[11px] text-slate-300 space-y-0.5">
                                  <p>
                                    <strong className="text-slate-100">{lw.relationshipLabel}</strong>{' '}
                                    · Peran: {lw.inferredRoleLabel}
                                  </p>
                                  <p className="text-slate-400 leading-relaxed">{lw.evidenceSummary}</p>
                                  <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                                    {lw.transferCount}x interaksi · {lw.totalSolOrNativeMoved}{' '}
                                    {lw.nativeSymbol} (~{formatCompactUsd(lw.totalUsdMovedEst)})
                                    {lw.realBuySellCount > 0
                                      ? ` · ${lw.realBuySellCount}x swap DEX`
                                      : ''}
                                    {lw.nativeBalance > 0
                                      ? ` · Saldo ${lw.nativeBalance.toFixed(2)} ${lw.nativeSymbol}`
                                      : ''}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    disabled={tracingAddress === lw.address}
                                    onClick={() =>
                                      void handleTraceWhaleCluster(lw.address, {
                                        chainId: lw.chainId,
                                        mint: activeCandidate?.mint,
                                        appendBreadcrumb: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                                  >
                                    <GitBranch className="h-3 w-3" />
                                    <span>Telusuri Lanjut ↗</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onFollowWhale({
                                        walletAddress: lw.address,
                                        label: `${lw.relationshipLabel} ${activeCandidate?.symbol || ''}`.trim(),
                                        chainId: lw.chainId,
                                        autoTelegramNotify: true,
                                      })
                                    }
                                    className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    {isFollowedLw ? 'Terpantau ✓' : '+ Follow'}
                                  </button>
                                  <a
                                    href={lw.explorerUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                  >
                                    <span>Wallet</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                  {lw.sampleTxExplorerUrl && (
                                    <a
                                      href={lw.sampleTxExplorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                    >
                                      <span>Bukti Tx</span>
                                      <ArrowUpRight className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Cluster Transaction History with Noise vs Real Classification & Explorer Links */}
                    {clusterTrace.recentTransactions.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-200">
                            Histori Transaksi Terverifikasi ({clusterTrace.recentTransactions.length})
                          </p>
                          <div className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#0F1623] p-0.5 text-[10px]">
                            {(
                              [
                                { id: 'all', label: 'Semua' },
                                { id: 'real', label: 'Beli/Jual Asli' },
                                { id: 'noise', label: 'Transfer & Bridge (Noise)' },
                              ] as const
                            ).map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setClusterTxFilter(t.id)}
                                className={`rounded px-2 py-0.5 font-medium ${
                                  clusterTxFilter === t.id
                                    ? 'bg-slate-800 text-slate-100'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0F1623]">
                          {clusterTrace.recentTransactions
                            .filter((tx) =>
                              clusterTxFilter === 'real'
                                ? !tx.isNoise
                                : clusterTxFilter === 'noise'
                                ? tx.isNoise
                                : true
                            )
                            .map((tx) => (
                              <div
                                key={tx.txHash}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                        tx.isNoise
                                          ? 'border-slate-700 bg-slate-800 text-slate-400'
                                          : tx.side === 'buy'
                                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                          : 'border-red-500/35 bg-red-500/10 text-red-300'
                                      }`}
                                    >
                                      {tx.categoryLabel}
                                    </span>
                                    <span className="font-medium text-slate-200">
                                      {tx.actionSummary}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
                                    <span>
                                      {new Date(tx.timestamp).toLocaleString('id-ID', {
                                        day: '2-digit',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                    {tx.counterpartyAddress && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleTraceWhaleCluster(tx.counterpartyAddress!, {
                                            chainId: clusterTrace.chainId,
                                            mint: activeCandidate?.mint,
                                            appendBreadcrumb: true,
                                          })
                                        }
                                        className="text-cyan-300 hover:underline"
                                      >
                                        Lawan: {tx.counterpartyLabel || shortenAddress(tx.counterpartyAddress, 4)}
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                                  {tx.usdValue > 0 && (
                                    <span className="text-slate-200">
                                      {formatCompactUsd(tx.usdValue)}
                                    </span>
                                  )}
                                  <a
                                    href={tx.explorerUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200"
                                  >
                                    <span>
                                      {tx.txHash.slice(0, 5)}..{tx.txHash.slice(-4)}
                                    </span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Whale Portfolio Inspection Drawer */}
                {inspectError && (
                  <div className="border-t border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200">
                    {inspectError}
                  </div>
                )}

                {inspectedWhale && (
                  <div className="border-t border-slate-700 bg-[#090D16] p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-emerald-400">
                          Inspeksi Portofolio &amp; PnL (%) On-Chain Whale
                        </p>
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          {shortenAddress(inspectedWhale.address, 6)} ·{' '}
                          {isValidEvmAddress(inspectedWhale.address)
                            ? `EVM (${getPumpFunChainMeta(activeCandidate?.chainId, inspectedWhale.address).label})`
                            : `Saldo ${inspectedWhale.solBalance.toFixed(2)} SOL`}{' '}
                          · Total {formatCompactUsd(inspectedWhale.totalUsdValue)}
                          {inspectedPositions && (
                            <>
                              {' · '}
                              <span className="text-emerald-400 font-semibold">
                                {inspectedPositions.winningCount} Untung
                              </span>
                              {' / '}
                              <span className="text-red-400 font-semibold">
                                {inspectedPositions.losingCount} Rugi
                              </span>
                              {' · '}
                              <span
                                className={
                                  inspectedPositions.totalUnrealizedPnlUsd >= 0
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-red-400 font-semibold'
                                }
                              >
                                Unrealized {inspectedPositions.totalUnrealizedPnlUsd >= 0 ? '+' : '-'}
                                {formatCompactUsd(Math.abs(inspectedPositions.totalUnrealizedPnlUsd))}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectedWhale(null);
                          setInspectedPositions(null);
                        }}
                        className="text-xs text-slate-400 hover:text-white"
                      >
                        Tutup Inspeksi
                      </button>
                    </div>

                    {inspectedPositions && inspectedPositions.positions.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {[...inspectedPositions.positions]
                          .sort((a, b) => {
                            if (a.mint === activeCandidate?.mint) return -1;
                            if (b.mint === activeCandidate?.mint) return 1;
                            return b.currentHoldingValueUsd - a.currentHoldingValueUsd;
                          })
                          .slice(0, 9)
                          .map((pos, idx) => {
                            const pct =
                              typeof pos.unrealizedPnlPct === 'number'
                                ? pos.unrealizedPnlPct
                                : pos.totalPnlPct;
                            const pnlUsd =
                              pos.holdingStatus === 'exited'
                                ? pos.totalPnlUsd
                                : pos.unrealizedPnlUsd;
                            const isWin = pos.status === 'untung';
                            const isLoss = pos.status === 'rugi';
                            const isFocused = pos.mint === activeCandidate?.mint;
                            return (
                              <div
                                key={`${pos.mint.toLowerCase()}-${idx}`}
                                className={`rounded-lg border bg-[#0F1623] px-3 py-2.5 text-xs font-mono tabular-nums space-y-1 ${
                                  isFocused
                                    ? 'border-cyan-500/50'
                                    : isWin
                                    ? 'border-emerald-500/25'
                                    : isLoss
                                    ? 'border-red-500/25'
                                    : 'border-slate-800'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-slate-100 truncate">
                                      {pos.symbol}
                                    </span>
                                    <span className="font-sans text-[10px] text-slate-400">
                                      {pos.holdingStatus === 'holding'
                                        ? 'Hold'
                                        : pos.holdingStatus === 'partial_tp'
                                        ? 'TP Sebagian'
                                        : 'Exit'}
                                    </span>
                                  </div>
                                  <span
                                    className={`inline-flex items-center gap-0.5 font-bold shrink-0 ${
                                      isWin
                                        ? 'text-emerald-400'
                                        : isLoss
                                        ? 'text-red-400'
                                        : 'text-slate-300'
                                    }`}
                                  >
                                    {isWin ? (
                                      <TrendingUp className="h-3 w-3" />
                                    ) : isLoss ? (
                                      <TrendingDown className="h-3 w-3" />
                                    ) : null}
                                    <span>
                                      {isWin ? 'UNTUNG ' : isLoss ? 'RUGI ' : ''}
                                      {pct !== null ? formatSignedPct(pct) : '—'}
                                    </span>
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-[11px] text-slate-400">
                                  <span>
                                    {pos.currentHoldingValueUsd > 0
                                      ? `Hold ${formatCompactUsd(pos.currentHoldingValueUsd)}`
                                      : `Jual ${formatCompactUsd(pos.totalSoldUsd)}`}
                                  </span>
                                  <span
                                    className={
                                      pnlUsd > 0
                                        ? 'text-emerald-400/90'
                                        : pnlUsd < 0
                                        ? 'text-red-400/90'
                                        : 'text-slate-500'
                                    }
                                  >
                                    {pnlUsd >= 0 ? '+' : '-'}
                                    {formatCompactUsd(Math.abs(pnlUsd))}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {pos.avgBuyPriceUsd
                                    ? `Avg ${formatPrice(pos.avgBuyPriceUsd)} -> ${formatPrice(
                                        pos.currentPriceUsd
                                      )}`
                                    : `Spot ${formatPrice(pos.currentPriceUsd)}`}{' '}
                                  · {pos.pnlBasisSource === 'onchain_cost_basis' ? 'On-Chain' : 'Est. 24j'}
                                </p>
                              </div>
                            );
                          })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {inspectedWhale.tokens.slice(0, 9).map((t, idx) => (
                          <div
                            key={`${t.mint.toLowerCase()}-${idx}`}
                            className="rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-xs font-mono tabular-nums"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-100">{t.symbol}</span>
                              <span className="text-emerald-400">
                                {t.valueUsd > 0 ? formatCompactUsd(t.valueUsd) : '—'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {t.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} token
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center text-xs text-slate-400">
              Pilih salah satu koin dari daftar di kiri untuk melihat chart interaktif, wallet whale yang sedang rutin akumulasi, serta analisa peluang 2x.
            </div>
          )}
        </div>
      </div>

      {/* WhaleWatcherList: Manage Followed Whale Wallets with Active Indicators & Delete Controls */}
      <WhaleWatcherList
        followedWhales={followedWhales}
        onFollowWhale={onFollowWhale}
        onPatchFollowedWhale={onPatchFollowedWhale}
        onDeleteFollowedWhale={onDeleteFollowedWhale}
        onSaveFollowedWhales={onSaveFollowedWhales}
        onImportFollowedWhales={onImportFollowedWhales}
        onInspectMint={onInspectMint}
        onNewActivitiesDetected={onNewWhaleActivities}
        ownerWalletAddress={ownerWalletAddress}
        ownerProvider={ownerProvider}
        ownerWalletChain={ownerWalletChain}
      />
    </div>
  );
};
