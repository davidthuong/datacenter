import { describe, expect, it } from 'vitest';
import { apply, createState, evaluate, replayActions, replayProgress, runCommand } from '../src/engine';
import type { Action, State } from '../src/engine/types';
import { raidDiskScenario } from '../src/scenarios/raid-disk';

const initial = () => createState(raidDiskScenario);
const action = (state: State, next: Action) => apply(state, next).state;
const eventText = (state: State, next: Action) => apply(state, next).events.map((event) => event.message).join(' ');
const bringToRebuild = () => {
  let state = initial();
  state = action(state, { type: 'check_backup' });
  state = action(state, { type: 'view_drive', slot: 2 });
  state = action(state, { type: 'pull_drive', slot: 2 });
  return action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sas-1200' });
};
const bringToOptimal = () => action(bringToRebuild(), { type: 'advance_time', minutes: 60 });

// State and the complete RAID table

describe('RAID 5 simulation state transitions', () => {
  it('creates the specified server, six slots, degraded array, and successful backup', () => {
    const state = initial();
    expect(state.scenario.server.name).toBe('SRV-FS01');
    expect(state.slots).toHaveLength(6);
    expect(state.array.status).toBe('degraded');
    expect(state.shareStatus).toBe('up');
    expect(state.backupChecked).toBe(false);
    expect(state.slots[2].driveId).toBe('original-2');
  });

  it('keeps the array degraded when the failed drive is pulled', () => {
    const state = action(initial(), { type: 'pull_drive', slot: 2 });
    expect(state.array.status).toBe('degraded');
    expect(state.shareStatus).toBe('up');
    expect(state.slots[2].driveId).toBeNull();
    expect(state.removedDriveIds).toContain('original-2');
  });

  it('takes the array and share offline when a healthy member is pulled', () => {
    const state = action(initial(), { type: 'pull_drive', slot: 0 });
    expect(state.array.status).toBe('offline');
    expect(state.shareStatus).toBe('down');
    expect(state.dataLoss).toBe(true);
    expect(state.hasPulledHealthyDrive).toBe(true);
  });

  it('resets a rebuild when the rebuilding drive is pulled', () => {
    const rebuilding = bringToRebuild();
    const state = action(rebuilding, { type: 'pull_drive', slot: 2 });
    expect(state.array.status).toBe('degraded');
    expect(state.array.rebuildMinutes).toBe(0);
    expect(state.shareStatus).toBe('up');
  });

  it('starts rebuilding after a compatible SAS replacement enters a member slot', () => {
    const state = bringToRebuild();
    expect(state.array.status).toBe('rebuilding');
    expect(state.array.rebuildSlot).toBe(2);
    expect(state.drives['spare-sas-1200'].status).toBe('rebuilding');
  });

  it('keeps the array unchanged and marks an undersized replacement incompatible', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sas-900' });
    expect(state.array.status).toBe('degraded');
    expect(state.drives['spare-sas-900'].status).toBe('incompatible');
    expect(state.slots[2].driveId).toBe('spare-sas-900');
  });

  it('keeps the array unchanged and marks a SATA replacement incompatible', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sata-1200' });
    expect(state.array.status).toBe('degraded');
    expect(state.drives['spare-sata-1200'].status).toBe('incompatible');
  });

  it('leaves the failed drive failed when it is inserted again', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'original-2' });
    expect(state.drives['original-2'].status).toBe('failed');
    expect(state.array.status).toBe('degraded');
  });

  it('marks a drive inserted into a non-member slot unconfigured', () => {
    const state = action(initial(), { type: 'insert_drive', slot: 4, driveId: 'spare-sas-1200' });
    expect(state.drives['spare-sas-1200'].status).toBe('unconfigured');
    expect(state.array.status).toBe('degraded');
  });

  it('reaches optimal after sixty simulated rebuild minutes', () => {
    const state = action(bringToRebuild(), { type: 'advance_time', minutes: 60 });
    expect(state.array.status).toBe('optimal');
    expect(state.shareStatus).toBe('up');
    expect(state.array.rebuildMinutes).toBe(60);
    expect(state.drives['spare-sas-1200'].status).toBe('online');
  });

  it('marks a healthy original reinserted after an accidental pull as foreign and stays offline', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 0 });
    state = action(state, { type: 'insert_drive', slot: 0, driveId: 'original-0' });
    expect(state.drives['original-0'].status).toBe('foreign');
    expect(state.array.status).toBe('offline');
    expect(state.shareStatus).toBe('down');
  });

  it('restores a complete offline array from backup while retaining the data-loss flag', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 0 });
    state = action(state, { type: 'insert_drive', slot: 0, driveId: 'original-0' });
    state = action(state, { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sas-1200' });
    state = action(state, { type: 'restore_backup' });
    expect(state.array.status).toBe('optimal');
    expect(state.shareStatus).toBe('up');
    expect(state.restoredToMinutes).toBe(120);
    expect(state.dataLoss).toBe(true);
  });

  it('does not restore unless the array is offline and all member slots have healthy compatible drives', () => {
    const result = apply(initial(), { type: 'restore_backup' });
    expect(result.state.array.status).toBe('degraded');
    expect(result.events.at(-1)?.type).toBe('error');
  });
});

