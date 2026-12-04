import React from 'react';

interface PartnerAgencyLogoProps {
  agencyId?: string | null;
  name?: string | null;
  logoUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'w-5 h-5 rounded',
  sm: 'w-7 h-7 rounded-md',
  md: 'w-9 h-9 rounded-md',
  lg: 'w-11 h-11 rounded-lg',
};

const PALETTES = [
  { bg: '#0f172a', accent: '#9f8e3e', ring: '#334155', text: '#f8fafc' },
  { bg: '#064e3b', accent: '#c9b866', ring: '#065f46', text: '#ecfdf5' },
  { bg: '#1e3a5f', accent: '#c9b866', ring: '#2b4f7e', text: '#f0f9ff' },
  { bg: '#292524', accent: '#b7a652', ring: '#44403c', text: '#fafaf9' },
  { bg: '#3b2f1e', accent: '#d8c97e', ring: '#57462d', text: '#fefce8' },
];

function getInitials(name?: string | null): string {
  const words = String(name || 'PA')
    .replace(/[^A-Za-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 0 && !['LLC', 'WLL', 'LTD', 'INC', 'AND', 'OF'].includes(w.toUpperCase()));
  if (words.length === 0) return 'PA';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export const PartnerAgencyLogo: React.FC<PartnerAgencyLogoProps> = ({
  agencyId,
  name,
  logoUrl,
  size = 'md',
  className = '',
}) => {
  const boxClass = SIZE_CLASSES[size];
  const label = name ? `${name} logo` : 'Partner agency logo';

  if (logoUrl) {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 border border-slate-200 bg-white overflow-hidden p-0.5 ${boxClass} ${className}`}
        title={name || undefined}
      >
        <img src={logoUrl} alt={label} className="w-full h-full object-contain rounded-[3px]" />
      </span>
    );
  }

  // Bespoke vector crests for accredited partner agencies
  if (agencyId === 'ag-alzahra') {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${boxClass} ${className}`}
        title={name || 'Al-Zahra Domestic Staffing LLC'}
      >
        <svg viewBox="0 0 40 40" className="w-full h-full" role="img" aria-label={label}>
          <rect width="40" height="40" rx="8" fill="#064e3b" />
          <rect x="2.5" y="2.5" width="35" height="35" rx="6" fill="none" stroke="#9f8e3e" strokeOpacity="0.55" strokeWidth="1.2" />
          {/* Geometric floral/star emblem */}
          <path
            d="M20 7.5C22.4 12.2 24.4 14.2 29.5 16.5C24.4 18.8 22.4 20.8 20 25.5C17.6 20.8 15.6 18.8 10.5 16.5C15.6 14.2 17.6 12.2 20 7.5Z"
            fill="#9f8e3e"
          />
          <circle cx="20" cy="16.5" r="2.6" fill="#064e3b" />
          <text
            x="20"
            y="34.2"
            textAnchor="middle"
            fill="#ecfdf5"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            letterSpacing="0.8"
          >
            AZ
          </text>
        </svg>
      </span>
    );
  }

  if (agencyId === 'ag-eurohome') {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${boxClass} ${className}`}
        title={name || 'EuroHome & Asia Household Placement'}
      >
        <svg viewBox="0 0 40 40" className="w-full h-full" role="img" aria-label={label}>
          <rect width="40" height="40" rx="8" fill="#1e293b" />
          <rect x="2.5" y="2.5" width="35" height="35" rx="6" fill="none" stroke="#9f8e3e" strokeOpacity="0.6" strokeWidth="1.2" />
          {/* Architectural roofline + bridge arc */}
          <path
            d="M9 21L20 11L31 21"
            fill="none"
            stroke="#c9b866"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12.5 23.5C15.8 20.8 24.2 20.8 27.5 23.5"
            fill="none"
            stroke="#38bdf8"
            strokeOpacity="0.7"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <text
            x="20"
            y="34.2"
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            letterSpacing="0.8"
          >
            EH
          </text>
        </svg>
      </span>
    );
  }

  if (agencyId === 'ag-alnoor') {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${boxClass} ${className}`}
        title={name || 'Al-Noor Domestic Recruitment WLL'}
      >
        <svg viewBox="0 0 40 40" className="w-full h-full" role="img" aria-label={label}>
          <rect width="40" height="40" rx="8" fill="#292524" />
          <rect x="2.5" y="2.5" width="35" height="35" rx="6" fill="none" stroke="#9f8e3e" strokeOpacity="0.6" strokeWidth="1.2" />
          {/* Octagonal lantern crest */}
          <polygon
            points="20,8 26.5,11.5 28,18.5 23.5,24 16.5,24 12,18.5 13.5,11.5"
            fill="none"
            stroke="#c9b866"
            strokeWidth="2"
          />
          <circle cx="20" cy="16.5" r="2.8" fill="#9f8e3e" />
          <text
            x="20"
            y="34.2"
            textAnchor="middle"
            fill="#fafaf9"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            letterSpacing="0.8"
          >
            AN
          </text>
        </svg>
      </span>
    );
  }

  const palette = PALETTES[hashSeed(`${agencyId || ''}:${name || ''}`) % PALETTES.length];
  const initials = getInitials(name);

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${boxClass} ${className}`}
      title={name || undefined}
    >
      <svg viewBox="0 0 40 40" className="w-full h-full" role="img" aria-label={label}>
        <rect width="40" height="40" rx="8" fill={palette.bg} />
        <rect x="2.5" y="2.5" width="35" height="35" rx="6" fill="none" stroke={palette.accent} strokeOpacity="0.65" strokeWidth="1.2" />
        <path d="M12 13L20 8.5L28 13" fill="none" stroke={palette.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text
          x="20"
          y="28.5"
          textAnchor="middle"
          fill={palette.text}
          fontSize="12.5"
          fontWeight="700"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          letterSpacing="0.6"
        >
          {initials}
        </text>
      </svg>
    </span>
  );
};
