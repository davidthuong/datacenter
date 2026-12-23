import { describe, expect, it } from 'vitest';
import {
  apply,
  createState,
  evaluate,
  hints,
  isAction,
  isClosed,
  prompt,
  replayProgress,
  runCommand,
} from '../src/lessons/e/engine';
import type { Action, State } from '../src/lessons/e/types';

const act = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.events.map((event) => event.message).join('\n')).toBe(true);
  return result.state;
};

const fail = (state: State, action: Action): string => {
  const result = apply(state, action);
  expect(result.ok).toBe(false);
  return result.events.map((event) => event.message).join('\n');
};

const command = (state: State, line: string): State => {
  const result = runCommand(state, line);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};

function checked(state = createState()): State {
  state = command(state, 'bmc psu');
  state = command(state, 'raidctl pd list');
  return state;
}

function correctRun(): State {
  let state = checked();
  state = act(state, { type: 'set_locate', bay: 5, on: true });
  state = act(state, { type: 'unplug_cord', slot: 2 });
  state = act(state, { type: 'release_latch', slot: 2 });
  state = act(state, { type: 'pull_psu', slot: 2 });
  state = act(state, { type: 'put_part', place: 'faulty-bin' });
  state = act(state, { type: 'take_part', part: 'psu-750' });
  state = act(state, { type: 'insert_psu', slot: 2 });
  state = act(state, { type: 'plug_cord', slot: 2 });
  state = act(state, { type: 'open_handle', bay: 5 });
  state = act(state, { type: 'pull_drive', bay: 5 });
  state = act(state, { type: 'put_part', place: 'faulty-bin' });
  state = act(state, { type: 'take_part', part: 'drive-new' });
  state = act(state, { type: 'insert_drive', bay: 5 });
  state = act(state, { type: 'wait', minutes: 60 });
  state = act(state, { type: 'set_locate', bay: 5, on: false });
  return act(state, { type: 'close_ticket', note: 'Đã thay PSU 2 và ổ ở khay 5, rebuild xong.' });
}

