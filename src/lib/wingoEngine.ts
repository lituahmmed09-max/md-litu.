import type { WingoColor, WingoInterval, WingoSize } from '../types/rwin';

export type GameCode = 'WINGO_30S' | 'WINGO_1M' | 'WINGO_3M' | 'WINGO_5M';
export type AndroidColorResult = 'GREEN' | 'RED' | 'GREEN_VIOLET' | 'RED_VIOLET';

export interface WingoGameSpec {
  gameCode: GameCode;
  interval: WingoInterval;
  duration: number;
  middleCode: string;
  label: string;
  shortLabel: string;
}

export const WINGO_GAMES: WingoGameSpec[] = [
  { gameCode: 'WINGO_30S', interval: '30s', duration: 30, middleCode: '10005', label: 'WinGo 30sec', shortLabel: '30S' },
  { gameCode: 'WINGO_1M', interval: '1m', duration: 60, middleCode: '10001', label: 'WinGo 1Min', shortLabel: '1M' },
  { gameCode: 'WINGO_3M', interval: '3m', duration: 180, middleCode: '10002', label: 'WinGo 3Min', shortLabel: '3M' },
  { gameCode: 'WINGO_5M', interval: '5m', duration: 300, middleCode: '10003', label: 'WinGo 5Min', shortLabel: '5M' },
];

export function getGameSpecByInterval(interval: WingoInterval): WingoGameSpec {
  return WINGO_GAMES.find((g) => g.interval === interval) || WINGO_GAMES[0];
}

export function getGameSpecByCode(gameCode: string): WingoGameSpec {
  const upper = String(gameCode || '').toUpperCase();
  return WINGO_GAMES.find((g) => g.gameCode === upper) || WINGO_GAMES[0];
}

export function intervalToGameCode(interval: WingoInterval): GameCode {
  return getGameSpecByInterval(interval).gameCode;
}

export function gameCodeToInterval(gameCode: string): WingoInterval {
  return getGameSpecByCode(gameCode).interval;
}

