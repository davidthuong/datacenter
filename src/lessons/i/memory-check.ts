import { reportedDimm, slotIds, whiteSibling } from './scenario';
import type { Dimm, LogEntry, MemoryReport, SlotId, SlotReport, SlotStatus } from './types';

export interface MemoryCheck { report: MemoryReport; halted: boolean; entries: Omit<LogEntry, 'at'>[] }

/** The memory check at power-on. It sees only modules that are locked in their slot. */
export function checkMemory(dimms: Dimm[], previousGb: number): MemoryCheck {
  const locked = new Map<SlotId, Dimm>();
  for (const dimm of dimms) if (dimm.place.type === 'slot' && dimm.place.locked) locked.set(dimm.place.slot, dimm);

  const statusOf = (slot: SlotId, dimm: Dimm): SlotStatus => {
    const sibling = whiteSibling(slot);
    if (sibling && !locked.has(sibling)) return 'misplaced';
    return dimm.faulty ? 'disabled' : 'ok';
  };
  const slots = Object.fromEntries(slotIds.map((slot): [SlotId, SlotReport] => {
    const dimm = locked.get(slot);
    return [slot, dimm ? { status: statusOf(slot, dimm), dimm: reportedDimm(dimm) } : { status: 'empty', dimm: null }];
  })) as Record<SlotId, SlotReport>;

  const usable = Object.values(slots).flatMap(({ status, dimm }) => (status === 'ok' && dimm ? [dimm] : []));
  const mixed = new Set(usable.map((dimm) => dimm.kind)).size > 1;
  const halted = mixed || !usable.length;
  const totalGb = halted ? 0 : usable.reduce((sum, dimm) => sum + dimm.sizeGb, 0);

  const entries: MemoryCheck['entries'] = slotIds.flatMap((slot): MemoryCheck['entries'] => {
    if (slots[slot].status === 'misplaced') return [{ level: 'warning', text: `DIMM ${slot}: sai thứ tự lắp, thanh RAM không được dùng.`, open: true }];
    if (slots[slot].status === 'disabled') return [{ level: 'critical', text: `DIMM ${slot}: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt.`, open: true }];
    return [];
  });
  if (mixed) entries.push({ level: 'critical', text: 'Cấu hình bộ nhớ không hợp lệ: trộn RDIMM và LRDIMM. Máy dừng ở bước kiểm tra.', open: true });
  else if (halted) entries.push({ level: 'critical', text: 'Không có bộ nhớ dùng được. Máy dừng ở bước kiểm tra.', open: true });
  else if (totalGb !== previousGb) entries.push({ level: 'info', text: `Bộ nhớ thay đổi: ${previousGb} GB → ${totalGb} GB.`, open: false });

  return {
    report: {
      slots,
      totalGb,
      speed: halted ? null : Math.min(...usable.map((dimm) => dimm.speed)),
      layout: slotIds.flatMap((slot) => (locked.has(slot) ? [`${slot}:${locked.get(slot)!.id}`] : [])).join(','),
    },
    halted,
    entries,
  };
}