// Scoring

describe('evaluation criteria', () => {
  it('passes all criteria on the careful recovery path', () => {
    let state = initial();
    state = action(state, { type: 'check_backup' });
    state = action(state, { type: 'view_drive', slot: 2 });
    state = action(state, { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sas-1200' });
    state = action(state, { type: 'advance_time', minutes: 60 });
    state = action(state, { type: 'submit_ticket', serial: ' neb-sas-26a003 ', notes: 'Đã thay ổ đúng chuẩn và theo dõi rebuild đủ thời gian.' });
    const result = evaluate(state);
    expect(result.passed).toBe(true);
    expect(result.criteria.every((criterion) => criterion.passed)).toBe(true);
  });

  it('fails service while the array is degraded', () => {
    const criterion = evaluate(initial()).criteria.find((item) => item.id === 'service');
    expect(criterion?.passed).toBe(false);
  });

  it('fails safety when backup was checked after the first member pull', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'check_backup' });
    expect(evaluate(state).criteria.find((item) => item.id === 'safety')?.passed).toBe(false);
  });

  it('fails safety when a member slot was not viewed before its pull', () => {
    let state = action(initial(), { type: 'check_backup' });
    state = action(state, { type: 'pull_drive', slot: 2 });
    expect(evaluate(state).criteria.find((item) => item.id === 'safety')?.passed).toBe(false);
  });

  it('fails safety after pulling a healthy member', () => {
    const state = action(initial(), { type: 'pull_drive', slot: 0 });
    expect(evaluate(state).criteria.find((item) => item.id === 'safety')?.passed).toBe(false);
  });

  it('fails record for a wrong serial or blank notes', () => {
    let state = action(bringToOptimal(), { type: 'submit_ticket', serial: 'wrong', notes: 'x' });
    expect(evaluate(state).criteria.find((item) => item.id === 'record')?.passed).toBe(false);
    state = action(bringToOptimal(), { type: 'submit_ticket', serial: 'NEB-SAS-26A003', notes: '  ' });
    expect(evaluate(state).criteria.find((item) => item.id === 'record')?.passed).toBe(false);
  });

  it('rejects a ticket until the service is optimal and up', () => {
    const result = apply(initial(), { type: 'submit_ticket', serial: 'NEB-SAS-26A003', notes: 'Đã kiểm tra.' });
    expect(result.state.ticket.status).toBe('open');
    expect(result.events.at(-1)?.type).toBe('error');
  });

  it('blocks further actions after an accepted ticket is closed', () => {
    let state = action(bringToOptimal(), { type: 'submit_ticket', serial: 'NEB-SAS-26A003', notes: 'Đã xử lý.' });
    const result = apply(state, { type: 'advance_time', minutes: 15 });
    expect(result.state).toEqual(state);
    expect(result.events.at(-1)?.code).toBe('ticket-closed');
  });
});

