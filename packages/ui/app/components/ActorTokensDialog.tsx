import { Eye, EyeOff, KeyRound, ShieldAlert, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { closeDialogSmoothly } from '../lib/dialogTransition.js';
import { getActorToken, setActorTokens } from '../lib/stageClient.js';

interface ActorTokensDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ActorTokensDialog({ open, onClose, onSaved }: ActorTokensDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const adminInputRef = useRef<HTMLInputElement>(null);
  const [adminToken, setAdminToken] = useState('');
  const [memberToken, setMemberToken] = useState('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [showMember, setShowMember] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setAdminToken(getActorToken('admin'));
      setMemberToken(getActorToken('member'));
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => adminInputRef.current?.focus());
    } else if (dialog.open) {
      void closeDialogSmoothly(dialog);
    }
  }, [open]);

  // Intercept native cancel (Esc / closedby) to run smooth exit fallback where needed.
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

  // Light-dismiss fallback for browsers without native closedby="any" (per Modern Web Guidance).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        void closeDialogSmoothly(dialog);
      }
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setActorTokens(adminToken, memberToken);
    onSaved();
    onClose();
  }

  function handleClear() {
    setAdminToken('');
    setMemberToken('');
    setActorTokens('', '');
    onSaved();
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="tokens-dialog-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="prizlo-dialog w-[min(480px,calc(100vw-24px))]"
    >
      <div className="obsidian-card rounded-2xl p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h1
                id="tokens-dialog-title"
                className="font-display m-0 text-base font-semibold text-white"
              >
                Stage Actor Tokens
              </h1>
              <p className="m-0 text-xs text-slate-400">Multi-actor JWTs for Send & RBAC Audit</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Actor Tokens dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-400 transition hover:border-white/20 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2.5 text-xs text-amber-200/90">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>
            Stored strictly in tab{' '}
            <code className="font-mono-code text-amber-200">sessionStorage</code>. Cleared when you
            close this tab and never written to your repo or forwarded to Production.
          </span>
        </div>

        <form onSubmit={handleSave} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-300">
            <span>Admin Actor Bearer JWT</span>
            <div className="relative">
              <input
                ref={adminInputRef}
                type={showAdmin ? 'text' : 'password'}
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                autoComplete="off"
                placeholder="eyJhbGciOi..."
                className="font-mono-code w-full rounded-xl border border-white/12 bg-[#06080D] py-2.5 pl-3 pr-10 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none focus:ring-1 focus:ring-emerald-400/25"
              />
              <button
                type="button"
                onClick={() => setShowAdmin((s) => !s)}
                aria-label={showAdmin ? 'Hide Admin token' : 'Show Admin token'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                {showAdmin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-300">
            <span>Member Actor Bearer JWT</span>
            <div className="relative">
              <input
                type={showMember ? 'text' : 'password'}
                value={memberToken}
                onChange={(e) => setMemberToken(e.target.value)}
                autoComplete="off"
                placeholder="eyJhbGciOi..."
                className="font-mono-code w-full rounded-xl border border-white/12 bg-[#06080D] py-2.5 pl-3 pr-10 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none focus:ring-1 focus:ring-emerald-400/25"
              />
              <button
                type="button"
                onClick={() => setShowMember((s) => !s)}
                aria-label={showMember ? 'Hide Member token' : 'Show Member token'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                {showMember ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </label>

          <div className="mt-2 flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-400/40 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Tokens
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#1FD680] px-4 py-2 text-xs font-bold text-[#041D11] transition-colors duration-100 hover:bg-[#34E290] active:scale-[0.98] cursor-pointer"
              >
                Save in Session
              </button>
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}
