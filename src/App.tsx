import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import {
  Bomb,
  Flag,
  Clock,
  RotateCcw,
  Volume2,
  VolumeX,
  Trophy,
  MousePointerClick,
  Minus,
  Plus,
  Sun,
  Moon,
  Sparkles,
  Smartphone,
} from 'lucide-react';

type DifficultyKey = 'beginner' | 'intermediate' | 'expert';

const GameSystemTheme = registerPlugin<{ apply(options: { dark: boolean }): Promise<void> }>('GameSystemTheme');

interface DifficultyConfig {
  key: DifficultyKey;
  label: string;
  rows: number;
  cols: number;
  mines: number;
}

const DIFFICULTIES: Record<DifficultyKey, DifficultyConfig> = {
  beginner: {
    key: 'beginner',
    label: 'Cơ bản (9×9)',
    rows: 9,
    cols: 9,
    mines: 10,
  },
  intermediate: {
    key: 'intermediate',
    label: 'Trung bình (16×16)',
    rows: 16,
    cols: 16,
    mines: 40,
  },
  expert: {
    key: 'expert',
    label: 'Chuyên gia (16×30)',
    rows: 16,
    cols: 30,
    mines: 99,
  },
};

interface CellData {
  r: number;
  c: number;
  isMine: boolean;
  isRevealed: boolean;
  isFlagged: boolean;
  neighborMines: number;
  exploded?: boolean;
  wrongFlag?: boolean;
  revealDelayMs?: number;
  justRevealed?: boolean;
}

type GameStatus = 'IDLE' | 'PLAYING' | 'WON' | 'LOST';

interface ParticleItem {
  id: string;
  tx: number;
  ty: number;
  color: string;
  size: number;
  dur: number;
}

interface BurstEffect {
  id: number;
  x: number;
  y: number;
  variant: 'safe' | 'cascade' | 'explosion' | 'win';
  label?: string;
  subLabel?: string;
  particles: ParticleItem[];
}

interface SavedGame {
  difficulty: DifficultyKey;
  board: CellData[][];
  status: GameStatus;
  flagsCount: number;
  seconds: number;
  soundEnabled: boolean;
  touchFlagMode: boolean;
  darkMode: boolean;
  bestTimes: Record<DifficultyKey, number | null>;
}

const STORAGE_KEY = 'minesweeper-reborn:game:v1';
const TIME_STORAGE_KEY = `${STORAGE_KEY}:seconds`;

interface BoardActions {
  startLongPress: (r: number, c: number, pointerType: string) => void;
  cancelLongPress: () => void;
  handleCellClick: (r: number, c: number) => void;
  handleCellDoubleClick: (r: number, c: number) => void;
  toggleFlag: (r: number, c: number) => void;
}

function readSavedGame(): SavedGame | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedGame>;
    const key = saved.difficulty;
    const config = key ? DIFFICULTIES[key] : undefined;
    const board = saved.board;
    const boardIsValid =
      !!config &&
      Array.isArray(board) &&
      board.length === config.rows &&
      board.every((row) => Array.isArray(row) && row.length === config.cols);
    const bestTimes = saved.bestTimes;
    const storedSeconds = window.localStorage.getItem(TIME_STORAGE_KEY);
    const seconds = storedSeconds === null ? saved.seconds : Number(storedSeconds);

    return {
      difficulty: boardIsValid ? key! : 'beginner',
      board: boardIsValid ? board! : createEmptyBoard(DIFFICULTIES.beginner.rows, DIFFICULTIES.beginner.cols),
      status: boardIsValid && (saved.status === 'PLAYING' || saved.status === 'WON' || saved.status === 'LOST')
        ? saved.status
        : 'IDLE',
      flagsCount: typeof saved.flagsCount === 'number' ? saved.flagsCount : 0,
      seconds: typeof seconds === 'number' && Number.isFinite(seconds) ? Math.min(999, Math.max(0, seconds)) : 0,
      soundEnabled: saved.soundEnabled !== false,
      touchFlagMode: saved.touchFlagMode === true,
      darkMode: saved.darkMode !== false,
      bestTimes: {
        beginner: typeof bestTimes?.beginner === 'number' ? bestTimes.beginner : null,
        intermediate: typeof bestTimes?.intermediate === 'number' ? bestTimes.intermediate : null,
        expert: typeof bestTimes?.expert === 'number' ? bestTimes.expert : null,
      },
    };
  } catch {
    return null;
  }
}

const MODERN_NUMBER_STYLES: Record<number, { dark: string; light: string }> = {
  1: { dark: 'text-sky-400', light: 'text-blue-600' },
  2: { dark: 'text-emerald-400', light: 'text-emerald-600' },
  3: { dark: 'text-rose-400', light: 'text-rose-600' },
  4: { dark: 'text-violet-400', light: 'text-indigo-700' },
  5: { dark: 'text-amber-400', light: 'text-amber-700' },
  6: { dark: 'text-teal-300', light: 'text-teal-700' },
  7: { dark: 'text-fuchsia-400', light: 'text-purple-800' },
  8: { dark: 'text-slate-300', light: 'text-slate-600' },
};

function formatCounter(value: number): string {
  const clamped = Math.max(-99, Math.min(999, value));
  if (clamped < 0) {
    return '-' + String(Math.abs(clamped)).padStart(2, '0');
  }
  return String(clamped).padStart(3, '0');
}

function createEmptyBoard(rows: number, cols: number): CellData[][] {
  const board: CellData[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: CellData[] = [];
    for (let c = 0; c < cols; c++) {
      row.push({
        r,
        c,
        isMine: false,
        isRevealed: false,
        isFlagged: false,
        neighborMines: 0,
        revealDelayMs: 0,
        justRevealed: false,
      });
    }
    board.push(row);
  }
  return board;
}

