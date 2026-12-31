import { Globe, Laptop, ShieldCheck } from 'lucide-react';

interface RequestTraceBarProps {
  isRunning: boolean;
  status?: number;
  elapsedMs?: number;
  bytes?: number;
  stageBasePath: string;
}

export function RequestTraceBar({
  isRunning,
  status,
  elapsedMs,
  bytes,
  stageBasePath,
}: RequestTraceBarProps) {
  const statusColor =
    status === undefined
      ? 'text-slate-400'
      : status >= 200 && status < 300
        ? 'text-emerald-300'
        : status >= 400 && status < 500
          ? 'text-amber-300'
          : 'text-rose-300';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#07090F] px-3.5 py-2 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-300 shrink-0">
          <Laptop className="h-3.5 w-3.5 text-slate-400" />
          Browser
        </span>

        <div className="relative h-[2px] min-w-[28px] flex-1 overflow-hidden rounded-full bg-white/10">
          {isRunning && <div className="prizlo-beam-runner" />}
          {!isRunning && status !== undefined && (
            <div className="h-full w-full bg-gradient-to-r from-emerald-400/35 to-violet-400/35" />
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/[0.08] px-2.5 py-0.5 font-medium text-emerald-300 shrink-0">
          <ShieldCheck className="h-3.5 w-3.5" />
          Prizlo Gate · {stageBasePath}
        </span>

        <div className="relative h-[2px] min-w-[28px] flex-1 overflow-hidden rounded-full bg-white/10">
          {isRunning && <div className="prizlo-beam-runner" />}
          {!isRunning && status !== undefined && (
            <div className="h-full w-full bg-gradient-to-r from-violet-400/35 to-emerald-400/35" />
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 font-medium text-slate-300 shrink-0">
          <Globe className="h-3.5 w-3.5 text-violet-300" />
          Staging Only
        </span>
      </div>

      <div className="font-mono-code flex items-center gap-2 text-[11.5px] shrink-0">
        {isRunning ? (
          <span className="text-emerald-300">Proxying...</span>
        ) : status !== undefined ? (
          <>
            <span className={`font-semibold ${statusColor}`}>{status}</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-300">{elapsedMs} ms</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">{bytes} B</span>
          </>
        ) : (
          <span className="text-slate-500">Prod hard-blocked</span>
        )}
      </div>
    </div>
  );
}
