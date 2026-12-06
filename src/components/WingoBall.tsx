import React, { useId } from 'react';

interface WingoChipBallProps {
  number: number;
  size?: 'xs' | 'md' | 'lg';
}

export const WingoChipBall: React.FC<WingoChipBallProps> = ({ number, size = 'lg' }) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));
  const uid = useId().replace(/:/g, '');

  const isZero = n === 0;
  const isFive = n === 5;
  const isOdd = n % 2 === 1;

  const sizeClass =
    size === 'xs'
      ? 'w-[26px] h-[26px] sm:w-7 sm:h-7'
      : size === 'md'
        ? 'w-9 h-9'
        : 'w-full max-w-[58px] aspect-square';

  // Primary hue tokens matching Android DX/RWIN lottery spheres
  const primaryStart = isZero || !isOdd ? '#FB7185' : '#4ADE80';
  const primaryMid = isZero || !isOdd ? '#EF4444' : '#22C55E';
  const primaryEnd = isZero || !isOdd ? '#DC2626' : '#15803D';

  const digitFill = isZero
    ? `url(#${uid}-digit-0)`
    : isFive
      ? `url(#${uid}-digit-5)`
      : isOdd
        ? '#18B45A'
        : '#F04444';

  const ringStroke = isZero || !isOdd ? '#F87171' : '#34D399';

  return (
    <span
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${sizeClass}`}
      aria-label={`Number ${n}`}
    >
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full overflow-visible drop-shadow-[0_2px_4px_rgba(15,23,42,0.18)]"
      >
        <defs>
          {/* Main sphere radial shading */}
          <linearGradient id={`${uid}-base`} x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor={primaryStart} />
            <stop offset="52%" stopColor={primaryMid} />
            <stop offset="100%" stopColor={primaryEnd} />
          </linearGradient>

          {/* Violet half gradient for 0 and 5 */}
          <linearGradient id={`${uid}-violet`} x1="25%" y1="20%" x2="90%" y2="95%">
            <stop offset="0%" stopColor="#C084FC" />
            <stop offset="55%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#7E22CE" />
          </linearGradient>

          {/* Inner white pearl disc */}
          <radialGradient id={`${uid}-center`} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="68%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#E4E9F2" />
          </radialGradient>

          {/* Top specular shine */}
          <linearGradient id={`${uid}-shine`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          {/* Split digit gradients for 0 (Red -> Violet) and 5 (Green -> Violet) */}
          <linearGradient id={`${uid}-digit-0`} x1="0%" y1="15%" x2="100%" y2="90%">
            <stop offset="0%" stopColor="#F43F5E" />
            <stop offset="48%" stopColor="#EF4444" />
            <stop offset="56%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#9333EA" />
          </linearGradient>

          <linearGradient id={`${uid}-digit-5`} x1="0%" y1="15%" x2="100%" y2="90%">
            <stop offset="0%" stopColor="#22C55E" />
            <stop offset="48%" stopColor="#16A34A" />
            <stop offset="56%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#9333EA" />
          </linearGradient>
        </defs>

        {/* Outer sphere body */}
        <circle cx="50" cy="50" r="47" fill={`url(#${uid}-base)`} />

        {/* Diagonal bottom-right violet half for 0 (Red/Violet) and 5 (Green/Violet) */}
        {(isZero || isFive) && (
          <path
            d="M 83.23 16.77 A 47 47 0 0 1 16.77 83.23 Z"
            fill={`url(#${uid}-violet)`}
          />
        )}

        {/* Subtle outer rim highlight */}
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.22"
          strokeWidth="1.5"
        />

        {/* 4 curved white rim dashes centered at 12, 3, 6, 9 o'clock */}
        <circle
          cx="50"
          cy="50"
          r="40.5"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.95"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeDasharray="35.5 28.12"
          transform="rotate(-25 50 50)"
        />

        {/* Colored inner bevel border */}
        <circle
          cx="50"
          cy="50"
          r="33.5"
          fill="none"
          stroke={ringStroke}
          strokeOpacity="0.45"
          strokeWidth="2.4"
        />

        {/* Center white pearl disc */}
        <circle
          cx="50"
          cy="50"
          r="31.5"
          fill={`url(#${uid}-center)`}
          stroke="#FFFFFF"
          strokeWidth="1.2"
        />

        {/* Subtle upper glossy reflection across sphere */}
        <ellipse cx="50" cy="24" rx="28" ry="14" fill={`url(#${uid}-shine)`} />

        {/* Crisp centered number */}
        <text
          x="50"
          y="53"
          textAnchor="middle"
          dominantBaseline="central"
          fill={digitFill}
          fontFamily="'Plus Jakarta Sans', 'DM Sans', ui-sans-serif, system-ui, sans-serif"
          fontWeight="800"
          fontSize="41"
        >
          {n}
        </text>
      </svg>
    </span>
  );
};

export const WingoResultDigit: React.FC<{ number: number; size?: 'sm' | 'md' }> = ({
  number,
  size = 'md',
}) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));
  const sizeCls = size === 'sm' ? 'text-base' : 'text-[22px] leading-none';

  if (n === 0) {
    return (
      <span
        className={`font-display font-extrabold tabular-nums bg-gradient-to-b from-[#EF4444] to-[#A855F7] bg-clip-text text-transparent ${sizeCls}`}
      >
        0
      </span>
    );
  }
  if (n === 5) {
    return (
      <span
        className={`font-display font-extrabold tabular-nums bg-gradient-to-b from-[#16A34A] to-[#A855F7] bg-clip-text text-transparent ${sizeCls}`}
      >
        5
      </span>
    );
  }
  if (n % 2 === 1) {
    return <span className={`font-display font-extrabold tabular-nums text-[#18B45A] ${sizeCls}`}>{n}</span>;
  }
  return <span className={`font-display font-extrabold tabular-nums text-[#F04444] ${sizeCls}`}>{n}</span>;
};

export const WingoSmallBall: React.FC<{ number: number; active?: boolean }> = ({
  number,
  active = true,
}) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));
  if (!active) {
    return (
      <span className="relative z-10 w-[18px] h-[18px] sm:w-5 sm:h-5 mx-auto rounded-full text-[10px] font-mono font-medium flex items-center justify-center text-slate-400 bg-white border border-slate-300 select-none">
        {n}
      </span>
    );
  }

  const bg =
    n === 0
      ? 'bg-gradient-to-br from-[#EF4444] via-[#EF4444] to-[#A855F7] text-white'
      : n === 5
        ? 'bg-gradient-to-br from-[#16A34A] via-[#16A34A] to-[#A855F7] text-white'
        : n % 2 === 1
          ? 'bg-[#16A34A] text-white'
          : 'bg-[#EF4444] text-white';

  return (
    <span
      className={`relative z-10 w-[18px] h-[18px] sm:w-5 sm:h-5 mx-auto rounded-full text-[10px] font-mono font-extrabold flex items-center justify-center shadow-xs select-none ${bg}`}
    >
      {n}
    </span>
  );
};
