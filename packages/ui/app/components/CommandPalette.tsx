import type { PrizloEndpoint } from '@prizlo/core';
import { CornerDownLeft, KeyRound, Search, ShieldCheck, Terminal, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { closeDialogSmoothly } from '../lib/dialogTransition.js';

interface CommandPaletteProps {
  open: boolean;
  endpoints: PrizloEndpoint[];
  onClose: () => void;
  onSelectEndpoint: (id: string) => void;
  onRunRbac: () => void;
  onOpenTokens: () => void;
  onCopyMcpToken: () => void;
}

const METHOD_BADGE: Record<string, string> = {
  GET: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  POST: 'bg-violet-400/15 text-violet-300 border-violet-400/30',
  PUT: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  PATCH: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  DELETE: 'bg-rose-400/15 text-rose-300 border-rose-400/30',
};

export function CommandPalette({
  open,
  endpoints,
  onClose,
  onSelectEndpoint,
  onRunRbac,
  onOpenTokens,
  onCopyMcpToken,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setQuery('');
      setActiveIdx(0);
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      void closeDialogSmoothly(dialog);
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      void closeDialogSmoothly(dialog);
    };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, []);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedEndpoints = endpoints
      .filter(
        (ep) =>
          !q ||
          ep.id.toLowerCase().includes(q) ||
          ep.path.toLowerCase().includes(q) ||
          ep.module.toLowerCase().includes(q) ||
          ep.summary.toLowerCase().includes(q),
      )
      .map((ep) => ({
        kind: 'endpoint' as const,
        key: ep.id,
        method: ep.method,
        label: ep.path,
        sub: ep.module,
        run: () => onSelectEndpoint(ep.id),
      }));

    const actions = [
      {
        kind: 'action' as const,
        key: 'act:rbac',
        icon: ShieldCheck,
        label: 'Run Multi-Actor RBAC Audit',
        sub: 'Test Unauthenticated, Member, and Admin',
        run: onRunRbac,
      },
      {
        kind: 'action' as const,
        key: 'act:tokens',
        icon: KeyRound,
        label: 'Configure Stage Actor Tokens',
        sub: 'Set Admin / Member Bearer JWTs in sessionStorage',
        run: onOpenTokens,
      },
      {
        kind: 'action' as const,
        key: 'act:mcp',
        icon: Terminal,
        label: 'Copy 24h MCP Token',
        sub: 'Connect Antigravity, Claude Code, or Cursor',
        run: onCopyMcpToken,
      },
    ].filter((a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q));

    return [...matchedEndpoints, ...actions];
  }, [endpoints, query, onSelectEndpoint, onRunRbac, onOpenTokens, onCopyMcpToken]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (items.length > 0 ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      items[activeIdx].run();
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Command Palette"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="prizlo-dialog w-[min(560px,calc(100vw-24px))]"
    >
      <div onKeyDown={handleKeyDown} className="obsidian-card overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 text-emerald-300 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Jump to endpoint or action..."
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="prizlo-scroll max-h-[min(520px,72vh)] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="m-0 px-3 py-8 text-center text-xs text-slate-500">
              No matching endpoints or commands.
            </p>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              const prevKind = idx > 0 ? items[idx - 1]?.kind : null;
              const showGroupLabel = prevKind !== item.kind;
              return (
                <div key={item.key}>
                  {showGroupLabel && (
                    <div
                      className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.09em] text-slate-500 ${
                        idx > 0 ? 'mt-2 border-t border-white/[0.06] pt-2.5' : 'pt-0.5'
                      }`}
                    >
                      {item.kind === 'endpoint' ? 'Endpoints' : 'Actions'}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-left transition cursor-pointer ${
                      selected
                        ? 'bg-emerald-400/12 text-white ring-1 ring-emerald-400/30'
                        : 'text-slate-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.kind === 'endpoint' ? (
                        <span
                          className={`font-mono-code w-14 shrink-0 rounded-md border px-1.5 py-0.5 text-center text-[10px] font-bold ${METHOD_BADGE[item.method] ?? 'bg-sky-400/15 text-sky-300 border-sky-400/30'}`}
                        >
                          {item.method}
                        </span>
                      ) : (
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-emerald-300">
                          <item.icon className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <div
                          className={`truncate text-xs font-medium ${item.kind === 'endpoint' ? 'font-mono-code' : ''}`}
                        >
                          {item.label}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">{item.sub}</div>
                      </div>
                    </div>
                    {selected && (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] bg-white/[0.015] px-4 py-2 text-[11px] text-slate-500">
          <span>↑↓ Navigate · ↵ Select</span>
          <span>ESC Close</span>
        </div>
      </div>
    </dialog>
  );
}
