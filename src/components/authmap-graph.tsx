"use client";

import { useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useTheme } from "next-themes";
import {
  Globe,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import type { AnalyzedRoute, ScanResult } from "@/lib/scanner/types";
import { cn } from "@/lib/utils";
import { MethodBadge } from "./ui-badges";

type FilterMode = "all" | "vulnerable" | "mutating";

interface EntryNodeData extends Record<string, unknown> {
  totalRoutes: number;
  targetName: string;
}

interface GuardNodeData extends Record<string, unknown> {
  label: string;
  sublabel: string;
  variant: "auth" | "public" | "bypass";
  routeCount: number;
}

interface GroupHeaderData extends Record<string, unknown> {
  label: string;
  count: number;
}

interface RouteNodeData extends Record<string, unknown> {
  route: AnalyzedRoute;
}

function EntryNode({ data }: NodeProps<Node<EntryNodeData>>) {
  return (
    <div className="w-[215px] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3.5 shadow-md">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
          <Globe className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--text-primary)]">Public Internet</div>
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {data.totalRoutes} mapped endpoints
          </div>
        </div>
      </div>
      <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)] truncate">
        Client → {data.targetName}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2.5 !h-2.5 !bg-slate-400 !border-2 !border-[var(--bg-surface)]"
      />
    </div>
  );
}

function GuardNode({ data }: NodeProps<Node<GuardNodeData>>) {
  const isBypass = data.variant === "bypass";
  const isPublic = data.variant === "public";
  return (
    <div
      className={cn(
        "w-[250px] rounded-2xl border px-4 py-3 shadow-sm",
        isBypass &&
          "border-rose-300 bg-rose-50/90 dark:border-rose-500/50 dark:bg-rose-950/40",
        isPublic &&
          "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90",
        !isBypass &&
          !isPublic &&
          "border-emerald-300 bg-emerald-50/90 dark:border-emerald-500/40 dark:bg-emerald-950/35"
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={cn(
          "!w-2 !h-2 !border-2 !border-[var(--bg-surface)]",
          isBypass ? "!bg-rose-500" : isPublic ? "!bg-slate-400" : "!bg-emerald-500"
        )}
      />
      <div className="flex items-start gap-2.5">
        <div
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg mt-0.5",
            isBypass && "bg-rose-500/15 text-rose-600 dark:text-rose-300",
            isPublic && "bg-slate-500/15 text-slate-600 dark:text-zinc-300",
            !isBypass && !isPublic && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
          )}
        >
          {isBypass ? (
            <ShieldOff className="h-4 w-4" />
          ) : isPublic ? (
            <Globe className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "text-xs font-semibold truncate",
              isBypass
                ? "text-rose-800 dark:text-rose-200"
                : isPublic
                  ? "text-[var(--text-primary)]"
                  : "text-emerald-900 dark:text-emerald-200"
            )}
          >
            {data.label}
          </div>
          <div
            className={cn(
              "text-[11px] truncate",
              isBypass
                ? "text-rose-600 dark:text-rose-300/80"
                : "text-[var(--text-muted)]"
            )}
          >
            {data.sublabel}
          </div>
          <div className="mt-1.5 text-[10px] font-mono text-[var(--text-muted)]">
            {data.routeCount} route{data.routeCount === 1 ? "" : "s"} connected
          </div>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className={cn(
          "!w-2 !h-2 !border-2 !border-[var(--bg-surface)]",
          isBypass ? "!bg-rose-500" : isPublic ? "!bg-slate-400" : "!bg-emerald-500"
        )}
      />
    </div>
  );
}

function GroupHeaderNode({ data }: NodeProps<Node<GroupHeaderData>>) {
  return (
    <div className="w-[310px] px-2 py-1 flex items-center justify-between border-b border-[var(--border-subtle)] pointer-events-none select-none">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        {data.label}
      </span>
      <span className="text-[10px] font-mono text-[var(--text-muted)]">{data.count}</span>
    </div>
  );
}

