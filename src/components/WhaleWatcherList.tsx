import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Bell,
  BellOff,
  BookmarkCheck,
  Check,
  Download,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import type {
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  WhaleCoinPositionPnl,
  WhaleLivePositionsResponse,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isValidEvmAddress,
  isValidSupportedAddress,
  PUMPFUN_CHAIN_LIST,
  shortenAddress,
} from '../utils/solanaWallet';

export const WHALE_BEHAVIOR_TAG_PRESETS = [
  'Aggressive Scalper',
  'Long Term Holder',
  'Early Sniper',
  'Smart Money',
  'Swing Trader',
  'Diamond Hands',
] as const;

interface WhaleWatcherListProps {
  followedWhales: FollowedWhaleProfile[];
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
  onInspectMint?: (mint: string) => void;
  onNewActivitiesDetected?: (items: FollowedWhaleLiveActivityItem[]) => void;
  ownerWalletAddress?: string | null;
  ownerProvider?: string | null;
  ownerWalletChain?: string | null;
}

function getEffectivePositionPct(pos: WhaleCoinPositionPnl): number | null {
  if (typeof pos.unrealizedPnlPct === 'number' && Number.isFinite(pos.unrealizedPnlPct)) {
    return pos.unrealizedPnlPct;
  }
  if (typeof pos.totalPnlPct === 'number' && Number.isFinite(pos.totalPnlPct)) {
    return pos.totalPnlPct;
  }
  return null;
}

function getEffectivePositionUsd(pos: WhaleCoinPositionPnl): number {
  return pos.holdingStatus === 'exited' ? pos.totalPnlUsd : pos.unrealizedPnlUsd;
}

