import React from 'react';

interface WingoChipBallProps {
  number: number;
  size?: 'xs' | 'md' | 'lg';
}

export const WingoChipBall: React.FC<WingoChipBallProps> = ({ number, size = 'lg' }) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));

  const outerChipClass =
    n === 0
      ? 'wingo-chip-red-violet'
      : n === 5
        ? 'wingo-chip-green-violet'
        : n % 2 === 1
          ? 'wingo-chip-green'
          : 'wingo-chip-red';

  const middleRingBorder =
    n === 0
      ? 'border-[#EF4444]'
      : n === 5
        ? 'border-[#16A34A]'
        : n % 2 === 1
          ? 'border-[#16A34A]'
          : 'border-[#EF4444]';

  const outerDim =
    size === 'xs'
      ? 'w-6 h-6 p-[2px]'
      : size === 'md'
        ? 'w-9 h-9 p-[3px]'
        : 'w-12 h-12 sm:w-13 sm:h-13 p-[4px]';

  const innerBorderWidth = size === 'xs' ? 'border' : 'border-2';
  const textClass = size === 'xs' ? 'text-[11px]' : size === 'md' ? 'text-sm' : 'text-[22px]';

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shadow-[0_3px_6px_rgba(15,23,42,0.18)] select-none shrink-0 ${outerDim} ${outerChipClass}`}
    >
      {/* Subtle 3D glossy inner disc */}
      <span
        className={`relative w-full h-full rounded-full bg-gradient-to-b from-white via-[#F8FAFC] to-[#E2E8F0] ${innerBorderWidth} ${middleRingBorder} flex items-center justify-center shadow-inner overflow-hidden`}
      >
        <span className="pointer-events-none absolute inset-x-1 top-0.5 h-1/3 rounded-full bg-white/80 blur-[0.5px]" />
        {n === 0 ? (
          <span
            className={`relative font-display font-black leading-none bg-gradient-to-b from-[#EF4444] via-[#EF4444] to-[#A855F7] bg-clip-text text-transparent ${textClass}`}
          >
            0
          </span>
        ) : n === 5 ? (
          <span
            className={`relative font-display font-black leading-none bg-gradient-to-b from-[#16A34A] via-[#16A34A] to-[#A855F7] bg-clip-text text-transparent ${textClass}`}
          >
            5
          </span>
        ) : n % 2 === 1 ? (
          <span className={`relative font-display font-black leading-none text-[#16A34A] ${textClass}`}>
            {n}
          </span>
        ) : (
          <span className={`relative font-display font-black leading-none text-[#EF4444] ${textClass}`}>
            {n}
          </span>
        )}
      </span>
    </span>
  );
};

export const WingoResultDigit: React.FC<{ number: number; size?: 'sm' | 'md' }> = ({
  number,
  size = 'md',
}) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));
  const sizeCls = size === 'sm' ? 'text-base' : 'text-xl';

  if (n === 0) {
    return (
      <span
        className={`font-display font-black tabular-nums bg-gradient-to-b from-[#EF4444] to-[#A855F7] bg-clip-text text-transparent ${sizeCls}`}
      >
        0
      </span>
    );
  }
  if (n === 5) {
    return (
      <span
        className={`font-display font-black tabular-nums bg-gradient-to-b from-[#16A34A] to-[#A855F7] bg-clip-text text-transparent ${sizeCls}`}
      >
        5
      </span>
    );
  }
  if (n % 2 === 1) {
    return <span className={`font-display font-black tabular-nums text-[#16A34A] ${sizeCls}`}>{n}</span>;
  }
  return <span className={`font-display font-black tabular-nums text-[#EF4444] ${sizeCls}`}>{n}</span>;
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