// Synchronous pure-JS SHA-256 returning raw 32-byte digest (matches WebCrypto & Java MessageDigest.getInstance("SHA-256"))
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Bytes(input: string): Uint8Array {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export function sha256Hex(input: string): string {
  const bytes = sha256Bytes(input);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function colorResultForNumber(num: number): AndroidColorResult {
  const n = Math.trunc(num);
  if (n === 0) return 'RED_VIOLET';
  if (n === 5) return 'GREEN_VIOLET';
  if (n === 1 || n === 3 || n === 7 || n === 9) return 'GREEN';
  return 'RED';
}

export function sizeResultForNumber(num: number): WingoSize {
  return Math.trunc(num) >= 5 ? 'BIG' : 'SMALL';
}

export function colorResultToDots(colorResult: string): WingoColor[] {
  const upper = String(colorResult || '').toUpperCase();
  if (upper === 'RED_VIOLET') return ['RED', 'VIOLET'];
  if (upper === 'GREEN_VIOLET') return ['GREEN', 'VIOLET'];
  if (upper === 'VIOLET') return ['VIOLET'];
  if (upper === 'GREEN') return ['GREEN'];
  return ['RED'];
}

export interface WingoPeriodInfo {
  gameCode: GameCode;
  interval: WingoInterval;
  durationSec: number;
  middleCode: string;
  periodId: string;
  roundId: string;
  periodIndex: number;
  remainingSec: number;
}

export function getWingoPeriodInfo(
  gameOrInterval: GameCode | WingoInterval,
  nowMillis: number = Date.now()
): WingoPeriodInfo {
  const spec =
    gameOrInterval.startsWith('WINGO_')
      ? getGameSpecByCode(gameOrInterval)
      : getGameSpecByInterval(gameOrInterval as WingoInterval);

  const duration = spec.duration;
  const nowSeconds = Math.floor(nowMillis / 1000);
  const secondsInDay = ((nowSeconds % 86400) + 86400) % 86400;
  const periodIndex = Math.floor(secondsInDay / duration) + 1;
  const remainingSec = Math.max(1, duration - (secondsInDay % duration));

  const d = new Date(nowSeconds * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const utcDateStr = `${yyyy}${mm}${dd}`;

  const periodId = `${utcDateStr}${spec.middleCode}${String(periodIndex).padStart(4, '0')}`;
  const roundId = `${spec.gameCode}_${periodId.replace(/-/g, '_')}`;

  return {
    gameCode: spec.gameCode,
    interval: spec.interval,
    durationSec: duration,
    middleCode: spec.middleCode,
    periodId,
    roundId,
    periodIndex,
    remainingSec,
  };
}

export interface RoundOverrideInput {
  roundId?: string;
  gameCode?: string;
  periodId?: string;
  winningNumber: number;
  sizeResult?: string;
  colorResult?: string;
}

export interface GameResultInput {
  roundId?: string;
  gameCode?: string;
  periodId?: string;
  winningNumber: number;
  sizeResult?: string;
  colorResult?: string;
  source?: string;
}

export interface ResolvedWingoOutcome {
  roundId: string;
  gameCode: GameCode;
  interval: WingoInterval;
  periodId: string;
  winningNumber: number;
  sizeResult: WingoSize;
  colorResult: AndroidColorResult;
  colors: WingoColor[];
  source: 'AUTO_HASH' | 'OWNER_LOCKED' | 'STORED_RESULT';
  proofHash: string;
}

export function resolveWingoOutcome(
  gameCode: GameCode,
  periodId: string,
  override?: RoundOverrideInput | null,
  storedResult?: GameResultInput | null
): ResolvedWingoOutcome {
  const spec = getGameSpecByCode(gameCode);
  const roundId = `${spec.gameCode}_${periodId.replace(/-/g, '_')}`;

  if (override && typeof override.winningNumber === 'number') {
    const num = Math.max(0, Math.min(9, Math.trunc(override.winningNumber)));
    const sizeResult: WingoSize =
      override.sizeResult === 'BIG' || override.sizeResult === 'SMALL'
        ? override.sizeResult
        : sizeResultForNumber(num);
    const colorResult: AndroidColorResult =
      override.colorResult === 'GREEN' ||
      override.colorResult === 'RED' ||
      override.colorResult === 'GREEN_VIOLET' ||
      override.colorResult === 'RED_VIOLET'
        ? override.colorResult
        : colorResultForNumber(num);
    const seed = `RWIN_OWNER_ROUND_V1|${roundId}|${num}|${sizeResult}|${colorResult}`;
    return {
      roundId,
      gameCode: spec.gameCode,
      interval: spec.interval,
      periodId,
      winningNumber: num,
      sizeResult,
      colorResult,
      colors: colorResultToDots(colorResult),
      source: 'OWNER_LOCKED',
      proofHash: sha256Hex(seed),
    };
  }

  if (storedResult && typeof storedResult.winningNumber === 'number') {
    const num = Math.max(0, Math.min(9, Math.trunc(storedResult.winningNumber)));
    const sizeResult: WingoSize =
      storedResult.sizeResult === 'BIG' || storedResult.sizeResult === 'SMALL'
        ? storedResult.sizeResult
        : sizeResultForNumber(num);
    const colorResult: AndroidColorResult =
      storedResult.colorResult === 'GREEN' ||
      storedResult.colorResult === 'RED' ||
      storedResult.colorResult === 'GREEN_VIOLET' ||
      storedResult.colorResult === 'RED_VIOLET'
        ? storedResult.colorResult
        : colorResultForNumber(num);
    const isOwner = String(storedResult.source || '').toUpperCase().includes('OWNER');
    const seed = isOwner
      ? `RWIN_OWNER_ROUND_V1|${roundId}|${num}|${sizeResult}|${colorResult}`
      : `RWIN_FAIR_ROUND_V1|${roundId}`;
    return {
      roundId,
      gameCode: spec.gameCode,
      interval: spec.interval,
      periodId,
      winningNumber: num,
      sizeResult,
      colorResult,
      colors: colorResultToDots(colorResult),
      source: isOwner ? 'OWNER_LOCKED' : 'STORED_RESULT',
      proofHash: sha256Hex(seed),
    };
  }

  const seed = `RWIN_FAIR_ROUND_V1|${roundId}`;
  const digest = sha256Bytes(seed);
  const unsignedInt = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  const num = unsignedInt % 10;
  const sizeResult = sizeResultForNumber(num);
  const colorResult = colorResultForNumber(num);

  return {
    roundId,
    gameCode: spec.gameCode,
    interval: spec.interval,
    periodId,
    winningNumber: num,
    sizeResult,
    colorResult,
    colors: colorResultToDots(colorResult),
    source: 'AUTO_HASH',
    proofHash: sha256Hex(seed),
  };
}

export function getRecentClosedPeriods(
  gameOrInterval: GameCode | WingoInterval,
  count: number = 60,
  nowMillis: number = Date.now()
): WingoPeriodInfo[] {
  const current = getWingoPeriodInfo(gameOrInterval, nowMillis);
  const stepMs = current.durationSec * 1000;
  const result: WingoPeriodInfo[] = [];
  for (let i = 1; i <= count; i++) {
    result.push(getWingoPeriodInfo(current.gameCode, nowMillis - i * stepMs));
  }
  return result;
}

export interface WingoMarketSignal {
  periodId: string;
  predictedSize: WingoSize;
  predictedNumber: number;
  confidence: number;
  reason: string;
}

export function analyzeWingoMarketTrend(
  closedHistoryDesc: ResolvedWingoOutcome[],
  targetPeriodId: string
): WingoMarketSignal {
  const windowSlice = closedHistoryDesc.slice(0, 30);
  if (windowSlice.length === 0) {
    const hash = sha256Bytes(`SIGNAL_FALLBACK|${targetPeriodId}`);
    const num = hash[0] % 10;
    return {
      periodId: targetPeriodId,
      predictedSize: sizeResultForNumber(num),
      predictedNumber: num,
      confidence: 66,
      reason: 'Baseline Trend',
    };
  }

  let bigCount = 0;
  let smallCount = 0;
  let recentBig = 0;
  let recentSmall = 0;
  let redRecent = 0;
  let greenRecent = 0;
  const digitFreq = new Array<number>(10).fill(0);
  const digitLastSeen = new Array<number>(10).fill(windowSlice.length + 1);

  windowSlice.forEach((item, idx) => {
    const n = Math.max(0, Math.min(9, Math.trunc(item.winningNumber)));
    if (n >= 5) {
      bigCount += 1;
      if (idx < 8) recentBig += 1;
    } else {
      smallCount += 1;
      if (idx < 8) recentSmall += 1;
    }
    if (idx < 6) {
      if (n % 2 === 1) greenRecent += 1;
      else redRecent += 1;
    }
    digitFreq[n] += 1;
    if (digitLastSeen[n] > idx) {
      digitLastSeen[n] = idx;
    }
  });

  // Measure current consecutive BIG or SMALL streak from most recent closed round
  const latestSize = windowSlice[0].sizeResult;
  let streak = 0;
  for (const item of windowSlice) {
    if (item.sizeResult === latestSize) streak += 1;
    else break;
  }

  const recentSig = windowSlice
    .slice(0, 4)
    .map((x) => String(x.winningNumber))
    .join('');
  const roundDigest = sha256Bytes(`SIGNAL_V2|${targetPeriodId}|${recentSig}`);

  let predictedSize: WingoSize;
  let reason: string;
  let confidence: number;

  const s0 = windowSlice[0]?.sizeResult;
  const s1 = windowSlice[1]?.sizeResult;
  const s2 = windowSlice[2]?.sizeResult;
  const s3 = windowSlice[3]?.sizeResult;

  if (streak >= 3) {
    predictedSize = latestSize === 'BIG' ? 'SMALL' : 'BIG';
    reason = `${latestSize} Streak (${streak}x) Reversal`;
    confidence = Math.min(89, 70 + streak * 4);
  } else if (s0 && s1 && s2 && s3 && s0 === s1 && s2 === s3 && s0 !== s2) {
    // 2-2 pair pattern (e.g. BB SS -> B)
    predictedSize = s0 === 'BIG' ? 'SMALL' : 'BIG';
    reason = '2x2 Pair Cycle';
    confidence = 76;
  } else if (s0 && s1 && s2 && s0 !== s1 && s1 === s2 && s0 !== s2) {
    // Mirror / alternating bounce
    predictedSize = s1;
    reason = 'Alternating Mirror';
    confidence = 74;
  } else if (Math.abs(recentBig - recentSmall) >= 4) {
    predictedSize = recentBig > recentSmall ? 'SMALL' : 'BIG';
    reason = 'Short-Window Rebalance';
    confidence = Math.min(85, 68 + Math.abs(recentBig - recentSmall) * 3);
  } else if (Math.abs(bigCount - smallCount) >= 6) {
    predictedSize = bigCount > smallCount ? 'SMALL' : 'BIG';
    reason = '30-Round Mean Revert';
    confidence = Math.min(82, 66 + Math.abs(bigCount - smallCount));
  } else {
    // Balanced market: blend momentum with round transition signal
    const followTrend = (roundDigest[0] % 10) < 6;
    predictedSize = followTrend ? latestSize : latestSize === 'BIG' ? 'SMALL' : 'BIG';
    reason = followTrend ? 'Momentum Wave' : 'Counter-Trend Shift';
    confidence = 67 + (roundDigest[1] % 9);
  }

  // Select best digit within predictedSize without getting stuck on one cold number
  const candidates = predictedSize === 'BIG' ? [5, 6, 7, 8, 9] : [0, 1, 2, 3, 4];
  const favorOdd = redRecent > greenRecent;
  const favorEven = greenRecent > redRecent;
  const lastActual = windowSlice[0].winningNumber;
  const secondActual = windowSlice[1]?.winningNumber ?? -1;

  let bestDigit = candidates[0];
  let bestScore = -Infinity;

  candidates.forEach((d, idx) => {
    const cappedGap = Math.min(4, digitLastSeen[d]);
    const freqNorm = 1 - Math.min(1, digitFreq[d] / Math.max(1, windowSlice.length * 0.25));
    const colorBoost =
      (favorOdd && d % 2 === 1) || (favorEven && d % 2 === 0) ? 0.85 : 0;
    const immediateRepeatPenalty = d === lastActual ? -1.4 : d === secondActual ? -0.5 : 0;
    const entropyWave = (roundDigest[(idx + 2) % roundDigest.length] / 255) * 2.25;

    const score =
      cappedGap * 0.42 +
      freqNorm * 0.75 +
      colorBoost +
      immediateRepeatPenalty +
      entropyWave;

    if (score > bestScore) {
      bestScore = score;
      bestDigit = d;
    }
  });

  return {
    periodId: targetPeriodId,
    predictedSize,
    predictedNumber: bestDigit,
    confidence,
    reason,
  };
}