export default function App() {
  const [savedGame] = useState(readSavedGame);
  const [difficulty, setDifficulty] = useState<DifficultyConfig>(
    () => DIFFICULTIES[savedGame?.difficulty ?? 'beginner']
  );
  const [board, setBoard] = useState<CellData[][]>(() =>
    savedGame?.board ?? createEmptyBoard(DIFFICULTIES.beginner.rows, DIFFICULTIES.beginner.cols)
  );
  const [status, setStatus] = useState<GameStatus>(() => savedGame?.status ?? 'IDLE');
  const [flagsCount, setFlagsCount] = useState<number>(() => savedGame?.flagsCount ?? 0);
  const [seconds, setSeconds] = useState<number>(() => savedGame?.seconds ?? 0);
  const [isPressingCell, setIsPressingCell] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => savedGame?.soundEnabled ?? true);
  const [touchFlagMode, setTouchFlagMode] = useState<boolean>(() => savedGame?.touchFlagMode ?? false);
  const [darkMode, setDarkMode] = useState<boolean>(() => savedGame?.darkMode ?? true);
  const [bestTimes, setBestTimes] = useState<Record<DifficultyKey, number | null>>(
    () => savedGame?.bestTimes ?? { beginner: null, intermediate: null, expert: null }
  );
  const [isAppActive, setIsAppActive] = useState(true);
  const [boardZoom, setBoardZoom] = useState(1);
  const [streak, setStreak] = useState<number>(0);
  const [bursts, setBursts] = useState<BurstEffect[]>([]);
  const [boardFlash, setBoardFlash] = useState<'none' | 'safe' | 'cascade' | 'danger' | 'win'>('none');
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const isLandscape = viewport.width > viewport.height;
  const isCompactLandscape = isLandscape && viewport.height < 600;
  const isTabletLayout = isLandscape && viewport.width >= 1000 && viewport.height >= 600;
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);
  const nativePortrait = Capacitor.isNativePlatform() && viewport.width <= viewport.height;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const burstIdRef = useRef<number>(1);
  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const stageSlotRef = useRef<HTMLDivElement | null>(null);
  const boardActionsRef = useRef<BoardActions | null>(null);
  const secondsRef = useRef(seconds);
  secondsRef.current = seconds;
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const touchFlagModeRef = useRef(touchFlagMode);
  touchFlagModeRef.current = touchFlagMode;

  useEffect(() => {
    if (Capacitor.isNativePlatform() && isAppActive) {
      void GameSystemTheme.apply({ dark: darkMode }).catch(() => undefined);
    }
  }, [darkMode, isAppActive]);

  const triggerHaptic = useCallback((kind: 'light' | 'success' | 'error' = 'light') => {
    if (Capacitor.isNativePlatform()) {
      if (kind === 'success' || kind === 'error') {
        void Haptics.notification({
          type: kind === 'success' ? NotificationType.Success : NotificationType.Error,
        });
      } else {
        void Haptics.impact({ style: ImpactStyle.Light });
      }
    } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(kind === 'error' ? [35, 30, 55] : kind === 'success' ? [18, 25, 35] : 12);
    }
  }, []);

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    const slot = stageSlotRef.current;
    if (!isLandscape || !slot) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        setStageSize(previous => previous?.width === width && previous.height === height ? previous : { width, height });
      }
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [isLandscape, nativePortrait]);

  useEffect(() => {
    try {
      const saved: SavedGame = {
        difficulty: difficulty.key,
        board,
        status,
        flagsCount,
        seconds: secondsRef.current,
        soundEnabled,
        touchFlagMode,
        darkMode,
        bestTimes,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // A storage quota or privacy setting should not interrupt a game.
    }
  }, [difficulty, board, status, flagsCount, soundEnabled, touchFlagMode, darkMode, bestTimes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TIME_STORAGE_KEY, String(seconds));
    } catch {
      // Storage may be unavailable in a browser.
    }
  }, [seconds]);

  useEffect(() => {
    const updateVisibility = () => setIsAppActive(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', updateVisibility);

    let disposed = false;
    let stateHandle: { remove: () => Promise<void> } | undefined;
    let backHandle: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => setIsAppActive(isActive))
        .then((handle) => {
          if (disposed) void handle.remove();
          else stateHandle = handle;
        });
      void CapacitorApp.addListener('backButton', () => {
        if (touchFlagModeRef.current) {
          setTouchFlagMode(false);
        } else if (window.history.length > 1) {
          window.history.back();
        } else {
          void CapacitorApp.exitApp();
        }
      }).then((handle) => {
        if (disposed) void handle.remove();
        else backHandle = handle;
      });
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', updateVisibility);
      void stateHandle?.remove();
      void backHandle?.remove();
    };
  }, []);

  // Sinh hiệu ứng hạt (particles) + vòng sóng xung kích + nhãn nổi ngay tại vị trí ô vừa bấm
  const spawnBurstAtCell = useCallback(
    (
      r: number,
      c: number,
      cellSizePx: number,
      gapSizePx: number,
      variant: 'safe' | 'cascade' | 'explosion' | 'win',
      label?: string,
      subLabel?: string
    ) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const paddingOffset = 8; // p-2 của khung chứa lưới
      const centerX = paddingOffset + c * (cellSizePx + gapSizePx) + cellSizePx / 2;
      const centerY = paddingOffset + r * (cellSizePx + gapSizePx) + cellSizePx / 2;

      const count = Math.round((window.innerWidth >= 1000 ? 0.65 : 1) *
        (variant === 'explosion' ? 22 : variant === 'win' ? 28 : variant === 'cascade' ? 16 : 9));
      const palette =
        variant === 'explosion'
          ? ['#ef4444', '#f97316', '#facc15', '#fb7185', '#ffffff']
          : variant === 'win'
          ? ['#10b981', '#38bdf8', '#facc15', '#a78bfa', '#f472b6']
          : variant === 'cascade'
          ? ['#34d399', '#38bdf8', '#2dd4bf', '#a7f3d0']
          : ['#34d399', '#6ee7b7', '#38bdf8'];

      const particles: ParticleItem[] = Array.from({ length: count }).map((_, idx) => {
        const angle = (Math.PI * 2 * idx) / count + (Math.random() - 0.5) * 0.35;
        const minDist = variant === 'explosion' ? 28 : variant === 'cascade' ? 24 : 16;
        const maxDist = variant === 'explosion' ? 78 : variant === 'win' ? 95 : variant === 'cascade' ? 62 : 36;
        const distance = minDist + Math.random() * (maxDist - minDist);
        return {
          id: `${idx}-${Math.random()}`,
          tx: Math.round(Math.cos(angle) * distance),
          ty: Math.round(Math.sin(angle) * distance),
          color: palette[idx % palette.length],
          size: variant === 'explosion' ? 6 + Math.round(Math.random() * 4) : 5 + Math.round(Math.random() * 3),
          dur: variant === 'explosion' ? 620 : 520,
        };
      });

      const id = burstIdRef.current++;
      setBursts((prev) => [
        ...prev.slice(-8),
        { id, x: centerX, y: centerY, variant, label, subLabel, particles },
      ]);

      setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.id !== id));
      }, 900);
    },
    []
  );

  // Trigger hào quang viền bàn cờ khi bấm đúng hoặc bấm sai
  const triggerBoardAura = useCallback((type: 'safe' | 'cascade' | 'danger' | 'win') => {
    setBoardFlash(type);
    setTimeout(() => {
      setBoardFlash((prev) => (prev === type ? 'none' : prev));
    }, 550);
  }, []);

  // Hệ thống âm thanh sống động cho bấm đúng, mở loang, cắm cờ, nổ mìn liên hoàn & chiến thắng
  const playSound = useCallback(
    (type: 'click' | 'cascade' | 'flag' | 'boom' | 'win', comboCount = 1) => {
      if (!soundEnabled) return;
      try {
        if (!audioCtxRef.current) {
          const AudioContextClass =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtxRef.current = new AudioContextClass();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume();
        }
        const now = ctx.currentTime;

        if (type === 'click') {
          // Tiếng bấm đúng trong trẻo, cao độ tăng nhẹ theo chuỗi streak
          const pitchBoost = Math.min(comboCount * 18, 220);
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(520 + pitchBoost, now);
          osc.frequency.exponentialRampToValueAtTime(780 + pitchBoost, now + 0.065);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.075);
        } else if (type === 'cascade') {
          // Hợp âm arpeggio lấp lánh khi mở loang vùng an toàn lớn
          const notes = [440, 554.37, 659.25, 880];
          notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            const start = now + idx * 0.04;
            osc.frequency.setValueAtTime(freq, start);
            gain.gain.setValueAtTime(0.085, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + 0.15);
          });
        } else if (type === 'flag') {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(420, now);
          osc.frequency.setValueAtTime(680, now + 0.04);
          gain.gain.setValueAtTime(0.07, now);
          gain.gain.linearRampToValueAtTime(0.001, now + 0.09);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.095);
        } else if (type === 'boom') {
          // Tiếng nổ trầm + chuỗi tiếng nổ phụ khi bấm sai trúng mìn
          const mainOsc = ctx.createOscillator();
          const mainGain = ctx.createGain();
          mainOsc.type = 'sawtooth';
          mainOsc.frequency.setValueAtTime(160, now);
          mainOsc.frequency.exponentialRampToValueAtTime(28, now + 0.48);
          mainGain.gain.setValueAtTime(0.22, now);
          mainGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
          mainOsc.connect(mainGain);
          mainGain.connect(ctx.destination);
          mainOsc.start(now);
          mainOsc.stop(now + 0.52);

          // Âm nổ dây chuyền phụ
          [0.12, 0.24].forEach((delay, idx) => {
            const subOsc = ctx.createOscillator();
            const subGain = ctx.createGain();
            subOsc.type = 'square';
            subOsc.frequency.setValueAtTime(110 - idx * 25, now + delay);
            subOsc.frequency.exponentialRampToValueAtTime(30, now + delay + 0.22);
            subGain.gain.setValueAtTime(0.1, now + delay);
            subGain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.24);
            subOsc.connect(subGain);
            subGain.connect(ctx.destination);
            subOsc.start(now + delay);
            subOsc.stop(now + delay + 0.25);
          });
        } else if (type === 'win') {
          const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
          chord.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            const startTime = now + idx * 0.08;
            osc.frequency.setValueAtTime(freq, startTime);
            gain.gain.setValueAtTime(0.1, startTime);
            gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.28);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(startTime);
            osc.stop(startTime + 0.29);
          });
        }
      } catch {
        // ignore audio errors
      }
    },
    [soundEnabled]
  );

  useEffect(() => {
    if (status !== 'PLAYING' || !isAppActive || nativePortrait) return;
    const interval = setInterval(() => {
      setSeconds((prev) => (prev < 999 ? prev + 1 : 999));
    }, 1000);
    return () => clearInterval(interval);
  }, [status, isAppActive, nativePortrait]);

  useEffect(() => {
    const handleMouseUp = () => setIsPressingCell(false);
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const resetGame = useCallback(
    (customDiff?: DifficultyConfig) => {
      const targetDiff = customDiff || difficulty;
      setBoard(createEmptyBoard(targetDiff.rows, targetDiff.cols));
      setStatus('IDLE');
      setFlagsCount(0);
      setSeconds(0);
      setStreak(0);
      setBursts([]);
      setBoardFlash('none');
      setIsPressingCell(false);
      longPressTriggeredRef.current = false;
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    },
    [difficulty]
  );

  const handleSelectDifficulty = (key: DifficultyKey) => {
    const nextDiff = DIFFICULTIES[key];
    setDifficulty(nextDiff);
    resetGame(nextDiff);
  };

  // Phân bố mìn ngẫu nhiên SAU lượt nhấp đầu tiên — Bảo đảm ô đầu tiên an toàn 100%
  const populateMinesAfterFirstClick = (
    initialBoard: CellData[][],
    safeR: number,
    safeC: number,
    rows: number,
    cols: number,
    totalMines: number
  ): CellData[][] => {
    const nextBoard = initialBoard.map((row) =>
      row.map((cell) => ({ ...cell, justRevealed: false }))
    );

    let placed = 0;
    while (placed < totalMines) {
      const r = Math.floor(Math.random() * rows);
      const c = Math.floor(Math.random() * cols);

      if ((r === safeR && c === safeC) || nextBoard[r][c].isMine) {
        continue;
      }

      nextBoard[r][c].isMine = true;
      placed++;
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (nextBoard[r][c].isMine) continue;
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && nextBoard[nr][nc].isMine) {
              count++;
            }
          }
        }
        nextBoard[r][c].neighborMines = count;
      }
    }

    return nextBoard;
  };

  // Thuật toán loang (BFS Flood Fill) kèm hiệu ứng sóng mở ô & đánh dấu justRevealed
  const floodFillReveal = (
    targetBoard: CellData[][],
    startR: number,
    startC: number,
    rows: number,
    cols: number
  ): { updatedBoard: CellData[][]; newlyRevealed: number } => {
    const queue: [number, number, number][] = [[startR, startC, 0]];
    const queued = new Uint8Array(rows * cols);
    queued[startR * cols + startC] = 1;
    let newlyRevealed = 0;

    for (let index = 0; index < queue.length; index++) {
      const [r, c, distance] = queue[index];
      const cell = targetBoard[r][c];

      if (cell.isRevealed || cell.isFlagged || cell.isMine) continue;

      cell.isRevealed = true;
      cell.justRevealed = true;
      cell.revealDelayMs = Math.min(distance * 16, 160);
      newlyRevealed++;

      if (cell.neighborMines === 0) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
              const neighbor = targetBoard[nr][nc];
              const neighborIndex = nr * cols + nc;
              if (!queued[neighborIndex] && !neighbor.isRevealed && !neighbor.isFlagged && !neighbor.isMine) {
                queued[neighborIndex] = 1;
                queue.push([nr, nc, distance + 1]);
              }
            }
          }
        }
      }
    }

    return { updatedBoard: targetBoard, newlyRevealed };
  };

  // Tính toán kích thước ô vuông (cellSize) và khoảng cách (gapPx) động theo màn hình
  const isFinished = status === 'WON' || status === 'LOST';
  const gapPx = isCompactLandscape
    ? difficulty.cols >= 30 ? 1 : 2
    : difficulty.cols >= 30 ? 3 : difficulty.cols >= 16 ? 4 : 6;
  const reservedHorizontalPx = isCompactLandscape ? 48 : 64;
  const reservedVerticalPx = isCompactLandscape
    ? isFinished ? 248 : 224
    : isFinished ? 255 : 195;

  const sidebarWidth = isTabletLayout ? 280 : Math.min(260, Math.max(168, viewport.width * 0.24));
  const availableWidth = Math.max(1, isLandscape
    ? (stageSize?.width ?? viewport.width - sidebarWidth - (isTabletLayout ? 88 : 56)) - 18
    : viewport.width - reservedHorizontalPx);
  const availableHeight = Math.max(
    isCompactLandscape ? (isFinished ? 128 : 175) : 240,
    viewport.height - reservedVerticalPx
  );

  const maxCellByWidth = Math.floor(
    (availableWidth - (difficulty.cols - 1) * gapPx) / difficulty.cols
  );
  const boardHeight = isLandscape
    ? Math.max(1, (stageSize?.height ?? viewport.height - (isTabletLayout ? 168 : 64)) - 18)
    : availableHeight;
  const maxCellByHeight = Math.floor(
    (boardHeight - (difficulty.rows - 1) * gapPx) / difficulty.rows
  );

  const maxIdealCell = isTabletLayout
    ? difficulty.key === 'beginner' ? 64 : difficulty.key === 'intermediate' ? 48 : 40
    : difficulty.key === 'beginner' ? 42 : difficulty.key === 'intermediate' ? 32 : 28;
  const minimumCellSize = isCompactLandscape && difficulty.rows >= 16
    ? isFinished ? 9 : 11
    : 16;
  const fitCellSize = Math.max(isLandscape ? 8 : minimumCellSize, Math.min(maxIdealCell, maxCellByWidth, maxCellByHeight));
  const cellSize = Math.round(fitCellSize * (isLandscape ? boardZoom : 1));
  const compactFontFloor = isCompactLandscape && isFinished ? 9 : 11;
  const cellFontSize = Math.min(cellSize - 2, Math.max(compactFontFloor, Math.round(cellSize * 0.45)));
  const iconFontSize = Math.min(cellSize - 2, Math.max(compactFontFloor, Math.round(cellSize * 0.44)));
  const cellBorderRadius = cellSize >= 32 ? 10 : cellSize >= 24 ? 7 : 5;

  const evaluateBoardState = (
    currentBoard: CellData[][],
    rows: number,
    cols: number,
    totalMines: number,
    newlyRevealedCount: number,
    clickR: number,
    clickC: number,
    nextStreak: number
  ) => {
    let totalRevealed = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (currentBoard[r][c].isRevealed) totalRevealed++;
      }
    }

    const totalSafeCells = rows * cols - totalMines;
    if (totalRevealed === totalSafeCells) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (currentBoard[r][c].isMine && !currentBoard[r][c].isFlagged) {
            currentBoard[r][c].isFlagged = true;
          }
        }
      }
      setFlagsCount(totalMines);
      setStatus('WON');
      triggerHaptic('success');
      setBestTimes((previous) => ({
        ...previous,
        [difficulty.key]: previous[difficulty.key] === null
          ? seconds
          : Math.min(previous[difficulty.key]!, seconds),
      }));
      playSound('win');
      triggerBoardAura('win');
      spawnBurstAtCell(clickR, clickC, cellSize, gapPx, 'win', '🏆 PHÁ ĐẢO!', `+${newlyRevealedCount} ô`);
    } else if (newlyRevealedCount > 1) {
      triggerHaptic();
      playSound('cascade', nextStreak);
      triggerBoardAura('cascade');
      spawnBurstAtCell(
        clickR,
        clickC,
        cellSize,
        gapPx,
        'cascade',
        `+${newlyRevealedCount} Ô AN TOÀN!`,
        nextStreak >= 3 ? `Chuỗi ×${nextStreak}` : 'Mở loang!'
      );
    } else {
      triggerHaptic();
      playSound('click', nextStreak);
      triggerBoardAura('safe');
      spawnBurstAtCell(
        clickR,
        clickC,
        cellSize,
        gapPx,
        'safe',
        nextStreak >= 3 ? `Chuỗi ×${nextStreak}!` : '+1 An toàn'
      );
    }
  };

  const toggleFlag = (r: number, c: number) => {
    if (status === 'WON' || status === 'LOST') return;
    const cell = board[r][c];
    if (cell.isRevealed) return;

    const nextBoard = board.map((row) => row.map((item) => ({ ...item, justRevealed: false })));
    const target = nextBoard[r][c];
    target.isFlagged = !target.isFlagged;

    setBoard(nextBoard);
    setFlagsCount((prev) => (target.isFlagged ? prev + 1 : prev - 1));
    triggerHaptic();
    playSound('flag');
  };

  const triggerMineExplosion = (
    workingBoard: CellData[][],
    hitR: number,
    hitC: number,
    rows: number,
    cols: number
  ) => {
    for (let rowIdx = 0; rowIdx < rows; rowIdx++) {
      for (let colIdx = 0; colIdx < cols; colIdx++) {
        const item = workingBoard[rowIdx][colIdx];
        if (item.isMine && !item.isFlagged) {
          item.isRevealed = true;
          item.revealDelayMs = (Math.abs(rowIdx - hitR) + Math.abs(colIdx - hitC)) * 28;
        } else if (!item.isMine && item.isFlagged) {
          item.wrongFlag = true;
        }
      }
    }

    setStreak(0);
    setBoard(workingBoard);
    setStatus('LOST');
    triggerHaptic('error');
    playSound('boom');
    triggerBoardAura('danger');
    spawnBurstAtCell(hitR, hitC, cellSize, gapPx, 'explosion', '💥 TRÚNG MÌN!', 'Game Over');
  };

  const handleCellClick = (r: number, c: number) => {
    if (status === 'WON' || status === 'LOST') return;

    if (touchFlagMode) {
      toggleFlag(r, c);
      return;
    }

    const clickedCell = board[r][c];
    if (clickedCell.isFlagged || clickedCell.isRevealed) return;

    const { rows, cols, mines } = difficulty;
    let workingBoard: CellData[][];

    if (status === 'IDLE') {
      workingBoard = populateMinesAfterFirstClick(board, r, c, rows, cols, mines);
      setStatus('PLAYING');
    } else {
      workingBoard = board.map((row) =>
        row.map((cell) => ({ ...cell, justRevealed: false }))
      );
    }

    const targetCell = workingBoard[r][c];

    // Bấm sai (trúng mìn)
    if (targetCell.isMine) {
      targetCell.isRevealed = true;
      targetCell.exploded = true;
      triggerMineExplosion(workingBoard, r, c, rows, cols);
      return;
    }

    // Bấm đúng (ô an toàn)
    const nextStreak = streak + 1;
    setStreak(nextStreak);
    const { updatedBoard, newlyRevealed } = floodFillReveal(workingBoard, r, c, rows, cols);
    setBoard(updatedBoard);
    evaluateBoardState(updatedBoard, rows, cols, mines, newlyRevealed, r, c, nextStreak);
  };

  const handleCellDoubleClick = (r: number, c: number) => {
    if (status !== 'PLAYING') return;
    const cell = board[r][c];
    if (!cell.isRevealed || cell.neighborMines === 0) return;

    const { rows, cols, mines } = difficulty;
    let adjacentFlags = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && board[nr][nc].isFlagged) {
          adjacentFlags++;
        }
      }
    }

    if (adjacentFlags !== cell.neighborMines) return;

    const workingBoard = board.map((row) =>
      row.map((item) => ({ ...item, justRevealed: false }))
    );
    let hitMine = false;
    let hitR = r;
    let hitC = c;
    let totalNewlyRevealed = 0;

    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          const neighbor = workingBoard[nr][nc];
          if (!neighbor.isRevealed && !neighbor.isFlagged) {
            if (neighbor.isMine) {
              neighbor.isRevealed = true;
              neighbor.exploded = true;
              hitMine = true;
              hitR = nr;
              hitC = nc;
            } else {
              const res = floodFillReveal(workingBoard, nr, nc, rows, cols);
              totalNewlyRevealed += res.newlyRevealed;
            }
          }
        }
      }
    }

    if (hitMine) {
      triggerMineExplosion(workingBoard, hitR, hitC, rows, cols);
    } else if (totalNewlyRevealed > 0) {
      const nextStreak = streak + 1;
      setStreak(nextStreak);
      setBoard(workingBoard);
      evaluateBoardState(workingBoard, rows, cols, mines, totalNewlyRevealed, r, c, nextStreak);
    }
  };

  const remainingMines = difficulty.mines - flagsCount;

  const getFaceEmoji = () => {
    if (status === 'LOST') return '😵';
    if (status === 'WON') return '😎';
    if (isPressingCell) return '😮';
    return '🙂';
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setIsPressingCell(false);
  };

  const startLongPress = (r: number, c: number, pointerType: string) => {
    longPressTriggeredRef.current = false;
    if (pointerType === 'mouse' || status === 'WON' || status === 'LOST') return;
    const cell = board[r][c];
    if (cell.isRevealed) return;

    setIsPressingCell(true);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      setIsPressingCell(false);
      toggleFlag(r, c);
    }, 480);
  };

  // Viền phát sáng của khung bàn cờ theo trạng thái bấm đúng / bấm sai
  const auraBorderClass =
    boardFlash === 'danger'
      ? 'ring-4 ring-rose-500/60 border-rose-500 shadow-rose-500/30'
      : boardFlash === 'cascade' || boardFlash === 'win'
      ? 'ring-4 ring-emerald-400/55 border-emerald-400 shadow-emerald-500/25'
      : boardFlash === 'safe'
      ? 'ring-2 ring-emerald-400/35 border-emerald-500/50'
      : darkMode
      ? 'border-slate-800 shadow-black/50'
      : 'border-slate-200/90 shadow-slate-300/50';

  boardActionsRef.current = { startLongPress, cancelLongPress, handleCellClick, handleCellDoubleClick, toggleFlag };
  const boardGrid = useMemo(() => (
    <div
              className="grid relative z-10"
              onFocus={(event) => {
                const tile = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-cell]');
                if (!tile) return;
                const previous = event.currentTarget.querySelector<HTMLButtonElement>('button[data-cell][tabindex="0"]');
                if (previous && previous !== tile) previous.tabIndex = -1;
                tile.tabIndex = 0;
              }}
              onKeyDown={(event) => {
                const tile = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-cell]');
                if (!tile) return;
                const r = Number(tile.dataset.row);
                const c = Number(tile.dataset.col);
                if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                  event.preventDefault();
                  if (!event.repeat) boardActionsRef.current?.toggleFlag(r, c);
                  return;
                }
                const moves: Record<string, [number, number]> = {
                  ArrowUp: [r - 1, c], ArrowDown: [r + 1, c],
                  ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1],
                  Home: [r, 0], End: [r, difficulty.cols - 1],
                };
                const next = moves[event.key];
                if (!next) return;
                event.preventDefault();
                const [nr, nc] = next;
                if (nr < 0 || nr >= difficulty.rows || nc < 0 || nc >= difficulty.cols) return;
                event.currentTarget.querySelector<HTMLButtonElement>(`button[data-row="${nr}"][data-col="${nc}"]`)?.focus();
              }}
              style={{
                gap: `${gapPx}px`,
                gridTemplateColumns: `repeat(${difficulty.cols}, ${cellSize}px)`,
                gridTemplateRows: `repeat(${difficulty.rows}, ${cellSize}px)`,
              }}
            >
              {board.map((row, rIdx) =>
                row.map((cell, cIdx) => {
                  const isUnrevealed = !cell.isRevealed;
                  const numberColorClass =
                    cell.neighborMines > 0
                      ? darkMode
                        ? MODERN_NUMBER_STYLES[cell.neighborMines]?.dark
                        : MODERN_NUMBER_STYLES[cell.neighborMines]?.light
                      : '';

                  let tileClass = '';
                  if (isUnrevealed) {
                    if (cell.wrongFlag) {
                      tileClass =
                        'bg-rose-500/25 border-rose-500 text-rose-400 animate-mine-detonate';
                    } else if (cell.isFlagged) {
                      tileClass = darkMode
                        ? 'bg-amber-500/20 border-amber-500/50 shadow-[0_2px_0_#78350f]'
                        : 'bg-amber-50 border-amber-400 shadow-[0_2px_0_#d97706]';
                    } else {
                      tileClass = darkMode
                        ? 'bg-slate-800 hover:bg-slate-700 border-slate-700/80 shadow-[0_2px_0_#0f172a] hover:-translate-y-[0.5px] active:translate-y-[1px]'
                        : 'bg-white hover:bg-slate-50 border-slate-300 shadow-[0_2px_0_#cbd5e1] hover:-translate-y-[0.5px] active:translate-y-[1px]';
                    }
                  } else {
                    if (cell.exploded) {
                      tileClass =
                        'bg-rose-600 text-white border-amber-300 ring-2 ring-rose-400 shadow-lg shadow-rose-600/50 animate-mine-detonate z-10';
                    } else if (cell.isMine) {
                      tileClass = darkMode
                        ? 'bg-rose-950/80 border-rose-700/70 animate-mine-detonate'
                        : 'bg-rose-100 border-rose-300 animate-mine-detonate';
                    } else {
                      const revealAnim = cell.justRevealed
                        ? 'animate-safe-glow'
                        : 'animate-tile-reveal';
                      tileClass = darkMode
                        ? `bg-slate-900/75 border-slate-800/70 ${revealAnim}`
                        : `bg-slate-200/70 border-slate-300/60 ${revealAnim}`;
                    }
                  }

                  return (
                    <button
                      key={`${rIdx}-${cIdx}`}
                      type="button"
                      data-cell="true"
                      data-row={rIdx}
                      data-col={cIdx}
                      tabIndex={rIdx === 0 && cIdx === 0 ? 0 : -1}
                      onMouseDown={(e) => {
                        if (
                          e.button === 0 &&
                          status !== 'WON' &&
                          status !== 'LOST' &&
                          !cell.isRevealed &&
                          !cell.isFlagged
                        ) {
                          setIsPressingCell(true);
                        }
                      }}
                      onPointerDown={(event) => boardActionsRef.current?.startLongPress(rIdx, cIdx, event.pointerType)}
                      onPointerUp={() => boardActionsRef.current?.cancelLongPress()}
                      onPointerCancel={() => {
                        boardActionsRef.current?.cancelLongPress();
                        longPressTriggeredRef.current = false;
                      }}
                      onPointerLeave={() => boardActionsRef.current?.cancelLongPress()}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        boardActionsRef.current?.handleCellClick(rIdx, cIdx);
                      }}
                      onDoubleClick={() => boardActionsRef.current?.handleCellDoubleClick(rIdx, cIdx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (longPressTriggeredRef.current) return;
                        if (longPressTimerRef.current !== null) {
                          boardActionsRef.current?.cancelLongPress();
                          longPressTriggeredRef.current = true;
                        }
                        boardActionsRef.current?.toggleFlag(rIdx, cIdx);
                      }}
                      style={{
                        width: `${cellSize}px`,
                        height: `${cellSize}px`,
                        borderRadius: `${cellBorderRadius}px`,
                        fontSize: `${cellFontSize}px`,
                        ...(cell.isRevealed && cell.revealDelayMs
                          ? { animationDelay: `${cell.revealDelayMs}ms` }
                          : {}),
                      }}
                      className={`border flex items-center justify-center p-0 font-mono-tabular font-extrabold leading-none transition-[background-color,border-color,transform] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${tileClass} ${
                        isUnrevealed && status !== 'WON' && status !== 'LOST'
                          ? 'cursor-pointer'
                          : 'cursor-default'
                      }`}
                      aria-label={`Ô hàng ${rIdx + 1} cột ${cIdx + 1}, ${cell.isFlagged ? 'đã cắm cờ' : !cell.isRevealed ? 'chưa mở' : cell.isMine ? 'mìn' : cell.neighborMines ? `${cell.neighborMines} mìn bên cạnh` : 'trống'}`}
                    >
                      {cell.wrongFlag ? (
                        <span style={{ fontSize: `${iconFontSize}px` }} className="leading-none" title="Cắm cờ sai">
                          ❌
                        </span>
                      ) : cell.isFlagged ? (
                        <span style={{ fontSize: `${iconFontSize}px` }} className="leading-none animate-flag-drop">
                          🚩
                        </span>
                      ) : cell.isRevealed ? (
                        cell.isMine ? (
                          <span style={{ fontSize: `${iconFontSize}px` }} className="leading-none">
                            {cell.exploded ? '💥' : '💣'}
                          </span>
                        ) : cell.neighborMines > 0 ? (
                          <span className={numberColorClass}>
                            {cell.neighborMines}
                          </span>
                        ) : null
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
  ), [board, status, darkMode, cellSize, gapPx, cellBorderRadius, cellFontSize, iconFontSize]);

  if (nativePortrait) {
    return (
      <div className="rotate-screen">
        <span className="brand-mark"><Smartphone size={22} /></span>
        <strong>Xoay điện thoại sang ngang</strong>
        <p>MineSweeper Reborn sử dụng màn hình ngang để hiển thị bàn cờ.</p>
      </div>
    );
  }

  return (
    <div
      className={`app-shell ${isLandscape ? 'landscape-shell' : ''} ${darkMode ? 'dark-game' : 'light-game'} min-h-[100dvh] w-screen overflow-x-hidden overflow-y-auto flex flex-col items-center ${
        isCompactLandscape || viewport.width < 640 ? 'justify-start' : 'justify-center'
      } px-2 py-3 sm:p-4 transition-colors duration-200 select-none ${
        darkMode
          ? 'bg-[#0b1120] text-slate-100'
          : 'bg-[#f1f5f9] text-slate-900'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className={`game-layout w-full max-w-full flex flex-col items-center ${isLandscape ? 'landscape-layout' : ''} ${isTabletLayout ? 'tablet-layout' : ''}`}>
        {/* Thanh điều khiển tinh gọn phía trên bàn cờ */}
        <div className={`game-toolbar w-full flex flex-wrap items-center justify-between ${isCompactLandscape ? 'gap-1 mb-1' : 'gap-2 mb-2.5'}`}>
          <div className="landscape-brand">
            <span className="brand-mark"><Bomb size={22} strokeWidth={2.2} /></span>
            <span><strong>MineSweeper</strong><small>REBORN</small></span>
          </div>
          {/* Chọn mức độ */}
          <div
            className={`difficulty-picker flex items-center gap-1 p-1 rounded-xl border ${
              darkMode
                ? 'bg-slate-900 border-slate-800'
                : 'bg-slate-200/80 border-slate-300/80'
            }`}
          >
            {(Object.keys(DIFFICULTIES) as DifficultyKey[]).map((key) => {
              const item = DIFFICULTIES[key];
              const isSelected = difficulty.key === key;
              return (
                <button
                  key={key}
                  onClick={() => { setBoardZoom(1); handleSelectDifficulty(key); }}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? darkMode
                        ? 'bg-slate-800 text-white shadow-sm'
                        : 'bg-white text-slate-900 shadow-sm'
                      : darkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Chuỗi bấm đúng liên tiếp + Chế độ chuột / cảm ứng, Âm thanh & Sáng/Tối */}
          <div className="game-actions flex items-center gap-1.5">
            {streak >= 2 && status === 'PLAYING' && (
              <div className="px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center gap-1 animate-tile-reveal">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Chuỗi ×{streak}</span>
              </div>
            )}

            <button
              onClick={() => setTouchFlagMode(!touchFlagMode)}
              aria-pressed={touchFlagMode}
              title="Chuyển đổi thao tác nhấp giữa Mở ô và Cắm cờ"
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                touchFlagMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                  : darkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {touchFlagMode ? (
                <>
                  <Flag className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                  <span>Cắm cờ</span>
                </>
              ) : (
                <>
                  <MousePointerClick className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Mở ô</span>
                </>
              )}
            </button>

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                darkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-50" />}
            </button>

            <button
              onClick={() => setDarkMode(!darkMode)}
              title="Đổi giao diện Sáng / Tối"
              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                darkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
          <div className="landscape-zoom" aria-label="Thu phóng bàn cờ">
            <span>Thu phóng</span>
            <button aria-label="Thu nhỏ bàn cờ" disabled={boardZoom <= 1} onClick={() => setBoardZoom(z => Math.max(1, z - 0.5))}><Minus size={16} /></button>
            <button className="zoom-value" title="Vừa màn hình" onClick={() => setBoardZoom(1)}>{Math.round(boardZoom * 100)}%</button>
            <button aria-label="Phóng to bàn cờ" disabled={boardZoom >= 2} onClick={() => setBoardZoom(z => Math.min(2, z + 0.5))}><Plus size={16} /></button>
          </div>
        </div>

        {/* Khung chính của trò chơi */}
        <div
          className={`game-frame ${isCompactLandscape ? 'rounded-2xl p-2' : 'rounded-3xl p-3 sm:p-4'} border shadow-2xl transition-all duration-200 ${
            darkMode ? 'bg-slate-900/95' : 'bg-white'
          } ${auraBorderClass} ${status === 'LOST' ? 'animate-board-shake' : ''}`}
        >
          {/* Thanh thông tin trên cùng: Số mìn còn lại — Nút mặt cười ở giữa — Bộ đếm thời gian */}
          <div
            className={`game-stats flex items-center justify-between gap-3 ${isCompactLandscape ? 'px-2 py-1 mb-1.5 rounded-xl' : 'px-3.5 py-2 rounded-2xl mb-3'} border ${
              darkMode
                ? 'bg-slate-950/80 border-slate-800/80'
                : 'bg-slate-100/90 border-slate-200/80'
            }`}
          >
            {/* Số mìn còn lại */}
            <div className="flex items-center gap-2 min-w-[90px]">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  darkMode
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-rose-100 text-rose-600'
                }`}
              >
                <Bomb className="w-4 h-4" />
              </div>
              <div>
                <div
                  className={`text-[10px] font-medium leading-tight ${
                    darkMode ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Mìn còn lại
                </div>
                <div className="font-mono-tabular text-lg font-extrabold tracking-tight leading-none mt-0.5">
                  {formatCounter(remainingMines)}
                </div>
              </div>
            </div>

            {/* Nút chơi lại hình mặt cười ở giữa */}
            <button
              onClick={() => resetGame()}
              title="Chơi lại ván mới"
              className={`${isCompactLandscape ? 'w-8 h-8 text-lg' : 'w-10 h-10 text-xl'} rounded-xl flex items-center justify-center border transition-transform duration-150 hover:-translate-y-0.5 active:scale-90 cursor-pointer ${
                status === 'WON'
                  ? 'bg-emerald-500/20 border-emerald-500/40'
                  : status === 'LOST'
                  ? 'bg-rose-500/20 border-rose-500/40'
                  : darkMode
                  ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 shadow-md'
                  : 'bg-white hover:bg-slate-50 border-slate-200 shadow-sm'
              }`}
            >
              <span>{getFaceEmoji()}</span>
            </button>

            {/* Bộ đếm thời gian chạy bằng giây */}
            <div className="flex items-center justify-end gap-2 min-w-[90px]">
              <div className="text-right">
                <div
                  className={`text-[10px] font-medium leading-tight ${
                    darkMode ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Thời gian
                </div>
                <div className="font-mono-tabular text-lg font-extrabold tracking-tight leading-none mt-0.5">
                  {formatCounter(seconds)}
                  <span className="text-[11px] font-semibold opacity-60 ml-0.5">s</span>
                </div>
                <div className="mt-0.5 text-[9px] leading-none text-right opacity-70">
                  Kỷ lục {bestTimes[difficulty.key] === null ? '—' : `${bestTimes[difficulty.key]}s`}
                </div>
              </div>
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  darkMode
                    ? 'bg-sky-500/15 text-sky-400'
                    : 'bg-sky-100 text-sky-600'
                }`}
              >
                <Clock className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Lưới mìn kèm lớp phủ hiệu ứng hạt & vòng sóng xung kích */}
          <div className="board-stage">
          {isTabletLayout && (
            <div className="stage-heading">
              <div>
                <span className="stage-eyebrow">BÀN CỜ</span>
                <strong>{difficulty.label.split(' (')[0]}</strong>
              </div>
              <span className="stage-status">{status === 'IDLE' ? 'Sẵn sàng' : status === 'PLAYING' ? 'Đang chơi' : status === 'WON' ? 'Đã thắng' : 'Kết thúc'}</span>
            </div>
          )}
          <div className="stage-board-slot" ref={stageSlotRef}>
          <div
            ref={boardContainerRef}
            className={`game-board relative ${isCompactLandscape ? 'p-1' : 'p-2'} rounded-2xl border flex justify-center items-center max-w-full overflow-auto overscroll-contain ${
              darkMode
                ? 'bg-slate-950/90 border-slate-800/80'
                : 'bg-slate-100 border-slate-200/80'
            }`}
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {/* Lớp phủ chớp đỏ cảnh báo khi bấm trúng mìn */}
            {boardFlash === 'danger' && (
              <div className="pointer-events-none absolute inset-0 bg-rose-500/20 z-20 animate-pulse" />
            )}

            {boardGrid}

            {/* Lớp phủ hiệu ứng đặc sắc khi Bấm đúng (Sóng xanh + Tia sáng + Nhãn Combo) & Bấm sai (Vụ nổ + Sóng chấn động) */}
            <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
              {bursts.map((burst) => (
                <div
                  key={burst.id}
                  style={{ left: `${burst.x}px`, top: `${burst.y}px` }}
                  className="absolute"
                >
                  {/* Vòng sóng xung kích (Shockwave Ring) */}
                  <div
                    className={`w-12 h-12 rounded-full border-2 animate-shockwave ${
                      burst.variant === 'explosion'
                        ? 'border-rose-500 bg-rose-500/20'
                        : burst.variant === 'cascade' || burst.variant === 'win'
                        ? 'border-emerald-400 bg-emerald-400/15'
                        : 'border-sky-400/80'
                    }`}
                  />

                  {/* Hạt tia lửa / ánh sáng bay tỏa ra xung quanh */}
                  {burst.particles.map((p) => (
                    <span
                      key={p.id}
                      style={
                        {
                          width: `${p.size}px`,
                          height: `${p.size}px`,
                          backgroundColor: p.color,
                          boxShadow: `0 0 8px ${p.color}`,
                          '--tx': `${p.tx}px`,
                          '--ty': `${p.ty}px`,
                          '--dur': `${p.dur}ms`,
                        } as React.CSSProperties
                      }
                      className="absolute rounded-full animate-particle"
                    />
                  ))}

                  {/* Nhãn nổi (+Ô an toàn / Chuỗi Combo / Trúng mìn) */}
                  {burst.label && (
                    <div
                      className={`px-2.5 py-1 rounded-full font-extrabold text-xs whitespace-nowrap shadow-lg animate-float-badge flex items-center gap-1 ${
                        burst.variant === 'explosion'
                          ? 'bg-rose-600 text-white border border-amber-300'
                          : burst.variant === 'cascade' || burst.variant === 'win'
                          ? 'bg-emerald-500 text-slate-950 border border-emerald-200'
                          : 'bg-slate-900/90 text-emerald-300 border border-emerald-500/50'
                      }`}
                    >
                      <span>{burst.label}</span>
                      {burst.subLabel && (
                        <span className="opacity-85 font-semibold text-[10px]">
                          · {burst.subLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          </div>
          {isTabletLayout && (
            <div className="stage-footer">
              <span>{difficulty.rows} hàng · {difficulty.cols} cột · {difficulty.rows * difficulty.cols} ô</span>
              <span>{Math.round(boardZoom * 100)}%</span>
            </div>
          )}
          </div>

          {/* Thông báo Thắng (You Win) hoặc Thua (Game Over) */}
          {(status === 'WON' || status === 'LOST') && (
            <div
              className={`game-result ${isCompactLandscape ? 'mt-1 px-2 py-1.5 rounded-xl' : 'mt-3 px-3.5 py-2.5 rounded-2xl'} border flex items-center justify-between gap-3 animate-tile-reveal ${
                status === 'WON'
                  ? darkMode
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : darkMode
                  ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {status === 'WON' ? (
                  <Trophy className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Bomb className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span className="font-bold text-xs sm:text-sm">
                  {status === 'WON'
                    ? `You Win! Mở hết các ô an toàn trong ${seconds} giây.`
                    : 'Game Over! Bạn đã chạm trúng mìn.'}
                </span>
              </div>

              <button
                onClick={() => resetGame()}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-transform active:scale-95 cursor-pointer ${
                  status === 'WON'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-rose-500 hover:bg-rose-400 text-white'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Chơi lại</span>
              </button>
            </div>
          )}
        </div>

        {/* Ghi chú thao tác gọn gàng */}
        <div
          className={`game-hint ${isCompactLandscape ? 'mt-1 text-[10px]' : 'mt-2 text-[11px]'} text-center ${
            darkMode ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          {isTabletLayout ? (
            <><strong>Cách chơi</strong><span>Chạm hoặc dùng bút để mở ô.</span><span>Nhấn giữ, nhấp chuột phải hoặc bật Cắm cờ để đánh dấu.</span><span>Bàn phím dùng phím mũi tên để di chuyển, Enter để mở và F để cắm cờ.</span></>
          ) : 'Chạm/nhấp: Mở ô · Nhấn giữ hoặc bật Cắm cờ: Đánh dấu · Lượt đầu an toàn'}
        </div>
      </div>
    </div>
  );
}
