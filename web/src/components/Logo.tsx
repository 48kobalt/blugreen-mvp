/**
 * The BluGreen AI mark from the proof of concept: a round Blu-to-Green badge with the pin and
 * its Flag pennant, and the name "BluGreen AI" (QA feedback: the logo must match the POC).
 */
export default function Logo({ small, tagline, onDark }: { small?: boolean; tagline?: boolean; onDark?: boolean }) {
  const size = small ? 30 : 38;
  return (
    <span className={`logo${small ? ' logo-sm' : ''}${onDark ? ' logo-on-dark' : ''}`}>
      <svg className="logo-mark" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <defs>
          <linearGradient id="bg-logo-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0B5C8A" />
            <stop offset="1" stopColor="#177A4C" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="20" fill="#FFFFFF" />
        <circle cx="20" cy="20" r="17" fill="url(#bg-logo-gradient)" />
        <ellipse cx="20" cy="30" rx="9" ry="2.5" fill="#FFFFFF" opacity="0.35" />
        <line x1="17" y1="9" x2="17" y2="30" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        <path d="M18 9.5 L28 13 L18 16.5 Z" fill="#F4A62A" />
      </svg>
      <span className="logo-words">
        <span className="logo-text">
          <span className="blu">Blu</span>
          <span className="green">Green</span> <span className="ai">AI</span>
        </span>
        {tagline ? <span className="logo-tagline">Your personal golf coach</span> : null}
      </span>
    </span>
  );
}
