import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ExternalLink,
  GitBranch,
  Maximize2,
  Network,
  Plus,
  RotateCcw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  WhaleAutoBehaviorTag,
  WhaleClusterGraphEdge,
  WhaleClusterGraphNode,
  WhaleDetectedEntityCluster,
  WhaleFundingClusterGraphResponse,
  WhaleWalletClusterTraceResponse,
} from '../types/solana';
import {
  formatCompactUsd,
  getChainExplorerLabel,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhaleClusterNodeGraphProps {
  graphData?: WhaleFundingClusterGraphResponse | null;
  traceData?: WhaleWalletClusterTraceResponse | null;
  chainId?: string;
  followedAddresses?: Set<string>;
  onSelectTraceAddress?: (address: string, chainId?: string) => void;
  onFollowAddress?: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
  }) => void;
  title?: string;
  subtitle?: string;
}

interface PositionedNode extends WhaleClusterGraphNode {
  x: number;
  y: number;
  layer: 0 | 1 | 2;
}

const SVG_W = 920;
const SVG_H = 440;

function getAutoTagChipClass(tag: WhaleAutoBehaviorTag): string {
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
}

function getNodeFillStroke(node: WhaleClusterGraphNode): {
  fill: string;
  stroke: string;
  badgeText: string;
} {
  if (node.clusterColor && (node.role === 'shared_cluster_member' || node.role === 'funding_source')) {
    return {
      fill: '#0F1623',
      stroke: node.clusterColor,
      badgeText: node.role === 'funding_source' ? 'FUND SOURCE' : 'SAME CLUSTER',
    };
  }
  switch (node.role) {
    case 'funding_source':
      return { fill: '#0F1623', stroke: '#f59e0b', badgeText: 'FUNDER' };
    case 'exchange':
      return { fill: '#0F1623', stroke: '#eab308', badgeText: 'CEX' };
    case 'bridge':
      return { fill: '#0F1623', stroke: '#94a3b8', badgeText: 'BRIDGE' };
    case 'vault_or_child':
      return { fill: '#0F1623', stroke: '#818cf8', badgeText: 'VAULT / CHILD' };
    case 'shared_cluster_member':
      return { fill: '#0F1623', stroke: '#22d3ee', badgeText: 'CLUSTER' };
    default:
      return {
        fill: node.isTarget ? '#0c1d2e' : '#0F1623',
        stroke: node.isTarget ? '#34d399' : '#38bdf8',
        badgeText: node.isTarget ? 'WHALE' : 'NODE',
      };
  }
}

function getEdgeVisualStyle(edge: WhaleClusterGraphEdge): {
  stroke: string;
  dash?: string;
  width: number;
} {
  switch (edge.kind) {
    case 'shared_funding_link':
      return { stroke: '#22d3ee', width: 2.4 };
    case 'funding_transfer':
      return { stroke: '#34d399', width: 1.8 };
    case 'asset_sweep':
      return { stroke: '#818cf8', width: 2 };
    case 'exchange_flow':
      return { stroke: '#eab308', dash: '5 3', width: 1.6 };
    case 'bridge_transit':
      return { stroke: '#94a3b8', dash: '4 4', width: 1.5 };
    default:
      return { stroke: '#475569', width: 1.4 };
  }
}

