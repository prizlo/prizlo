import type { PrizloEndpoint, PrizloManifest } from '@prizlo/core';
import {
  Check,
  ChevronRight,
  Code2,
  Columns2,
  Copy,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Rows2,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { ActorTokensDialog } from './components/ActorTokensDialog.js';
import { CommandPalette } from './components/CommandPalette.js';
import { JsonEditor } from './components/JsonEditor.js';
import { PrizloMark } from './components/PrizloMark.js';
import { RequestTraceBar } from './components/RequestTraceBar.js';
import { generateTsInterface, highlightJsonLine, validateJson } from './lib/jsonHighlight.js';
import {
  type ActorRole,
  type CustomHeaderRow,
  type RbacRowResult,
  type StageExecutionResult,
  buildRedactedCurl,
  executeStageRequest,
  getActorToken,
  resolveStageUrl,
  runRbacMatrix,
} from './lib/stageClient.js';

export interface PrizloBootConfig {
  manifest: PrizloManifest;
  meta: {
    title: string;
    githubOrg?: string;
    githubTeam?: string;
  };
}

declare global {
  interface Window {
    __PRIZLO_BOOT__?: PrizloBootConfig;
  }
}

const FALLBACK_BOOT: PrizloBootConfig = {
  manifest: {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    framework: 'express',
    manifestSha256: '0000000000000000',
    stageBasePath: '/stage',
    endpoints: [],
  },
  meta: { title: 'Prizlo API Hub' },
};

const METHOD_STYLE: Record<string, string> = {
  GET: 'border-emerald-400/30 bg-emerald-400/12 text-emerald-300',
  POST: 'border-violet-400/30 bg-violet-400/14 text-violet-300',
  PUT: 'border-amber-400/30 bg-amber-400/14 text-amber-300',
  PATCH: 'border-amber-400/30 bg-amber-400/14 text-amber-300',
  DELETE: 'border-rose-400/30 bg-rose-400/14 text-rose-300',
  HEAD: 'border-sky-400/30 bg-sky-400/14 text-sky-300',
  OPTIONS: 'border-sky-400/30 bg-sky-400/14 text-sky-300',
};

type ReqTab = 'params' | 'body' | 'headers' | 'schema';
type ResTab = 'body' | 'headers' | 'rbac';
type LayoutMode = 'split' | 'stack';

function defaultParamsFor(ep: PrizloEndpoint): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of ep.params ?? []) {
    out[`${p.location}:${p.name}`] =
      p.example !== undefined
        ? String(p.example)
        : p.location === 'path'
          ? `example-${p.name}`
          : '';
  }
  return out;
}

function defaultBodyFor(ep: PrizloEndpoint): string {
  return ep.bodyExample ? JSON.stringify(ep.bodyExample, null, 2) : '';
}

