import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bookmark,
  CheckCircle2,
  Droplets,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type {
  AntiRugAuditCandidate,
  PumpFunChainId,
  SolanaTokenMarket,
  TokenTopWhaleHolder,
  TokenTopWhalesResponse,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';

interface MintAuditPayload {
  mint: string;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
  supplyUi: number;
  tokenProgram?: string;
  checkedAt: string;
}

interface TokenRiskAssessmentModalProps {
  token: SolanaTokenMarket | null;
  initialRiskHint?: {
    score: number;
    riskLevel: AntiRugAuditCandidate['rugRiskLevel'];
    reasons: string[];
  };
  initialWhales?: TokenTopWhaleHolder[];
  isWatched: boolean;
  onClose: () => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
  onAnalyzeSentiment: (token: SolanaTokenMarket) => void;
  onToggleWatchlist: (mint: string) => void;
}

interface FactorBreakdown {
  key: 'liquidity' | 'rugpull' | 'concentration';
  label: string;
  weightPct: number;
  riskScore: number;
  statusLabel: 'Risiko Rendah' | 'Risiko Sedang' | 'Risiko Tinggi';
  headlineMetric: string;
  findings: string[];
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getRiskTier(riskScore: number): {
  label: 'Risiko Rendah' | 'Risiko Sedang' | 'Risiko Tinggi';
  textClass: string;
  barClass: string;
  borderClass: string;
  bgClass: string;
} {
  if (riskScore <= 34) {
    return {
      label: 'Risiko Rendah',
      textClass: 'text-[#2DE2B1]',
      barClass: 'bg-[#2DE2B1]',
      borderClass: 'border-[#2DE2B1]/35',
      bgClass: 'bg-[#2DE2B1]/10',
    };
  }
  if (riskScore <= 64) {
    return {
      label: 'Risiko Sedang',
      textClass: 'text-amber-300',
      barClass: 'bg-amber-400',
      borderClass: 'border-amber-500/35',
      bgClass: 'bg-amber-500/10',
    };
  }
  return {
    label: 'Risiko Tinggi',
    textClass: 'text-rose-400',
    barClass: 'bg-rose-500',
    borderClass: 'border-rose-500/40',
    bgClass: 'bg-rose-500/10',
  };
}

function formatAgeText(pairCreatedAt?: number): string {
  if (!pairCreatedAt || !Number.isFinite(pairCreatedAt)) return 'Usia pool belum tercatat';
  const diffMin = Math.max(1, Math.round((Date.now() - pairCreatedAt) / 60_000));
  if (diffMin < 60) return `${diffMin} menit`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.floor(hours / 24);
  return `${days} hari`;
}

export const TokenRiskAssessmentModal: React.FC<TokenRiskAssessmentModalProps> = ({
  token,
  initialRiskHint,
  initialWhales,
  isWatched,
  onClose,
  onOpenChart,
  onAnalyzeSentiment,
  onToggleWatchlist,
}) => {
  const [mintAudit, setMintAudit] = useState<MintAuditPayload | null>(null);
  const [antiRugCandidate, setAntiRugCandidate] = useState<AntiRugAuditCandidate | null>(null);
  const [whales, setWhales] = useState<TokenTopWhaleHolder[]>(initialWhales ?? []);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    setWhales(initialWhales ?? []);
  }, [token?.mint, initialWhales]);

  useEffect(() => {
    if (!token) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [token, onClose]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    const chainId = getPumpFunChainMeta(token.chainId, token.mint).id;
    const isSolana = chainId === 'solana';

    setLoadingAudit(true);
    setAuditError(null);
    setMintAudit(null);
    setAntiRugCandidate(null);

    const runAudits = async () => {
      const whaleParams = new URLSearchParams();
      if (token.pairAddress) whaleParams.set('pairAddress', token.pairAddress);
      if (token.priceUsd > 0) whaleParams.set('priceUsd', String(token.priceUsd));
      if (chainId) whaleParams.set('chain', String(chainId));

      const tasks: Promise<void>[] = [
        fetch(`/api/solana/mint-audit/${encodeURIComponent(token.mint)}`, {
          signal,
          headers: { Accept: 'application/json' },
        })
          .then(async (res) => {
            if (!res.ok) return;
            const data = (await res.json()) as MintAuditPayload;
            if (!signal.aborted && data?.mint) {
              setMintAudit(data);
            }
          })
          .catch(() => {
            // Non-blocking fallback to token metrics
          }),
        fetch(
          `/api/solana/token/${encodeURIComponent(token.mint)}/top-whales?${whaleParams.toString()}`,
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        )
          .then(async (res) => {
            if (!res.ok) return;
            const data = (await res.json()) as TokenTopWhalesResponse;
            if (!signal.aborted && Array.isArray(data?.whales) && data.whales.length > 0) {
              setWhales(data.whales);
            }
          })
          .catch(() => {
            // Keep initialWhales if lookup fails
          }),
      ];

      if (isSolana) {
        tasks.push(
          fetch(`/api/solana/antirug-inspect/${encodeURIComponent(token.mint)}`, {
            signal,
            headers: { Accept: 'application/json' },
          })
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json()) as { candidate?: AntiRugAuditCandidate };
              if (!signal.aborted && data?.candidate) {
                setAntiRugCandidate(data.candidate);
              }
            })
            .catch(() => {
              // Non-blocking fallback
            })
        );
      }

      try {
        await Promise.allSettled(tasks);
      } catch (err) {
        if (!signal.aborted) {
          setAuditError(
            err instanceof Error ? err.message : 'Sebagian data audit on-chain tidak tersedia.'
          );
        }
      } finally {
        if (!signal.aborted) {
          setLoadingAudit(false);
        }
      }
    };

    void runAudits();
    return () => controller.abort();
  }, [token, refreshTick]);

  const assessment = useMemo(() => {
    if (!token) return null;

    const liq = Math.max(0, Number(token.liquidityUsd) || 0);
    const mcap = Math.max(0, Number(token.marketCap || token.fdv) || 0);
    const vol24h = Math.max(0, Number(token.volume24h) || 0);
    const mcapToLiq = liq > 0 && mcap > 0 ? mcap / liq : 0;
    const turnover = liq > 0 ? vol24h / liq : 0;

    // 1. Liquidity Risk (35% weight) — higher score = higher risk
    let liqRisk = 18;
    const liqFindings: string[] = [];
    if (liq < 10_000) {
      liqRisk = 88;
      liqFindings.push(`Likuiditas sangat tipis (${formatCompactUsd(liq)}), slippage mudah ekstrem.`);
    } else if (liq < 30_000) {
      liqRisk = 66;
      liqFindings.push(`Likuiditas rendah (${formatCompactUsd(liq)}), rentan guncangan order besar.`);
    } else if (liq < 100_000) {
      liqRisk = 40;
      liqFindings.push(`Likuiditas moderat (${formatCompactUsd(liq)}), cukup untuk ukuran posisi wajar.`);
    } else if (liq < 500_000) {
      liqRisk = 22;
      liqFindings.push(`Likuiditas solid (${formatCompactUsd(liq)}) mendukung keluar-masuk lebih stabil.`);
    } else {
      liqRisk = 12;
      liqFindings.push(`Likuiditas dalam (${formatCompactUsd(liq)}) meredam risiko manipulasi tipis.`);
    }

    if (mcapToLiq > 25) {
      liqRisk += 14;
      liqFindings.push(`Rasio MCap/Likuiditas tinggi (${mcapToLiq.toFixed(1)}x), cadangan LP relatif tipis.`);
    } else if (mcapToLiq > 10) {
      liqRisk += 6;
      liqFindings.push(`Rasio MCap/Likuiditas ${mcapToLiq.toFixed(1)}x perlu diperhatikan saat exit.`);
    } else if (mcapToLiq > 0) {
      liqFindings.push(`Rasio MCap/Likuiditas sehat (${mcapToLiq.toFixed(1)}x).`);
    }

    if (liq > 0 && turnover < 0.25) {
      liqRisk += 5;
      liqFindings.push(`Perputaran volume 24j rendah (${turnover.toFixed(2)}x LP).`);
    } else if (turnover >= 1.5) {
      liqFindings.push(`Perputaran volume 24j aktif (${turnover.toFixed(1)}x LP).`);
    }
    liqRisk = clampScore(liqRisk);

    // 2. Rugpull History & Contract Authority Risk (40% weight)
    let rugRisk = 22;
    const rugFindings: string[] = [];

    const mintRenounced =
      antiRugCandidate?.mintAuthorityRenounced ?? mintAudit?.mintAuthorityRenounced ?? null;
    const freezeDisabled =
      antiRugCandidate?.freezeAuthorityDisabled ?? mintAudit?.freezeAuthorityDisabled ?? null;

    if (mintRenounced === false) {
      rugRisk += 36;
      rugFindings.push('Mint Authority masih aktif — suplai token dapat dicetak ulang oleh pemegang otoritas.');
    } else if (mintRenounced === true) {
      rugFindings.push('Mint Authority dilepas/nonaktif (tidak bisa mint token baru).');
    }

    if (freezeDisabled === false) {
      rugRisk += 28;
      rugFindings.push('Freeze Authority aktif — alamat holder berpotensi dibekukan.');
    } else if (freezeDisabled === true) {
      rugFindings.push('Freeze Authority nonaktif (saldo holder tidak bisa dibekukan).');
    }

    if (antiRugCandidate?.devDumpDetected) {
      rugRisk += 32;
      rugFindings.push(
        antiRugCandidate.dumpWarningReason ||
          'Terdeteksi pola dev/whale dump signifikan pada transaksi terbaru.'
      );
    }

    if (token.buyRatio1h < 38) {
      rugRisk += 15;
      rugFindings.push(`Tekanan jual 1j dominan (${(100 - token.buyRatio1h).toFixed(0)}% sell vs ${token.buyRatio1h.toFixed(0)}% buy).`);
    } else {
      rugFindings.push(`Aliran beli 1j ${token.buyRatio1h.toFixed(0)}% dengan rasio lonjakan ${token.volumeSpikeRatio.toFixed(1)}x.`);
    }

    if (token.pairCreatedAt) {
      const ageHours = (Date.now() - token.pairCreatedAt) / 3_600_000;
      if (ageHours < 6) {
        rugRisk += 14;
        rugFindings.push(`Pool masih sangat baru (${formatAgeText(token.pairCreatedAt)}), historis rug belum teruji lama.`);
      } else {
        rugFindings.push(`Umur pool tercatat ${formatAgeText(token.pairCreatedAt)}.`);
      }
    }

    // Blend baseline safety hint if no live antiRug candidate yet
    const hintSafety =
      antiRugCandidate?.rugSafetyScore ??
      initialRiskHint?.score ??
      (typeof token.safetyScore === 'number' ? token.safetyScore : null);
    if (hintSafety !== null) {
      const impliedRisk = clampScore(100 - hintSafety);
      rugRisk = clampScore(rugRisk * 0.65 + impliedRisk * 0.35);
    }
    const extraReasons = [
      ...(antiRugCandidate?.safetyChecks ?? []),
      ...(initialRiskHint?.reasons ?? []),
      ...(token.riskReasons ?? []),
    ];
    for (const reason of extraReasons) {
      const cleaned = reason.trim();
      if (cleaned && !rugFindings.some((f) => f.toLowerCase().includes(cleaned.toLowerCase().slice(0, 18)))) {
        rugFindings.push(cleaned);
      }
      if (rugFindings.length >= 4) break;
    }
    rugRisk = clampScore(rugRisk);

    // 3. Holder Concentration Risk (25% weight)
    let concentrationRisk = 28;
    const concFindings: string[] = [];
    const totalTrackedWhaleUsd = whales.reduce((sum, w) => sum + (Number(w.holdingUsd) || 0), 0);
    const derivedTopWhalePct =
      mcap > 0 && totalTrackedWhaleUsd > 0
        ? Math.min(100, (totalTrackedWhaleUsd / mcap) * 100)
        : null;
    const top10Pct =
      typeof antiRugCandidate?.top10HoldersPct === 'number'
        ? antiRugCandidate.top10HoldersPct
        : derivedTopWhalePct;

    if (top10Pct !== null && Number.isFinite(top10Pct)) {
      if (top10Pct >= 55) {
        concentrationRisk = 86;
        concFindings.push(`Konsentrasi tinggi: top holder/whale menguasai ~${top10Pct.toFixed(1)}% suplai/MCap.`);
      } else if (top10Pct >= 35) {
        concentrationRisk = 58;
        concFindings.push(`Konsentrasi sedang-tinggi (~${top10Pct.toFixed(1)}% dipegang dompet besar).`);
      } else if (top10Pct >= 20) {
        concentrationRisk = 34;
        concFindings.push(`Distribusi cukup seimbang (~${top10Pct.toFixed(1)}% pada dompet teratas).`);
      } else {
        concentrationRisk = 16;
        concFindings.push(`Distribusi holder sehat (~${top10Pct.toFixed(1)}% pada dompet teratas).`);
      }
    } else if (whales.length >= 3) {
      concentrationRisk = 36;
      concFindings.push(`${whales.length} dompet whale aktif terlacak di pool ini.`);
    } else if (whales.length > 0) {
      concentrationRisk = 44;
      concFindings.push(`${whales.length} dompet besar terlacak dengan total nilai ${formatCompactUsd(totalTrackedWhaleUsd)}.`);
    } else {
      concentrationRisk = 48;
      concFindings.push('Data distribusi top-10 holder on-chain terbatas; pantau ukuran transaksi masuk.');
    }

    const whaleWithBiggestHold = whales[0];
    if (whaleWithBiggestHold && whaleWithBiggestHold.holdingUsd > 0) {
      concFindings.push(
        `Holder teratas ${shortenAddress(whaleWithBiggestHold.walletAddress, 4)} memegang ${formatCompactUsd(whaleWithBiggestHold.holdingUsd)}.`
      );
    }
    concentrationRisk = clampScore(concentrationRisk);

    // Weighted Composite Risk Score (0 = safest, 100 = highest risk)
    const compositeRiskScore = clampScore(
      liqRisk * 0.35 + rugRisk * 0.4 + concentrationRisk * 0.25
    );
    const safetyEquivalentScore = clampScore(100 - compositeRiskScore);

    const factors: FactorBreakdown[] = [
      {
        key: 'liquidity',
        label: 'Likuiditas & Kedalaman Pool',
        weightPct: 35,
        riskScore: liqRisk,
        statusLabel: getRiskTier(liqRisk).label,
        headlineMetric: formatCompactUsd(liq),
        findings: liqFindings.slice(0, 3),
      },
      {
        key: 'rugpull',
        label: 'Riwayat Rugpull & Otoritas Kontrak',
        weightPct: 40,
        riskScore: rugRisk,
        statusLabel: getRiskTier(rugRisk).label,
        headlineMetric:
          mintRenounced === false
            ? 'Mint Aktif'
            : freezeDisabled === false
            ? 'Freeze Aktif'
            : antiRugCandidate?.devDumpDetected
            ? 'Dump Terdeteksi'
            : 'Kontrak Bersih',
        findings: rugFindings.slice(0, 3),
      },
      {
        key: 'concentration',
        label: 'Konsentrasi Holder & Whale',
        weightPct: 25,
        riskScore: concentrationRisk,
        statusLabel: getRiskTier(concentrationRisk).label,
        headlineMetric: top10Pct !== null ? `${top10Pct.toFixed(1)}% Top` : `${whales.length} Whale`,
        findings: concFindings.slice(0, 3),
      },
    ];

    return {
      compositeRiskScore,
      safetyEquivalentScore,
      tier: getRiskTier(compositeRiskScore),
      factors,
      mintRenounced,
      freezeDisabled,
      top10Pct,
      mcap,
      liq,
    };
  }, [token, antiRugCandidate, mintAudit, whales, initialRiskHint]);

  if (!token || !assessment) return null;

  const chainMeta = getPumpFunChainMeta(token.chainId, token.mint);
  const tradeUrl = buildChainDexTradeUrl({
    action: 'buy',
    mint: token.mint,
    pairAddress: token.pairAddress,
    chainId: token.chainId,
    dexUrl: token.url,
  });
  const dexLabel = getChainDexLabel(token.chainId, token.mint);
  const explorerLabel = getChainExplorerLabel(token.chainId, token.mint);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] text-[#F2F6FC] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 bg-[#0B1220] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            {token.logoUri ? (
              <img
                src={token.logoUri}
                alt={token.symbol}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-full bg-slate-800 object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200">
                {token.symbol.slice(0, 3)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="risk-modal-title"
                  className="font-display text-base sm:text-lg font-bold text-slate-50 truncate"
                >
                  Penilaian Risiko · {token.symbol}
                </h2>
                <span className="font-mono text-[11px] text-slate-400">
                  {chainMeta.label} · {token.dexId}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400 truncate tabular-nums">
                {token.name} · {shortenAddress(token.mint, 6)} · {formatPrice(token.priceUsd)} (
                <span className={token.priceChange1h >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'}>
                  {formatSignedPct(token.priceChange1h)} 1j
                </span>
                )
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRefreshTick((prev) => prev + 1)}
              disabled={loadingAudit}
              title="Segarkan audit risiko on-chain"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Audit Ulang</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup penilaian risiko"
              className="rounded-md border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-5">
          {auditError && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {auditError}
            </div>
          )}

          {/* Composite Score Banner */}
          <div className="rounded-xl border border-slate-800 bg-[#10192B] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-400">
                  Skor Risiko Komposit (Likuiditas 35% · Rugpull &amp; Kontrak 40% · Konsentrasi 25%)
                </p>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span
                    className={`font-mono text-3xl font-bold tabular-nums ${assessment.tier.textClass}`}
                  >
                    {assessment.compositeRiskScore}
                    <span className="text-base font-normal text-slate-500"> / 100</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${assessment.tier.textClass}`}
                  >
                    {assessment.compositeRiskScore <= 34 ? (
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                    ) : assessment.compositeRiskScore <= 64 ? (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                    )}
                    <span>{assessment.tier.label}</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    Keamanan {assessment.safetyEquivalentScore}/100
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-3 sm:border-t-0 sm:pt-0 font-mono text-xs tabular-nums">
                <div>
                  <span className="block text-[11px] text-slate-400">Likuiditas</span>
                  <strong className="text-slate-100">{formatCompactUsd(assessment.liq)}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Market Cap</span>
                  <strong className="text-slate-100">
                    {assessment.mcap > 0 ? formatCompactUsd(assessment.mcap) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Top Holder</span>
                  <strong className="text-slate-100">
                    {assessment.top10Pct !== null ? `${assessment.top10Pct.toFixed(1)}%` : `${whales.length} Whale`}
                  </strong>
                </div>
              </div>
            </div>

            {/* Composite Gauge Bar */}
            <div className="space-y-1">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${assessment.tier.barClass}`}
                  style={{ width: `${Math.max(4, assessment.compositeRiskScore)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                <span>0 · Sangat Aman</span>
                <span>35 · Waspada</span>
                <span>65+ · Risiko Tinggi</span>
              </div>
            </div>
          </div>

          {/* 3-Pillar Risk Breakdown */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {assessment.factors.map((factor) => {
              const tier = getRiskTier(factor.riskScore);
              const Icon =
                factor.key === 'liquidity'
                  ? Droplets
                  : factor.key === 'rugpull'
                  ? ShieldAlert
                  : Users;
              return (
                <div
                  key={factor.key}
                  className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                        <Icon className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                        <span className="truncate">{factor.label}</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                        Bobot {factor.weightPct}% · {factor.headlineMetric}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <span className={`text-sm font-bold ${tier.textClass}`}>
                        {factor.riskScore}
                      </span>
                      <span className="text-[10px] text-slate-500">/100</span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-300 ${tier.barClass}`}
                      style={{ width: `${Math.max(5, factor.riskScore)}%` }}
                    />
                  </div>

                  <p className={`text-[11px] font-semibold ${tier.textClass}`}>{tier.label}</p>

                  <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                    {factor.findings.map((finding, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1 w-1 rounded-full bg-slate-500 shrink-0" />
                        <span>{finding}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Contract Authorities Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                {assessment.mintRenounced === false ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2DE2B1]" />
                )}
                <span className="text-slate-400">Mint Authority:</span>
                <strong
                  className={
                    assessment.mintRenounced === false ? 'text-rose-300' : 'text-[#2DE2B1]'
                  }
                >
                  {loadingAudit && assessment.mintRenounced === null
                    ? 'Memeriksa...'
                    : assessment.mintRenounced === false
                    ? 'Masih Aktif'
                    : 'Dilepas / Aman'}
                </strong>
              </span>
              <span className="text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                {assessment.freezeDisabled === false ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2DE2B1]" />
                )}
                <span className="text-slate-400">Freeze Authority:</span>
                <strong
                  className={
                    assessment.freezeDisabled === false ? 'text-rose-300' : 'text-[#2DE2B1]'
                  }
                >
                  {loadingAudit && assessment.freezeDisabled === null
                    ? 'Memeriksa...'
                    : assessment.freezeDisabled === false
                    ? 'Aktif (Waspada)'
                    : 'Nonaktif / Aman'}
                </strong>
              </span>
            </div>

            <a
              href={buildChainExplorerAccountUrl(token.mint, token.chainId as PumpFunChainId, token.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              <span>Cek di {explorerLabel}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {/* Holder / Top Whale Concentration Table */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1220] overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
              <h3 className="text-xs font-semibold text-slate-100">
                Konsentrasi Dompet Teratas &amp; Whale Pool
              </h3>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {loadingAudit && whales.length === 0
                  ? 'Memindai holder...'
                  : `${whales.length} dompet terlacak`}
              </span>
            </div>

            {whales.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-slate-400">
                {loadingAudit
                  ? 'Mengambil data top whale dan konsentrasi holder on-chain...'
                  : 'Belum ada snapshot top holder khusus yang tercatat di pool ini.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                      <th className="px-3.5 py-2">Wallet</th>
                      <th className="px-3 py-2 text-right">Nilai Hold</th>
                      <th className="px-3 py-2 text-right">Est. Porsi MCap</th>
                      <th className="px-3 py-2 text-right">Avg Beli / PnL</th>
                      <th className="px-3.5 py-2 text-right">Explorer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                    {whales.slice(0, 6).map((w) => {
                      const sharePct =
                        assessment.mcap > 0 && w.holdingUsd > 0
                          ? (w.holdingUsd / assessment.mcap) * 100
                          : null;
                      const pnlPct =
                        w.avgBuyPriceUsd && w.avgBuyPriceUsd > 0 && token.priceUsd > 0
                          ? ((token.priceUsd - w.avgBuyPriceUsd) / w.avgBuyPriceUsd) * 100
                          : null;
                      return (
                        <tr key={w.walletAddress} className="hover:bg-slate-800/35">
                          <td className="px-3.5 py-2 text-slate-200">
                            {shortenAddress(w.walletAddress, 5)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-100">
                            {w.holdingUsd > 0 ? formatCompactUsd(w.holdingUsd) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-300">
                            {sharePct !== null ? `${Math.min(100, sharePct).toFixed(2)}%` : '—'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {w.avgBuyPriceUsd ? (
                              <span>
                                <span className="text-slate-300">
                                  {formatPrice(w.avgBuyPriceUsd)}
                                </span>{' '}
                                {pnlPct !== null && (
                                  <span
                                    className={
                                      pnlPct >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                                    }
                                  >
                                    ({formatSignedPct(pnlPct)})
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-slate-500">
                                Beli {formatCompactUsd(w.totalBoughtUsd)}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2 text-right">
                            <a
                              href={buildChainExplorerAccountUrl(
                                w.walletAddress,
                                token.chainId as PumpFunChainId
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
                            >
                              <span>Lihat</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800 bg-[#0B1220] px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleWatchlist(token.mint)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isWatched
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" fill={isWatched ? 'currentColor' : 'none'} />
              <span>{isWatched ? 'Di Watchlist' : 'Watchlist'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onAnalyzeSentiment(token);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Analisa Sentimen</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenChart(token);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Buka Chart</span>
            </button>
            <a
              href={tradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2DE2B1]/45 bg-[#2DE2B1]/15 px-3.5 py-1.5 text-xs font-semibold text-[#2DE2B1] hover:bg-[#2DE2B1]/25 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Beli / Swap ({dexLabel})</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
