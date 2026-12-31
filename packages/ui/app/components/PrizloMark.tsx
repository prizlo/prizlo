export function PrizloMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg className={`prizlo-mark ${className}`} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="prizlo-mark-bg" cx="50%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#1A2233" />
          <stop offset="100%" stopColor="#080B11" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#prizlo-mark-bg)" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="15"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="1.5"
      />
      <path
        d="M25 14C15.6 17.1 10 24 10 32C10 40 15.6 46.9 25 50"
        stroke="#F5F5F7"
        strokeWidth="5.6"
        strokeLinecap="round"
      />
      <path
        d="M39 14C48.4 17.1 54 24 54 32C54 40 48.4 46.9 39 50"
        stroke="#F5F5F7"
        strokeWidth="5.6"
        strokeLinecap="round"
      />
      <circle className="prizlo-iris" cx="32" cy="32" r="7.8" fill="#22E58B" />
    </svg>
  );
}
