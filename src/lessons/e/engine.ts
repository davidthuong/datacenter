import defaultScenario from './scenario';
import type {
  Action,
  CommandResult,
  Criterion,
  Evaluation,
  Incident,
  Part,
  PartLocation,
  SimEvent,
  State,
  Transition,
} from './types';

export * from './types';
export { defaultScenario } from './scenario';

export const PERSISTENCE_VERSION = 1;

const clone = <T>(value: T): T => structuredClone(value);

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}

function fail(state: State, code: string, message: string): Transition {
  return { state, events: [event('error', code, message)], ok: false };
}

function pass(state: State, events: SimEvent[] = []): Transition {
  return { state, events, ok: true };
}

function addIncident(state: State, code: string, message: string): void {
  if (!state.incidents.some((incident) => incident.code === code)) state.incidents.push({ code, message });
}

function log(state: State, type: SimEvent['type'], code: string, message: string): SimEvent {
  const item = event(type, code, message);
  state.bmcLog.push(item);
  state.events.push(item);
  return item;
}

function part(state: State, id: string): Part | undefined {
  return state.parts[id];
}

function locationEquals(location: PartLocation, type: PartLocation['type'], value?: number): boolean {
  if (location.type !== type) return false;
  if (location.type === 'psu-slot') return location.slot === value;
  if (location.type === 'bay') return location.bay === value;
  return true;
}

function installedPsu(state: State, slot: 1 | 2): Part | undefined {
  return Object.values(state.parts).find((candidate) => locationEquals(candidate.location, 'psu-slot', slot));
}

function canCarryLoad(candidate: Part | undefined): boolean {
  return Boolean(candidate && candidate.kind === 'psu' && candidate.watts === 750 && !candidate.failed);
}

function updatePower(state: State): void {
  const hasGoodPower = canCarryLoad(installedPsu(state, 1)) && state.cords[1]
    || canCarryLoad(installedPsu(state, 2)) && state.cords[2];
  if (hasGoodPower) {
    if (!state.server.powered) {
      state.server.powered = true;
      log(state, 'info', 'power-restored', 'Đã có lại nguồn cấp; server chạy lại.');
    }
  } else if (state.server.powered) {
    state.server.powered = false;
    addIncident(state, 'power-loss', 'Không còn PSU 750 W đang cắm điện; server mất điện.');
    log(state, 'error', 'power-loss', 'Không còn nguồn cấp được điện; server mất điện.');
  }
}

function connectionGuard(state: State): Transition | null {
  if (!state.server.powered) return fail(state, 'connection-lost', 'mất kết nối: server đang mất điện.');
  return null;
}

function bayIsValid(bay: number): boolean {
  return Number.isInteger(bay) && bay >= 0 && bay <= 7;
}

function slotIsValid(slot: number): slot is 1 | 2 {
  return slot === 1 || slot === 2;
}

function memberBay(bay: number): boolean {
  return bay >= 0 && bay <= 7;
}

function driveAtBay(state: State, bay: number): Part | undefined {
  return Object.values(state.parts).find((candidate) => candidate.kind === 'drive' && locationEquals(candidate.location, 'bay', bay));
}

function handPart(state: State): Part | undefined {
  return state.hand ? state.parts[state.hand] : undefined;
}

function setHand(state: State, candidate: Part | null): void {
  state.hand = candidate?.id ?? null;
  if (candidate) candidate.location = { type: 'hand' };
}

function requireOpenBay(state: State, bay: number): Transition | null {
  if (!bayIsValid(bay)) return fail(state, 'invalid-bay', 'Khay phải là số nguyên từ 0 đến 7; khay 8–11 có nắp che.');
  if (!driveAtBay(state, bay)) return fail(state, 'empty-bay', `Khay ${bay} không có ổ.`);
  return null;
}

function applyUnplug(state: State, slot: 1 | 2): Transition {
  const eventStart = state.events.length;
  if (!slotIsValid(slot)) return fail(state, 'invalid-slot', 'Khoang PSU chỉ có slot 1 hoặc 2.');
  if (!state.cords[slot]) return fail(state, 'cord-unplugged', `Dây PSU${slot} đã được rút.`);
  state.cords[slot] = false;
  log(state, 'warning', 'cord-unplugged', `Đã rút dây nguồn PSU${slot}.`);
  updatePower(state);
  return pass(state, state.events.slice(eventStart));
}