describe('Lesson E engine state and action validation', () => {
  it('starts with the server powered and the expected parts in their locations', () => {
    const state = createState();
    expect(state.server.powered).toBe(true);
    expect(state.hand).toBeNull();
    expect(state.cords).toEqual({ 1: true, 2: true });
    expect(state.parts['psu-a'].location).toEqual({ type: 'psu-slot', slot: 1 });
    expect(state.parts['psu-old'].location).toEqual({ type: 'psu-slot', slot: 2 });
    expect(state.parts['drive-5'].location).toEqual({ type: 'bay', bay: 5 });
    expect(state.array.status).toBe('degraded');
    expect(state.ticket.status).toBe('open');
  });

  it('accepts exact action shapes and rejects malformed or extra fields', () => {
    expect(isAction({ type: 'unplug_cord', slot: 2 })).toBe(true);
    expect(isAction({ type: 'insert_drive', bay: 5 })).toBe(true);
    expect(isAction({ type: 'wait', minutes: 15 })).toBe(true);
    expect(isAction({ type: 'wait', minutes: 0 })).toBe(false);
    expect(isAction({ type: 'set_locate', bay: 5, on: true, extra: true })).toBe(false);
    expect(isAction({ type: 'close_ticket', note: 5 })).toBe(false);
  });

  it('does not mutate the input state when an action succeeds or fails', () => {
    const state = createState();
    const before = structuredClone(state);
    apply(state, { type: 'unplug_cord', slot: 2 });
    expect(state).toEqual(before);
    apply(state, { type: 'pull_psu', slot: 2 });
    expect(state).toEqual(before);
  });

  it('requires the PSU safety sequence unplug, release, then pull', () => {
    let state = createState();
    expect(fail(state, { type: 'pull_psu', slot: 2 })).toContain('lẫy');
    state = act(state, { type: 'unplug_cord', slot: 2 });
    expect(fail(state, { type: 'pull_psu', slot: 2 })).toContain('lẫy');
    state = act(state, { type: 'release_latch', slot: 2 });
    state = act(state, { type: 'pull_psu', slot: 2 });
    expect(state.hand).toBe('psu-old');
  });

  it('requires the drive handle to be opened before pulling a drive', () => {
    let state = createState();
    expect(fail(state, { type: 'pull_drive', bay: 5 })).toContain('mở');
    state = act(state, { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    expect(state.hand).toBe('drive-5');
  });

  it('enforces the one-hand rule for taking and pulling parts', () => {
    let state = act(createState(), { type: 'take_part', part: 'drive-new' });
    expect(fail(state, { type: 'take_part', part: 'psu-750' })).toContain('tay');
    expect(fail(state, { type: 'pull_drive', bay: 5 })).toContain('tay');
  });

  it('allows table and faulty-bin placement but not arbitrary locations', () => {
    let state = act(createState(), { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    expect(state.parts['drive-new'].location).toEqual({ type: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'put_part', place: 'table' });
    expect(state.parts['drive-new'].location).toEqual({ type: 'table' });
  });
});

describe('Lesson E PSU and server power behavior', () => {
  it('replaces PSU2 with the correct 750 W unit and restores standby power', () => {
    let state = createState();
    state = act(state, { type: 'unplug_cord', slot: 2 });
    state = act(state, { type: 'release_latch', slot: 2 });
    state = act(state, { type: 'pull_psu', slot: 2 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'psu-750' });
    state = act(state, { type: 'insert_psu', slot: 2 });
    expect(state.cords[2]).toBe(false);
    state = act(state, { type: 'plug_cord', slot: 2 });
    expect(state.parts['psu-750'].location).toEqual({ type: 'psu-slot', slot: 2 });
    expect(state.server.powered).toBe(true);
  });

  it('rejects plugging a cord when the PSU is not installed', () => {
    let state = createState();
    state = act(state, { type: 'unplug_cord', slot: 2 });
    state = act(state, { type: 'release_latch', slot: 2 });
    state = act(state, { type: 'pull_psu', slot: 2 });
    expect(fail(state, { type: 'plug_cord', slot: 2 })).toContain('nguồn');
  });

  it('records a serious power incident if the only good PSU is unplugged', () => {
    let state = createState();
    state = act(state, { type: 'unplug_cord', slot: 1 });
    expect(state.server.powered).toBe(false);
    expect(state.incidents.some((incident) => incident.code === 'power-loss')).toBe(true);
  });

  it('allows a 500 W PSU physically but it does not carry the load', () => {
    let state = createState();
    state = act(state, { type: 'unplug_cord', slot: 2 });
    state = act(state, { type: 'release_latch', slot: 2 });
    state = act(state, { type: 'pull_psu', slot: 2 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'psu-500' });
    state = act(state, { type: 'insert_psu', slot: 2 });
    state = act(state, { type: 'plug_cord', slot: 2 });
    expect(state.server.powered).toBe(true);
    expect(state.parts['psu-500'].watts).toBe(500);
  });

  it('returns a connection-lost error for every terminal command after power is lost', () => {
    let state = act(createState(), { type: 'unplug_cord', slot: 1 });
    expect(runCommand(state, 'bmc psu').output.toLowerCase()).toContain('mất kết nối');
    expect(runCommand(state, 'wait 15').ok).toBe(false);
  });
});

describe('Lesson E drive and RAID behavior', () => {
  it('keeps the array degraded when the failed drive is removed', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    expect(state.array.status).toBe('degraded');
    expect(state.dataLoss).toBe(false);
  });

  it('moves to offline and data loss when a healthy member is removed while degraded', () => {
    let state = act(createState(), { type: 'open_handle', bay: 4 });
    state = act(state, { type: 'pull_drive', bay: 4 });
    expect(state.array.status).toBe('offline');
    expect(state.dataLoss).toBe(true);
  });

  it('moves an optimal array to degraded when a healthy member is removed', () => {
    let state = createState();
    state.array.status = 'optimal';
    state.parts['drive-5'].failed = false;
    state.parts['drive-5'].status = 'online';
    state = act(state, { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    expect(state.array.status).toBe('degraded');
    expect(state.incidents.some((incident) => incident.code === 'healthy-drive-pull')).toBe(true);
  });

  it('cancels rebuild without data loss when the rebuilding drive is removed', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    state = act(state, { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    expect(state.array).toMatchObject({ status: 'degraded', rebuildMinutes: 0 });
    expect(state.dataLoss).toBe(false);
  });

  it('starts rebuilding with a compatible replacement drive', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    expect(state.array).toMatchObject({ status: 'rebuilding', rebuildMinutes: 0, rebuildBay: 5 });
    expect(state.parts['drive-new'].status).toBe('rebuilding');
  });

  it('puts a 900 GB drive in the bay as incompatible without changing the array', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-small' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    expect(state.parts['drive-small'].status).toBe('incompatible');
    expect(state.array.status).toBe('degraded');
  });

  it('keeps a failed drive failed when it is inserted again', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-5' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    expect(state.parts['drive-5'].status).toBe('failed');
    expect(state.array.status).toBe('degraded');
  });

  it('marks all inserted drives foreign after the array goes offline', () => {
    let state = act(createState(), { type: 'open_handle', bay: 4 });
    state = act(state, { type: 'pull_drive', bay: 4 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'insert_drive', bay: 4 });
    expect(state.parts['drive-new'].status).toBe('foreign');
  });

  it('takes the array offline if a different healthy member is removed during rebuild', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    state = act(state, { type: 'open_handle', bay: 4 });
    state = act(state, { type: 'pull_drive', bay: 4 });
    expect(state.array.status).toBe('offline');
    expect(state.dataLoss).toBe(true);
  });

  it('marks even a failed replacement foreign once the array is offline', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'open_handle', bay: 4 });
    state = act(state, { type: 'pull_drive', bay: 4 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-5' });
    state = act(state, { type: 'insert_drive', bay: 4 });
    expect(state.parts['drive-5'].status).toBe('foreign');
  });

  it('completes rebuild only after 60 simulated minutes and pauses while off', () => {
    let state = act(createState(), { type: 'open_handle', bay: 5 });
    state = act(state, { type: 'pull_drive', bay: 5 });
    state = act(state, { type: 'put_part', place: 'faulty-bin' });
    state = act(state, { type: 'take_part', part: 'drive-new' });
    state = act(state, { type: 'insert_drive', bay: 5 });
    state = act(state, { type: 'wait', minutes: 15 });
    expect(state.array.rebuildMinutes).toBe(15);
    state.server.powered = false;
    expect(fail(state, { type: 'wait', minutes: 15 })).toContain('mất kết nối');
    state.server.powered = true;
    state = act(state, { type: 'wait', minutes: 45 });
    expect(state.array.status).toBe('optimal');
  });
});

describe('Lesson E commands, scoring, and ticket behavior', () => {
  it('exposes the fictional tool warning in help', () => {
    expect(runCommand(createState(), 'help').output).toContain('perccli');
  });

  it('returns actions for scoring commands and state-changing commands', () => {
    const state = createState();
    expect(runCommand(state, 'bmc psu').action).toEqual({ type: 'bmc_psu' });
    expect(runCommand(state, 'raidctl pd list').action).toEqual({ type: 'pd_list' });
    expect(runCommand(state, 'raidctl pd show 5').action).toEqual({ type: 'pd_show', bay: 5 });
    expect(runCommand(state, 'raidctl array show').action).toEqual({ type: 'array_show' });
    expect(runCommand(state, 'raidctl pd locate 5 on').action).toEqual({ type: 'set_locate', bay: 5, on: true });
  });

  it('lists all twelve bays and shows a single bay', () => {
    const state = createState();
    const list = runCommand(state, 'raidctl pd list').output;
    expect(list).toContain('bay 0');
    expect(list).toContain('bay 11');
    expect(runCommand(state, 'raidctl pd show 5').output).toContain('failed');
  });

  it('rejects invalid command arguments without changing state', () => {
    const state = createState();
    const before = structuredClone(state);
    expect(runCommand(state, 'wait 0').ok).toBe(false);
    expect(runCommand(state, 'raidctl pd show 50').ok).toBe(false);
    expect(state).toEqual(before);
  });

  it('closes the ticket with NFC and case-insensitive note matching', () => {
    const state = correctRun();
    expect(isClosed(state)).toBe(true);
    expect(evaluate(state).passed).toBe(true);
  });

  it('does not accept bay 50 as bay 5 in a note', () => {
    let state = createState();
    state = act(state, { type: 'close_ticket', note: 'Đã thay PSU2 và ổ 50.' });
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'note')?.passed).toBe(false);
  });

  it.each([
    'Đã thay nguồn ở khoang 2 và ổ ở khay số 5',
    'thay nguồn 2, ổ số 5',
    'PSU 2 và ổ đĩa khay 5',
    'đã thay PSU2, ổ khay 5',
    'Thay bộ nguồn số 2 và ổ cứng số 5',
    'PSU ở khoang số 2; ổ đĩa số 5',
    'Replaced PSU #2 and disk 5',
  ])('accepts the natural note "%s"', (note) => {
    const state = act(createState(), { type: 'close_ticket', note });
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'note')?.passed).toBe(true);
  });

  it.each([
    'thay PSU1 và khay 5',
    'thay PSU2 và khay 3',
    'thay nguồn khoang 1 và ổ khay 5',
    'thay nguồn 20 và ổ số 5',
    'thay nguồn 2 và ổ 1.2 TB',
    'thay ổ khay 5',
  ])('rejects the note "%s"', (note) => {
    const state = act(createState(), { type: 'close_ticket', note });
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'note')?.passed).toBe(false);
  });

  it('allows closing early and rejects all later actions', () => {
    let state = act(createState(), { type: 'close_ticket', note: 'PSU2 khay 5' });
    expect(isClosed(state)).toBe(true);
    expect(fail(state, { type: 'wait', minutes: 15 })).toContain('đóng');
  });

  it('reports the eight criteria in the required order and three hints', () => {
    const state = createState();
    expect(evaluate(state).criteria.map((criterion) => criterion.id)).toEqual([
      'checked', 'psu', 'locate', 'drive', 'locate-off', 'old-parts', 'safety', 'note',
    ]);
    expect(hints(state)).toHaveLength(3);
    expect(prompt(state)).toBe('admin@srv-db01:~$ ');
  });

  it('replays a valid action log and rejects malformed saves', () => {
    const actions: Action[] = [
      { type: 'bmc_psu' },
      { type: 'pd_list' },
      { type: 'set_locate', bay: 5, on: true },
    ];
    const live = actions.reduce((state, action) => act(state, action), createState());
    expect(replayProgress({ version: 1, actions })).toEqual({ state: live, valid: true });
    expect(replayProgress(null).valid).toBe(false);
    expect(replayProgress({ version: 2, actions }).valid).toBe(false);
    expect(replayProgress({ version: 1, actions: [{ type: 'wait', minutes: 0 }] }).valid).toBe(false);
  });

  it('fails each criterion independently on a correctly completed run', () => {
    const correct = correctRun();
    expect(evaluate(correct).passed).toBe(true);
    for (const id of ['checked', 'psu', 'locate', 'drive', 'locate-off', 'old-parts', 'safety', 'note']) {
      const broken = structuredClone(correct);
      if (id === 'checked') broken.checkedBeforeRemoval = false;
      if (id === 'psu') broken.parts['psu-750'].watts = 500;
      if (id === 'locate') broken.drive5PulledWithLocate = false;
      if (id === 'drive') broken.array.status = 'degraded';
      if (id === 'locate-off') broken.locate = [5];
      if (id === 'old-parts') broken.parts['drive-5'].location = { type: 'table' };
      if (id === 'safety') broken.incidents.push({ code: 'test', message: 'test' });
      if (id === 'note') broken.ticket.note = 'wrong';
      expect(evaluate(broken).criteria.find((criterion) => criterion.id === id)?.passed).toBe(false);
    }
  });
});