function renderPathSegments(rawPath: string, prefixToTrim = ''): ReactNode[] {
  const display =
    prefixToTrim && rawPath.startsWith(`${prefixToTrim}/`)
      ? rawPath.slice(prefixToTrim.length)
      : rawPath;
  const parts = display.split(/(\{[^}]+\})/g).filter(Boolean);
  return parts.map((part, idx) => {
    const key = `${part}-${idx}`;
    if (part.startsWith('{') && part.endsWith('}')) {
      return (
        <span key={key} className="text-violet-300">
          {part}
        </span>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function renderColoredStageUrl(stageBasePath: string, fullUrl: string): ReactNode {
  const base = (stageBasePath || '/stage').replace(/\/$/, '');
  const rest = fullUrl.startsWith(base) ? fullUrl.slice(base.length) : fullUrl;
  const [pathname, qs] = rest.split('?');
  return (
    <>
      <span className="text-emerald-300/75">{base}</span>
      <span className="text-slate-100">{pathname}</span>
      {qs && <span className="text-violet-300">?{qs}</span>}
    </>
  );
}

export function App() {
  const boot = window.__PRIZLO_BOOT__ ?? FALLBACK_BOOT;
  const { manifest, meta } = boot;

  const [selectedId, setSelectedId] = useState<string>(manifest.endpoints[0]?.id ?? '');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [actor, setActor] = useState<ActorRole>('admin');
  const [tokenFlags, setTokenFlags] = useState(() => ({
    admin: Boolean(getActorToken('admin')),
    member: Boolean(getActorToken('member')),
  }));
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('split');

  const [paramsByEndpoint, setParamsByEndpoint] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const [bodiesByEndpoint, setBodiesByEndpoint] = useState<Record<string, string>>({});
  const [customHeaders, setCustomHeaders] = useState<CustomHeaderRow[]>([]);

  const [reqTab, setReqTab] = useState<ReqTab>('body');
  const [resTab, setResTab] = useState<ResTab>('body');
  const [prettyResponse, setPrettyResponse] = useState(true);

  const [isSending, setIsSending] = useState(false);
  const [isAuditing, setIsAuditing] = useState(false);
  const [lastResponse, setLastResponse] = useState<StageExecutionResult | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [rbacRows, setRbacRows] = useState<RbacRowResult[] | null>(null);

  const [tokensOpen, setTokensOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selectedEp = useMemo(
    () => manifest.endpoints.find((e) => e.id === selectedId) ?? manifest.endpoints[0] ?? null,
    [manifest.endpoints, selectedId],
  );

  // Detect common API prefix (e.g. /api/v1) so sidebar displays clean untruncated routes.
  const commonPrefix = useMemo(() => {
    const candidates = ['/api/v1', '/api/v2', '/api'];
    for (const prefix of candidates) {
      const matching = manifest.endpoints.filter((ep) => ep.path.startsWith(`${prefix}/`)).length;
      if (matching >= 2 && matching >= manifest.endpoints.length / 2) {
        return prefix;
      }
    }
    return '';
  }, [manifest.endpoints]);

  useEffect(() => {
    document.title = `${meta.title} | Prizlo`;
  }, [meta.title]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const markCopied = useCallback(
    (key: string, label: string) => {
      setCopiedKey(key);
      showToast(label);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    },
    [showToast],
  );

  const selectEndpoint = useCallback(
    (id: string) => {
      setSelectedId(id);
      const ep = manifest.endpoints.find((e) => e.id === id);
      if (!ep) return;
      if (
        (ep.method === 'POST' || ep.method === 'PUT' || ep.method === 'PATCH') &&
        ep.bodyExample
      ) {
        setReqTab('body');
      } else if ((ep.params ?? []).length > 0) {
        setReqTab('params');
      } else if (ep.bodySchema?.properties) {
        setReqTab('schema');
      } else {
        setReqTab('headers');
      }
    },
    [manifest.endpoints],
  );

  useEffect(() => {
    if (manifest.endpoints[0]) {
      selectEndpoint(manifest.endpoints[0].id);
    }
  }, [manifest.endpoints, selectEndpoint]);

  const currentParams = useMemo(() => {
    if (!selectedEp) return {};
    return paramsByEndpoint[selectedEp.id] ?? defaultParamsFor(selectedEp);
  }, [selectedEp, paramsByEndpoint]);

  const currentBody = useMemo(() => {
    if (!selectedEp) return '';
    return bodiesByEndpoint[selectedEp.id] ?? defaultBodyFor(selectedEp);
  }, [selectedEp, bodiesByEndpoint]);

  const resolvedUrl = useMemo(() => {
    if (!selectedEp) return manifest.stageBasePath || '/stage';
    return resolveStageUrl(manifest, selectedEp, currentParams);
  }, [manifest, selectedEp, currentParams]);

  const hasAdminToken = tokenFlags.admin;
  const hasMemberToken = tokenFlags.member;

  const groupedEndpoints = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    const filtered = manifest.endpoints.filter(
      (ep) =>
        !q ||
        ep.id.toLowerCase().includes(q) ||
        ep.path.toLowerCase().includes(q) ||
        ep.module.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q),
    );
    const groups = new Map<string, PrizloEndpoint[]>();
    for (const ep of filtered) {
      const mod = ep.module || 'general';
      const list = groups.get(mod) ?? [];
      list.push(ep);
      groups.set(mod, list);
    }
    return { filteredCount: filtered.length, groups: Array.from(groups.entries()) };
  }, [manifest.endpoints, sidebarQuery]);

  const handleSend = useCallback(async () => {
    if (!selectedEp || isSending) return;
    setIsSending(true);
    setLastError(null);
    setResTab('body');
    try {
      const res = await executeStageRequest({
        manifest,
        ep: selectedEp,
        actor,
        paramValues: currentParams,
        bodyText: currentBody,
        customHeaders,
      });
      setLastResponse(res);
    } catch (err) {
      setLastResponse(null);
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSending(false);
    }
  }, [selectedEp, isSending, manifest, actor, currentParams, currentBody, customHeaders]);

  const handleRbacAudit = useCallback(async () => {
    if (!selectedEp || isAuditing) return;
    setIsAuditing(true);
    setResTab('rbac');
    try {
      const rows = await runRbacMatrix({
        manifest,
        ep: selectedEp,
        paramValues: currentParams,
        bodyText: currentBody,
        customHeaders,
      });
      setRbacRows(rows);
    } finally {
      setIsAuditing(false);
    }
  }, [selectedEp, isAuditing, manifest, currentParams, currentBody, customHeaders]);

  const handleCopyCurl = useCallback(async () => {
    if (!selectedEp) return;
    const cmd = buildRedactedCurl(
      window.location.origin,
      resolvedUrl,
      selectedEp,
      currentBody,
      customHeaders,
    );
    try {
      await navigator.clipboard.writeText(cmd);
      markCopied('curl', 'Copied redacted cURL command');
    } catch {
      showToast('Clipboard access blocked by browser');
    }
  }, [selectedEp, resolvedUrl, currentBody, customHeaders, markCopied, showToast]);

  const handleCopyMcpToken = useCallback(async () => {
    try {
      const res = await fetch('/auth/mcp-token', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { token?: string };
        if (data?.token) {
          await navigator.clipboard.writeText(data.token);
          markCopied('mcp', 'Copied 24h MCP token');
          return;
        }
      }
      const mcpUrl = `${window.location.origin}/mcp`;
      await navigator.clipboard.writeText(mcpUrl);
      markCopied('mcp', `Copied local MCP URL (${mcpUrl})`);
    } catch {
      showToast(`MCP endpoint: ${window.location.origin}/mcp`);
    }
  }, [markCopied, showToast]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSend();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSend]);

  const schemaProps = useMemo(() => {
    const props = selectedEp?.bodySchema?.properties;
    if (!props || typeof props !== 'object') return [];
    const reqSet = new Set(
      Array.isArray(selectedEp?.bodySchema?.required)
        ? (selectedEp.bodySchema.required as string[])
        : [],
    );
    return Object.entries(props as Record<string, Record<string, unknown>>).map(([name, spec]) => {
      const constraints: string[] = [];
      if (typeof spec.minLength === 'number') constraints.push(`min ${spec.minLength}`);
      if (typeof spec.maxLength === 'number') constraints.push(`max ${spec.maxLength}`);
      if (typeof spec.minimum === 'number') constraints.push(`>= ${spec.minimum}`);
      if (typeof spec.maximum === 'number') constraints.push(`<= ${spec.maximum}`);
      if (Array.isArray(spec.enum)) constraints.push(`enum(${spec.enum.join(' | ')})`);
      return {
        name,
        type: String(spec.format || spec.type || 'any'),
        required: reqSet.has(name),
        constraints,
      };
    });
  }, [selectedEp]);

  const teamLabel =
    meta.githubOrg && meta.githubTeam ? `${meta.githubOrg}/${meta.githubTeam}` : 'Staging Gate';

  const reqTabs: Array<{ id: ReqTab; label: string; count?: number }> = [
    { id: 'params', label: 'Params', count: selectedEp?.params.length || undefined },
    { id: 'body', label: 'Body' },
    {
      id: 'headers',
      label: 'Headers',
      count: customHeaders.filter((h) => h.enabled && h.key).length || undefined,
    },
    { id: 'schema', label: 'Schema', count: schemaProps.length || undefined },
  ];

  const resTabs: Array<{ id: ResTab; label: string; badge?: string }> = [
    { id: 'body', label: 'Response' },
    {
      id: 'headers',
      label: 'Headers',
      badge: lastResponse ? String(lastResponse.headers.length) : undefined,
    },
    {
      id: 'rbac',
      label: 'RBAC Matrix',
      badge: rbacRows ? String(rbacRows.length) : undefined,
    },
  ];

  const responseLines = useMemo(() => {
    if (!lastResponse) return [];
    const txt = prettyResponse && lastResponse.isJson ? lastResponse.prettyText : lastResponse.text;
    return (txt || '(empty body)').split('\n').map((text, index) => ({
      num: index + 1,
      text,
    }));
  }, [lastResponse, prettyResponse]);

  const statusPillClass = !lastResponse
    ? ''
    : lastResponse.status >= 200 && lastResponse.status < 300
      ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-300'
      : lastResponse.status >= 400 && lastResponse.status < 500
        ? 'border-amber-400/30 bg-amber-400/12 text-amber-200'
        : 'border-rose-400/30 bg-rose-400/12 text-rose-300';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-transparent text-[#F3F4F6]">
      {/* Top Navigation Bar */}
      <header className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#07090E]/95 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <PrizloMark className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display truncate text-sm font-bold tracking-tight text-white">
                {meta.title}
              </span>
              <span className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono-code text-[10.5px] font-medium text-slate-300">
                {manifest.framework}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Lock className="h-2.5 w-2.5 text-emerald-400" />
                {teamLabel}
              </span>
              <span className="text-slate-600">·</span>
              <span
                className="font-mono-code text-emerald-300/90"
                title={`Manifest SHA-256: ${manifest.manifestSha256}`}
              >
                {manifest.manifestSha256.slice(0, 10)}
              </span>
            </div>
          </div>
        </div>

        {/* Center Command Palette Trigger */}
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden md:flex w-64 items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-400 transition hover:border-white/20 hover:bg-white/[0.05] hover:text-slate-200 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-slate-500" />
            Search endpoints or actions...
          </span>
          <kbd className="font-mono-code rounded border border-white/12 bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-slate-400">
            ⌘K
          </kbd>
        </button>

        {/* Right Actor Switcher & MCP Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <fieldset
            aria-label="Active Stage Actor"
            className="m-0 inline-flex items-center rounded-xl border border-white/10 bg-[#0B0E16] p-0.5"
          >
            {(
              [
                { id: 'admin', label: 'Admin', hasTok: hasAdminToken },
                { id: 'member', label: 'Member', hasTok: hasMemberToken },
                { id: 'anon', label: 'Anon', hasTok: false },
              ] as const
            ).map((item) => {
              const active = actor === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActor(item.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-100 cursor-pointer ${
                    active
                      ? 'border-white/15 bg-white/[0.09] text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {item.id !== 'anon' && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          item.hasTok ? 'bg-emerald-400' : 'bg-slate-600'
                        }`}
                      />
                    )}
                    {item.label}
                  </span>
                </button>
              );
            })}
          </fieldset>

          <button
            type="button"
            onClick={() => setTokensOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors duration-100 hover:border-white/20 hover:bg-white/[0.06] hover:text-white active:scale-[0.98] cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-300" />
            Tokens
          </button>

          <button
            type="button"
            onClick={() => void handleCopyMcpToken()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors duration-100 hover:border-emerald-400/50 hover:bg-emerald-400/16 active:scale-[0.98] cursor-pointer"
          >
            {copiedKey === 'mcp' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Terminal className="h-3.5 w-3.5" />
            )}
            MCP Token
          </button>

          <a
            href="/llms-api.txt"
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 no-underline transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
          >
            <FileText className="h-3.5 w-3.5 text-violet-300" />
            llms-api.txt
          </a>
        </div>
      </header>

      {/* Main Workspace Split */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)]">
        {/* Left Endpoints Sidebar */}
        <aside
          aria-label="API Endpoints"
          className="flex min-h-0 flex-col border-b border-white/[0.08] bg-[#080B11]/95 lg:border-b-0 lg:border-r"
        >
          <div className="border-b border-white/[0.06] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder="Filter endpoints..."
                aria-label="Filter endpoints"
                className="w-full rounded-xl border border-white/10 bg-[#05070B] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/45 focus:outline-none focus:ring-1 focus:ring-emerald-400/25"
              />
            </div>
            <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-slate-500">
              <span>
                {groupedEndpoints.filteredCount} of {manifest.endpoints.length} endpoints
              </span>
              <span className="font-mono-code text-slate-400">
                {commonPrefix || manifest.stageBasePath}
              </span>
            </div>
          </div>

          <nav className="prizlo-scroll flex-1 overflow-y-auto p-2.5">
            {groupedEndpoints.groups.map(([mod, items]) => {
              const isCollapsed = Boolean(collapsedModules[mod]);
              return (
                <div key={mod} className="mb-3">
                  <button
                    type="button"
                    onClick={() => setCollapsedModules((prev) => ({ ...prev, [mod]: !prev[mod] }))}
                    aria-expanded={!isCollapsed}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 transition hover:bg-white/[0.03] hover:text-slate-200 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronRight
                        className={`h-3 w-3 transition-transform duration-150 ${
                          isCollapsed ? '' : 'rotate-90'
                        }`}
                      />
                      {mod}
                    </span>
                    <span className="font-mono-code rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-slate-500">
                      {items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="flex flex-col gap-0.5">
                      {items.map((ep) => {
                        const selected = ep.id === selectedEp?.id;
                        return (
                          <button
                            key={ep.id}
                            type="button"
                            onClick={() => selectEndpoint(ep.id)}
                            title={`${ep.method} ${ep.path}`}
                            className={`group relative grid w-full grid-cols-[46px_minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-2 py-2 text-left transition-colors duration-100 cursor-pointer ${
                              selected
                                ? 'bg-emerald-400/[0.09] text-white'
                                : 'text-slate-300 hover:bg-white/[0.035] hover:text-white'
                            }`}
                          >
                            {selected && (
                              <span
                                aria-hidden="true"
                                className="absolute bottom-1.5 left-0 top-1.5 w-[2.5px] rounded-r-full bg-[#1FD680]"
                              />
                            )}
                            <span
                              className={`font-mono-code rounded-md border px-1 py-0.5 text-center text-[9.5px] font-bold ${METHOD_STYLE[ep.method] ?? METHOD_STYLE.GET}`}
                            >
                              {ep.method}
                            </span>
                            <span className="font-mono-code truncate text-[12px]">
                              {renderPathSegments(ep.path, commonPrefix)}
                            </span>
                            <span
                              title={ep.requiresAuth ? 'Requires auth' : 'Public route'}
                              className="shrink-0"
                            >
                              {ep.requiresAuth ? (
                                <Lock className="h-3 w-3 text-amber-300/80" />
                              ) : (
                                <Globe className="h-3 w-3 text-emerald-400/75" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Right Main Workbench (Viewport-locked, zero outer scrollbar on desktop) */}
        <main className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden p-3.5">
          {selectedEp ? (
            <>
              {/* Unified Command Header + Live Trace Strip */}
              <section
                aria-label="Endpoint Command Bar"
                className="obsidian-card flex shrink-0 flex-col gap-2.5 rounded-2xl p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex min-w-[220px] flex-1 items-center gap-2.5 rounded-xl border border-white/10 bg-[#06080D] px-3 py-2 focus-within:border-emerald-400/45">
                    <span
                      className={`font-mono-code shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${METHOD_STYLE[selectedEp.method] ?? METHOD_STYLE.GET}`}
                    >
                      {selectedEp.method}
                    </span>
                    <code className="font-mono-code min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[13px]">
                      {renderColoredStageUrl(manifest.stageBasePath || '/stage', resolvedUrl)}
                    </code>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleSend()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1FD680] px-4 py-2 text-xs font-bold text-[#03160D] transition-colors duration-100 hover:bg-[#34E290] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                    >
                      {isSending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Send
                      <kbd className="font-mono-code ml-0.5 hidden rounded bg-[#03160D]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#03160D] sm:inline">
                        ⌘↵
                      </kbd>
                    </button>

                    <button
                      type="button"
                      disabled={isAuditing}
                      onClick={() => void handleRbacAudit()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-400/12 px-3.5 py-2 text-xs font-semibold text-violet-200 transition-colors duration-100 hover:border-violet-400/55 hover:bg-violet-400/20 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                    >
                      {isAuditing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-violet-300" />
                      )}
                      RBAC Audit
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyCurl()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 transition-colors duration-100 hover:border-white/20 hover:bg-white/[0.06] hover:text-white active:scale-[0.98] cursor-pointer"
                    >
                      {copiedKey === 'curl' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      cURL
                    </button>

                    <button
                      type="button"
                      onClick={() => setLayoutMode((m) => (m === 'split' ? 'stack' : 'split'))}
                      title={
                        layoutMode === 'split'
                          ? 'Switch to stacked vertical layout'
                          : 'Switch to side-by-side split layout'
                      }
                      aria-label="Toggle split or stacked layout"
                      className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-400 transition hover:border-white/20 hover:text-white cursor-pointer"
                    >
                      {layoutMode === 'split' ? (
                        <Rows2 className="h-3.5 w-3.5" />
                      ) : (
                        <Columns2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        selectedEp.requiresAuth
                          ? 'border-amber-400/25 bg-amber-400/10 text-amber-200'
                          : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                      }`}
                    >
                      {selectedEp.requiresAuth ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <Globe className="h-3 w-3" />
                      )}
                      {selectedEp.requiresAuth ? 'Auth required' : 'Public route'}
                    </span>

                    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                      <ShieldCheck className="h-3 w-3 text-violet-300" />
                      {selectedEp.method === 'GET' ||
                      selectedEp.method === 'HEAD' ||
                      selectedEp.method === 'OPTIONS' ||
                      selectedEp.allowMcpMutation
                        ? 'MCP callable'
                        : 'MCP read-only blocked'}
                    </span>
                  </div>

                  <span className="font-mono-code text-[11.5px] text-slate-500">
                    {selectedEp.sourceFile}
                  </span>
                </div>

                <RequestTraceBar
                  isRunning={isSending || isAuditing}
                  status={lastResponse?.status}
                  elapsedMs={lastResponse?.elapsedMs}
                  bytes={lastResponse?.bytes}
                  stageBasePath={manifest.stageBasePath || '/stage'}
                />
              </section>

              {/* Dual-Pane Request | Response Workbench */}
              <div
                className={`grid min-h-0 flex-1 gap-3 ${
                  layoutMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 grid-rows-2'
                }`}
              >
                {/* Left Pane: Request Tabs */}
                <section
                  aria-label="Request Builder"
                  className="obsidian-card flex min-h-0 min-w-0 flex-col rounded-2xl p-3"
                >
                  <div
                    role="tablist"
                    aria-label="Request Sections"
                    className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.08] pb-0.5"
                  >
                    {reqTabs.map((t) => {
                      const active = reqTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setReqTab(t.id)}
                          className={`relative shrink-0 px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                            active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {t.label}
                            {t.count !== undefined && (
                              <span className="font-mono-code rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-300">
                                {t.count}
                              </span>
                            )}
                          </span>
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-x-1 -bottom-[2px] h-[2px] rounded-full bg-[#1FD680]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="tabpanel"
                    className="prizlo-scroll min-h-0 min-w-0 flex-1 overflow-y-auto pt-3"
                  >
                    {reqTab === 'params' && (
                      <div>
                        {selectedEp.params.length === 0 ? (
                          <p className="m-0 py-6 text-center text-xs text-slate-500">
                            No path or query parameters declared on this endpoint.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-slate-400">
                                  <th className="px-3 py-2">Parameter</th>
                                  <th className="px-3 py-2">In</th>
                                  <th className="px-3 py-2">Type</th>
                                  <th className="px-3 py-2">Value</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06]">
                                {selectedEp.params.map((p) => {
                                  const key = `${p.location}:${p.name}`;
                                  return (
                                    <tr key={key}>
                                      <td className="font-mono-code px-3 py-2 font-medium text-slate-200">
                                        {p.name}
                                        {p.required && (
                                          <span className="ml-1 text-emerald-400">*</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2">
                                        <span className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono-code text-[10.5px] text-slate-300">
                                          {p.location}
                                        </span>
                                      </td>
                                      <td className="font-mono-code px-3 py-2 text-slate-400">
                                        {p.type}
                                      </td>
                                      <td className="px-3 py-1.5">
                                        <input
                                          type="text"
                                          value={currentParams[key] ?? ''}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setParamsByEndpoint((prev) => ({
                                              ...prev,
                                              [selectedEp.id]: {
                                                ...(prev[selectedEp.id] ??
                                                  defaultParamsFor(selectedEp)),
                                                [key]: val,
                                              },
                                            }));
                                          }}
                                          placeholder={
                                            p.required ? `Required ${p.type}` : 'Optional'
                                          }
                                          className="font-mono-code w-full rounded-lg border border-white/10 bg-[#06080D] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {reqTab === 'body' && (
                      <JsonEditor
                        value={currentBody}
                        onChange={(next) =>
                          setBodiesByEndpoint((prev) => ({ ...prev, [selectedEp.id]: next }))
                        }
                        onFormat={() => {
                          const res = validateJson(currentBody);
                          if (res.valid && res.formatted !== undefined) {
                            setBodiesByEndpoint((prev) => ({
                              ...prev,
                              [selectedEp.id]: res.formatted ?? '',
                            }));
                            showToast('Formatted JSON body');
                          } else {
                            showToast('Fix JSON syntax error before formatting');
                          }
                        }}
                        hasExample={Boolean(selectedEp.bodyExample)}
                        onReset={() => {
                          setBodiesByEndpoint((prev) => ({
                            ...prev,
                            [selectedEp.id]: defaultBodyFor(selectedEp),
                          }));
                          showToast('Reset body to validator example');
                        }}
                      />
                    )}

                    {reqTab === 'headers' && (
                      <div className="flex flex-col gap-2.5">
                        <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-slate-400">
                                <th className="px-3 py-2">Header</th>
                                <th className="px-3 py-2">Value</th>
                                <th className="w-10 px-3 py-2" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.06]">
                              <tr>
                                <td className="font-mono-code px-3 py-2 text-slate-300">Accept</td>
                                <td className="font-mono-code px-3 py-2 text-slate-400">
                                  application/json
                                </td>
                                <td className="px-3 py-2" />
                              </tr>
                              {actor !== 'anon' && (
                                <tr>
                                  <td className="font-mono-code px-3 py-2 text-slate-300">
                                    Authorization
                                  </td>
                                  <td className="font-mono-code px-3 py-2 text-slate-400">
                                    {getActorToken(actor) ? (
                                      <span className="text-emerald-300">
                                        Bearer •••••••••• ({actor})
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setTokensOpen(true)}
                                        className="text-amber-300 underline decoration-amber-300/40 underline-offset-2 hover:text-amber-200 cursor-pointer"
                                      >
                                        Set {actor} token
                                      </button>
                                    )}
                                  </td>
                                  <td className="px-3 py-2" />
                                </tr>
                              )}
                              {customHeaders.map((row) => (
                                <tr key={row.id}>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={row.key}
                                      placeholder="X-Custom-Header"
                                      onChange={(e) =>
                                        setCustomHeaders((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id ? { ...r, key: e.target.value } : r,
                                          ),
                                        )
                                      }
                                      className="font-mono-code w-full rounded-lg border border-white/10 bg-[#06080D] px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-400/50 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={row.value}
                                      placeholder="value"
                                      onChange={(e) =>
                                        setCustomHeaders((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id ? { ...r, value: e.target.value } : r,
                                          ),
                                        )
                                      }
                                      className="font-mono-code w-full rounded-lg border border-white/10 bg-[#06080D] px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-400/50 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5 text-right">
                                    <button
                                      type="button"
                                      aria-label="Remove header"
                                      onClick={() =>
                                        setCustomHeaders((prev) =>
                                          prev.filter((r) => r.id !== row.id),
                                        )
                                      }
                                      className="rounded-lg p-1 text-slate-500 hover:bg-white/[0.06] hover:text-rose-300 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setCustomHeaders((prev) => [
                                ...prev,
                                { id: crypto.randomUUID(), key: '', value: '', enabled: true },
                              ])
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:text-white cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Header
                          </button>
                        </div>
                      </div>
                    )}

                    {reqTab === 'schema' && (
                      <div className="flex flex-col gap-2.5">
                        {schemaProps.length === 0 ? (
                          <p className="m-0 py-6 text-center text-xs text-slate-500">
                            No JSON request body validator schema attached to this endpoint.
                          </p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-slate-400">
                                Extracted from validator AST
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ts = generateTsInterface(
                                    selectedEp.id,
                                    selectedEp.bodySchema,
                                  );
                                  await navigator.clipboard.writeText(ts);
                                  markCopied('ts', 'Copied TypeScript interface');
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-300 cursor-pointer"
                              >
                                {copiedKey === 'ts' ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                                ) : (
                                  <Code2 className="h-3.5 w-3.5" />
                                )}
                                Copy TS Type
                              </button>
                            </div>
                            <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                              <table className="w-full border-collapse text-left text-xs">
                                <thead>
                                  <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-slate-400">
                                    <th className="px-3 py-2">Field</th>
                                    <th className="px-3 py-2">Type</th>
                                    <th className="px-3 py-2">Required</th>
                                    <th className="px-3 py-2">Rules</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.06]">
                                  {schemaProps.map((field) => (
                                    <tr key={field.name}>
                                      <td className="font-mono-code px-3 py-2 font-medium text-sky-300">
                                        {field.name}
                                      </td>
                                      <td className="font-mono-code px-3 py-2 text-emerald-300">
                                        {field.type}
                                      </td>
                                      <td className="px-3 py-2">
                                        {field.required ? (
                                          <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                                            required
                                          </span>
                                        ) : (
                                          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-slate-400">
                                            optional
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2">
                                        {field.constraints.length > 0 ? (
                                          <div className="flex flex-wrap gap-1">
                                            {field.constraints.map((c) => (
                                              <span
                                                key={c}
                                                className="font-mono-code rounded bg-violet-400/12 px-1.5 py-0.5 text-[10.5px] text-violet-200"
                                              >
                                                {c}
                                              </span>
                                            ))}
                                          </div>
                                        ) : (
                                          <span className="text-slate-600">-</span>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Pane: Response & RBAC Matrix */}
                <section
                  aria-label="Response Output"
                  className="obsidian-card flex min-h-0 min-w-0 flex-col rounded-2xl p-3"
                >
                  <div
                    role="tablist"
                    aria-label="Response Views"
                    className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.08] pb-0.5"
                  >
                    {resTabs.map((t) => {
                      const active = resTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setResTab(t.id)}
                          className={`relative shrink-0 px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                            active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {t.label}
                            {t.badge && (
                              <span className="font-mono-code rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-300">
                                {t.badge}
                              </span>
                            )}
                          </span>
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-x-1 -bottom-[2px] h-[2px] rounded-full bg-[#9B7CFF]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="tabpanel"
                    className="prizlo-scroll min-h-0 min-w-0 flex-1 overflow-y-auto pt-3"
                  >
                    {resTab === 'body' &&
                      (lastError ? (
                        <div className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 font-mono-code text-xs text-rose-200">
                          {lastError}
                        </div>
                      ) : lastResponse ? (
                        <div className="flex h-full min-h-0 flex-col gap-2">
                          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span
                                className={`font-mono-code inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusPillClass}`}
                              >
                                {lastResponse.status} {lastResponse.statusText}
                              </span>
                              <span className="font-mono-code text-[11px] text-slate-400">
                                {lastResponse.elapsedMs} ms · {lastResponse.bytes} B
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {lastResponse.isJson && (
                                <div className="inline-flex rounded-lg border border-white/10 bg-[#06080D] p-0.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => setPrettyResponse(true)}
                                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                                      prettyResponse
                                        ? 'bg-white/12 text-white'
                                        : 'text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    Pretty
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPrettyResponse(false)}
                                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                                      !prettyResponse
                                        ? 'bg-white/12 text-white'
                                        : 'text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    Raw
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(
                                    prettyResponse ? lastResponse.prettyText : lastResponse.text,
                                  );
                                  markCopied('res', 'Copied response body');
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors duration-100 hover:border-white/20 hover:bg-white/[0.06] hover:text-white active:scale-[0.98] cursor-pointer"
                              >
                                {copiedKey === 'res' ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                Copy
                              </button>
                            </div>
                          </div>

                          <div className="prizlo-scroll flex min-h-[210px] flex-1 overflow-auto rounded-xl border border-white/10 bg-[#06080D] font-mono-code text-[11.5px] leading-[1.65]">
                            <div
                              aria-hidden="true"
                              className="min-w-[32px] shrink-0 select-none border-r border-white/[0.06] bg-white/[0.015] px-2.5 py-3 text-right text-slate-600"
                            >
                              {responseLines.map((row) => (
                                <div key={row.num}>{row.num}</div>
                              ))}
                            </div>
                            <div className="min-w-0 flex-1 whitespace-pre px-3 py-3">
                              {responseLines.map((row) => (
                                <div key={row.num}>
                                  {lastResponse.isJson && prettyResponse
                                    ? highlightJsonLine(row.text)
                                    : row.text}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex h-full min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#06080D]/70 px-6 py-8 text-center">
                          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.07]">
                            <Sparkles className="h-5 w-5 text-emerald-300" />
                          </div>
                          <p className="font-display m-0 text-sm font-semibold text-white">
                            Ready to probe Staging safely
                          </p>
                          <p className="m-0 mt-1 max-w-sm text-xs text-slate-400">
                            Requests proxy through Prizlo Gate with Production URLs hard-blocked and
                            zero secrets committed to Git.
                          </p>
                          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1">
                              <kbd className="font-mono-code text-emerald-300">⌘↵</kbd> Send
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1">
                              <kbd className="font-mono-code text-violet-300">⌘K</kbd> Palette
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1">
                              <kbd className="font-mono-code text-sky-300">RBAC</kbd> 3-actor check
                            </span>
                          </div>
                        </div>
                      ))}

                    {resTab === 'headers' && (
                      <div>
                        {!lastResponse ? (
                          <p className="m-0 py-8 text-center text-xs text-slate-500">
                            Send a request to inspect Staging response headers.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-slate-400">
                                  <th className="px-3 py-2">Header</th>
                                  <th className="px-3 py-2">Value</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06]">
                                {lastResponse.headers.map(([k, v]) => (
                                  <tr key={k}>
                                    <td className="font-mono-code px-3 py-2 font-medium text-sky-300">
                                      {k}
                                    </td>
                                    <td className="font-mono-code break-all px-3 py-2 text-slate-300">
                                      {v}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {resTab === 'rbac' && (
                      <div>
                        {!rbacRows ? (
                          <div className="flex h-full min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-violet-400/25 bg-violet-400/[0.03] px-6 py-8 text-center">
                            <ShieldCheck className="mb-2.5 h-6 w-6 text-violet-300" />
                            <p className="font-display m-0 text-sm font-semibold text-white">
                              Multi-Actor RBAC Audit
                            </p>
                            <p className="m-0 mt-1 max-w-sm text-xs text-slate-400">
                              Run this endpoint sequentially as Unauthenticated, Member, and Admin
                              to verify auth guards and role isolation.
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleRbacAudit()}
                              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-violet-400/40 bg-violet-400/15 px-3.5 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-400/25 cursor-pointer"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Run RBAC Audit Now
                            </button>
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.07] bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-slate-400">
                                  <th className="px-3 py-2">Actor</th>
                                  <th className="px-3 py-2">HTTP</th>
                                  <th className="px-3 py-2">Verdict</th>
                                  <th className="px-3 py-2">Notes</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06]">
                                {rbacRows.map((row) => (
                                  <tr key={row.actor}>
                                    <td className="px-3 py-2.5 font-semibold text-white">
                                      {row.label}
                                    </td>
                                    <td className="font-mono-code px-3 py-2.5 text-slate-300">
                                      {row.status}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <span
                                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-code text-[10.5px] font-bold ${
                                          row.verdict === 'PASS' || row.verdict === 'OK'
                                            ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-300'
                                            : row.verdict === 'FAIL' || row.verdict === 'ERROR'
                                              ? 'border-rose-400/35 bg-rose-400/12 text-rose-300'
                                              : 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                                        }`}
                                      >
                                        {row.verdict === 'PASS' ? (
                                          <ShieldCheck className="h-3 w-3" />
                                        ) : (
                                          <ShieldAlert className="h-3 w-3" />
                                        )}
                                        {row.verdict}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 text-slate-400">{row.notes}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : (
            <div className="obsidian-card flex flex-1 items-center justify-center rounded-2xl p-8 text-sm text-slate-400">
              No endpoints found in manifest.
            </div>
          )}
        </main>
      </div>

      {/* Native Top-Layer Dialogs */}
      <ActorTokensDialog
        open={tokensOpen}
        onClose={() => setTokensOpen(false)}
        onSaved={() => {
          setTokenFlags({
            admin: Boolean(getActorToken('admin')),
            member: Boolean(getActorToken('member')),
          });
          showToast('Updated Stage actor tokens in sessionStorage');
        }}
      />

      <CommandPalette
        open={paletteOpen}
        endpoints={manifest.endpoints}
        onClose={() => setPaletteOpen(false)}
        onSelectEndpoint={selectEndpoint}
        onRunRbac={() => void handleRbacAudit()}
        onOpenTokens={() => setTokensOpen(true)}
        onCopyMcpToken={() => void handleCopyMcpToken()}
      />

      {/* Calm Toast */}
      {toast && (
        <output
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-[#0D131F] px-3.5 py-2 text-xs font-semibold text-emerald-300 shadow-[0_12px_28px_rgba(0,0,0,0.55)]"
        >
          <Check className="h-3.5 w-3.5" />
          {toast}
        </output>
      )}
    </div>
  );
}
