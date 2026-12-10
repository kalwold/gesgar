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
      <img
          src="/gesgar.png"  
          alt="KD Cosmo"
         className="w-15 h-15"
        />
      {showWordmark && (
        <span className={`font-display tracking-tight ${textClasses} ${wordmarkColor}`}>
          {label} 
        </span>
      )}
    </span>
  );
}