function convertTraceToGraph(
  trace: WhaleWalletClusterTraceResponse
): {
  nodes: WhaleClusterGraphNode[];
  edges: WhaleClusterGraphEdge[];
  clusters: WhaleDetectedEntityCluster[];
  summary: string;
} {
  const nodes: WhaleClusterGraphNode[] = [
    {
      id: trace.address,
      address: trace.address,
      shortAddress: shortenAddress(trace.address, 5),
      label: trace.entityLabel || trace.walletRoleLabel,
      role: 'pool_whale',
      entityCategory: trace.entityCategory,
      autoBehaviorTags: trace.autoBehaviorTags,
      clusterId: trace.linkedWallets.length > 0 ? 'trace-cluster-1' : null,
      clusterColor: '#22d3ee',
      nativeBalance: trace.nativeBalance,
      nativeSymbol: trace.nativeSymbol,
      txCount: trace.scannedTxCount,
      explorerUrl: trace.explorerUrl,
      isTarget: true,
    },
  ];

  const edges: WhaleClusterGraphEdge[] = [];
  const memberAddresses: string[] = [trace.address];

  for (const lw of trace.linkedWallets) {
    const isParent = lw.relationship === 'funding_parent' || lw.relationship === 'asset_source';
    const isExchange = lw.relationship === 'exchange_counterparty' || lw.entityCategory === 'exchange';
    const isBridge = lw.relationship === 'bridge_relay' || lw.entityCategory === 'bridge';
    const isSameOwner = !isExchange && !isBridge && lw.confidencePct >= 70;
    if (isSameOwner) memberAddresses.push(lw.address);

    nodes.push({
      id: lw.address,
      address: lw.address,
      shortAddress: shortenAddress(lw.address, 5),
      label: lw.entityLabel || lw.relationshipLabel,
      role: isExchange
        ? 'exchange'
        : isBridge
        ? 'bridge'
        : isParent
        ? 'funding_source'
        : 'vault_or_child',
      entityCategory: lw.entityCategory,
      clusterId: isSameOwner ? 'trace-cluster-1' : null,
      clusterColor: isSameOwner ? '#22d3ee' : null,
      nativeBalance: lw.nativeBalance,
      nativeSymbol: lw.nativeSymbol,
      txCount: lw.transferCount,
      explorerUrl: lw.explorerUrl,
    });

    edges.push({
      id: `trace:${lw.relationship}:${lw.address}`,
      source: isParent ? lw.address : trace.address,
      target: isParent ? trace.address : lw.address,
      kind: isExchange
        ? 'exchange_flow'
        : isBridge
        ? 'bridge_transit'
        : lw.relationship === 'funding_parent'
        ? 'shared_funding_link'
        : lw.relationship === 'asset_sweep_destination'
        ? 'asset_sweep'
        : 'funding_transfer',
      label: lw.relationshipLabel,
      amountLabel:
        lw.totalSolOrNativeMoved > 0
          ? `${lw.totalSolOrNativeMoved} ${lw.nativeSymbol}`
          : `${lw.transferCount}x tx`,
      txCount: lw.transferCount,
      confidencePct: lw.confidencePct,
      isSameEntityLink: isSameOwner,
      sampleTxExplorerUrl: lw.sampleTxExplorerUrl,
    });
  }

  const clusters: WhaleDetectedEntityCluster[] =
    memberAddresses.length >= 2
      ? [
          {
            clusterId: 'trace-cluster-1',
            funderAddress: trace.address,
            funderLabel: 'Investigated Wallet Cluster',
            clusterKind: 'direct_transfer_ring',
            confidencePct: trace.confidencePct,
            memberAddresses,
            totalFundingNative: trace.linkedWallets.reduce(
              (s, l) => s + (l.totalSolOrNativeMoved || 0),
              0
            ),
            nativeSymbol: trace.nativeSymbol,
            evidenceSummary: trace.ownerClusterSummary,
          },
        ]
      : [];

  return {
    nodes,
    edges,
    clusters,
    summary: trace.ownerClusterSummary,
  };
}

