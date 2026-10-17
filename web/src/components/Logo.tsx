export default function Logo({ small }: { small?: boolean }) {
  return (
    <span className={small ? 'logo logo-sm' : 'logo'}>
      <svg viewBox="0 0 64 64" aria-hidden width={small ? 26 : 32} height={small ? 26 : 32}>
        <defs>
          <linearGradient id="bg-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0B5C8A" />
            <stop offset="1" stopColor="#177A4C" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="14" fill="url(#bg-logo)" />
        <circle cx="32" cy="36" r="13" fill="#fff" />
        <path d="M32 8v20" stroke="#fff" strokeWidth="3" />
        <path d="M33 9l12 5-12 5z" fill="#F4A62A" />
      </svg>
      <span className="logo-text">
        <span className="blu">Blu</span>
        <span className="green">Green</span>
      </span>
    </span>
  );
}