// Terminal

describe('runCommand terminal interpreter', () => {
  it('prints help with the fictional-tool note', () => {
    const result = runCommand(initial(), 'help');
    expect(result.output).toContain('raidctl array show');
    expect(result.output).toContain('hư cấu');
  });

  it('prints array status and rebuild progress', () => {
    expect(runCommand(initial(), 'raidctl array show').output).toContain('degraded');
    expect(runCommand(bringToRebuild(), 'raidctl array show').output).toContain('0/60');
  });

  it('lists physical drives without serials', () => {
    const output = runCommand(initial(), 'raidctl pd list').output;
    expect(output).toContain('khe 2');
    expect(output).not.toContain('NEB-SAS-26A003');
  });

  it('shows a drive serial and records viewing for a valid slot', () => {
    const result = runCommand(initial(), 'raidctl pd show 2');
    expect(result.output).toContain('NEB-SAS-26A003');
    expect(result.state.viewedSlots).toContain(2);
  });

  it('rejects an invalid drive slot with usage', () => {
    const result = runCommand(initial(), 'raidctl pd show 9');
    expect(result.output).toContain('Cách dùng');
    expect(result.events.at(-1)?.type).toBe('error');
  });

  it('toggles locate through the terminal', () => {
    const result = runCommand(initial(), 'raidctl pd locate 2 on');
    expect(result.state.slots[2].locate).toBe(true);
    expect(runCommand(result.state, 'raidctl pd locate 2 off').state.slots[2].locate).toBe(false);
  });

  it('prints BMC log, share status, and backup status', () => {
    const state = initial();
    expect(runCommand(state, 'bmc log').output).toContain('khe 2');
    expect(runCommand(state, 'share status').output).toContain('up');
    const backup = runCommand(state, 'backupctl status');
    expect(backup.output).toContain('02:00');
    expect(backup.state.backupChecked).toBe(true);
  });

  it('uses the restore confirmation command and its usage guard', () => {
    expect(runCommand(initial(), 'backupctl restore').output).toContain('Cách dùng');
    let state = action(initial(), { type: 'pull_drive', slot: 0 });
    state = action(state, { type: 'insert_drive', slot: 0, driveId: 'original-0' });
    state = action(state, { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 2, driveId: 'spare-sas-1200' });
    expect(runCommand(state, 'backupctl restore --confirm').state.array.status).toBe('optimal');
  });

  it('waits with a valid integer and rejects malformed waits', () => {
    const result = runCommand(bringToRebuild(), 'wait 15');
    expect(result.state.timeMinutes).toBe(9 * 60 + 15);
    expect(runCommand(initial(), 'wait nope').output).toContain('Cách dùng');
  });

  it('clears output, gives usage for malformed known commands, and reports unknown commands', () => {
    expect(runCommand(initial(), 'clear').output).toBe('');
    expect(runCommand(initial(), 'raidctl pd locate 2').output).toContain('Cách dùng');
    expect(runCommand(initial(), 'backupctl restore --confirm extra').output).toContain('Cách dùng');
    expect(runCommand(initial(), 'wait').output).toContain('Cách dùng');
    expect(runCommand(initial(), 'rm -rf /').output).toContain('chưa được mô phỏng');
  });
});

// Validation, purity, and replay