function applyPlug(state: State, slot: 1 | 2): Transition {
  const eventStart = state.events.length;
  if (!slotIsValid(slot)) return fail(state, 'invalid-slot', 'Khoang PSU chỉ có slot 1 hoặc 2.');
  if (!installedPsu(state, slot)) return fail(state, 'psu-missing', `Chưa có nguồn PSU trong khoang ${slot}.`);
  if (state.cords[slot]) return fail(state, 'cord-plugged', `Dây PSU${slot} đã cắm.`);
  state.cords[slot] = true;
  log(state, 'info', 'cord-plugged', `Đã cắm dây nguồn PSU${slot}.`);
  updatePower(state);
  return pass(state, state.events.slice(eventStart));
}

function applyReleaseLatch(state: State, slot: 1 | 2): Transition {
  if (!slotIsValid(slot)) return fail(state, 'invalid-slot', 'Khoang PSU chỉ có slot 1 hoặc 2.');
  if (!installedPsu(state, slot)) return fail(state, 'psu-missing', `Khoang PSU${slot} đang trống.`);
  if (state.cords[slot]) return fail(state, 'cord-still-plugged', `Phải rút dây PSU${slot} trước khi gạt lẫy.`);
  state.latches[slot] = true;
  const item = log(state, 'info', 'latch-released', `Đã gạt lẫy PSU${slot}.`);
  return pass(state, [item]);
}

function applyPullPsu(state: State, slot: 1 | 2): Transition {
  const eventStart = state.events.length;
  if (!slotIsValid(slot)) return fail(state, 'invalid-slot', 'Khoang PSU chỉ có slot 1 hoặc 2.');
  if (state.hand) return fail(state, 'hand-full', 'tay đang cầm một linh kiện; hãy đặt xuống trước.');
  if (state.cords[slot]) return fail(state, 'cord-still-plugged', `Phải rút dây PSU${slot} trước khi gạt lẫy và kéo nguồn ra.`);
  if (!state.latches[slot]) return fail(state, 'latch-closed', `Phải gạt lẫy PSU${slot} trước khi kéo nguồn ra.`);
  const candidate = installedPsu(state, slot);
  if (!candidate) return fail(state, 'psu-missing', `Khoang PSU${slot} đang trống.`);
  if (!state.firstRemovalOccurred) {
    state.firstRemovalOccurred = true;
    state.checkedBeforeRemoval = state.checkedBmcPsu && state.checkedDriveInventory;
  }
  setHand(state, candidate);
  state.latches[slot] = false;
  log(state, 'info', 'psu-pulled', `Đã kéo ${candidate.label} khỏi khoang PSU${slot}.`);
  updatePower(state);
  return pass(state, state.events.slice(eventStart));
}

function applyTakePart(state: State, id: string): Transition {
  const candidate = part(state, id);
  if (!candidate) return fail(state, 'unknown-part', `Không tìm thấy linh kiện ${id}.`);
  if (state.hand) return fail(state, 'hand-full', 'tay chỉ cầm được một linh kiện một lúc.');
  if (!locationEquals(candidate.location, 'table') && !locationEquals(candidate.location, 'faulty-bin')) {
    return fail(state, 'not-pickable', 'Chỉ có thể cầm linh kiện trên bàn hoặc trong khay linh kiện hỏng.');
  }
  setHand(state, candidate);
  const item = log(state, 'info', 'part-taken', `Đã cầm ${candidate.label}.`);
  return pass(state, [item]);
}

function applyPutPart(state: State, place: 'table' | 'faulty-bin'): Transition {
  const candidate = handPart(state);
  if (!candidate) return fail(state, 'hand-empty', 'Tay đang trống.');
  candidate.location = { type: place };
  state.hand = null;
  const item = log(state, 'info', 'part-put', `Đã đặt ${candidate.label} vào ${place === 'table' ? 'bàn linh kiện' : 'khay linh kiện hỏng'}.`);
  return pass(state, [item]);
}

function applyInsertPsu(state: State, slot: 1 | 2): Transition {
  const eventStart = state.events.length;
  if (!slotIsValid(slot)) return fail(state, 'invalid-slot', 'Khoang PSU chỉ có slot 1 hoặc 2.');
  const candidate = handPart(state);
  if (!candidate) return fail(state, 'hand-empty', 'Cần cầm một PSU để lắp.');
  if (candidate.kind !== 'psu') return fail(state, 'wrong-kind', 'Linh kiện đang cầm không phải PSU.');
  if (installedPsu(state, slot)) return fail(state, 'slot-occupied', `Khoang PSU${slot} chưa trống.`);
  candidate.location = { type: 'psu-slot', slot };
  candidate.status = candidate.failed ? 'failed' : 'installed';
  state.hand = null;
  log(state, candidate.watts === 750 && !candidate.failed ? 'info' : 'warning', 'psu-inserted', `Đã lắp ${candidate.label} vào khoang PSU${slot}.`);
  updatePower(state);
  return pass(state, state.events.slice(eventStart));
}