export const WhaleClusterNodeGraph: React.FC<WhaleClusterNodeGraphProps> = ({
  graphData,
  traceData,
  chainId = 'solana',
  followedAddresses,
  onSelectTraceAddress,
  onFollowAddress,
  title = 'Wallet Relationship & Funding Cluster Map',
  subtitle,
}) => {
  const normalized = useMemo(() => {
    if (graphData) {
      return {
        nodes: graphData.nodes,
        edges: graphData.edges,
        clusters: graphData.clusters,
        summary: graphData.summary,
        chainId: graphData.chainId || chainId,
      };
    }
    if (traceData) {
      const converted = convertTraceToGraph(traceData);
      return {
        ...converted,
        chainId: traceData.chainId || chainId,
      };
    }
    return null;
  }, [graphData, traceData, chainId]);

  const initialPositions = useMemo(() => {
    if (!normalized) return new Map<string, PositionedNode>();
    const map = new Map<string, PositionedNode>();

    const topLayer = normalized.nodes.filter(
      (n) => n.role === 'funding_source' || (n.role === 'exchange' && !normalized.edges.some((e) => e.target === n.id && e.kind === 'exchange_flow'))
    );
    const bottomLayer = normalized.nodes.filter(
      (n) =>
        n.role === 'vault_or_child' ||
        n.role === 'bridge' ||
        (n.role === 'exchange' && !topLayer.some((t) => t.id === n.id))
    );
    const middleLayer = normalized.nodes
      .filter(
        (n) =>
          !topLayer.some((t) => t.id === n.id) &&
          !bottomLayer.some((b) => b.id === n.id)
      )
      .sort((a, b) => {
        const ca = a.clusterId || 'zzz';
        const cb = b.clusterId || 'zzz';
        return ca.localeCompare(cb) || (b.netUsd ?? 0) - (a.netUsd ?? 0);
      });

    const placeRow = (items: WhaleClusterGraphNode[], y: number, layer: 0 | 1 | 2) => {
      const count = items.length;
      if (count === 0) return;
      const padX = Math.max(85, Math.min(130, 820 / Math.max(2, count + 1)));
      const usableW = SVG_W - padX * 2;
      items.forEach((item, idx) => {
        const x =
          count === 1
            ? SVG_W / 2
            : padX + (usableW * idx) / Math.max(1, count - 1);
        const staggerY = count >= 6 ? (idx % 2 === 0 ? -16 : 16) : 0;
        map.set(item.id, {
          ...item,
          x: Math.round(x),
          y: Math.round(y + staggerY),
          layer,
        });
      });
    };

    placeRow(topLayer, 82, 0);
    placeRow(middleLayer, topLayer.length > 0 ? 225 : 165, 1);
    placeRow(bottomLayer, topLayer.length > 0 ? 364 : 330, 2);

    return map;
  }, [normalized]);

  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const draggingNodeRef = useRef<string | null>(null);
  const panningRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setDragOverrides({});
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (normalized?.nodes.length) {
      const preferred =
        normalized.nodes.find((n) => n.role === 'shared_cluster_member') ??
        normalized.nodes.find((n) => n.isTarget) ??
        normalized.nodes[0];
      setSelectedNodeId(preferred?.id ?? null);
    } else {
      setSelectedNodeId(null);
    }
  }, [normalized]);

  const positionedNodes = useMemo(() => {
    const out: PositionedNode[] = [];
    for (const [id, base] of initialPositions.entries()) {
      const ov = dragOverrides[id];
      out.push(ov ? { ...base, x: ov.x, y: ov.y } : base);
    }
    return out;
  }, [initialPositions, dragOverrides]);

  const nodeById = useMemo(
    () => new Map(positionedNodes.map((n) => [n.id, n])),
    [positionedNodes]
  );

  // Compute Cluster Hull Bounding Rects for shared_cluster groups with >= 2 visible nodes
  const clusterBoxes = useMemo(() => {
    if (!normalized) return [];
    const boxes: Array<{
      cluster: WhaleDetectedEntityCluster;
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
    }> = [];

    for (const cl of normalized.clusters) {
      const memberNodes = cl.memberAddresses
        .map((addr) => nodeById.get(addr))
        .filter((n): n is PositionedNode => Boolean(n));
      if (memberNodes.length < 2) continue;
      const xs = memberNodes.map((n) => n.x);
      const ys = memberNodes.map((n) => n.y);
      const minX = Math.min(...xs) - 56;
      const maxX = Math.max(...xs) + 56;
      const minY = Math.min(...ys) - 36;
      const maxY = Math.max(...ys) + 36;
      const firstColored = memberNodes.find((n) => n.clusterColor)?.clusterColor;
      boxes.push({
        cluster: cl,
        x: minX,
        y: minY,
        w: Math.max(120, maxX - minX),
        h: Math.max(72, maxY - minY),
        color:
          firstColored ||
          (cl.clusterKind === 'same_cex_funder' ? '#eab308' : '#22d3ee'),
      });
    }
    return boxes;
  }, [normalized, nodeById]);

  const activeFocusId = hoveredNodeId || selectedNodeId;
  const connectedIds = useMemo(() => {
    if (!activeFocusId || !normalized) return null;
    const set = new Set<string>([activeFocusId]);
    for (const e of normalized.edges) {
      if (e.source === activeFocusId) set.add(e.target);
      if (e.target === activeFocusId) set.add(e.source);
    }
    return set;
  }, [activeFocusId, normalized]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;
  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode || !normalized) return [];
    return normalized.edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [selectedNode, normalized]);

  if (!normalized || normalized.nodes.length === 0) {
    return null;
  }

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const viewW = SVG_W / zoom;
    const viewH = SVG_H / zoom;
    const minX = SVG_W / 2 - viewW / 2 - pan.x;
    const minY = SVG_H / 2 - viewH / 2 - pan.y;
    const x = minX + ((clientX - rect.left) / Math.max(1, rect.width)) * viewW;
    const y = minY + ((clientY - rect.top) / Math.max(1, rect.height)) * viewH;
    return { x, y };
  };

  const viewW = SVG_W / zoom;
  const viewH = SVG_H / zoom;
  const viewBoxStr = `${(SVG_W / 2 - viewW / 2 - pan.x).toFixed(1)} ${(
    SVG_H / 2 -
    viewH / 2 -
    pan.y
  ).toFixed(1)} ${viewW.toFixed(1)} ${viewH.toFixed(1)}`;

  const privateClusterCount = normalized.clusters.filter(
    (c) => c.clusterKind !== 'same_cex_funder'
  ).length;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#090D16] overflow-hidden">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0F1623] px-4 py-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Network className="h-4 w-4 text-cyan-400 shrink-0" />
            <h5 className="font-display text-sm font-semibold text-slate-100">{title}</h5>
            <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums">
              {normalized.nodes.length} Nodes · {normalized.edges.length} Edges
            </span>
            {privateClusterCount > 0 && (
              <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 tabular-nums">
                {privateClusterCount} Shared Funding Clusters
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            {subtitle || normalized.summary}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))}
            title="Zoom In"
            className="rounded border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.25).toFixed(2))))}
            title="Zoom Out"
            className="rounded border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setDragOverrides({});
            }}
            title="Reset Position & Zoom"
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Main Split: Interactive SVG Canvas + Selected Node Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative lg:col-span-8 min-w-0 overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#070A12]">
          {/* Subtle Layer Guides */}
          <div className="pointer-events-none absolute left-3 top-2.5 flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-3 rounded-sm bg-cyan-400 inline-block" />
              Shared Funder (1 Entity)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-3 rounded-sm bg-emerald-400 inline-block" />
              Gas Funding
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-3 rounded-sm bg-indigo-400 inline-block" />
              Asset Sweep / Child
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-3 rounded-sm bg-yellow-400 inline-block" />
              CEX Flow
            </span>
          </div>

          <svg
            ref={svgRef}
            viewBox={viewBoxStr}
            className="h-[370px] sm:h-[420px] w-full select-none cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              if ((e.target as Element)?.closest?.('[data-node-id]')) return;
              panningRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
            }}
            onMouseMove={(e) => {
              if (draggingNodeRef.current) {
                const coords = clientToSvgCoords(e.clientX, e.clientY);
                const nid = draggingNodeRef.current;
                setDragOverrides((prev) => ({
                  ...prev,
                  [nid]: { x: Math.round(coords.x), y: Math.round(coords.y) },
                }));
              } else if (panningRef.current) {
                const dx = (e.clientX - panningRef.current.startX) / zoom;
                const dy = (e.clientY - panningRef.current.startY) / zoom;
                setPan({
                  x: panningRef.current.origX + dx,
                  y: panningRef.current.origY + dy,
                });
              }
            }}
            onMouseUp={() => {
              draggingNodeRef.current = null;
              panningRef.current = null;
            }}
            onMouseLeave={() => {
              draggingNodeRef.current = null;
              panningRef.current = null;
            }}
          >
            <defs>
              <pattern id="whale-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="#1e293b"
                  strokeOpacity="0.35"
                  strokeWidth="0.6"
                />
              </pattern>
              <marker
                id="arrow-cyan"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
              </marker>
              <marker
                id="arrow-emerald"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
              </marker>
              <marker
                id="arrow-indigo"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
              </marker>
              <marker
                id="arrow-yellow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#eab308" />
              </marker>
              <marker
                id="arrow-slate"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
              </marker>
            </defs>

            <rect x="-1200" y="-1200" width="3400" height="3400" fill="url(#whale-grid)" />

            {/* Shared-Funder Cluster Grouping Halos */}
            {clusterBoxes.map((box) => (
              <g key={box.cluster.clusterId}>
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={box.h}
                  rx={14}
                  fill={box.color}
                  fillOpacity={0.07}
                  stroke={box.color}
                  strokeOpacity={0.55}
                  strokeWidth={1.3}
                  strokeDasharray="6 4"
                />
                <text
                  x={box.x + 10}
                  y={box.y - 6}
                  fill={box.color}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fontWeight="600"
                >
                  {box.cluster.clusterKind === 'same_cex_funder'
                    ? `Same CEX Source · ${box.cluster.memberAddresses.length} wallets`
                    : `Same Entity · ${box.cluster.memberAddresses.length} wallets (${box.cluster.confidencePct}%)`}
                </text>
              </g>
            ))}

            {/* Directed Edges */}
            {normalized.edges.map((edge, idx) => {
              const s = nodeById.get(edge.source);
              const t = nodeById.get(edge.target);
              if (!s || !t) return null;

              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const dist = Math.max(1, Math.hypot(dx, dy));
              const padStart = 28;
              const padEnd = 30;
              const sx = s.x + (dx / dist) * padStart;
              const sy = s.y + (dy / dist) * padStart;
              const tx = t.x - (dx / dist) * padEnd;
              const ty = t.y - (dy / dist) * padEnd;

              // Slight quadratic curvature so bidirectional/parallel lines stay legible
              const nx = -dy / dist;
              const ny = dx / dist;
              const curveOffset = (idx % 2 === 0 ? 1 : -1) * Math.min(20, dist * 0.08);
              const cx = (sx + tx) / 2 + nx * curveOffset;
              const cy = (sy + ty) / 2 + ny * curveOffset;

              const st = getEdgeVisualStyle(edge);
              const markerId =
                edge.kind === 'shared_funding_link'
                  ? 'url(#arrow-cyan)'
                  : edge.kind === 'funding_transfer'
                  ? 'url(#arrow-emerald)'
                  : edge.kind === 'asset_sweep'
                  ? 'url(#arrow-indigo)'
                  : edge.kind === 'exchange_flow'
                  ? 'url(#arrow-yellow)'
                  : 'url(#arrow-slate)';

              const isRelated =
                !activeFocusId ||
                edge.source === activeFocusId ||
                edge.target === activeFocusId;

              return (
                <g key={edge.id} opacity={isRelated ? 1 : 0.22}>
                  <path
                    d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(
                      1
                    )} ${tx.toFixed(1)} ${ty.toFixed(1)}`}
                    fill="none"
                    stroke={st.stroke}
                    strokeWidth={st.width}
                    strokeDasharray={st.dash}
                    markerEnd={markerId}
                  />
                  {edge.amountLabel && isRelated && (
                    <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
                      <rect
                        x={-34}
                        y={-9}
                        width={68}
                        height={15}
                        rx={3}
                        fill="#090D16"
                        fillOpacity={0.92}
                        stroke={st.stroke}
                        strokeOpacity={0.45}
                        strokeWidth={0.7}
                      />
                      <text
                        textAnchor="middle"
                        y={2}
                        fill="#cbd5e1"
                        fontSize="8.5"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {edge.amountLabel}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Interactive Nodes */}
            {positionedNodes.map((node) => {
              const vs = getNodeFillStroke(node);
              const isSelected = selectedNodeId === node.id;
              const isDimmed = connectedIds !== null && !connectedIds.has(node.id);
              const cardW = 114;
              const cardH = 44;

              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  opacity={isDimmed ? 0.28 : 1}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    draggingNodeRef.current = node.id;
                    setSelectedNodeId(node.id);
                  }}
                >
                  {isSelected && (
                    <rect
                      x={-cardW / 2 - 4}
                      y={-cardH / 2 - 4}
                      width={cardW + 8}
                      height={cardH + 8}
                      rx={10}
                      fill="none"
                      stroke={vs.stroke}
                      strokeOpacity={0.75}
                      strokeWidth={1.5}
                    />
                  )}
                  <rect
                    x={-cardW / 2}
                    y={-cardH / 2}
                    width={cardW}
                    height={cardH}
                    rx={7}
                    fill={vs.fill}
                    stroke={vs.stroke}
                    strokeWidth={node.isTarget || isSelected ? 1.8 : 1.2}
                  />
                  <text
                    x={0}
                    y={-6}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="700"
                  >
                    {node.shortAddress}
                  </text>
                  <text
                    x={0}
                    y={8}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="8.5"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                  </text>
                  {/* Top micro role tag */}
                  <rect
                    x={-36}
                    y={-cardH / 2 - 7}
                    width={72}
                    height={12}
                    rx={3}
                    fill="#090D16"
                    stroke={vs.stroke}
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={-cardH / 2 + 1.5}
                    textAnchor="middle"
                    fill={vs.stroke}
                    fontSize="7.5"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="700"
                  >
                    {vs.badgeText}
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 px-3 py-1.5 text-[10px] text-slate-500">
            <span>Click a node for details · Drag nodes or canvas to reposition</span>
            <span translate="no" className="notranslate font-mono tabular-nums">
              Zoom {Math.round(zoom * 100)}%
            </span>
          </div>
        </div>

        {/* Right Side: Selected Node Inspector + Detected Clusters List */}
        <div className="lg:col-span-4 min-w-0 overflow-hidden flex flex-col justify-between bg-[#0F1623] p-4 space-y-4">
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                    Selected Node Inspector
                  </p>
                  <p
                    translate="no"
                    className="notranslate mt-0.5 font-mono text-xs font-bold text-slate-100 break-all"
                  >
                    {selectedNode.address}
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">{selectedNode.label}</p>
                </div>
                <Maximize2 className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              </div>

              {selectedNode.autoBehaviorTags && selectedNode.autoBehaviorTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {selectedNode.autoBehaviorTags.map((tag) => (
                    <span
                      key={tag}
                      translate="no"
                      className={`notranslate rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getAutoTagChipClass(
                        tag
                      )}`}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-[#090D16] p-2.5 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block text-[10px]">Net Pool</span>
                  <span
                    className={
                      (selectedNode.netUsd ?? 0) >= 0
                        ? 'text-emerald-400 font-semibold'
                        : 'text-red-400 font-semibold'
                    }
                  >
                    {typeof selectedNode.netUsd === 'number'
                      ? `${selectedNode.netUsd >= 0 ? '+' : '-'}${formatCompactUsd(
                          Math.abs(selectedNode.netUsd)
                        )}`
                      : 'Source / Relation'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Graph Links</span>
                  <span className="text-slate-200 font-semibold">
                    {selectedNodeEdges.length} links · {selectedNode.txCount ?? 0} tx
                  </span>
                </div>
              </div>

              {/* Connected Edges of Selected Node */}
              {selectedNodeEdges.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-400">
                    Direct Connections ({selectedNodeEdges.length}):
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
                    {selectedNodeEdges.map((ed) => {
                      const peerId = ed.source === selectedNode.id ? ed.target : ed.source;
                      const peer = nodeById.get(peerId);
                      const dir = ed.source === selectedNode.id ? '→' : '←';
                      return (
                        <div
                          key={ed.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-[#090D16] px-2.5 py-1.5 text-[10px]"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200">
                              {dir} {ed.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedNodeId(peerId)}
                              translate="no"
                              className="notranslate block font-mono text-cyan-300 hover:underline truncate max-w-full"
                            >
                              {peer?.shortAddress || shortenAddress(peerId, 5)} · {peer?.label}
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 font-mono text-slate-400">
                            {ed.amountLabel && (
                              <span translate="no" className="notranslate">
                                {ed.amountLabel}
                              </span>
                            )}
                            {ed.sampleTxExplorerUrl && (
                              <a
                                href={ed.sampleTxExplorerUrl}
                                target="_blank"
                                rel="noreferrer"
                                title="View transaction proof"
                                className="text-slate-400 hover:text-white"
                              >
                                <ArrowUpRight className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Node Actions */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {onSelectTraceAddress && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectTraceAddress(selectedNode.address, normalized.chainId)
                    }
                    className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 shrink-0"
                  >
                    <GitBranch className="h-3 w-3" />
                    <span>Trace Hops</span>
                  </button>
                )}
                {onFollowAddress && (
                  <button
                    type="button"
                    onClick={() =>
                      onFollowAddress({
                        walletAddress: selectedNode.address,
                        label: selectedNode.label,
                        chainId: normalized.chainId,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 shrink-0"
                  >
                    <Plus className="h-3 w-3" />
                    <span>
                      {followedAddresses?.has(selectedNode.address) ? 'Following ✓' : 'Follow'}
                    </span>
                  </button>
                )}
                <a
                  href={selectedNode.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  translate="no"
                  className="notranslate inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2.5 py-1 text-[11px] text-slate-300 hover:text-white shrink-0"
                >
                  <span>{getChainExplorerLabel(normalized.chainId, selectedNode.address)}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Click a node in the graph to inspect connection details.</p>
          )}

          {/* Shared-Funding Clusters Detected Summary */}
          {normalized.clusters.length > 0 && (
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                <ShieldAlert className="h-3.5 w-3.5 text-cyan-400" />
                <span>Detected Funding Clusters ({normalized.clusters.length})</span>
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {normalized.clusters.map((cl) => (
                  <div
                    key={cl.clusterId}
                    className="rounded border border-slate-800 bg-[#090D16] p-2 text-[11px] space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`font-semibold ${
                          cl.clusterKind === 'same_cex_funder'
                            ? 'text-yellow-300'
                            : 'text-cyan-300'
                        }`}
                      >
                        {cl.funderLabel}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {cl.confidencePct}% · {cl.memberAddresses.length} wallets
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      {cl.evidenceSummary}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedNodeId(cl.funderAddress)}
                      className="font-mono text-[10px] text-cyan-400 hover:underline"
                    >
                      Focus Funder {shortenAddress(cl.funderAddress, 5)} →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
