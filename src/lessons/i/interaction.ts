import { dimmIn, heldDimm, isLocked } from './checks';
import { serverLed } from './engine';
import { serverIds, serverRecords, slotIds } from './scenario';
import type { Action, Psu, ServerId, SlotId, State, ViewName } from './types';

/** What a click does: an engine action, a question to the learner, another view, or only a message. */
export type TargetResult = { action: Action } | { loose: SlotId } | { inspect: string } | { view: ViewName } | { message: string };

export const viewNames: [ViewName, string][] = [['front', 'Mặt trước'], ['rear', 'Mặt sau'], ['inside', 'Bên trong'], ['cpu1', 'CPU1'], ['cpu2', 'CPU2'], ['table', 'Bàn linh kiện'], ['all', 'Toàn cảnh']];

/** Why a view cannot be opened now, or null. */
export function viewBlocked(state: State, view: ViewName): string | null {
  if (view !== 'inside' && view !== 'cpu1' && view !== 'cpu2') return null;
  if (!state.railOut) return 'Máy còn nằm trong rack nên chưa nhìn được bên trong.';
  return view !== 'inside' && state.lidOn ? 'Nắp máy đang đậy.' : null;
}

/** The view to show when the state no longer allows the current one. */
export function allowedView(state: State, view: ViewName): ViewName {
  if (!viewBlocked(state, view)) return view;
  return state.railOut ? 'inside' : 'front';
}

export function availableTargets(state: State, view: ViewName): string[] {
  const holding = Boolean(heldDimm(state));
  switch (view) {
    case 'front': return serverIds.flatMap((id) => [`rail-${id}`, `power-${id}`, `locator-${id}`]);
    case 'rear': return serverIds.flatMap((id) => [`cord-${id}-1`, `cord-${id}-2`]);
    case 'inside': return ['rail-app05', ...(state.lidOn ? ['lid'] : state.shroudOn ? ['shroud'] : ['zoom-cpu1', 'zoom-cpu2'])];
    case 'cpu1':
    case 'cpu2': return state.shroudOn ? ['shroud'] : slotIds.filter((slot) => slot[0] === (view === 'cpu1' ? 'A' : 'B')).map((slot) => `slot-${slot}`);
    case 'table': {
      const stored = Object.values(state.dimms).filter((dimm) => dimm.place.type === 'table' || dimm.place.type === 'faulty-bin');
      return [
        'strap',
        ...(state.lidOn ? [] : ['lid-stored']),
        ...(state.shroudOn ? [] : ['shroud-stored']),
        ...(holding ? ['parts-table', 'faulty-bin'] : stored.map((dimm) => `dimm-${dimm.id}`)),
      ];
    }
    case 'all': return [];
  }
}

function slotTarget(state: State, slot: SlotId): TargetResult {
  const dimm = dimmIn(state, slot);
  if (dimm && !isLocked(dimm)) return { loose: slot };
  if (heldDimm(state)) return { action: { type: 'insert_dimm', slot } };
  return dimm ? { action: { type: 'release_dimm', slot } } : { message: `Khe ${slot} đang trống.` };
}

const simple: Record<string, (state: State) => TargetResult> = {
  lid: () => ({ action: { type: 'remove_lid' } }),
  shroud: () => ({ action: { type: 'remove_shroud' } }),
  'lid-stored': () => ({ action: { type: 'replace_lid' } }),
  'shroud-stored': () => ({ action: { type: 'replace_shroud' } }),
  strap: (state) => ({ action: { type: 'set_strap', on: !state.strapOn } }),
  'parts-table': () => ({ action: { type: 'put_dimm', place: 'table' } }),
  'faulty-bin': () => ({ action: { type: 'put_dimm', place: 'faulty-bin' } }),
  'zoom-cpu1': () => ({ view: 'cpu1' }),
  'zoom-cpu2': () => ({ view: 'cpu2' }),
};

export function resultOfTarget(state: State, target: string): TargetResult {
  if (Object.hasOwn(simple, target)) return simple[target](state);
  const [kind, name, psu] = target.split('-');
  const server = name as ServerId;
  switch (kind) {
    case 'rail': return { action: { type: server === 'app05' && state.railOut ? 'slide_in' : 'slide_out', server } };
    case 'power': return { action: { type: 'press_power', server } };
    case 'locator': return { action: { type: 'set_locator', server, on: !state.servers[server].locator } };
    case 'cord': return { action: { type: state.servers[server].cords[Number(psu) as Psu] ? 'unplug_cord' : 'plug_cord', server, psu: Number(psu) as Psu } };
    case 'slot': return slotTarget(state, name as SlotId);
    default: return { inspect: target.slice('dimm-'.length) };
  }
}

/** The lamps of the current view in words, for those who cannot tell the colours apart. */
export function lampText(state: State, view: ViewName): string[] {
  if (view === 'front') return serverIds.map((id) => {
    const server = state.servers[id];
    const led = { green: 'xanh', amber: 'hổ phách', off: 'tắt' }[serverLed(state, id)];
    return `${serverRecords[id].name}: nguồn ${server.power === 'off' ? 'tắt' : 'bật'}, đèn tình trạng ${led}, định vị ${server.locator ? 'nhấp nháy' : 'tắt'}`;
  });
  if (view === 'rear') return serverIds.map((id) => {
    const { cords, locator } = state.servers[id];
    return `Máy ở ${serverRecords[id].units.replace('R02 ', '')}: PSU1 ${cords[1] ? 'có dây' : 'rút dây'}, PSU2 ${cords[2] ? 'có dây' : 'rút dây'}, định vị ${locator ? 'nhấp nháy' : 'tắt'}`;
  });
  return [];
}
