import { AlertCircle, CheckCircle2, RotateCcw, Sparkles } from 'lucide-react';
import { useRef } from 'react';
import { highlightJsonLine, validateJson } from '../lib/jsonHighlight.js';

interface JsonEditorProps {
  value: string;
  onChange: (next: string) => void;
  onFormat: () => void;
  onReset?: () => void;
  hasExample: boolean;
}

export function JsonEditor({ value, onChange, onFormat, onReset, hasExample }: JsonEditorProps) {
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const status = validateJson(value);
  const indexedLines = (value || '').split('\n').map((text, index) => ({
    num: index + 1,
    text,
  }));

  function handleScroll(e: React.UIEvent<HTMLTextAreaElement>) {
    const target = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = target.scrollTop;
      preRef.current.scrollLeft = target.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop;
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-slate-400">application/json</span>
          {value.trim() ? (
            status.valid ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Valid JSON
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-400/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                <AlertCircle className="h-3 w-3" />
                Syntax error
              </span>
            )
          ) : (
            <span className="text-[11px] text-slate-500">Empty body</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {hasExample && onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors duration-100 hover:border-white/20 hover:bg-white/[0.06] hover:text-white active:scale-[0.98] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onFormat}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300 transition-colors duration-100 hover:border-emerald-400/45 hover:bg-emerald-400/15 active:scale-[0.98] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Format
          </button>
        </div>
      </div>

      <div className="relative flex min-h-[210px] flex-1 overflow-hidden rounded-xl border border-white/10 bg-[#06080D] focus-within:border-emerald-400/45 focus-within:ring-1 focus-within:ring-emerald-400/25 transition">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="font-mono-code min-w-[32px] shrink-0 select-none overflow-hidden border-r border-white/[0.06] bg-white/[0.015] px-2.5 py-3 text-right text-[11.5px] leading-[1.65] text-slate-600"
        >
          {indexedLines.map((row) => (
            <div key={row.num}>{row.num}</div>
          ))}
        </div>

        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="font-mono-code pointer-events-none m-0 h-full w-full overflow-hidden whitespace-pre px-3 py-3 text-[11.5px] leading-[1.65]"
          >
            {indexedLines.map((row) => (
              <div key={row.num}>{highlightJsonLine(row.text)}</div>
            ))}
          </pre>

          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={handleScroll}
            spellCheck={false}
            aria-label="JSON Request Body"
            placeholder='{\n  "key": "value"\n}'
            className="font-mono-code prizlo-scroll absolute inset-0 h-full w-full resize-none border-0 bg-transparent px-3 py-3 text-[11.5px] leading-[1.65] text-transparent caret-emerald-400 outline-none selection:bg-emerald-400/25 whitespace-pre overflow-auto"
          />
        </div>
      </div>

      {!status.valid && status.error && (
        <p className="m-0 font-mono-code text-[11.5px] text-rose-300/90">{status.error}</p>
      )}
    </div>
  );
}
