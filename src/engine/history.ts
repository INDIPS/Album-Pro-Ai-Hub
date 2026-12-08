import type { AlbumSpread } from '../types/studio';

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: string;
  spreads: AlbumSpread[];
}

export interface HistoryState {
  entries: HistoryEntry[];
  index: number;
  maxSteps: number;
}

export function createHistoryState(
  initialSpreads: AlbumSpread[],
  label: string = 'Initial Studio Project',
  maxSteps: number = 50
): HistoryState {
  return {
    entries: [
      {
        id: 'hist-0',
        label,
        timestamp: new Date().toISOString(),
        spreads: structuredClone(initialSpreads),
      },
    ],
    index: 0,
    maxSteps,
  };
}

export function pushHistory(
  state: HistoryState,
  spreads: AlbumSpread[],
  label: string
): HistoryState {
  const truncated = state.entries.slice(0, state.index + 1);
  const nextEntry: HistoryEntry = {
    id: `hist-${Date.now()}-${truncated.length}`,
    label,
    timestamp: new Date().toISOString(),
    spreads: structuredClone(spreads),
  };
  const combined = [...truncated, nextEntry];
  const overflow = Math.max(0, combined.length - state.maxSteps);
  const trimmed = combined.slice(overflow);

  return {
    ...state,
    entries: trimmed,
    index: trimmed.length - 1,
  };
}

export function canUndo(state: HistoryState): boolean {
  return state.index > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.index < state.entries.length - 1;
}

export function undoHistory(state: HistoryState): {
  history: HistoryState;
  spreads: AlbumSpread[];
} {
  if (!canUndo(state)) {
    return { history: state, spreads: structuredClone(state.entries[state.index].spreads) };
  }
  const nextIndex = state.index - 1;
  return {
    history: { ...state, index: nextIndex },
    spreads: structuredClone(state.entries[nextIndex].spreads),
  };
}

export function redoHistory(state: HistoryState): {
  history: HistoryState;
  spreads: AlbumSpread[];
} {
  if (!canRedo(state)) {
    return { history: state, spreads: structuredClone(state.entries[state.index].spreads) };
  }
  const nextIndex = state.index + 1;
  return {
    history: { ...state, index: nextIndex },
    spreads: structuredClone(state.entries[nextIndex].spreads),
  };
}

export function jumpToHistoryIndex(
  state: HistoryState,
  targetIndex: number
): { history: HistoryState; spreads: AlbumSpread[] } {
  const clamped = Math.max(0, Math.min(state.entries.length - 1, targetIndex));
  return {
    history: { ...state, index: clamped },
    spreads: structuredClone(state.entries[clamped].spreads),
  };
}