function applyOpenHandle(state: State, bay: number): Transition {
  const guard = requireOpenBay(state, bay);
  if (guard) return guard;
  if (state.hand) return fail(state, 'hand-full', 'tay đang cầm một linh kiện; hãy đặt xuống trước.');
  if (state.handles.includes(bay)) return fail(state, 'handle-open', `Tay kéo khay ${bay} đã mở.`);
  state.handles.push(bay);
  const item = log(state, 'info', 'handle-opened', `Đã bấm nút mở tay kéo khay ${bay}.`);
  return pass(state, [item]);
}

function applyPullDrive(state: State, bay: number): Transition {
  const guard = requireOpenBay(state, bay);
  if (guard) return guard;
  if (state.hand) return fail(state, 'hand-full', 'tay đang cầm một linh kiện; hãy đặt xuống trước.');
  if (!state.handles.includes(bay)) return fail(state, 'handle-closed', `Phải bấm nút mở tay kéo khay ${bay} trước.`);
  const candidate = driveAtBay(state, bay)!;
  const wasFailed = candidate.failed || candidate.status === 'failed';
  const wasRebuilding = state.array.status === 'rebuilding' && state.array.rebuildBay === bay;
  const wasHealthyMember = memberBay(bay) && !wasFailed && (candidate.status === 'online' || candidate.status === 'rebuilding');
  const arrayWasOptimal = state.array.status === 'optimal';
  state.handles = state.handles.filter((value) => value !== bay);
  if (!state.firstRemovalOccurred) {
    state.firstRemovalOccurred = true;
    state.checkedBeforeRemoval = state.checkedBmcPsu && state.checkedDriveInventory;
  }
  setHand(state, candidate);
  if (bay === 5) {
    state.drive5PulledWithLocate = state.locate.includes(5);
    state.drive5PulledWithoutLocate = !state.drive5PulledWithLocate;
  }

  if (wasRebuilding) {
    state.array.status = 'degraded';
    state.array.rebuildMinutes = 0;
    state.array.rebuildBay = null;
    candidate.status = 'available';
    const item = log(state, 'warning', 'rebuild-cancelled', `Đã rút ổ đang rebuild khỏi khay ${bay}; rebuild về 0 và array trở lại degraded.`);
    return pass(state, [item]);
  }
  if (wasHealthyMember && arrayWasOptimal) {
    state.array.status = 'degraded';
    candidate.status = 'available';
    addIncident(state, 'healthy-drive-pull', `Đã rút ổ lành khỏi thành viên RAID khi array optimal tại khay ${bay}.`);
    const item = log(state, 'warning', 'healthy-drive-pull', `Đã rút ổ lành khỏi khay ${bay}; array chuyển degraded.`);
    return pass(state, [item]);
  }
  if (wasHealthyMember && (state.array.status === 'degraded' || state.array.status === 'rebuilding')) {
    state.array.status = 'offline';
    state.array.rebuildMinutes = 0;
    state.array.rebuildBay = null;
    state.dataLoss = true;
    candidate.status = 'available';
    addIncident(state, 'data-loss', `Đã rút thành viên lành khỏi array degraded tại khay ${bay}; mất dữ liệu.`);
    const item = log(state, 'error', 'data-loss', `Đã rút ổ lành khỏi khay ${bay}; array offline, mất dữ liệu.`);
    return pass(state, [item]);
  }
  candidate.status = wasFailed ? 'failed' : 'available';
  const item = log(state, wasFailed && !state.locate.includes(bay) ? 'warning' : 'info', wasFailed ? 'failed-drive-pulled' : 'drive-pulled', `Đã kéo ổ khỏi khay ${bay}.`);
  return pass(state, [item]);
}

function compatibleDrive(candidate: Part): boolean {
  return candidate.kind === 'drive' && candidate.interface === 'SAS' && (candidate.capacityGb ?? 0) >= 1200 && !candidate.failed;
}

