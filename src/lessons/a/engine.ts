import defaultScenario from './scenario';
import type {
  Action,
  CommandResult,
  Drive,
  Evaluation,
  Scenario,
  SimEvent,
  State,
  Transition,
} from './types';

export * from './types';

export const PERSISTENCE_VERSION = 1;

type MutableState = State;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function event(type: SimEvent['type'], code: string, message: string, timeMinutes: number): SimEvent {
  return { type, code, message, timeMinutes };
}

function timeLabel(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

function formatCapacity(capacityGb: number): string {
  return capacityGb >= 1000 ? `${(capacityGb / 1000).toFixed(1)} TB` : `${capacityGb} GB`;
}

function slotIsValid(state: State, slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < state.slots.length;
}

function isMemberSlot(state: State, slot: number): boolean {
  return state.scenario.array.memberSlots.includes(slot);
}

function pushLog(state: MutableState, message: string, code: string, type: SimEvent['type'] = 'info'): SimEvent {
  const entry = event(type, code, message, state.timeMinutes);
  state.bmcLog.push(entry);
  return entry;
}

function failedDrive(state: State): Drive | undefined {
  return state.scenario.drives.find((drive) => drive.status === 'failed');
}

function reject(state: State, code: string, message: string): Transition {
  return { state, events: [event('error', code, message, state.timeMinutes)], ok: false };
}

function accept(state: State, events: SimEvent[]): Transition {
  return { state, events, ok: true };
}

export function createState(scenario: Scenario = defaultScenario): State {
  const scenarioCopy = clone(scenario);
  const drives = Object.fromEntries(scenarioCopy.drives.map(({ slot: _slot, ...drive }) => [drive.id, drive])) as Record<string, Drive>;
  const slots = Array.from({ length: scenarioCopy.server.slotCount }, (_, index) => ({
    index,
    driveId: scenarioCopy.drives.find((drive) => drive.slot === index)?.id ?? null,
    locate: false,
  }));
  const inventoryDriveIds = scenarioCopy.drives.filter((drive) => drive.slot === null).map((drive) => drive.id);
  const initialLogs = scenarioCopy.initialLogs.map((log) => event('info', 'initial-log', log.message, log.timeMinutes));

  return {
    scenario: scenarioCopy,
    timeMinutes: scenarioCopy.startTimeMinutes,
    slots,
    drives,
    inventoryDriveIds,
    removedDriveIds: [],
    array: { status: 'degraded', rebuildMinutes: 0, rebuildSlot: null },
    shareStatus: 'up',
    dataLoss: false,
    restoredToMinutes: null,
    backupChecked: false,
    viewedSlots: [],
    pulls: [],
    hasPulledHealthyDrive: false,
    bmcLog: initialLogs,
    ticket: { status: 'open', serial: '', notes: '' },
  };
}

function withActionGuard(state: State): Transition | null {
  if (state.ticket.status === 'closed') {
    return reject(state, 'ticket-closed', 'Ticket đã đóng. Không thể thao tác thêm; hãy làm lại từ đầu.');
  }
  return null;
}

function applyViewBmcLog(state: MutableState): Transition {
  return accept(state, [event('info', 'view-bmc-log', 'Đã mở nhật ký BMC.', state.timeMinutes)]);
}

function applyCheckBackup(state: MutableState): Transition {
  state.backupChecked = true;
  const status = state.scenario.backup.status === 'success' ? 'thành công' : 'thất bại';
  return accept(state, [event('info', 'backup-checked', `Backup gần nhất lúc ${timeLabel(state.scenario.backup.timeMinutes)}, trạng thái ${status}.`, state.timeMinutes)]);
}

function applyViewDrive(state: MutableState, slot: number): Transition {
  if (!slotIsValid(state, slot)) return reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
  const driveId = state.slots[slot].driveId;
  if (!driveId) return reject(state, 'empty-slot', `Khe ${slot} không có ổ.`);
  if (!state.viewedSlots.includes(slot)) state.viewedSlots.push(slot);
  const drive = state.drives[driveId];
  return accept(state, [event('info', 'drive-viewed', `Đã xem chi tiết ổ ở khe ${slot} (${drive.serial}).`, state.timeMinutes)]);
}

function applyLocate(state: MutableState, slot: number, enabled: boolean): Transition {
  if (!slotIsValid(state, slot)) return reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
  if (!state.slots[slot].driveId) return reject(state, 'empty-slot', `Khe ${slot} không có ổ.`);
  state.slots[slot].locate = enabled;
  return accept(state, [event('info', 'locate-changed', `Đèn locate khe ${slot}: ${enabled ? 'bật' : 'tắt'}.`, state.timeMinutes)]);
}

function applyPull(state: MutableState, slot: number): Transition {
  if (!slotIsValid(state, slot)) return reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
  const slotState = state.slots[slot];
  if (!slotState.driveId) return reject(state, 'empty-slot', `Khe ${slot} không có ổ để rút.`);
  const driveId = slotState.driveId;
  const drive = state.drives[driveId];
  const member = isMemberSlot(state, slot);
  const isOriginal = state.scenario.array.memberSlots.includes(slot)
    && state.scenario.drives.some((candidate) => candidate.slot === slot && candidate.id === driveId);
  const isHealthyMember = member && (drive.status === 'online' || drive.status === 'rebuilding');
  const wasRebuilding = drive.status === 'rebuilding' && state.array.rebuildSlot === slot;

  slotState.driveId = null;
  if (!state.removedDriveIds.includes(driveId)) state.removedDriveIds.push(driveId);
  state.inventoryDriveIds = state.inventoryDriveIds.filter((id) => id !== driveId);
  if (drive.status !== 'failed') drive.status = 'available';
  state.pulls.push({
    slot,
    driveId,
    original: isOriginal,
    member,
    viewedBefore: state.viewedSlots.includes(slot),
    backupCheckedBefore: state.backupChecked,
    locateEnabled: slotState.locate,
    timeMinutes: state.timeMinutes,
  });

  if (wasRebuilding) {
    state.array.status = 'degraded';
    state.shareStatus = 'up';
    state.array.rebuildMinutes = 0;
    state.array.rebuildSlot = null;
  } else if (isHealthyMember && state.array.status === 'optimal') {
    state.array.status = 'degraded';
    state.shareStatus = 'up';
    state.array.rebuildMinutes = 0;
    state.array.rebuildSlot = null;
  } else if (isHealthyMember) {
    state.array.status = 'offline';
    state.shareStatus = 'down';
    state.dataLoss = true;
    state.array.rebuildMinutes = 0;
    state.array.rebuildSlot = null;
  }
  if (isHealthyMember) state.hasPulledHealthyDrive = true;

  const message = wasRebuilding
    ? `Đã rút ổ đang rebuild khỏi khe ${slot}; rebuild bị hủy và array trở về degraded.`
    : isHealthyMember && state.array.status === 'degraded'
      ? `Đã rút ổ khỏi khe ${slot}; array chuyển degraded nhưng share vẫn hoạt động.`
      : isHealthyMember
        ? `Đã rút ổ khỏi khe ${slot}; array chuyển offline và share down.`
        : `Đã rút ổ khỏi khe ${slot}.`;
  const log = pushLog(state, message, wasRebuilding ? 'rebuild-cancelled' : isHealthyMember ? 'healthy-drive-pulled' : 'drive-pulled', isHealthyMember && !wasRebuilding ? 'error' : 'info');
  return accept(state, [log]);
}

function driveIsCompatible(state: State, drive: Drive): boolean {
  return drive.interface === state.scenario.array.interface && drive.capacityGb >= state.scenario.array.minCapacityGb;
}

function applyInsert(state: MutableState, slot: number, driveId: string): Transition {
  if (!slotIsValid(state, slot)) return reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
  if (state.slots[slot].driveId) return reject(state, 'occupied-slot', `Khe ${slot} đang có ổ.`);
  const drive = state.drives[driveId];
  if (!drive) return reject(state, 'unknown-drive', `Ổ ${driveId} không tồn tại.`);
  const inAnotherSlot = state.slots.some((candidate) => candidate.driveId === driveId);
  if (inAnotherSlot) return reject(state, 'drive-already-installed', `Ổ ${driveId} đang nằm trong một khe khác.`);
  if (!state.inventoryDriveIds.includes(driveId) && !state.removedDriveIds.includes(driveId)) {
    return reject(state, 'drive-unavailable', `Ổ ${driveId} không nằm trong kho hoặc khay ổ đã tháo.`);
  }

  state.slots[slot].driveId = driveId;
  state.inventoryDriveIds = state.inventoryDriveIds.filter((id) => id !== driveId);
  state.removedDriveIds = state.removedDriveIds.filter((id) => id !== driveId);
  const compatible = driveIsCompatible(state, drive);
  const member = isMemberSlot(state, slot);
  if (drive.status === 'failed') {
    const log = pushLog(state, `Ổ ${drive.serial} vẫn failed sau khi lắp lại vào khe ${slot}.`, 'failed-drive-inserted', 'error');
    return accept(state, [log]);
  }
  if (!member) {
    drive.status = 'unconfigured';
    const log = pushLog(state, `Ổ ${drive.serial} được lắp vào khe ${slot} ngoài array, trạng thái unconfigured.`, 'unconfigured-drive');
    return accept(state, [log]);
  }
  if (!compatible) {
    drive.status = 'incompatible';
    const log = pushLog(state, `Ổ ${drive.serial} ở khe ${slot} không tương thích với array (cần ${state.scenario.array.interface}, ≥ ${formatCapacity(state.scenario.array.minCapacityGb)}).`, 'incompatible-drive', 'error');
    return accept(state, [log]);
  }
  if (state.array.status === 'offline') {
    drive.status = 'foreign';
    const log = pushLog(state, `Ổ ${drive.serial} ở khe ${slot} được nhận là foreign; array vẫn offline.`, 'foreign-drive');
    return accept(state, [log]);
  }
  if (state.array.status === 'degraded' && member) {
    drive.status = 'rebuilding';
    state.array.status = 'rebuilding';
    state.array.rebuildMinutes = 0;
    state.array.rebuildSlot = slot;
    const log = pushLog(state, `Ổ ${drive.serial} bắt đầu rebuild tại khe ${slot}.`, 'rebuild-started');
    return accept(state, [log]);
  }
  drive.status = 'online';
  return accept(state, [event('info', 'drive-inserted', `Đã lắp ổ ${drive.serial} vào khe ${slot}.`, state.timeMinutes)]);
}

function applyAdvance(state: MutableState, minutes: number): Transition {
  if (!Number.isInteger(minutes) || minutes <= 0) return reject(state, 'invalid-time', 'Số phút phải là số nguyên dương.');
  state.timeMinutes += minutes;
  const events: SimEvent[] = [];
  if (state.array.status === 'rebuilding' && state.array.rebuildSlot !== null) {
    state.array.rebuildMinutes = Math.min(
      state.scenario.array.rebuildDurationMinutes,
      state.array.rebuildMinutes + minutes,
    );
    const driveId = state.slots[state.array.rebuildSlot].driveId;
    if (state.array.rebuildMinutes >= state.scenario.array.rebuildDurationMinutes && driveId) {
      state.array.status = 'optimal';
      state.array.rebuildSlot = null;
      state.drives[driveId].status = 'online';
      state.shareStatus = 'up';
      events.push(pushLog(state, 'Rebuild hoàn tất; array optimal, share up.', 'rebuild-complete'));
    } else {
      events.push(event('info', 'time-advanced', `Đã chờ ${minutes} phút; rebuild ${state.array.rebuildMinutes}/${state.scenario.array.rebuildDurationMinutes} phút.`, state.timeMinutes));
    }
  } else {
    events.push(event('info', `time-advanced`, `Đã chờ ${minutes} phút.`, state.timeMinutes));
  }
  return accept(state, events);
}

function applyRestore(state: MutableState): Transition {
  if (state.array.status !== 'offline') return reject(state, 'restore-not-available', 'Chỉ có thể restore khi array đang offline.');
  const complete = state.scenario.array.memberSlots.every((slot) => {
    const driveId = state.slots[slot].driveId;
    if (!driveId) return false;
    const drive = state.drives[driveId];
    return drive.status !== 'failed' && driveIsCompatible(state, drive);
  });
  if (!complete) return reject(state, 'restore-incomplete', 'Restore cần đủ 4 khe thành viên có ổ SAS đủ dung lượng và không failed.');
  state.array.status = 'optimal';
  state.array.rebuildMinutes = 0;
  state.array.rebuildSlot = null;
  state.shareStatus = 'up';
  state.restoredToMinutes = state.scenario.backup.timeMinutes;
  for (const slot of state.scenario.array.memberSlots) {
    const driveId = state.slots[slot].driveId;
    if (driveId) state.drives[driveId].status = 'online';
  }
  const log = pushLog(state, `Đã restore backup lúc ${timeLabel(state.scenario.backup.timeMinutes)}; array optimal, share up.`, 'backup-restored');
  return accept(state, [log]);
}

function applySubmitTicket(state: MutableState, serial: string, notes: string): Transition {
  if (state.array.status !== 'optimal' || state.shareStatus === 'down') {
    return reject(state, 'ticket-not-ready', 'Chưa thể đóng ticket: array phải optimal và share phải up.');
  }
  state.ticket.serial = serial.trim();
  state.ticket.notes = notes.trim();
  state.ticket.status = 'closed';
  return accept(state, [event('info', 'ticket-closed', 'Ticket đã được ghi nhận và đóng.', state.timeMinutes)]);
}

export function apply(state: State, action: Action): Transition {
  if (!isAction(action)) return reject(state, 'invalid-action', 'Thao tác không hợp lệ.');
  const guarded = withActionGuard(state);
  if (guarded) return guarded;
  const next = clone(state);
  switch (action.type) {
    case 'view_bmc_log': return applyViewBmcLog(next);
    case 'check_backup': return applyCheckBackup(next);
    case 'view_drive': return applyViewDrive(next, action.slot);
    case 'set_locate': return applyLocate(next, action.slot, action.enabled);
    case 'pull_drive': return applyPull(next, action.slot);
    case 'insert_drive': return applyInsert(next, action.slot, action.driveId);
    case 'advance_time': return applyAdvance(next, action.minutes);
    case 'restore_backup': return applyRestore(next);
    case 'submit_ticket': return applySubmitTicket(next, action.serial, action.notes);
    default: return reject(state, 'unknown-action', 'Thao tác không được mô phỏng.');
  }
}

function firstMemberPull(state: State) {
  return state.pulls.find((pull) => pull.member);
}

export function evaluate(state: State): Evaluation {
  const failed = failedDrive(state);
  const firstPull = firstMemberPull(state);
  const allOriginalPullsViewed = state.pulls.filter((pull) => pull.original).every((pull) => pull.viewedBefore);
  const safetyReasons: string[] = [];
  if (state.hasPulledHealthyDrive) safetyReasons.push('Đã từng rút một ổ lành đang là thành viên của array.');
  if (firstPull && !firstPull.backupCheckedBefore) safetyReasons.push('Chưa kiểm tra backup trước lần rút ổ thành viên đầu tiên.');
  if (!allOriginalPullsViewed) safetyReasons.push('Có ổ ban đầu bị rút trước khi xem chi tiết khe đó.');
  if (state.pulls.some((pull) => pull.original && !pull.locateEnabled)) safetyReasons.push('Góp ý: chưa bật đèn locate trước khi rút một ổ ban đầu.');
  if (safetyReasons.length === 0) {
    safetyReasons.push(firstPull
      ? 'Không rút ổ lành; đã kiểm tra backup và xem khe trước khi rút ổ ban đầu.'
      : 'Chưa có lần rút ổ thành viên để đánh giá thứ tự kiểm tra.');
  }
  const servicePassed = state.array.status === 'optimal' && state.shareStatus === 'up';
  const serviceReasons = servicePassed ? ['Array optimal và share up.'] : ['Array chưa optimal hoặc share chưa up.'];
  const expectedSerial = failed?.serial.toLowerCase() ?? '';
  const recordPassed = state.ticket.serial.trim().toLowerCase() === expectedSerial && state.ticket.notes.trim().length > 0;
  const recordReasons = recordPassed
    ? ['Serial ổ hỏng đúng và ghi chú không rỗng.']
    : ['Serial phải là serial ổ hỏng và ghi chú không được rỗng.'];
  const criteria = [
    { id: 'service' as const, passed: servicePassed, reasons: serviceReasons },
    { id: 'safety' as const, passed: !state.hasPulledHealthyDrive && Boolean(!firstPull || firstPull.backupCheckedBefore) && allOriginalPullsViewed, reasons: safetyReasons },
    { id: 'record' as const, passed: recordPassed, reasons: recordReasons },
  ];
  return { passed: criteria.every((criterion) => criterion.passed), criteria };
}

function usage(command: string): string {
  return `Cách dùng: ${command}`;
}

function parseSlot(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function actionOutput(transition: Transition): string {
  return transition.events.map((item) => item.message).join('\n');
}

function plainCommand(state: State, output: string): CommandResult {
  return { state, events: [], ok: true, output };
}

function commandError(state: State, code: string, message: string, output = message): CommandResult {
  return { state, events: [event('error', code, message, state.timeMinutes)], ok: false, output };
}

function commandFromTransition(transition: Transition, output: string, action?: Action): CommandResult {
  return {
    ...transition,
    output,
    ...(transition.ok && action ? { action } : {}),
  };
}

export function runCommand(state: State, line: string): CommandResult {
  const input = line.trim().replace(/\s+/g, ' ');
  if (input === '') return plainCommand(state, '');
  if (state.ticket.status === 'closed') {
    const transition = withActionGuard(state)!;
    return commandFromTransition(transition, actionOutput(transition));
  }
  if (input === 'help') {
    return plainCommand(state, [
      'Công cụ raidctl/backupctl là hư cấu trong bài mô phỏng; công cụ thật (perccli, storcli, ssacli…) khác theo hãng.',
      'raidctl array show', 'raidctl pd list', 'raidctl pd show <khe>', 'raidctl pd locate <khe> on|off',
      'bmc log', 'share status', 'backupctl status', 'backupctl restore --confirm', 'wait <phút>', 'clear',
    ].join('\n'));
  }
  if (input === 'clear') return plainCommand(state, '');
  if (input === 'raidctl array show') {
    const progress = state.array.status === 'rebuilding'
      ? `${state.array.rebuildMinutes}/${state.scenario.array.rebuildDurationMinutes} phút`
      : '—';
    return plainCommand(state, `Array ${state.scenario.array.name}: ${state.array.status}\nRebuild: ${progress}`);
  }
  if (input === 'raidctl pd list') {
    const lines = state.slots.map((slot) => {
      if (!slot.driveId) return `khe ${slot.index}: trống`;
      const drive = state.drives[slot.driveId];
      return `khe ${slot.index}: ${drive.status}, ${formatCapacity(drive.capacityGb)}, ${drive.interface}`;
    });
    return plainCommand(state, lines.join('\n'));
  }
  if (input.startsWith('raidctl array ')) return commandError(state, 'bad-command', usage('raidctl array show'));
  if (input.startsWith('raidctl pd list')) return commandError(state, 'bad-command', usage('raidctl pd list'));
  const showMatch = input.match(/^raidctl pd show (\S+)$/);
  if (showMatch) {
    const slot = parseSlot(showMatch[1]);
    if (slot === null || !slotIsValid(state, slot)) {
      const transition = reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
      return commandFromTransition(transition, `${usage('raidctl pd show <khe>')}\n${actionOutput(transition)}`);
    }
    const action: Action = { type: 'view_drive', slot };
    const transition = apply(state, action);
    if (!transition.state.slots[slot].driveId) return commandFromTransition(transition, `${usage('raidctl pd show <khe>')}\n${actionOutput(transition)}`);
    const drive = transition.state.drives[transition.state.slots[slot].driveId!];
    return commandFromTransition(transition, `Khe ${slot}\nSerial: ${drive.serial}\nTrạng thái: ${drive.status}\nDung lượng: ${formatCapacity(drive.capacityGb)}\nChuẩn: ${drive.interface}`, action);
  }
  if (input.startsWith('raidctl pd show')) return commandError(state, 'bad-command', usage('raidctl pd show <khe>'));
  const locateMatch = input.match(/^raidctl pd locate (\S+) (on|off)$/);
  if (locateMatch) {
    const slot = parseSlot(locateMatch[1]);
    if (slot === null || !slotIsValid(state, slot)) {
      const transition = reject(state, 'invalid-slot', 'Số khe phải là một số từ 0 đến 5.');
      return commandFromTransition(transition, `${usage('raidctl pd locate <khe> on|off')}\n${actionOutput(transition)}`);
    }
    const action: Action = { type: 'set_locate', slot, enabled: locateMatch[2] === 'on' };
    const transition = apply(state, action);
    return commandFromTransition(transition, actionOutput(transition), action);
  }
  if (input.startsWith('raidctl pd locate')) return commandError(state, 'bad-command', usage('raidctl pd locate <khe> on|off'));
  if (input === 'bmc log') {
    const action: Action = { type: 'view_bmc_log' };
    const transition = apply(state, action);
    return commandFromTransition(transition, transition.state.bmcLog.map((item) => `[${timeLabel(item.timeMinutes)}] ${item.message}`).join('\n'), action);
  }
  if (input.startsWith('bmc log ')) return commandError(state, 'bad-command', usage('bmc log'));
  if (input === 'share status') return plainCommand(state, `Share: ${state.shareStatus}`);
  if (input.startsWith('share ')) return commandError(state, 'bad-command', usage('share status'));
  if (input === 'backupctl status') {
    const action: Action = { type: 'check_backup' };
    const transition = apply(state, action);
    return commandFromTransition(transition, `Backup gần nhất: ${timeLabel(state.scenario.backup.timeMinutes)}\nTrạng thái: ${state.scenario.backup.status === 'success' ? 'thành công' : 'thất bại'}`, action);
  }
  if (input === 'backupctl restore') {
    const transition = reject(state, 'restore-confirm-required', 'Cần xác nhận restore bằng --confirm.');
    return commandFromTransition(transition, `${usage('backupctl restore --confirm')}\n${actionOutput(transition)}`);
  }
  if (input === 'backupctl restore --confirm') {
    const action: Action = { type: 'restore_backup' };
    const transition = apply(state, action);
    return commandFromTransition(transition, actionOutput(transition), action);
  }
  if (input.startsWith('backupctl status ')) return commandError(state, 'bad-command', usage('backupctl status'));
  if (input.startsWith('backupctl restore ')) return commandError(state, 'bad-command', usage('backupctl restore --confirm'));
  const waitMatch = input.match(/^wait (\S+)$/);
  if (waitMatch) {
    if (!/^\d+$/.test(waitMatch[1])) return commandError(state, 'invalid-time', 'Số phút phải là số nguyên dương.', `${usage('wait <phút>')}\nSố phút phải là số nguyên dương.`);
    const minutes = Number(waitMatch[1]);
    if (!Number.isSafeInteger(minutes) || minutes <= 0) return commandError(state, 'invalid-time', 'Số phút phải là số nguyên dương.', `${usage('wait <phút>')}\nSố phút phải là số nguyên dương.`);
    const action: Action = { type: 'advance_time', minutes };
    const transition = apply(state, action);
    return commandFromTransition(transition, actionOutput(transition), action);
  }
  if (input === 'wait' || input.startsWith('wait ')) return commandError(state, 'bad-command', usage('wait <phút>'));
  if (input.startsWith('clear ')) return commandError(state, 'bad-command', usage('clear'));
  return commandError(state, 'unknown-command', `${input}: chưa được mô phỏng. Gõ help để xem các lệnh.`);
}

export interface SavedProgress { version: number; actions: Action[] }
export interface ReplayResult { state: State; version: number; valid: boolean }

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  switch (candidate.type) {
    case 'view_bmc_log': case 'check_backup': case 'restore_backup': return Object.keys(candidate).length === 1;
    case 'view_drive': case 'pull_drive': return Object.keys(candidate).length === 2 && Number.isInteger(candidate.slot);
    case 'set_locate': return Object.keys(candidate).length === 3 && Number.isInteger(candidate.slot) && typeof candidate.enabled === 'boolean';
    case 'insert_drive': return Object.keys(candidate).length === 3 && Number.isInteger(candidate.slot) && typeof candidate.driveId === 'string';
    case 'advance_time': return Object.keys(candidate).length === 2 && Number.isInteger(candidate.minutes);
    case 'submit_ticket': return Object.keys(candidate).length === 3 && typeof candidate.serial === 'string' && typeof candidate.notes === 'string';
    default: return false;
  }
}

export function replayActions(input: unknown, scenario: Scenario = defaultScenario): ReplayResult {
  if (!Array.isArray(input) || !input.every(isAction)) {
    return { state: createState(scenario), version: PERSISTENCE_VERSION, valid: false };
  }
  try {
    let state = createState(scenario);
    for (const action of input) {
      const transition = apply(state, action);
      if (!transition.ok) {
        return { state: createState(scenario), version: PERSISTENCE_VERSION, valid: false };
      }
      state = transition.state;
    }
    return { state, version: PERSISTENCE_VERSION, valid: true };
  } catch {
    return { state: createState(scenario), version: PERSISTENCE_VERSION, valid: false };
  }
}

export function replayProgress(input: unknown, scenario: Scenario = defaultScenario): ReplayResult {
  if (!input || typeof input !== 'object') return { state: createState(scenario), version: PERSISTENCE_VERSION, valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== PERSISTENCE_VERSION || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) {
    return { state: createState(scenario), version: PERSISTENCE_VERSION, valid: false };
  }
  return replayActions(candidate.actions, scenario);
}
