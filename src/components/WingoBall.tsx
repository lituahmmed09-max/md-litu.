import React from 'react';

interface WingoChipBallProps {
  number: number;
  size?: 'md' | 'lg';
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
      ? 'border-[#DC2626]'
      : n === 5
        ? 'border-[#16A34A]'
        : n % 2 === 1
          ? 'border-[#15803D]'
          : 'border-[#B91C1C]';

  const outerDim = size === 'lg' ? 'w-12 h-12 sm:w-13 sm:h-13 p-[4px]' : 'w-9 h-9 p-[3px]';
  const textClass = size === 'lg' ? 'text-xl' : 'text-sm';

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full shadow-md select-none ${outerDim} ${outerChipClass}`}
    >
      {/* Inner solid rim + crisp white face */}
      <span
        className={`w-full h-full rounded-full bg-white border-2 ${middleRingBorder} flex items-center justify-center shadow-inner`}
      >
        {n === 0 ? (
          <span
            className={`font-display font-black leading-none bg-gradient-to-br from-[#DC2626] via-[#B91C1C] to-[#7C3AED] bg-clip-text text-transparent ${textClass}`}
          >
            0
          </span>
        ) : n === 5 ? (
          <span
            className={`font-display font-black leading-none bg-gradient-to-br from-[#16A34A] via-[#059669] to-[#7C3AED] bg-clip-text text-transparent ${textClass}`}
          >
            5
          </span>
        ) : n % 2 === 1 ? (
          <span className={`font-display font-black leading-none text-[#16A34A] ${textClass}`}>
            {n}
          </span>
        ) : (
          <span className={`font-display font-black leading-none text-[#DC2626] ${textClass}`}>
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
        className={`font-display font-black tabular-nums bg-gradient-to-r from-[#DC2626] to-[#7C3AED] bg-clip-text text-transparent ${sizeCls}`}
      >
        0
      </span>
    );
  }
  if (n === 5) {
    return (
      <span
        className={`font-display font-black tabular-nums bg-gradient-to-r from-[#16A34A] to-[#7C3AED] bg-clip-text text-transparent ${sizeCls}`}
      >
        5
      </span>
    );
  }
  if (n % 2 === 1) {
    return <span className={`font-display font-black tabular-nums text-[#16A34A] ${sizeCls}`}>{n}</span>;
  }
  return <span className={`font-display font-black tabular-nums text-[#DC2626] ${sizeCls}`}>{n}</span>;
};

export const WingoSmallBall: React.FC<{ number: number; active?: boolean }> = ({
  number,
  active = true,
}) => {
  const n = Math.max(0, Math.min(9, Math.trunc(number)));
  if (!active) {
    return (
      <span className="w-6 h-6 mx-auto rounded-full text-[11px] font-mono flex items-center justify-center text-slate-300 bg-white border border-slate-100">
        {n}
      </span>
    );
  }

  const bg =
    n === 0
      ? 'bg-gradient-to-br from-[#DC2626] to-[#7C3AED] text-white'
      : n === 5
        ? 'bg-gradient-to-br from-[#16A34A] to-[#7C3AED] text-white'
        : n % 2 === 1
          ? 'bg-[#16A34A] text-white'
          : 'bg-[#DC2626] text-white';

  return (
    <span
      className={`w-6 h-6 mx-auto rounded-full text-[11px] font-mono font-extrabold flex items-center justify-center shadow-xs ${bg}`}
    >
      {n}
    </span>
  );
};