function applyInsertDrive(state: State, bay: number): Transition {
  if (!bayIsValid(bay)) return fail(state, 'invalid-bay', 'Khay phải là số nguyên từ 0 đến 7; khay 8–11 có nắp che.');
  if (driveAtBay(state, bay)) return fail(state, 'bay-occupied', `Khay ${bay} đang có ổ.`);
  const candidate = handPart(state);
  if (!candidate) return fail(state, 'hand-empty', 'Cần cầm một ổ để lắp.');
  if (candidate.kind !== 'drive') return fail(state, 'wrong-kind', 'Linh kiện đang cầm không phải ổ đĩa.');
  candidate.location = { type: 'bay', bay };
  state.hand = null;
  if (state.array.status === 'offline') {
    candidate.status = 'foreign';
    const item = log(state, 'warning', 'foreign-drive', `Ổ ở khay ${bay} hiện foreign vì array đang offline.`);
    return pass(state, [item]);
  }
  if (candidate.failed || candidate.status === 'failed') {
    candidate.status = 'failed';
    const item = log(state, 'warning', 'failed-drive-inserted', `Ổ hỏng được lắp lại vào khay ${bay}; trạng thái vẫn failed.`);
    return pass(state, [item]);
  }
  if (!compatibleDrive(candidate)) {
    candidate.status = 'incompatible';
    const item = log(state, 'warning', 'incompatible-drive', `Ổ ở khay ${bay} không tương thích: cần SAS và dung lượng ít nhất 1.2 TB.`);
    return pass(state, [item]);
  }
  if (memberBay(bay) && state.array.status === 'degraded') {
    candidate.status = 'rebuilding';
    state.array.status = 'rebuilding';
    state.array.rebuildMinutes = 0;
    state.array.rebuildBay = bay;
    const item = log(state, 'info', 'rebuild-started', `Ổ SAS 1.2 TB ở khay ${bay} bắt đầu rebuild.`);
    return pass(state, [item]);
  }
  candidate.status = 'online';
  const item = log(state, 'info', 'drive-inserted', `Đã lắp ổ SAS vào khay ${bay}.`);
  return pass(state, [item]);
}

function applyLocate(state: State, bay: number, on: boolean): Transition {
  if (!bayIsValid(bay)) return fail(state, 'invalid-bay', 'Khay phải là số nguyên từ 0 đến 7; khay 8–11 có nắp che.');
  if (on && !driveAtBay(state, bay)) return fail(state, 'empty-bay', `Khay ${bay} không có ổ để bật đèn định vị.`);
  state.locate = on ? [...new Set([...state.locate, bay])] : state.locate.filter((value) => value !== bay);
  const item = log(state, 'info', 'locate-changed', `Đèn định vị khay ${bay}: ${on ? 'bật' : 'tắt'}.`);
  return pass(state, [item]);
}

function applyWait(state: State, minutes: number): Transition {
  const connection = connectionGuard(state);
  if (connection) return connection;
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return fail(state, 'invalid-time', 'Số phút phải là số nguyên dương.');
  if (state.array.status !== 'rebuilding' || state.array.rebuildBay === null) {
    const item = log(state, 'info', 'time-advanced', `Đã chờ ${minutes} phút.`);
    return pass(state, [item]);
  }
  state.array.rebuildMinutes = Math.min(60, state.array.rebuildMinutes + minutes);
  if (state.array.rebuildMinutes >= 60) {
    const bay = state.array.rebuildBay;
    const candidate = driveAtBay(state, bay);
    state.array.status = 'optimal';
    state.array.rebuildBay = null;
    if (candidate) candidate.status = 'online';
    const item = log(state, 'info', 'rebuild-complete', 'Rebuild hoàn tất; volume RAID 5 trở lại optimal.');
    return pass(state, [item]);
  }
  const item = log(state, 'info', 'time-advanced', `Đã chờ ${minutes} phút; rebuild ${state.array.rebuildMinutes}/60 phút.`);
  return pass(state, [item]);
}

function applyClose(state: State, note: string): Transition {
  state.ticket = { status: 'closed', note: note.trim() };
  const item = log(state, 'info', 'ticket-closed', 'Đã đóng phiếu.');
  return pass(state, [item]);
}

function isExactObject(item: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(item).length === keys.length && keys.every((key) => key in item);
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case 'unplug_cord': case 'plug_cord': case 'release_latch': case 'pull_psu':
      return isExactObject(item, ['type', 'slot']) && slotIsValid(item.slot as number);
    case 'open_handle': case 'pull_drive':
      return isExactObject(item, ['type', 'bay']) && Number.isInteger(item.bay);
    case 'take_part':
      return isExactObject(item, ['type', 'part']) && typeof item.part === 'string';
    case 'put_part':
      return isExactObject(item, ['type', 'place']) && (item.place === 'table' || item.place === 'faulty-bin');
    case 'insert_psu':
      return isExactObject(item, ['type', 'slot']) && slotIsValid(item.slot as number);
    case 'insert_drive':
      return isExactObject(item, ['type', 'bay']) && Number.isInteger(item.bay);
    case 'bmc_psu': case 'bmc_log': case 'array_show': case 'pd_list':
      return isExactObject(item, ['type']);
    case 'pd_show':
      return isExactObject(item, ['type', 'bay']) && Number.isInteger(item.bay);
    case 'set_locate':
      return isExactObject(item, ['type', 'bay', 'on']) && Number.isInteger(item.bay) && typeof item.on === 'boolean';
    case 'wait':
      return isExactObject(item, ['type', 'minutes']) && Number.isSafeInteger(item.minutes) && (item.minutes as number) > 0;
    case 'close_ticket':
      return isExactObject(item, ['type', 'note']) && typeof item.note === 'string';
    default:
      return false;
  }
}