describe('review regressions', () => {
  it('keeps RAID 5 available after one healthy pull from an optimal array, then goes offline on a second', () => {
    let state = bringToOptimal();
    state = action(state, { type: 'pull_drive', slot: 0 });
    expect(state.array.status).toBe('degraded');
    expect(state.shareStatus).toBe('up');
    state = action(state, { type: 'pull_drive', slot: 1 });
    expect(state.array.status).toBe('offline');
    expect(state.shareStatus).toBe('down');
  });

  it('replays accepted error events while rejecting only transitions with ok false', () => {
    const actions: Action[] = [
      { type: 'pull_drive', slot: 2 },
      { type: 'insert_drive', slot: 2, driveId: 'spare-sata-1200' },
    ];
    const replay = replayActions(actions);
    expect(replay.valid).toBe(true);
    expect(replay.state.drives['spare-sata-1200'].status).toBe('incompatible');
    expect(apply(initial(), { type: 'insert_drive', slot: 99, driveId: 'spare-sas-1200' }).ok).toBe(false);
  });

  it('clears stale rebuilding status after a healthy pull, reinsert, and restore', () => {
    let state = bringToRebuild();
    state = action(state, { type: 'pull_drive', slot: 0 });
    state = action(state, { type: 'insert_drive', slot: 0, driveId: 'original-0' });
    state = action(state, { type: 'restore_backup' });
    expect(state.array.status).toBe('optimal');
    expect(state.shareStatus).toBe('up');
    expect(Object.values(state.drives).some((drive) => drive.status === 'rebuilding')).toBe(false);
  });

  it('keeps a failed drive failed when it is inserted into a non-member slot', () => {
    let state = action(initial(), { type: 'pull_drive', slot: 2 });
    state = action(state, { type: 'insert_drive', slot: 4, driveId: 'original-2' });
    expect(state.drives['original-2'].status).toBe('failed');
    expect(state.slots[4].driveId).toBe('original-2');
  });

  it('ignores blank terminal lines, accepts repeated spaces, and exposes accepted actions', () => {
    const blank = runCommand(initial(), '   \t  ');
    expect(blank.ok).toBe(true);
    expect(blank.output).toBe('');
    expect(blank.events).toEqual([]);
    const result = runCommand(initial(), 'raidctl   pd   locate  2   on');
    expect(result.ok).toBe(true);
    expect(result.action).toEqual({ type: 'set_locate', slot: 2, enabled: true });
    expect(result.state.slots[2].locate).toBe(true);
  });
});

describe('validation, immutability, and replay', () => {
  it('does not mutate the input state or scenario', () => {
    const state = initial();
    const before = structuredClone(state);
    const scenarioBefore = structuredClone(raidDiskScenario);
    apply(state, { type: 'pull_drive', slot: 2 });
    expect(state).toEqual(before);
    expect(raidDiskScenario).toEqual(scenarioBefore);
  });

  it('rejects invalid actions, slots, empty pulls, occupied inserts, missing drives, and bad time', () => {
    const state = initial();
    expect(apply(state, null as unknown as Action).events.at(-1)?.code).toBe('invalid-action');
    expect(eventText(state, { type: 'pull_drive', slot: 5 })).toContain('không có ổ');
    expect(eventText(state, { type: 'view_drive', slot: 8 })).toContain('khe');
    expect(eventText(state, { type: 'insert_drive', slot: 0, driveId: 'spare-sas-1200' })).toContain('đang có ổ');
    expect(eventText(state, { type: 'insert_drive', slot: 4, driveId: 'missing' })).toContain('không tồn tại');
    expect(eventText(state, { type: 'advance_time', minutes: 0 })).toContain('số nguyên dương');
  });

  it('replays a versioned action list into the same state', () => {
    const actions: Action[] = [
      { type: 'check_backup' },
      { type: 'view_drive', slot: 2 },
      { type: 'pull_drive', slot: 2 },
      { type: 'insert_drive', slot: 2, driveId: 'spare-sas-1200' },
      { type: 'advance_time', minutes: 60 },
    ];
    expect(replayActions(actions).state).toEqual(
      action(action(action(action(action(initial(), actions[0]), actions[1]), actions[2]), actions[3]), actions[4]),
    );
    expect(replayProgress({ version: 1, actions }).valid).toBe(true);
  });

  it('starts fresh for corrupt, semantically invalid, or mismatched saved progress', () => {
    expect(replayProgress(null).valid).toBe(false);
    expect(replayProgress({ version: 99, actions: [] }).state).toEqual(initial());
    expect(replayProgress({ version: 1, actions: [{ type: 'wait', minutes: 2 }] }).state).toEqual(initial());
    expect(replayProgress({ version: 1, actions: [{ type: 'view_drive', slot: 99 }] }).valid).toBe(false);
  });
});
