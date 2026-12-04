interface CompanyLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  showWordmark?: boolean;
}

export function CompanyLogo({
  variant = 'light',
  size = 'md',
  label = 'Gesgar',
  showWordmark = true,
}: CompanyLogoProps) {
  const iconDimensions = {
    sm: 'w-7 h-7',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
  }[size];

  const textClasses = {
    sm: 'text-sm font-bold',
    md: 'text-base font-bold',
    lg: 'text-2xl font-bold',
  }[size];

  const wordmarkColor = variant === 'dark' ? 'text-white' : 'text-slate-900';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDimensions} shrink-0`}
        aria-hidden="true"
      >
        <rect width="40" height="40" rx="9" fill="#9f8e3e" />
        <rect
          x="3"
          y="3"
          width="34"
          height="34"
          rx="6.5"
          stroke="#ffffff"
          strokeOpacity="0.28"
          strokeWidth="1"
        />
        <path
          d="M20 9L10.5 16.2V29.5H16.8V21.8H23.2V29.5H29.5V16.2L20 9Z"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="16.5" r="2.1" fill="#ffffff" />
      </svg>
      {showWordmark && (
        <span className={`font-display tracking-tight ${textClasses} ${wordmarkColor}`}>
          {label}
        </span>
      )}
    </span>
  );
}