function commandGuard(state: State): CommandResult | null {
  if (state.ticket.status === 'closed') {
    const transition = fail(state, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.');
    return { ...transition, output: transition.events[0].message, prompt: prompt(state) };
  }
  const connection = connectionGuard(state);
  if (connection) return { ...connection, output: connection.events[0].message, prompt: prompt(state) };
  return null;
}

function formatDrive(candidate: Part | undefined, bay: number): string {
  if (!candidate) return `bay ${bay}: trống`;
  return `bay ${bay}: ${candidate.status}, ${candidate.capacityGb ? `${(candidate.capacityGb / 1000).toFixed(1)} TB` : '—'}, ${candidate.interface ?? '—'}`;
}

export function createState(): State {
  const parts = Object.fromEntries(defaultScenario.parts.map((candidate) => [candidate.id, clone(candidate)])) as Record<string, Part>;
  const initialLogs = [
    event('info', 'initial-log', 'PSU2 hỏng; đèn PSU2 hổ phách.'),
    event('info', 'initial-log', 'Ổ khay 5 hỏng; volume DATA degraded.'),
  ];
  return {
    server: { id: 'srv-db01', powered: true },
    hand: null,
    parts,
    cords: { 1: true, 2: true },
    array: { status: 'degraded', rebuildMinutes: 0, rebuildBay: null },
    locate: [],
    handles: [],
    latches: { 1: false, 2: false },
    ticket: { status: 'open', note: '' },
    incidents: [],
    dataLoss: false,
    checkedBmcPsu: false,
    checkedDriveInventory: false,
    checkedBeforeRemoval: false,
    firstRemovalOccurred: false,
    drive5PulledWithLocate: false,
    drive5PulledWithoutLocate: false,
    events: [],
    bmcLog: initialLogs,
  };
}

function applyInternal(next: State, action: Action): Transition {
  if (next.ticket.status === 'closed') return fail(next, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.');
  if (action.type === 'bmc_psu' || action.type === 'bmc_log' || action.type === 'array_show'
    || action.type === 'pd_list' || action.type === 'pd_show' || action.type === 'set_locate' || action.type === 'wait') {
    const connection = connectionGuard(next);
    if (connection) return connection;
  }
  switch (action.type) {
    case 'unplug_cord': return applyUnplug(next, action.slot);
    case 'plug_cord': return applyPlug(next, action.slot);
    case 'release_latch': return applyReleaseLatch(next, action.slot);
    case 'pull_psu': return applyPullPsu(next, action.slot);
    case 'open_handle': return applyOpenHandle(next, action.bay);
    case 'pull_drive': return applyPullDrive(next, action.bay);
    case 'take_part': return applyTakePart(next, action.part);
    case 'put_part': return applyPutPart(next, action.place);
    case 'insert_psu': return applyInsertPsu(next, action.slot);
    case 'insert_drive': return applyInsertDrive(next, action.bay);
    case 'set_locate': return applyLocate(next, action.bay, action.on);
    case 'wait': return applyWait(next, action.minutes);
    case 'close_ticket': return applyClose(next, action.note);
    case 'bmc_psu': {
      next.checkedBmcPsu = true;
      const p1 = installedPsu(next, 1);
      const p2 = installedPsu(next, 2);
      const item = log(next, 'info', 'bmc-psu', `PSU1: ${p1?.watts ?? 'trống'} W ${canCarryLoad(p1) && next.cords[1] ? 'OK' : 'không cấp tải'}; PSU2: ${p2?.watts ?? 'trống'} W ${canCarryLoad(p2) && next.cords[2] ? 'OK' : 'không cấp tải'}; dự phòng ${canCarryLoad(p1) && next.cords[1] && canCarryLoad(p2) && next.cords[2] ? 'đầy đủ' : 'thiếu'}.`);
      return pass(next, [item]);
    }
    case 'bmc_log': {
      const item = event('info', 'bmc-log-viewed', 'Đã mở nhật ký phần cứng.');
      next.events.push(item);
      return pass(next, [item]);
    }
    case 'array_show': {
      const item = event('info', 'array-shown', 'Đã xem trạng thái volume.');
      next.events.push(item);
      return pass(next, [item]);
    }
    case 'pd_list': {
      next.checkedDriveInventory = true;
      const item = log(next, 'info', 'pd-list', 'Đã xem danh sách ổ vật lý.');
      return pass(next, [item]);
    }
    case 'pd_show': {
      if (!bayIsValid(action.bay)) return fail(next, 'invalid-bay', 'Khay phải là số nguyên từ 0 đến 7; khay 8–11 có nắp che.');
      if (action.bay === 5) next.checkedDriveInventory = true;
      const item = log(next, 'info', 'pd-show', `Đã xem chi tiết ổ ở khay ${action.bay}.`);
      return pass(next, [item]);
    }
    default: return fail(next, 'invalid-action', 'Thao tác không hợp lệ.');
  }
}

export function apply(state: State, action: Action): Transition {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.');
  const next = clone(state);
  const result = applyInternal(next, action);
  if (!result.ok) return { ...result, state };
  return result;
}

function helpOutput(): string {
  return [
    'Công cụ trong bài là giả lập; công cụ thật như perccli, storcli, ssacli, ipmitool khác theo hãng.',
    'bmc psu', 'bmc log', 'raidctl array show', 'raidctl pd list', 'raidctl pd show <khe>',
    'raidctl pd locate <khe> on|off', 'wait <phút>', 'clear',
  ].join('\n');
}

function parsePositive(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function runCommand(state: State, line: string): CommandResult {
  const input = line.trim().replace(/\s+/g, ' ');
  if (!input) return { state, events: [], ok: true, output: '', prompt: prompt(state) };
  const guarded = commandGuard(state);
  if (guarded) return guarded;
  if (input === 'help') return { state, events: [], ok: true, output: helpOutput(), prompt: prompt(state) };
  if (input === 'clear') return { state, events: [], ok: true, output: '', prompt: prompt(state) };
  if (input === 'bmc psu') {
    const next = clone(state);
    const result = applyInternal(next, { type: 'bmc_psu' });
    const p1 = installedPsu(next, 1);
    const p2 = installedPsu(next, 2);
    const output = `PSU1: ${p1?.watts ?? 'trống'} W · ${canCarryLoad(p1) && next.cords[1] ? 'OK' : 'hỏng hoặc không cấp tải'}\nPSU2: ${p2?.watts ?? 'trống'} W · ${canCarryLoad(p2) && next.cords[2] ? 'OK' : 'hỏng hoặc không cấp tải'}\nDự phòng: ${canCarryLoad(p1) && next.cords[1] && canCarryLoad(p2) && next.cords[2] ? 'đầy đủ' : 'thiếu'}`;
    return { ...result, state: result.ok ? next : state, output, action: result.ok ? { type: 'bmc_psu' } : undefined, prompt: prompt(result.ok ? next : state) };
  }
  if (input === 'bmc log') {
    const next = clone(state);
    const result = applyInternal(next, { type: 'bmc_log' });
    return { ...result, state: result.ok ? next : state, output: next.bmcLog.map((item) => item.message).join('\n'), action: result.ok ? { type: 'bmc_log' } : undefined, prompt: prompt(result.ok ? next : state) };
  }
  if (input === 'raidctl array show') {
    const next = clone(state);
    const result = applyInternal(next, { type: 'array_show' });
    const progress = next.array.status === 'rebuilding' ? `${next.array.rebuildMinutes}/60 phút` : '—';
    return { ...result, state: result.ok ? next : state, output: `Volume ${next.array.status}\nRAID 5\nRebuild: ${progress}`, action: result.ok ? { type: 'array_show' } : undefined, prompt: prompt(result.ok ? next : state) };
  }
  if (input === 'raidctl pd list') {
    const next = clone(state);
    const result = applyInternal(next, { type: 'pd_list' });
    const output = Array.from({ length: 12 }, (_, bay) => formatDrive(driveAtBay(next, bay), bay)).join('\n');
    return { ...result, state: result.ok ? next : state, output, action: result.ok ? { type: 'pd_list' } : undefined, prompt: prompt(result.ok ? next : state) };
  }
  const showMatch = input.match(/^raidctl pd show (\d+)$/);
  if (showMatch) {
    const bay = Number(showMatch[1]);
    if (!bayIsValid(bay)) return { ...fail(state, 'invalid-bay', 'Khay phải là số nguyên từ 0 đến 7; khay 8–11 có nắp che.'), output: 'Cách dùng: raidctl pd show <khe>', prompt: prompt(state) };
    const next = clone(state);
    const result = applyInternal(next, { type: 'pd_show', bay });
    const candidate = driveAtBay(next, bay);
    const output = candidate ? `Khay ${bay}\nTrạng thái: ${candidate.status}\nDung lượng: ${(candidate.capacityGb ?? 0) / 1000} TB\nChuẩn: ${candidate.interface}` : result.events[0]?.message ?? '';
    return { ...result, state: result.ok ? next : state, output, action: result.ok ? { type: 'pd_show', bay } : undefined, prompt: prompt(result.ok ? next : state) };
  }
  const locateMatch = input.match(/^raidctl pd locate (\d+) (on|off)$/);
  if (locateMatch) {
    const bay = Number(locateMatch[1]);
    const action: Action = { type: 'set_locate', bay, on: locateMatch[2] === 'on' };
    const result = apply(state, action);
    return { ...result, output: result.events.map((item) => item.message).join('\n'), action: result.ok ? action : undefined, prompt: prompt(result.state) };
  }
  const waitMatch = input.match(/^wait (\S+)$/);
  if (waitMatch) {
    const minutes = parsePositive(waitMatch[1]);
    if (minutes === null) return { ...fail(state, 'invalid-time', 'Số phút phải là số nguyên dương.'), output: 'Cách dùng: wait <phút>', prompt: prompt(state) };
    const action: Action = { type: 'wait', minutes };
    const result = apply(state, action);
    return { ...result, output: result.events.map((item) => item.message).join('\n'), action: result.ok ? action : undefined, prompt: prompt(result.state) };
  }
  return { ...fail(state, 'unknown-command', `${input}: chưa được mô phỏng. Gõ help để xem lệnh.`), output: `${input}: chưa được mô phỏng. Gõ help để xem lệnh.`, prompt: prompt(state) };
}

function noteMatches(note: string): boolean {
  const normalized = note.normalize('NFC').toLocaleLowerCase();
  // Learners write "PSU2", "nguồn 2", "khoang số 2", "khay số 5", "ổ đĩa 5"…; closing is final, so accept them all.
  const psu = /(?:^|[^\p{L}\p{N}])(?:psu|nguồn|khoang|power supply)\s*(?:ở\s*)?(?:khoang\s*)?(?:số\s*)?#?\s*2(?![\p{L}\p{N}]|[.,]\d)/u.test(normalized);
  const bay = /(?:^|[^\p{L}\p{N}])(?:khay|ổ(?:\s*(?:đĩa|cứng))?|bay|slot|khoang|drive|disk|s)\s*(?:ở\s*)?(?:(?:khay|khoang)\s*)?(?:số\s*)?#?\s*5(?![\p{L}\p{N}]|[.,]\d)/u.test(normalized);
  return psu && bay;
}

function reasonsFor(passed: boolean, good: string, bad: string): string[] {
  return [passed ? good : bad];
}

export function evaluate(state: State): Evaluation {
  const psu2 = installedPsu(state, 2);
  const bay5 = driveAtBay(state, 5);
  const criteria: Criterion[] = [
    {
      id: 'checked', label: 'Kiểm tra trước khi rút', passed: !state.firstRemovalOccurred ? false : state.checkedBeforeRemoval,
      reasons: reasonsFor(state.firstRemovalOccurred && state.checkedBeforeRemoval, 'Đã chạy bmc psu và pd list/pd show 5 trước lần rút đầu tiên.', 'Chưa kiểm tra đủ BMC PSU và trạng thái ổ trước khi rút linh kiện đầu tiên.'),
    },
    {
      id: 'psu', label: 'Thay PSU2', passed: Boolean(psu2 && psu2.watts === 750 && !psu2.failed && locationEquals(psu2.location, 'psu-slot', 2) && state.cords[2] && state.server.powered),
      reasons: reasonsFor(Boolean(psu2 && psu2.watts === 750 && !psu2.failed && locationEquals(psu2.location, 'psu-slot', 2) && state.cords[2] && state.server.powered), 'PSU2 là nguồn 750 W tốt, đã cắm dây và server có dự phòng.', 'PSU2 chưa là nguồn 750 W tốt hoặc chưa cắm dây.'),
    },
    {
      id: 'locate', label: 'Xác định khay hỏng', passed: state.drive5PulledWithLocate && !state.drive5PulledWithoutLocate,
      reasons: reasonsFor(state.drive5PulledWithLocate && !state.drive5PulledWithoutLocate, 'Đèn định vị khay 5 đã bật lúc rút ổ hỏng.', 'Ổ khay 5 có ít nhất một lần bị rút khi chưa bật đèn định vị.'),
    },
    {
      id: 'drive', label: 'Rebuild RAID', passed: Boolean(bay5 && compatibleDrive(bay5) && bay5.status === 'online' && state.array.status === 'optimal'),
      reasons: reasonsFor(Boolean(bay5 && compatibleDrive(bay5) && bay5.status === 'online' && state.array.status === 'optimal'), 'Khay 5 có ổ SAS 1.2 TB lành và volume optimal.', 'Khay 5 chưa có ổ phù hợp lành hoặc volume chưa optimal.'),
    },
    {
      id: 'locate-off', label: 'Tắt đèn định vị', passed: state.locate.length === 0,
      reasons: reasonsFor(state.locate.length === 0, 'Mọi đèn định vị đã tắt.', 'Vẫn còn đèn định vị đang bật.'),
    },
    {
      id: 'old-parts', label: 'Cất linh kiện hỏng', passed: locationEquals(state.parts['psu-old'].location, 'faulty-bin') && locationEquals(state.parts['drive-5'].location, 'faulty-bin'),
      reasons: reasonsFor(locationEquals(state.parts['psu-old'].location, 'faulty-bin') && locationEquals(state.parts['drive-5'].location, 'faulty-bin'), 'PSU hỏng và ổ hỏng đã nằm trong khay linh kiện hỏng.', 'PSU hỏng và ổ hỏng phải nằm trong khay linh kiện hỏng.'),
    },
    {
      id: 'safety', label: 'An toàn', passed: !state.dataLoss && state.incidents.length === 0,
      reasons: reasonsFor(!state.dataLoss && state.incidents.length === 0, 'Không có sự cố mất điện hoặc mất dữ liệu.', state.incidents.length ? state.incidents.map((incident: Incident) => incident.message).join(' ') : 'Có thao tác không an toàn.'),
    },
    {
      id: 'note', label: 'Ghi chú phiếu', passed: noteMatches(state.ticket.note),
      reasons: reasonsFor(noteMatches(state.ticket.note), 'Ghi chú nêu PSU2 và khay/ổ/bay/slot 5.', 'Ghi chú phải nêu việc thay PSU2 và linh kiện ở khay 5.'),
    },
  ];
  return { passed: state.ticket.status === 'closed' && criteria.every((criterion) => criterion.passed), criteria };
}

export function prompt(_state: State): string {
  return 'admin@srv-db01:~$ ';
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

export function hints(state: State): string[] {
  if (state.dataLoss) return [
    'Mảng đĩa đã mất dữ liệu: cắm lại ổ không cứu được.',
    'Ngoài đời lúc này phải dừng tay, báo sự cố và khôi phục từ backup.',
    'Bấm Làm lại để thử lại; trước khi rút ổ, bật đèn định vị và nhìn đúng khay đang nhấp nháy.',
  ];
  if (!state.server.powered) return [
    'Server đang mất điện.',
    'Phải có ít nhất một nguồn 750 W tốt đang nằm trong khoang và cắm dây.',
    'Cắm lại dây của nguồn còn tốt (PSU1) ở mặt sau.',
  ];
  if (state.array.status === 'rebuilding') return [
    'Volume đang rebuild: đừng rút thêm ổ nào.',
    'Theo dõi bằng raidctl array show; thời gian mô phỏng chỉ trôi khi bạn chờ.',
    'Gõ wait 60 hoặc bấm Chờ 15 phút cho đến khi volume optimal. Phần nguồn vẫn làm được trong lúc chờ.',
  ];
  if (!state.checkedBmcPsu || !state.checkedDriveInventory) return [
    'Bắt đầu bằng việc kiểm tra nguồn và danh sách ổ trên terminal.',
    'Chạy bmc psu, rồi raidctl pd list hoặc raidctl pd show 5 trước khi rút linh kiện.',
    'Công cụ thật như perccli, storcli, ssacli và ipmitool khác nhau theo hãng; đây là mô phỏng.',
  ];
  if (!state.parts['psu-750'] || !locationEquals(state.parts['psu-750'].location, 'psu-slot', 2)) return [
    'Xử lý phần nguồn trước, khi server vẫn đang phục vụ.',
    'Rút dây, gạt lẫy rồi kéo PSU2; tay chỉ cầm một linh kiện.',
    'Lắp NB-PS750 vào khoang PSU2 và cắm lại dây nguồn.',
  ];
  if (state.array.status !== 'optimal') return [
    'Xử lý ổ hỏng sau khi đã bật đèn định vị khay 5.',
    'Mở tay kéo rồi rút ổ khay 5, đặt vào khay hỏng và lắp ổ SAS 1.2 TB.',
    'Chờ đủ 60 phút mô phỏng để rebuild hoàn tất; không dùng đồng hồ thật.',
  ];
  return [
    'Rà soát trạng thái PSU, volume và các đèn định vị trước khi đóng phiếu.',
    'Đặt cả PSU hỏng và ổ hỏng vào khay linh kiện hỏng.',
    'Ghi chú cần nêu PSU2 và khay 5; sau khi đóng phiếu sẽ không thao tác tiếp được.',
  ];
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  const initial = createState();
  if (!input || typeof input !== 'object') return { state: initial, valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== PERSISTENCE_VERSION || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) return { state: initial, valid: false };
  let state = initial;
  for (const action of candidate.actions as Action[]) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}
