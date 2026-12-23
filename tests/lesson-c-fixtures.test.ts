import { describe, expect, it } from 'vitest';
import {
  apply,
  connectedTo,
  createState,
  devicePowerState,
  fixtureOf,
  isAction,
  occupantAtU,
  ping,
  replayProgress,
  switchSlotAllowed,
} from '../src/lessons/c/engine';
import type { Action, FixtureId, State } from '../src/lessons/c/types';

const doAction = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};

const failed = (state: State, action: Action, code: string): string => {
  const result = apply(state, action);
  expect(result.ok).toBe(false);
  expect(result.events[0]?.code).toBe(code);
  return result.output ?? '';
};

function removeFixture(state: State, deviceId: FixtureId): State {
  if (deviceId === 'sw-core') {
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-nic1' });
    state = doAction(state, { type: 'disconnect_cable', cableId: 'db01-nic1' });
  }
  state = doAction(state, { type: 'unscrew_fixture', deviceId, side: deviceId.startsWith('pdu-') ? 'top' : 'left' });
  state = doAction(state, { type: 'unscrew_fixture', deviceId, side: deviceId.startsWith('pdu-') ? 'bottom' : 'right' });
  return doAction(state, { type: 'remove_fixture', deviceId });
}

describe('Lesson C fixed fixture mechanics', () => {
  it('starts switches mounted at U22/U23 with rear hole-2 nuts and PDUs without rack occupancy', () => {
    const state = createState();

    expect(state.fixtures).toEqual({
      'sw-core': { position: 'in', screws: { left: true, right: true } },
      'sw-mgmt': { position: 'in', screws: { left: true, right: true } },
      'pdu-a': { position: 'in', screws: { top: true, bottom: true } },
      'pdu-b': { position: 'in', screws: { top: true, bottom: true } },
    });
    expect(state.devices['sw-core'].startU).toBe(22);
    expect(state.devices['sw-mgmt'].startU).toBe(23);
    expect(occupantAtU(state, 22)).toBe('sw-core');
    expect(occupantAtU(state, 23)).toBe('sw-mgmt');
    expect(state.devices['pdu-a'].startU).toBe(0);
    expect(occupantAtU(state, 0)).toBeUndefined();
    expect(state.nuts['rear-left:22:2']).toBe(true);
    expect(state.nuts['rear-right:22:2']).toBe(true);
    expect(state.nuts['rear-left:23:2']).toBe(true);
    expect(state.nuts['rear-right:23:2']).toBe(true);
    expect(devicePowerState(state, 'sw-core')).toBe(true);

    const copy = fixtureOf(state, 'sw-core');
    copy.screws.left = false;
    expect(fixtureOf(state, 'sw-core').screws.left).toBe(true);
  });

  it('validates fixture actions without widening movable-device actions', () => {
    expect(isAction({ type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' })).toBe(true);
    expect(isAction({ type: 'unscrew_fixture', deviceId: 'pdu-a', side: 'top' })).toBe(true);
    expect(isAction({ type: 'unscrew_fixture', deviceId: 'sw-core', side: 'top' })).toBe(false);
    expect(isAction({ type: 'unscrew_fixture', deviceId: 'pdu-a', side: 'left' })).toBe(false);
    expect(isAction({ type: 'mount_fixture', deviceId: 'sw-core', u: 20 })).toBe(true);
    expect(isAction({ type: 'mount_fixture', deviceId: 'sw-core', u: 25 })).toBe(true);
    expect(isAction({ type: 'mount_fixture', deviceId: 'pdu-a' })).toBe(true);
    expect(isAction({ type: 'mount_fixture', deviceId: 'pdu-a', u: 20 })).toBe(false);
    expect(isAction({ type: 'lift_server', deviceId: 'sw-core' })).toBe(false);
    expect(isAction({ type: 'remove_fixture', deviceId: 'unknown' })).toBe(false);
    expect(isAction({ type: 'remove_fixture', deviceId: 'sw-core', extra: true })).toBe(false);
    expect(failed(removeFixture(createState(), 'sw-core'), { type: 'mount_fixture', deviceId: 'sw-core', u: 43 }, 'outside-rack')).toContain('ngoài rack');
  });

  it('requires cables to be removed before unscrewing a connected switch', () => {
    const state = createState();
    const message = failed(state, { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' }, 'cables-connected');
    expect(message).toContain('rút');
    expect(fixtureOf(state, 'sw-core').screws.left).toBe(true);
    expect(connectedTo(state, 'fs01-nic1')).toBe('sw-core-port-10');
  });

  it('removes a switch to the shelf, records the safety incident, and blocks both held directions', () => {
    let state = removeFixture(createState(), 'sw-core');

    expect(fixtureOf(state, 'sw-core').position).toBe('held');
    expect(state.devices['sw-core'].startU).toBe(0);
    expect(occupantAtU(state, 22)).toBeUndefined();
    expect(state.incidents).toContainEqual(expect.objectContaining({ code: 'production-switch-removed', targetId: 'sw-core' }));
    expect(devicePowerState(state, 'sw-core')).toBe(false);
    expect(failed(state, { type: 'lift_server', deviceId: 'srv-fs01' }, 'device-held')).toContain('SW-CORE');

    state = doAction(state, { type: 'shelve_fixture', deviceId: 'sw-core' });
    expect(fixtureOf(state, 'sw-core').position).toBe('shelf');
    state = doAction(state, { type: 'lift_fixture', deviceId: 'sw-core' });
    expect(fixtureOf(state, 'sw-core').position).toBe('held');
    state = doAction(state, { type: 'mount_fixture', deviceId: 'sw-core', u: 22 });
    expect(fixtureOf(state, 'sw-core').position).toBe('in');
    expect(state.devices['sw-core'].startU).toBe(22);
    expect(occupantAtU(state, 22)).toBe('sw-core');
    expect(fixtureOf(state, 'sw-core').screws).toEqual({ left: false, right: false });
    expect(failed(state, { type: 'lift_fixture', deviceId: 'sw-core' }, 'wrong-position')).toContain('giá');
  });

  it('requires a replacement rear cage nut before re-screwing a switch', () => {
    let state = createState();
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-nic1' });
    state = doAction(state, { type: 'disconnect_cable', cableId: 'db01-nic1' });
    state = doAction(state, { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' });
    state = doAction(state, { type: 'remove_nut', post: 'rear-left', u: 22, hole: 2 });
    expect(failed(state, { type: 'screw_fixture', deviceId: 'sw-core', side: 'left' }, 'missing-ear-nut')).toContain('cage nut');
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 22, hole: 2 });
    state = doAction(state, { type: 'screw_fixture', deviceId: 'sw-core', side: 'left' });
    expect(fixtureOf(state, 'sw-core').screws.left).toBe(true);
  });

  it('refits a switch at U42 when both rear hole-2 cage nuts are fitted', () => {
    let state = removeFixture(createState(), 'sw-core');
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 42, hole: 2 });
    state = doAction(state, { type: 'place_nut', post: 'rear-right', u: 42, hole: 2 });
    state = doAction(state, { type: 'mount_fixture', deviceId: 'sw-core', u: 42 });
    state = doAction(state, { type: 'screw_fixture', deviceId: 'sw-core', side: 'left' });
    state = doAction(state, { type: 'screw_fixture', deviceId: 'sw-core', side: 'right' });

    expect(fixtureOf(state, 'sw-core')).toEqual({ position: 'in', screws: { left: true, right: true } });
    expect(state.devices['sw-core'].startU).toBe(42);
    expect(occupantAtU(state, 42)).toBe('sw-core');
  });

  it('removes and remounts a PDU without applying switch-only U or cage-nut rules', () => {
    let state = createState();
    expect(failed(state, { type: 'unscrew_fixture', deviceId: 'pdu-a', side: 'top' }, 'cables-connected')).toContain('rút hết dây');
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-psu1' });
    state = doAction(state, { type: 'disconnect_cable', cableId: 'db01-psu1' });
    state = doAction(state, { type: 'unscrew_fixture', deviceId: 'pdu-a', side: 'top' });
    state = doAction(state, { type: 'unscrew_fixture', deviceId: 'pdu-a', side: 'bottom' });
    state = doAction(state, { type: 'remove_fixture', deviceId: 'pdu-a' });
    expect(fixtureOf(state, 'pdu-a').position).toBe('held');
    expect(devicePowerState(state, 'pdu-a')).toBe(false);
    expect(state.incidents).toContainEqual(expect.objectContaining({ code: 'production-pdu-removed', targetId: 'pdu-a' }));
    state = doAction(state, { type: 'shelve_fixture', deviceId: 'pdu-a' });
    state = doAction(state, { type: 'lift_fixture', deviceId: 'pdu-a' });
    state = doAction(state, { type: 'mount_fixture', deviceId: 'pdu-a' });
    state = doAction(state, { type: 'screw_fixture', deviceId: 'pdu-a', side: 'top' });
    state = doAction(state, { type: 'screw_fixture', deviceId: 'pdu-a', side: 'bottom' });
    expect(devicePowerState(state, 'pdu-a')).toBe(true);
    expect(state.devices['pdu-a'].startU).toBe(0);
  });

  it('allows a hole-2 nut beside a mounted switch only after that side screw is out', () => {
    let state = createState();
    failed(state, { type: 'place_nut', post: 'rear-left', u: 22, hole: 2 }, 'occupied');
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-nic1' });
    state = doAction(state, { type: 'disconnect_cable', cableId: 'db01-nic1' });
    state = doAction(state, { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' });
    state = doAction(state, { type: 'remove_nut', post: 'rear-left', u: 22, hole: 2 });
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 22, hole: 2 });
    expect(state.nuts['rear-left:22:2']).toBe(true);
    expect(failed(state, { type: 'remove_nut', post: 'rear-right', u: 22, hole: 2 }, 'nut-in-use')).toContain('vít');
  });

  it('mounts a switch only in a free U with both rear nuts and no rail overlap', () => {
    expect(failed(removeFixture(createState(), 'sw-core'), { type: 'mount_fixture', deviceId: 'sw-core', u: 20 }, 'missing-ear-nut')).toContain('cage nut');
    let state = createState();
    state = removeFixture(state, 'sw-mgmt');
    expect(switchSlotAllowed(state, 20)).toBe(false);
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 20, hole: 2 });
    state = doAction(state, { type: 'place_nut', post: 'rear-right', u: 20, hole: 2 });
    expect(switchSlotAllowed(state, 20)).toBe(true);
    for (const [post, hole] of [
      ['front-left', 1], ['front-left', 3], ['rear-left', 1], ['rear-left', 3],
    ] as const) state = doAction(state, { type: 'place_nut', post, u: 20, hole });
    state = doAction(state, { type: 'attach_rail', side: 'left', u: 20 });
    expect(switchSlotAllowed(state, 20)).toBe(false);
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 19, hole: 2 });
    state = doAction(state, { type: 'place_nut', post: 'rear-right', u: 19, hole: 2 });
    state = doAction(state, { type: 'mount_fixture', deviceId: 'sw-mgmt', u: 19 });
    expect(occupantAtU(state, 19)).toBe('sw-mgmt');
    state = doAction(state, { type: 'screw_fixture', deviceId: 'sw-mgmt', side: 'left' });
    expect(failed(state, { type: 'screw_fixture', deviceId: 'sw-mgmt', side: 'left' }, 'ear-already-fastened')).toContain('đã được vặn');
  });

  it('rejects connecting to a switch or PDU that is no longer mounted', () => {
    let state = removeFixture(createState(), 'sw-mgmt');
    state = doAction(state, { type: 'place_nut', post: 'rear-left', u: 20, hole: 2 });
    state = doAction(state, { type: 'place_nut', post: 'rear-right', u: 20, hole: 2 });
    state = doAction(state, { type: 'mount_fixture', deviceId: 'sw-mgmt', u: 20 });
    state = doAction(state, { type: 'remove_fixture', deviceId: 'sw-mgmt' });

    expect(failed(createState(), { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-mgmt-port-12' }, 'not-mounted')).toContain('đẩy');
    let cableState = doAction(state, { type: 'shelve_fixture', deviceId: 'sw-mgmt' });
    for (const [post, hole] of [
      ['front-left', 1], ['front-left', 3], ['rear-left', 1], ['rear-left', 3],
      ['front-right', 1], ['front-right', 3], ['rear-right', 1], ['rear-right', 3],
    ] as const) cableState = doAction(cableState, { type: 'place_nut', post, u: 14, hole });
    cableState = doAction(cableState, { type: 'attach_rail', side: 'left', u: 14 });
    cableState = doAction(cableState, { type: 'attach_rail', side: 'right', u: 14 });
    cableState = doAction(cableState, { type: 'call_helper' });
    cableState = doAction(cableState, { type: 'lift_server' });
    cableState = doAction(cableState, { type: 'seat_server' });
    cableState = doAction(cableState, { type: 'slide_server', to: 'in' });
    expect(failed(cableState, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-mgmt-port-12' }, 'not-mounted')).toContain('SW-MGMT');
  });

  it('makes both gateway pings unavailable when their switch leaves the rack', () => {
    let state = createState();
    expect(ping(state, '10.20.30.1').success).toBe(true);
    expect(ping(state, '10.20.99.1').success).toBe(true);
    state = removeFixture(state, 'sw-core');
    expect(ping(state, '10.20.30.1').success).toBe(false);
    expect(ping(state, '10.20.99.1').success).toBe(true);
  });

  it('replays fixture action logs and rejects fixture actions with impossible shapes', () => {
    const actions: Action[] = [
      { type: 'disconnect_cable', cableId: 'fs01-nic1' },
      { type: 'disconnect_cable', cableId: 'db01-nic1' },
      { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' },
      { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'right' },
      { type: 'remove_fixture', deviceId: 'sw-core' },
      { type: 'shelve_fixture', deviceId: 'sw-core' },
    ];
    const replay = replayProgress({ version: 1, actions });
    expect(replay.valid).toBe(true);
    expect(fixtureOf(replay.state, 'sw-core').position).toBe('shelf');
    expect(replayProgress({ version: 1, actions: [{ type: 'mount_fixture', deviceId: 'pdu-a', u: 22 }] }).valid).toBe(false);
  });
});