export const WhaleWatcherList: React.FC<WhaleWatcherListProps> = ({
  followedWhales,
  onFollowWhale,
  onPatchFollowedWhale,
  onDeleteFollowedWhale,
  onSaveFollowedWhales,
  onImportFollowedWhales,
  onInspectMint,
  onNewActivitiesDetected,
  ownerWalletAddress,
  ownerProvider,
  ownerWalletChain,
}) => {
  const [walletInput, setWalletInput] = useState('');
  const [chainInput, setChainInput] = useState<string>('elysium');
  const [labelInput, setLabelInput] = useState('');
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [quickNotes, setQuickNotes] = useState('');
  const [showQuickMeta, setShowQuickMeta] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [savingVault, setSavingVault] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showImportBox, setShowImportBox] = useState(false);
  const [importRawInput, setImportRawInput] = useState('');
  const [importingVault, setImportingVault] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('ALL');
  const [editingWhaleId, setEditingWhaleId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editCustomTag, setEditCustomTag] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [liveActivities, setLiveActivities] = useState<FollowedWhaleLiveActivityItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [activitySideFilter, setActivitySideFilter] = useState<'all' | 'buy' | 'sell'>('all');

  const [positionsByWallet, setPositionsByWallet] = useState<
    Record<
      string,
      {
        loading: boolean;
        error: string | null;
        data: WhaleLivePositionsResponse | null;
      }
    >
  >({});
  const [expandedPositions, setExpandedPositions] = useState<Record<string, boolean>>({});
  const [positionFilterByWallet, setPositionFilterByWallet] = useState<
    Record<string, 'all' | 'untung' | 'rugi'>
  >({});

  const inFlightRef = useRef(false);
  const positionsInFlightRef = useRef<Set<string>>(new Set());
  const autoFetchedWalletsRef = useRef<Set<string>>(new Set());
  const seenActivityIdsRef = useRef<Set<string>>(new Set());
  const initialActivityBootRef = useRef(false);
  const onNewActivitiesRef = useRef(onNewActivitiesDetected);
  onNewActivitiesRef.current = onNewActivitiesDetected;

  const fetchWhalePositions = useCallback(
    async (walletAddress: string, forceRefresh = false, chainIdHint?: string) => {
      if (!walletAddress) return;
      if (positionsInFlightRef.current.has(walletAddress) && !forceRefresh) return;
      positionsInFlightRef.current.add(walletAddress);
      setPositionsByWallet((prev) => ({
        ...prev,
        [walletAddress]: {
          loading: true,
          error: null,
          data: prev[walletAddress]?.data ?? null,
        },
      }));
      const effectiveChain =
        chainIdHint || (isValidEvmAddress(walletAddress) ? 'elysium' : 'solana');
      try {
        const params = new URLSearchParams({ chain: effectiveChain });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(
          `/api/solana/whale/${encodeURIComponent(walletAddress)}/live-positions?${params.toString()}`
        );
        const json = (await res.json().catch(() => ({}))) as WhaleLivePositionsResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Gagal membaca posisi PnL whale.');
        }
        setPositionsByWallet((prev) => ({
          ...prev,
          [walletAddress]: {
            loading: false,
            error: null,
            data: json,
          },
        }));
      } catch (err) {
        setPositionsByWallet((prev) => ({
          ...prev,
          [walletAddress]: {
            loading: false,
            error: err instanceof Error ? err.message : 'Gagal memuat posisi PnL whale.',
            data: prev[walletAddress]?.data ?? null,
          },
        }));
      } finally {
        positionsInFlightRef.current.delete(walletAddress);
      }
    },
    []
  );

  useEffect(() => {
    const activeWallets = followedWhales.filter((w) => w.active).slice(0, 4);
    for (const fw of activeWallets) {
      if (!autoFetchedWalletsRef.current.has(fw.walletAddress)) {
        autoFetchedWalletsRef.current.add(fw.walletAddress);
        void fetchWhalePositions(fw.walletAddress, false, fw.chainId);
      }
    }
  }, [followedWhales, fetchWhalePositions]);

  const allAssignedTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const fw of followedWhales) {
      for (const t of fw.tags ?? []) {
        const clean = t.trim();
        if (clean && !map.has(clean.toLowerCase())) {
          map.set(clean.toLowerCase(), clean);
        }
      }
    }
    return Array.from(map.values());
  }, [followedWhales]);

  const filteredFollowedWhales = useMemo(() => {
    if (selectedTagFilter === 'ALL') return followedWhales;
    const target = selectedTagFilter.toLowerCase();
    return followedWhales.filter((fw) =>
      (fw.tags ?? []).some((t) => t.toLowerCase() === target)
    );
  }, [followedWhales, selectedTagFilter]);

  useEffect(() => {
    if (
      selectedTagFilter !== 'ALL' &&
      !allAssignedTags.some((t) => t.toLowerCase() === selectedTagFilter.toLowerCase())
    ) {
      setSelectedTagFilter('ALL');
    }
  }, [allAssignedTags, selectedTagFilter]);

  const lastActivitySigRef = useRef<string>('');

  const fetchFollowActivity = useCallback(async (forceRefresh = false, silent = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    inFlightRef.current = true;
    if (!silent) setLoadingActivity(true);
    try {
      const res = await fetch(
        `/api/whales/follow/activity${forceRefresh ? '?refresh=1' : ''}`,
        { headers: getSessionAuthHeaders() }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        activities?: FollowedWhaleLiveActivityItem[];
      };
      const items = data.activities ?? [];
      const nextSig = items.map((i) => `${i.id}:${i.timestamp}`).join('|');
      if (nextSig !== lastActivitySigRef.current) {
        lastActivitySigRef.current = nextSig;
        setLiveActivities(items);
      }

      if (!initialActivityBootRef.current) {
        for (const item of items) {
          seenActivityIdsRef.current.add(item.id);
        }
        initialActivityBootRef.current = true;
      } else {
        const newlyArrived = items.filter((item) => {
          if (seenActivityIdsRef.current.has(item.id)) return false;
          seenActivityIdsRef.current.add(item.id);
          return item.tradeSide === 'buy' || item.tradeSide === 'sell';
        });
        if (newlyArrived.length > 0 && onNewActivitiesRef.current) {
          onNewActivitiesRef.current(newlyArrived);
        }
      }
    } catch {
      // Non-blocking activity fetch
    } finally {
      inFlightRef.current = false;
      if (!silent) setLoadingActivity(false);
    }
  }, []);

  const followedWhalesKey = useMemo(
    () =>
      followedWhales
        .map((w) => `${w.id}:${w.walletAddress}:${w.active ? 1 : 0}`)
        .join('|'),
    [followedWhales]
  );

  useEffect(() => {
    void fetchFollowActivity(false, true);
    const interval = window.setInterval(() => {
      void fetchFollowActivity(false, true);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [fetchFollowActivity, followedWhalesKey]);

  const toggleTagInList = (list: string[], tag: string): string[] => {
    const clean = tag.trim().slice(0, 32);
    if (!clean) return list;
    const exists = list.some((t) => t.toLowerCase() === clean.toLowerCase());
    if (exists) {
      return list.filter((t) => t.toLowerCase() !== clean.toLowerCase());
    }
    return list.length >= 8 ? list : [...list, clean];
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const addr = walletInput.trim();
    if (!addr) return;
    setAdding(true);
    setError(null);
    try {
      await onFollowWhale({
        walletAddress: addr,
        label: labelInput.trim() || undefined,
        chainId: isValidEvmAddress(addr) ? chainInput : 'solana',
        tags: quickTags.length > 0 ? quickTags : undefined,
        notes: quickNotes.trim() || undefined,
        autoTelegramNotify: true,
      });
      setWalletInput('');
      setLabelInput('');
      setQuickTags([]);
      setQuickNotes('');
      setShowQuickMeta(false);
      await fetchFollowActivity(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan wallet whale.');
    } finally {
      setAdding(false);
    }
  };

  const handleStartEdit = (fw: FollowedWhaleProfile) => {
    if (editingWhaleId === fw.id) {
      setEditingWhaleId(null);
      return;
    }
    setEditingWhaleId(fw.id);
    setEditLabel(fw.label);
    setEditTags(fw.tags ?? []);
    setEditCustomTag('');
    setEditNotes(fw.notes ?? '');
    setError(null);
  };

  const handleAddCustomEditTag = () => {
    const clean = editCustomTag.trim().slice(0, 32);
    if (!clean) return;
    setEditTags((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase()) || prev.length >= 8
        ? prev
        : [...prev, clean]
    );
    setEditCustomTag('');
  };

  const handleSaveEdit = async (fwId: string) => {
    setSavingEdit(true);
    setError(null);
    try {
      await onPatchFollowedWhale(fwId, {
        label: editLabel.trim() || undefined,
        tags: editTags,
        notes: editNotes.trim(),
      });
      setEditingWhaleId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan catatan & tag whale.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveVaultClick = async () => {
    setSavingVault(true);
    setError(null);
    try {
      if (onSaveFollowedWhales) {
        const result = await onSaveFollowedWhales();
        setSavedNotice(
          `Tersimpan (${result.savedCount} Whale) · ${new Date(result.savedAt).toLocaleTimeString('id-ID')}`
        );
      } else {
        const res = await fetch('/api/whales/follow/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionAuthHeaders(),
          },
          body: JSON.stringify({ whales: followedWhales }),
        });
        if (!res.ok) throw new Error('Gagal menyimpan daftar whale.');
        const data = (await res.json()) as { savedCount?: number; savedAt?: string };
        setSavedNotice(
          `Tersimpan (${data.savedCount ?? followedWhales.length} Whale) · ${new Date(
            data.savedAt ?? Date.now()
          ).toLocaleTimeString('id-ID')}`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan daftar whale.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleExportWhalesJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      count: followedWhales.length,
      whales: followedWhales,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `quenvora-followed-whales-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSavedNotice(`Backup JSON diekspor (${followedWhales.length} Whale)`);
  };

  const parseWhaleImportPayload = (
    rawText: string
  ): Array<string | Partial<FollowedWhaleProfile>> => {
    const trimmed = rawText.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed) as
        | Array<string | Partial<FollowedWhaleProfile>>
        | { whales?: Array<string | Partial<FollowedWhaleProfile>>; followedWhales?: Array<string | Partial<FollowedWhaleProfile>> };
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed.whales)) return parsed.whales;
      if (Array.isArray(parsed.followedWhales)) return parsed.followedWhales;
      return [];
    }
    return trimmed
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => isValidSupportedAddress(s));
  };

  const runImportWhales = async (rawText: string) => {
    setImportingVault(true);
    setError(null);
    try {
      const items = parseWhaleImportPayload(rawText);
      if (items.length === 0) {
        throw new Error('Tidak ditemukan alamat wallet Solana/EVM atau JSON backup yang valid.');
      }
      if (onImportFollowedWhales) {
        const res = await onImportFollowedWhales(items);
        setSavedNotice(
          `Dipulihkan +${res.importedCount} Whale (Total: ${res.totalCount} Whale)`
        );
      } else {
        const res = await fetch('/api/whales/follow/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionAuthHeaders(),
          },
          body: JSON.stringify({ whales: items }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          importedCount?: number;
          totalCount?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Gagal memulihkan daftar whale.');
        setSavedNotice(
          `Dipulihkan +${data.importedCount ?? items.length} Whale (Total: ${data.totalCount ?? items.length} Whale)`
        );
      }
      setImportRawInput('');
      setShowImportBox(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulihkan daftar whale.');
    } finally {
      setImportingVault(false);
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      void runImportWhales(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredActivities = liveActivities.filter((act) => {
    if (activitySideFilter === 'buy') return act.tradeSide === 'buy';
    if (activitySideFilter === 'sell') return act.tradeSide === 'sell';
    return true;
  });

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-800 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              WhaleWatcherList · Daftar Wallet Whale Terpantau ({followedWhales.length})
            </h3>
            {savedNotice && (
              <span className="font-mono text-[11px] font-medium text-emerald-400">
                · {savedNotice}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Daftar whale tersimpan otomatis lintas login &amp; logout. Setiap aktivitas <span className="text-emerald-300 font-medium">BELI KOIN</span> atau <span className="text-red-300 font-medium">JUAL KOIN</span> langsung tercatat lengkap dengan tag perilaku &amp; backup JSON.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingVault}
            onClick={() => void handleSaveVaultClick()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <BookmarkCheck className="h-3.5 w-3.5" />
            <span>{savingVault ? 'Menyimpan...' : 'Simpan Daftar Whale'}</span>
          </button>

          {followedWhales.length > 0 && (
            <button
              type="button"
              onClick={handleExportWhalesJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Ekspor JSON</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowImportBox((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showImportBox
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Pulihkan / Impor</span>
          </button>

          {followedWhales.length > 0 && (
            <button
              type="button"
              disabled={loadingActivity}
              onClick={() => void fetchFollowActivity(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingActivity ? 'animate-spin' : ''}`} />
              <span>Cek Transaksi Live RPC</span>
            </button>
          )}
        </div>
      </div>

      {/* Owner Attribution Confirmation Strip (Per-Wallet Isolation Proof) */}
      <div
        className={`flex flex-col gap-1.5 border-b border-slate-800/80 px-4 sm:px-5 py-2.5 text-[11px] sm:flex-row sm:items-center sm:justify-between ${
          ownerWalletAddress ? 'bg-emerald-500/[0.06]' : 'bg-amber-500/[0.05]'
        }`}
      >
        {ownerWalletAddress ? (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="font-semibold text-emerald-300">
                Pemilik Terkonfirmasi (Terisolasi Privat):
              </span>
              <span
                title={ownerWalletAddress}
                className="font-mono font-semibold text-slate-100"
              >
                {shortenAddress(ownerWalletAddress, 6)}
              </span>
              {(ownerProvider || ownerWalletChain) && (
                <span className="font-mono text-slate-400">
                  · {ownerProvider ? ownerProvider.toUpperCase() : 'Wallet'}
                  {ownerWalletChain ? ` (${ownerWalletChain.toUpperCase()})` : ''}
                </span>
              )}
            </div>
            <span className="font-mono text-[10px] text-emerald-300/85 shrink-0">
              {followedWhales.length} whale terkunci eksklusif pada wallet login Anda
            </span>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Wallet className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="font-semibold text-amber-300">Mode Draft Lokal (Belum Login Wallet)</span>
              <span className="text-slate-400">
                · Hubungkan wallet agar daftar whale tersimpan &amp; terikat privat ke akun Anda.
              </span>
            </div>
            <span className="font-mono text-[10px] text-amber-300/80 shrink-0">
              Draft terpisah dari akun wallet login
            </span>
          </>
        )}
      </div>

      {showImportBox && (
        <div className="border-b border-slate-800 bg-[#0B111E] px-5 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Pulihkan / Impor Daftar Wallet Whale (JSON Backup atau Alamat Solana / EVM)
            </span>
            <div className="flex items-center gap-2">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".json,.txt,application/json,text/plain"
                onChange={handleImportFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={importingVault}
                onClick={() => importFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                <span>Pilih File Backup (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                aria-label="Tutup panel impor"
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <textarea
            rows={3}
            value={importRawInput}
            onChange={(e) => setImportRawInput(e.target.value)}
            placeholder="Tempel isi file JSON ekspor Quenvora atau daftar alamat wallet Solana/EVM (0x...) dipisahkan baris baru / koma..."
            className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={importingVault || importRawInput.trim().length < 32}
              onClick={() => void runImportWhales(importRawInput)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{importingVault ? 'Memulihkan...' : 'Pulihkan Daftar Whale'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Add Wallet Bar + Optional Tags/Notes */}
      <form
        onSubmit={(e) => void handleQuickAdd(e)}
        className="border-b border-slate-800/80 bg-[#090D16] px-5 py-3.5 space-y-2.5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center min-w-0">
          <input
            type="text"
            value={walletInput}
            onChange={(e) => setWalletInput(e.target.value)}
            placeholder="Tempel alamat wallet whale (Solana Base58 atau EVM 0x...)..."
            className="flex-1 min-w-0 max-w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          {isValidEvmAddress(walletInput) && (
            <select
              aria-label="Pilih chain wallet EVM"
              value={chainInput}
              onChange={(e) => setChainInput(e.target.value)}
              className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-cyan-500/40 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-cyan-200 focus:border-cyan-400 focus:outline-none"
            >
              {PUMPFUN_CHAIN_LIST.filter((c) => c.id !== 'all' && c.id !== 'solana').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Label (opsional, misal: Smart Whale A)"
            className="sm:w-52 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowQuickMeta((v) => !v)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showQuickMeta || quickTags.length > 0 || quickNotes.trim().length > 0
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:text-white'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Tag &amp; Catatan</span>
          </button>
          <button
            type="submit"
            disabled={adding || !isValidSupportedAddress(walletInput)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{adding ? 'Menambahkan...' : 'Follow Wallet'}</span>
          </button>
        </div>

        {showQuickMeta && (
          <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-1">Tag Perilaku:</span>
              {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                const selected = quickTags.some((t) => t.toLowerCase() === preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuickTags((prev) => toggleTagInList(prev, preset))}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                      selected
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {selected ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value.slice(0, 280))}
              placeholder="Catatan kustom perilaku whale (misal: Sering sniper coin low liq lalu TP cepat +40%)"
              className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        )}
      </form>

      {error && (
        <div role="alert" className="border-b border-slate-800 bg-red-500/10 px-5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Behavioral Tag Filter Strip */}
      {followedWhales.length > 0 && allAssignedTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 bg-[#0B111E] px-5 py-2.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1">
            <Tag className="h-3 w-3 text-cyan-400" />
            Filter Perilaku:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTagFilter('ALL')}
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
              selectedTagFilter === 'ALL'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
            }`}
          >
            Semua ({followedWhales.length})
          </button>
          {allAssignedTags.map((tag) => {
            const count = followedWhales.filter((fw) =>
              (fw.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase())
            ).length;
            const active = selectedTagFilter.toLowerCase() === tag.toLowerCase();
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTagFilter(active ? 'ALL' : tag)}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                {tag} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Watched Whale List */}
      <div className="divide-y divide-slate-800/80">
        {followedWhales.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-1.5">
            <Wallet className="mx-auto h-5 w-5 text-slate-500" />
            <p className="text-xs font-medium text-slate-300">
              Belum Ada Wallet Whale dalam Daftar Pemantauan
            </p>
            <p className="text-xs text-slate-500">
              Klik &ldquo;Follow Whale&rdquo; pada WhaleLeaderboard di atas atau tempel alamat wallet whale pada kolom di atas untuk melacak koin apa yang sedang dibeli/dijual serta menyimpan tag &amp; catatan kustom Anda.
            </p>
          </div>
        ) : filteredFollowedWhales.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            Tidak ada whale yang memiliki tag &ldquo;{selectedTagFilter}&rdquo;.
          </div>
        ) : (
          filteredFollowedWhales.map((fw) => {
            const isEditing = editingWhaleId === fw.id;
            const fwChainMeta = getPumpFunChainMeta(fw.chainId, fw.walletAddress);
            const fwExplorerLabel = getChainExplorerLabel(fw.chainId, fw.walletAddress);
            return (
              <div
                key={fw.id}
                className="px-5 py-4 space-y-3 hover:bg-slate-800/20 transition-colors"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          fw.active ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                        title={fw.active ? 'Pemantauan Aktif 24/7' : 'Pemantauan Dijeda'}
                      >
                        <Activity className="h-3.5 w-3.5 shrink-0" />
                        <span>{fw.active ? 'Active' : 'Dijeda'}</span>
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${fwChainMeta.badgeClass}`}
                      >
                        {fwChainMeta.shortLabel}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-100">{fw.label}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-300">
                        {shortenAddress(fw.walletAddress, 6)}
                      </span>
                      {fw.autoTelegramNotify && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-sky-400">
                            Telegram 24/7 Aktif
                          </span>
                        </>
                      )}
                      {fw.lastCheckedAt && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            Cek {new Date(fw.lastCheckedAt).toLocaleTimeString('id-ID')}
                          </span>
                        </>
                      )}
                      {fw.ownerWalletAddress && fw.ownerWalletAddress !== 'guest' && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            title={`Disimpan privat untuk pemilik ${fw.ownerWalletAddress}`}
                            className="font-mono text-[10px] text-emerald-400/90"
                          >
                            Milik {shortenAddress(fw.ownerWalletAddress, 4)}
                          </span>
                        </>
                      )}
                    </div>

                    {((fw.tags && fw.tags.length > 0) || fw.notes) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {(fw.tags ?? []).map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-200"
                          >
                            {tag}
                          </span>
                        ))}
                        {fw.notes && (
                          <span className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-0.5">
                            Catatan: {fw.notes}
                          </span>
                        )}
                      </div>
                    )}

                    <p className="font-mono text-xs text-slate-300 truncate">
                      {fw.lastActivitySummary
                        ? `Aktivitas terbaru: ${fw.lastActivitySummary}`
                        : `Memantau transaksi beli/jual koin berikutnya di ${fwChainMeta.label}...`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const isOpen = Boolean(expandedPositions[fw.walletAddress]);
                        setExpandedPositions((prev) => ({
                          ...prev,
                          [fw.walletAddress]: !isOpen,
                        }));
                        if (!positionsByWallet[fw.walletAddress]?.data) {
                          void fetchWhalePositions(fw.walletAddress, false, fw.chainId);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        expandedPositions[fw.walletAddress]
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
                      }`}
                    >
                      <BarChart2 className="h-3 w-3" />
                      <span>
                        {expandedPositions[fw.walletAddress] ? 'Tutup PnL (%)' : 'Posisi & PnL (%)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartEdit(fw)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isEditing
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200'
                      }`}
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{isEditing ? 'Tutup Editor' : 'Tag & Catatan'}</span>
                    </button>

                    <a
                      href={buildChainExplorerAccountUrl(fw.walletAddress, fw.chainId)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white transition-colors"
                    >
                      <span>{fwExplorerLabel}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        void onPatchFollowedWhale(fw.id, {
                          autoTelegramNotify: !fw.autoTelegramNotify,
                        })
                      }
                      title={
                        fw.autoTelegramNotify
                          ? 'Notifikasi Telegram Aktif (klik untuk matikan)'
                          : 'Notifikasi Telegram Nonaktif (klik untuk aktifkan)'
                      }
                      className={`rounded-md border p-1.5 transition-colors ${
                        fw.autoTelegramNotify
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {fw.autoTelegramNotify ? (
                        <Bell className="h-3.5 w-3.5" />
                      ) : (
                        <BellOff className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void onPatchFollowedWhale(fw.id, { active: !fw.active })}
                      title={fw.active ? 'Jeda Pemantauan' : 'Aktifkan Pemantauan'}
                      className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white transition-colors"
                    >
                      {fw.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => void onDeleteFollowedWhale(fw.id)}
                      title="Hapus Wallet dari Daftar Pemantauan"
                      aria-label={`Hapus ${fw.label} dari daftar pantau`}
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-300 hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>

                {/* Live Per-Coin Whale Holding & Profit/Loss (%) Summary */}
                {(() => {
                  const posState = positionsByWallet[fw.walletAddress];
                  const posData = posState?.data;
                  const isExpanded = Boolean(expandedPositions[fw.walletAddress]);
                  const posFilter = positionFilterByWallet[fw.walletAddress] ?? 'all';

                  if (!posState && !isExpanded) return null;

                  if (posState?.loading && !posData) {
                    return (
                      <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-[11px] font-mono text-slate-400 flex items-center gap-2">
                        <RefreshCw className="h-3 w-3 animate-spin text-emerald-400" />
                        <span>Menghitung posisi koin yang di-hold &amp; persentase untung/rugi whale...</span>
                      </div>
                    );
                  }

                  if (posState?.error && !posData) {
                    return (
                      <div className="rounded-lg border border-red-500/25 bg-red-500/5 px-3.5 py-2 text-[11px] text-red-300 flex items-center justify-between gap-2">
                        <span>{posState.error}</span>
                        <button
                          type="button"
                          onClick={() => void fetchWhalePositions(fw.walletAddress, true, fw.chainId)}
                          className="font-medium underline hover:text-white shrink-0"
                        >
                          Coba Lagi
                        </button>
                      </div>
                    );
                  }

                  if (!posData) return null;

                  const allPositions = posData.positions ?? [];
                  const visiblePositions = allPositions.filter((p) => {
                    if (posFilter === 'untung') return p.status === 'untung';
                    if (posFilter === 'rugi') return p.status === 'rugi';
                    return true;
                  });
                  const previewPositions = allPositions.slice(0, 3);

                  return (
                    <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-200">
                            Posisi Koin Whale ({allPositions.length})
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-emerald-400 tabular-nums font-semibold">
                            {posData.winningCount} Untung
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-red-400 tabular-nums font-semibold">
                            {posData.losingCount} Rugi
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            className={`font-mono text-[11px] tabular-nums font-semibold ${
                              posData.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            Unrealized {posData.totalUnrealizedPnlUsd >= 0 ? '+' : '-'}
                            {formatCompactUsd(Math.abs(posData.totalUnrealizedPnlUsd))}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={posState?.loading}
                            onClick={() => void fetchWhalePositions(fw.walletAddress, true, fw.chainId)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${posState?.loading ? 'animate-spin' : ''}`} />
                            <span>Segarkan PnL</span>
                          </button>
                          {allPositions.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPositions((prev) => ({
                                  ...prev,
                                  [fw.walletAddress]: !isExpanded,
                                }))
                              }
                              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
                            >
                              {isExpanded
                                ? 'Ringkas'
                                : `Semua Koin (${allPositions.length})`}
                            </button>
                          )}
                        </div>
                      </div>

                      {allPositions.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          Belum ada posisi token non-SOL aktif atau riwayat swap token terbaru pada wallet ini.
                        </p>
                      ) : !isExpanded ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {previewPositions.map((pos, idx) => {
                            const pct = getEffectivePositionPct(pos);
                            const pnlUsd = getEffectivePositionUsd(pos);
                            const isWin = pos.status === 'untung';
                            const isLoss = pos.status === 'rugi';
                            return (
                              <div
                                key={`${pos.mint.toLowerCase()}-${idx}`}
                                className={`flex items-center justify-between gap-2 rounded-md border bg-[#0F1623] px-2.5 py-2 text-[11px] font-mono tabular-nums ${
                                  isWin
                                    ? 'border-emerald-500/25'
                                    : isLoss
                                    ? 'border-red-500/25'
                                    : 'border-slate-800'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-100 truncate">
                                      {pos.symbol}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      {pos.holdingStatus === 'exited'
                                        ? 'Exit'
                                        : pos.holdingStatus === 'partial_tp'
                                        ? 'TP Sebagian'
                                        : 'Hold'}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-slate-400">
                                    {pos.currentHoldingValueUsd > 0
                                      ? `Hold ${formatCompactUsd(pos.currentHoldingValueUsd)}`
                                      : `Spot ${formatPrice(pos.currentPriceUsd)}`}
                                  </p>
                                </div>

                                <div className="text-right shrink-0">
                                  <span
                                    className={`inline-flex items-center gap-0.5 font-bold ${
                                      isWin
                                        ? 'text-emerald-400'
                                        : isLoss
                                        ? 'text-red-400'
                                        : 'text-slate-300'
                                    }`}
                                  >
                                    {isWin ? (
                                      <TrendingUp className="h-3 w-3 shrink-0" />
                                    ) : isLoss ? (
                                      <TrendingDown className="h-3 w-3 shrink-0" />
                                    ) : null}
                                    <span>
                                      {isWin ? 'UNTUNG ' : isLoss ? 'RUGI ' : ''}
                                      {pct !== null ? formatSignedPct(pct) : '—'}
                                    </span>
                                  </span>
                                  {Math.abs(pnlUsd) >= 0.01 && (
                                    <p
                                      className={`text-[10px] ${
                                        pnlUsd >= 0 ? 'text-emerald-400/80' : 'text-red-400/80'
                                      }`}
                                    >
                                      {pnlUsd >= 0 ? '+' : '-'}
                                      {formatCompactUsd(Math.abs(pnlUsd))}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#0F1623] p-0.5 font-mono text-[10px]">
                              {(
                                [
                                  { id: 'all', label: `Semua (${allPositions.length})` },
                                  { id: 'untung', label: `Untung (${posData.winningCount})` },
                                  { id: 'rugi', label: `Rugi (${posData.losingCount})` },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() =>
                                    setPositionFilterByWallet((prev) => ({
                                      ...prev,
                                      [fw.walletAddress]: tab.id,
                                    }))
                                  }
                                  className={`rounded px-2 py-0.5 transition-colors ${
                                    posFilter === tab.id
                                      ? 'bg-slate-800 text-slate-100 font-semibold'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500">
                              Dipindai {posData.scannedTxCount} tx terbaru ·{' '}
                              {isValidEvmAddress(fw.walletAddress)
                                ? fwChainMeta.label
                                : `Saldo ${posData.solBalance.toFixed(2)} SOL`}
                            </span>
                          </div>

                          <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0F1623]">
                            {visiblePositions.map((pos, idx) => {
                              const pct = getEffectivePositionPct(pos);
                              const pnlUsd = getEffectivePositionUsd(pos);
                              const isWin = pos.status === 'untung';
                              const isLoss = pos.status === 'rugi';
                              return (
                                <div
                                  key={`${pos.mint.toLowerCase()}-${idx}`}
                                  className="flex flex-col gap-2 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-slate-100">
                                        {pos.symbol}
                                      </span>
                                      <span className="text-[11px] text-slate-400 truncate max-w-[140px]">
                                        {pos.name}
                                      </span>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span
                                        className={`font-mono text-[10px] font-semibold ${
                                          pos.holdingStatus === 'holding'
                                            ? 'text-cyan-300'
                                            : pos.holdingStatus === 'partial_tp'
                                            ? 'text-amber-300'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        {pos.holdingStatus === 'holding'
                                          ? 'Masih Hold'
                                          : pos.holdingStatus === 'partial_tp'
                                          ? 'Sebagian TP'
                                          : 'Sudah Exit'}
                                      </span>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span className="font-mono text-[10px] text-slate-500">
                                        {pos.pnlBasisSource === 'onchain_cost_basis'
                                          ? 'Basis: On-Chain Entry'
                                          : 'Basis: Est. 24j'}
                                      </span>
                                    </div>
                                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                      {pos.avgBuyPriceUsd
                                        ? `Avg Beli ${formatPrice(pos.avgBuyPriceUsd)} -> Spot ${formatPrice(
                                            pos.currentPriceUsd
                                          )}`
                                        : `Harga Spot ${formatPrice(pos.currentPriceUsd)}`}
                                      {' · '}
                                      {pos.currentHoldingTokens > 0
                                        ? `Hold ${pos.currentHoldingTokens.toLocaleString('en-US', {
                                            maximumFractionDigits: 2,
                                          })} (${formatCompactUsd(pos.currentHoldingValueUsd)})`
                                        : `Total Jual ${formatCompactUsd(pos.totalSoldUsd)}`}
                                    </p>
                                  </div>

                                  <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
                                    <div className="text-right font-mono tabular-nums">
                                      <p
                                        className={`inline-flex items-center gap-1 text-xs font-bold ${
                                          isWin
                                            ? 'text-emerald-400'
                                            : isLoss
                                            ? 'text-red-400'
                                            : 'text-slate-300'
                                        }`}
                                      >
                                        {isWin ? (
                                          <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                                        ) : isLoss ? (
                                          <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                                        ) : null}
                                        <span>
                                          {isWin ? 'UNTUNG ' : isLoss ? 'RUGI ' : 'IMPAS '}
                                          {pct !== null ? formatSignedPct(pct) : '—'}
                                        </span>
                                      </p>
                                      <p
                                        className={`text-[11px] ${
                                          pnlUsd > 0
                                            ? 'text-emerald-400/80'
                                            : pnlUsd < 0
                                            ? 'text-red-400/80'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {pnlUsd >= 0 ? '+' : '-'}
                                        {formatCompactUsd(Math.abs(pnlUsd))}
                                      </p>
                                    </div>

                                    {onInspectMint && (
                                      <button
                                        type="button"
                                        onClick={() => onInspectMint(pos.mint)}
                                        className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-cyan-300 hover:border-cyan-500/50 whitespace-nowrap"
                                      >
                                        Cek Koin
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {isEditing && (
                  <div className="rounded-lg border border-cyan-500/30 bg-[#090D16] p-3.5 space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">
                          Nama / Label Wallet
                        </label>
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          placeholder="Label whale..."
                          className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">
                          Tambah Tag Perilaku Kustom
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={editCustomTag}
                            onChange={(e) => setEditCustomTag(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomEditTag();
                              }
                            }}
                            placeholder="Misal: Sniper Pumpfun"
                            className="flex-1 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAddCustomEditTag}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:text-white"
                          >
                            + Tag
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Pilih Preset Perilaku Whale (maks 8 tag):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                          const selected = editTags.some(
                            (t) => t.toLowerCase() === preset.toLowerCase()
                          );
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setEditTags((prev) => toggleTagInList(prev, preset))}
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

                      {editTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-slate-500">Tag aktif:</span>
                          {editTags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                            >
                              {tag}
                              <button
                                type="button"
                                aria-label={`Hapus tag ${tag}`}
                                onClick={() =>
                                  setEditTags((prev) => prev.filter((t) => t !== tag))
                                }
                                className="text-cyan-300 hover:text-white"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-400">
                        Catatan Kustom Whale
                      </label>
                      <textarea
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value.slice(0, 280))}
                        placeholder="Catat gaya trading whale ini (misal: Selalu avg-in di support, hold 2-4 hari sebelum take profit)..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingWhaleId(null)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit(fw.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{savingEdit ? 'Menyimpan...' : 'Simpan Catatan & Tag'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Live Followed Whale Buy / Sell Coin Activity Feed */}
      {followedWhales.length > 0 && (
        <div className="border-t border-slate-800 bg-[#090D16] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold text-slate-200">
                Log Aktivitas Beli &amp; Jual Koin dari Whale yang Diikuti ({filteredActivities.length})
              </h4>
              <p className="text-[11px] text-slate-500">
                Notifikasi real-time aktif setiap kali whale membeli atau menjual koin —{' '}
                <span className="text-red-300 font-medium">peringatan JUAL diprioritaskan</span> agar Anda bisa ikut keluar atau menghindari entry berbahaya.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] p-1">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'buy', label: 'Beli Koin' },
                  { id: 'sell', label: 'Peringatan Jual' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivitySideFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    activitySideFilter === tab.id
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <p className="text-xs text-slate-500">
              {loadingActivity
                ? 'Memeriksa transaksi terbaru wallet whale dari Solana RPC...'
                : 'Belum ada transaksi beli/jual koin tercatat untuk filter ini. Klik "Cek Transaksi Live RPC" atau tunggu tick monitor otomatis.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800/90 bg-[#0F1623]">
              {filteredActivities.slice(0, 12).map((act) => {
                const isBuy = act.tradeSide === 'buy';
                const isSell = act.tradeSide === 'sell';
                const actChain = getPumpFunChainMeta(act.chainId, act.walletAddress);
                return (
                  <div
                    key={act.id}
                    className={`flex flex-col gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                      isSell ? 'bg-red-500/5' : ''
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {isBuy ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : isSell ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                        ) : (
                          <Activity className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span
                          className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${actChain.badgeClass}`}
                        >
                          {actChain.shortLabel}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            isBuy
                              ? 'text-emerald-400'
                              : isSell
                              ? 'text-red-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {isSell ? `PERINGATAN JUAL · ${act.actionLabel}` : act.actionLabel}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-medium text-slate-200">{act.walletLabel}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-400">
                          {shortenAddress(act.walletAddress, 4)}
                        </span>
                      </div>
                      {isSell && (
                        <p className="text-[11px] text-red-300/90">
                          Whale sedang menjual — waspada tekanan turun, tunda entry atau evaluasi ambil profit agar tetap aman.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                      {typeof act.estimatedUsd === 'number' && act.estimatedUsd >= 1 && (
                        <span className="text-slate-200 font-semibold">
                          ≈ ${Math.round(act.estimatedUsd).toLocaleString('en-US')}
                        </span>
                      )}
                      {(!isValidEvmAddress(act.walletAddress) || act.solDelta !== 0) && (
                        <span className={act.solDelta >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {act.solDelta >= 0 ? '+' : ''}
                          {act.solDelta.toFixed(4)} {actChain.nativeSymbol}
                        </span>
                      )}
                      <span className="text-slate-500">
                        {new Date(act.timestamp).toLocaleTimeString('id-ID')}
                      </span>
                      <a
                        href={act.explorerUrl || buildChainExplorerTxUrl(act.signature, act.chainId)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                      >
                        <span>Tx</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