function RouteNode({ data }: NodeProps<Node<RouteNodeData>>) {
  const { route } = data;
  const isCritical = route.riskStatus === "critical";
  const isWarning = route.riskStatus === "warning";

  return (
    <div
      className={cn(
        "w-[310px] rounded-xl border bg-[var(--bg-surface)] px-3 py-2.5 shadow-sm transition-all hover:shadow-md cursor-pointer",
        isCritical && "border-rose-300 hover:border-rose-500 dark:border-rose-500/45 dark:hover:border-rose-400",
        isWarning && "border-amber-300 hover:border-amber-500 dark:border-amber-500/45 dark:hover:border-amber-400",
        !isCritical &&
          !isWarning &&
          "border-emerald-300/90 hover:border-emerald-500 dark:border-emerald-500/35 dark:hover:border-emerald-400"
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={cn(
          "!w-2 !h-2 !border-2 !border-[var(--bg-surface)]",
          isCritical ? "!bg-rose-500" : isWarning ? "!bg-amber-400" : "!bg-emerald-500"
        )}
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MethodBadge method={route.method} />
          <span className="font-mono text-[12px] font-medium text-[var(--text-primary)] truncate">
            {route.path}
          </span>
        </div>
        {isCritical ? (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500" />
        ) : isWarning ? (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        ) : (
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
        <span className="font-mono truncate">
          {route.file}:{route.line}
        </span>
        {route.issueCount > 0 ? (
          <span
            className={cn(
              "shrink-0 rounded-full px-1.5 py-0 font-semibold tabular-nums",
              isCritical
                ? "bg-rose-500/12 text-rose-600 dark:text-rose-300"
                : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
            )}
          >
            {route.issueCount} issue{route.issueCount === 1 ? "" : "s"}
          </span>
        ) : (
          <span className="shrink-0 text-emerald-600 dark:text-emerald-400 font-medium">
            Clean
          </span>
        )}
      </div>
    </div>
  );
}

const NODE_TYPES = {
  entryNode: EntryNode,
  guardNode: GuardNode,
  groupHeader: GroupHeaderNode,
  routeNode: RouteNode,
};

function getResourceGroup(routePath: string): string {
  const parts = routePath.split("/").filter(Boolean);
  if (parts.length === 0) return "/";
  if (parts[0] === "api" && parts.length >= 2) {
    if (/^v\d+$/i.test(parts[1]) && parts[2]) {
      return `/api/${parts[1]}/${parts[2]}`;
    }
    return `/api/${parts[1]}`;
  }
  return `/${parts[0]}`;
}

export function AuthMapGraph({
  scan,
  onSelectRoute,
}: {
  scan: ScanResult;
  onSelectRoute: (route: AnalyzedRoute) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scan.routes.filter((r) => {
      if (filterMode === "vulnerable" && r.issueCount === 0) return false;
      if (
        filterMode === "mutating" &&
        !["POST", "PUT", "PATCH", "DELETE", "ALL"].includes(r.method)
      ) {
        return false;
      }
      if (q) {
        return (
          r.path.toLowerCase().includes(q) ||
          r.method.toLowerCase().includes(q) ||
          r.file.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scan.routes, filterMode, search]);

  const { nodes, edges } = useMemo(() => {
    const resultNodes: Node[] = [];
    const resultEdges: Edge[] = [];
    const isDark = resolvedTheme === "dark";

    // Group routes by resource prefix in Column 3
    const grouped = new Map<string, AnalyzedRoute[]>();
    for (const r of filteredRoutes) {
      const grp = getResourceGroup(r.path);
      const list = grouped.get(grp) ?? [];
      list.push(r);
      grouped.set(grp, list);
    }

    const sortedGroups = Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0]));

    // Build Column 3 positions first so Column 1 & 2 center nicely vertically
    let currentY = 40;
    const routeColX = 760;
    const routeYMap = new Map<string, number>();

    for (const [groupName, routes] of sortedGroups) {
      resultNodes.push({
        id: `grp_${groupName}`,
        type: "groupHeader",
        position: { x: routeColX, y: currentY },
        draggable: false,
        selectable: false,
        data: { label: groupName, count: routes.length },
      });
      currentY += 32;

      for (const r of routes) {
        routeYMap.set(r.id, currentY);
        resultNodes.push({
          id: r.id,
          type: "routeNode",
          position: { x: routeColX, y: currentY },
          data: { route: r },
        });
        currentY += 80;
      }
      currentY += 20;
    }

    const totalHeight = Math.max(360, currentY);

    // Map each route to its primary guard bucket in Column 2
    interface GuardBucket {
      id: string;
      label: string;
      sublabel: string;
      variant: "auth" | "public" | "bypass";
      routeIds: string[];
    }

    const buckets = new Map<string, GuardBucket>();
    const getOrCreateBucket = (
      id: string,
      label: string,
      sublabel: string,
      variant: "auth" | "public" | "bypass"
    ) => {
      let b = buckets.get(id);
      if (!b) {
        b = { id, label, sublabel, variant, routeIds: [] };
        buckets.set(id, b);
      }
      return b;
    };

    for (const r of filteredRoutes) {
      if (r.authStatus === "unprotected") {
        const b = getOrCreateBucket(
          "guard_bypass",
          "Direct Unauthenticated Bypass",
          "No auth middleware or session guard",
          "bypass"
        );
        b.routeIds.push(r.id);
      } else if (r.authStatus === "public") {
        const b = r.isAuthEndpoint
          ? getOrCreateBucket(
              "guard_public_auth",
              "Public Auth Entry",
              "Login / register / password reset",
              "public"
            )
          : getOrCreateBucket(
              "guard_public_open",
              "Public Route Layer",
              "Intentionally public endpoint",
              "public"
            );
        b.routeIds.push(r.id);
      } else {
        const primaryGuard = r.globalAuthChecks[0] || r.authChecks[0] || "Auth Guard";
        const isGlobal = r.globalAuthChecks.length > 0 && r.globalAuthChecks[0] === primaryGuard;
        const b = getOrCreateBucket(
          `guard_${primaryGuard}`,
          primaryGuard,
          isGlobal ? "Global / router middleware" : "Route-level auth verification",
          "auth"
        );
        b.routeIds.push(r.id);
      }
    }

    const bucketList = Array.from(buckets.values()).sort((a, b) => {
      const rank = (v: GuardBucket["variant"]) => (v === "bypass" ? 0 : v === "auth" ? 1 : 2);
      return rank(a.variant) - rank(b.variant);
    });

    // Entry Node in Column 1
    resultNodes.push({
      id: "entry_public_internet",
      type: "entryNode",
      position: { x: 40, y: Math.max(80, totalHeight / 2 - 52) },
      data: {
        totalRoutes: filteredRoutes.length,
        targetName: scan.targetName,
      },
    });

    // Guard Nodes in Column 2
    const guardColX = 370;
    const guardSpacing = Math.max(120, Math.min(170, totalHeight / Math.max(1, bucketList.length + 0.5)));
    const guardStartY = Math.max(
      40,
      totalHeight / 2 - ((bucketList.length - 1) * guardSpacing) / 2 - 42
    );

    bucketList.forEach((bucket, idx) => {
      const y = guardStartY + idx * guardSpacing;
      resultNodes.push({
        id: bucket.id,
        type: "guardNode",
        position: { x: guardColX, y },
        data: {
          label: bucket.label,
          sublabel: bucket.sublabel,
          variant: bucket.variant,
          routeCount: bucket.routeIds.length,
        },
      });

      const stroke =
        bucket.variant === "bypass"
          ? "#f43f5e"
          : bucket.variant === "public"
            ? isDark
              ? "#52525b"
              : "#94a3b8"
            : "#10b981";

      resultEdges.push({
        id: `e_entry_${bucket.id}`,
        source: "entry_public_internet",
        target: bucket.id,
        type: "smoothstep",
        animated: bucket.variant === "bypass",
        style: {
          stroke,
          strokeWidth: bucket.variant === "bypass" ? 2.2 : 1.7,
          strokeDasharray: bucket.variant === "bypass" ? "6 4" : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 14, height: 14 },
      });

      for (const rId of bucket.routeIds) {
        const route = filteredRoutes.find((item) => item.id === rId);
        const rStroke = !route
          ? stroke
          : route.riskStatus === "critical"
            ? "#f43f5e"
            : route.riskStatus === "warning"
              ? "#f59e0b"
              : "#10b981";

        resultEdges.push({
          id: `e_${bucket.id}_${rId}`,
          source: bucket.id,
          target: rId,
          type: "bezier",
          animated: route?.authStatus === "unprotected",
          style: {
            stroke: rStroke,
            strokeWidth: route?.riskStatus === "critical" ? 1.8 : 1.35,
            strokeOpacity: route?.riskStatus === "critical" ? 0.9 : 0.65,
            strokeDasharray: route?.authStatus === "unprotected" ? "5 4" : undefined,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: rStroke, width: 12, height: 12 },
        });
      }
    });

    return { nodes: resultNodes, edges: resultEdges };
  }, [filteredRoutes, resolvedTheme, scan.targetName]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)]">
            {(
              [
                { id: "all", label: `All Routes (${scan.routes.length})` },
                {
                  id: "vulnerable",
                  label: `Vulnerable (${scan.routes.filter((r) => r.issueCount > 0).length})`,
                },
                {
                  id: "mutating",
                  label: `Mutating (${scan.routes.filter((r) => ["POST", "PUT", "PATCH", "DELETE", "ALL"].includes(r.method)).length})`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  filterMode === opt.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter path or file..."
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 w-52"
            />
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Protected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Warning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Critical / Unprotected
          </span>
        </div>
      </div>

      {/* Graph Canvas */}
      <div className="relative h-[calc(100vh-250px)] min-h-[540px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
        {filteredRoutes.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
            <Search className="h-6 w-6 text-[var(--text-muted)] mb-2" />
            <div className="text-sm font-medium text-[var(--text-primary)]">
              No routes match this filter
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Try clearing your search or switching back to All Routes.
            </p>
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{ padding: 0.16, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={1.6}
            onNodeClick={(_event, node) => {
              if (node.type === "routeNode") {
                const route = (node.data as RouteNodeData).route;
                onSelectRoute(route);
              }
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.2}
              color={resolvedTheme === "dark" ? "#27272a" : "#cbd5e1"}
            />
            <Controls position="bottom-left" showInteractive={false} />
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              nodeColor={(n) => {
                if (n.type === "guardNode") {
                  const v = (n.data as GuardNodeData).variant;
                  return v === "bypass" ? "#f43f5e" : v === "public" ? "#94a3b8" : "#10b981";
                }
                if (n.type === "routeNode") {
                  const r = (n.data as RouteNodeData).route;
                  return r.riskStatus === "critical"
                    ? "#f43f5e"
                    : r.riskStatus === "warning"
                      ? "#f59e0b"
                      : "#10b981";
                }
                return "#64748b";
              }}
            />
          </ReactFlow>
        )}

        {/* Hint pill */}
        <div className="pointer-events-none absolute top-3 right-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 backdrop-blur px-3 py-1 text-[11px] text-[var(--text-muted)] shadow-xs">
          Click any endpoint node to inspect code &amp; fixes
        </div>
      </div>
    </div>
  );
}
