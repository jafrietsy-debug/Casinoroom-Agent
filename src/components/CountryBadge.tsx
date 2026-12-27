import { useState } from 'react';

const ISO_CODE_REGEX = /^[A-Z]{2}$/;
const RESERVED_CODES = new Set(['XX', 'ZZ', 'T1', 'A1', 'A2', 'O1', 'EU', 'AP']);

let regionDisplay: Intl.DisplayNames | null = null;
try {
  regionDisplay = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  regionDisplay = null;
}

function isoToFlagEmoji(code: string): string {
  const base = 0x1f1e6;
  const first = base + (code.charCodeAt(0) - 65);
  const second = base + (code.charCodeAt(1) - 65);
  return String.fromCodePoint(first, second);
}

interface CountryBadgeProps {
  countryCode?: string;
  countryName?: string;
  compact?: boolean;
}

export function CountryBadge({ countryCode, countryName, compact = false }: CountryBadgeProps) {
  const [failedCode, setFailedCode] = useState<string | null>(null);

  const code = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  if (!ISO_CODE_REGEX.test(code) || RESERVED_CODES.has(code)) {
    return null;
  }

  let resolvedName = typeof countryName === 'string' ? countryName.trim() : '';
  if (!resolvedName && regionDisplay) {
    try {
      const display = regionDisplay.of(code);
      if (display && display !== code) resolvedName = display;
    } catch {
      resolvedName = '';
    }
  }
  const label = resolvedName || code;
  const lower = code.toLowerCase();
  const imgFailed = failedCode === code;

  return (
    <span
      title={label}
      aria-label={`Country: ${label}`}
      className={`inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 text-[#E2E8F0] shrink-0 max-w-[130px] ${
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px] leading-tight'
      }`}
    >
      {!imgFailed ? (
        <img
          key={code}
          src={`https://flagcdn.com/w40/${lower}.png`}
          srcSet={`https://flagcdn.com/w80/${lower}.png 2x`}
          alt={`${label} flag`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedCode(code)}
          className="w-3.5 h-2.5 rounded-[1px] object-cover shrink-0"
        />
      ) : (
        <span aria-hidden="true" className="text-[11px] leading-none shrink-0">
          {isoToFlagEmoji(code)}
        </span>
      )}
      <span className="truncate font-medium">{label}</span>
    </span>
  );
}
