import { RECORDED_GB, RECORDED_PART, slotIds, whiteSlots } from './scenario';
import type { Dimm, SlotId, State } from './types';

export function dimmIn(state: State, slot: SlotId): Dimm | undefined {
  return Object.values(state.dimms).find((dimm) => dimm.place.type === 'slot' && dimm.place.slot === slot);
}

export const heldDimm = (state: State): Dimm | undefined => Object.values(state.dimms).find((dimm) => dimm.place.type === 'hand');
export const isLocked = (dimm: Dimm): boolean => dimm.place.type === 'slot' && dimm.place.locked;
/** A healthy module of the recorded part: right in every white slot, whichever one it is. */
export const isRecordedPart = (dimm: Dimm): boolean => dimm.partNumber === RECORDED_PART && !dimm.faulty;

/** What differs from the recorded layout, one sentence per slot. */
export function layoutFaults(state: State): string[] {
  return slotIds.flatMap((slot): string[] => {
    const dimm = dimmIn(state, slot);
    if (!whiteSlots.includes(slot)) return dimm ? [`Khe ${slot} có thanh RAM, hồ sơ để trống.`] : [];
    if (!dimm) return [`Khe ${slot} không có thanh RAM.`];
    if (dimm.faulty) return [`Khe ${slot} vẫn là thanh RAM hỏng.`];
    if (dimm.partNumber !== RECORDED_PART) return [`Khe ${slot} lắp ${dimm.partNumber}, hồ sơ ghi ${RECORDED_PART}.`];
    return isLocked(dimm) ? [] : [`Thanh RAM ở khe ${slot} chưa ấn chặt.`];
  });
}

/** The last start of SRV-APP05 found every module that is in the machine now, and the recorded size. */
export function startSawLayout(state: State): boolean {
  const { memory } = state.servers.app05;
  return memory.totalGb === RECORDED_GB && slotIds.every((slot) => {
    const dimm = dimmIn(state, slot);
    return memory.slots[slot].dimm?.id === (dimm && isLocked(dimm) ? dimm.id : undefined);
  });
}
