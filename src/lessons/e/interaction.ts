import type { Action, Part, State } from './types';

export type ClickTargetResult = { action: Action | null; reason?: string };

function partAt(state: State, id: string): Part | undefined {
  return state.parts[id];
}

/** Maps every clickable maintenance target to the engine action it represents. */
export function actionForClickTarget(targetId: string, state: State): ClickTargetResult {
  const psu = targetId.match(/^psu([12])-(cord|latch|handle|slot)$/);
  if (psu) {
    const slot = Number(psu[1]) as 1 | 2;
    switch (psu[2]) {
      case 'cord': return { action: { type: state.cords[slot] ? 'unplug_cord' : 'plug_cord', slot } };
      case 'latch': return { action: { type: 'release_latch', slot } };
      case 'handle': return { action: { type: 'pull_psu', slot } };
      case 'slot': return { action: { type: 'insert_psu', slot } };
      default: return { action: null, reason: 'Mục tiêu PSU không hợp lệ.' };
    }
  }

  const bay = targetId.match(/^bay-(\d+)-(release|handle|slot)$/);
  if (bay) {
    const number = Number(bay[1]);
    switch (bay[2]) {
      case 'release': return { action: { type: 'open_handle', bay: number } };
      case 'handle': return { action: { type: 'pull_drive', bay: number } };
      case 'slot': return { action: { type: 'insert_drive', bay: number } };
      default: return { action: null, reason: 'Khay ổ không hợp lệ.' };
    }
  }

  const partId = targetId.startsWith('part-') ? targetId.slice(5) : targetId;
  const candidate = partAt(state, partId);
  if (candidate) {
    if (candidate.location.type === 'table' || candidate.location.type === 'faulty-bin') {
      return { action: { type: 'take_part', part: candidate.id } };
    }
    return { action: null, reason: 'Linh kiện này không nằm trên bàn hoặc trong khay hỏng.' };
  }

  if (targetId === 'parts-table' || targetId === 'faulty-bin') {
    if (!state.hand) return { action: null, reason: 'Tay đang trống.' };
    return { action: { type: 'put_part', place: targetId === 'parts-table' ? 'table' : 'faulty-bin' } };
  }

  return { action: null, reason: 'Mục tiêu này chưa có thao tác phù hợp.' };
}

// Explicit aliases make this pure mapping convenient for UI tests and future tools.
export const clickTargetToAction = actionForClickTarget;
export const actionForTarget = actionForClickTarget;

export function partTargetIds(state: State): string[] {
  return Object.values(state.parts)
    .filter((part) => part.location.type === 'table' || part.location.type === 'faulty-bin')
    .map((part) => part.id);
}
